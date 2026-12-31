// How long a liquidation was not just possible but worth doing, with everything seized in one block sold as one trade.
import { afterPayment, bonusFactor, isLiquidatable, ORACLE_SCALE, WAD } from './math.js';
import { snapshots } from './measure.js';
import { pool } from './rpc.js';

export const EVERY = 24; // up to this delay every block is priced, further back a grid that widens

/// Blocks to price, oldest first, from the first unhealthy one to the one before the liquidation.
export function candidates(block, delay) {
  const out = new Set([block - delay]);
  for (let back = 1; back <= delay; back = back < EVERY ? back + 1 : Math.ceil(back * 1.25)) out.add(block - back);
  return [...out].sort((a, b) => a - b);
}

/// First block at which `pays` is true. Between two priced blocks it halves the gap.
export async function firstPaying(blocks, pays) {
  for (let i = 0; i < blocks.length; i++) {
    if (!(await pays(blocks[i]))) continue;
    let [bad, good] = [i ? blocks[i - 1] : blocks[i] - 1, blocks[i]];
    while (good - bad > 1) { const mid = Math.floor((good + bad) / 2); if (await pays(mid)) good = mid; else bad = mid; }
    return good;
  }
  return null;
}

/// Sets on each winnable event: paidDelay and paidNet when the whole block's haul is one sale, openDelay and openNet when
/// only the positions that were already open are.
export async function profitableDelays(rpc, quoter, chain, rows, large, say, read = snapshots) {
  const groups = new Map();
  for (const x of rows) { const k = `${x.block}|${x.m.collateralAsset.address}|${x.m.loanAsset.address}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const jobs = [...groups.values()].filter((l) => l.some((x) => x.win));
  const total = jobs.reduce((s, l) => s + l.filter((x) => x.win).length, 0);
  let n = 0;
  const states = new Map();
  const asked = new Map();
  const state = (l, b) => {
    const k = `${b}|${l[0].tx}|${l[0].m.collateralAsset.address}|${l[0].m.loanAsset.address}`;
    if (!states.has(k)) states.set(k, read(rpc, chain, l.filter((x) => x.win).map((x) => ({ block: b, m: x.m, borrower: x.borrower }))).then((get) => {
      const at = new Map();
      for (const x of l) {
        const s = x.win ? get(b, x.m, x.borrower) : null;
        const open = !!s && isLiquidatable({ ...s, lltv: BigInt(x.m.lltv) });
        let seized = BigInt(x.seizedAssets);
        if (open) { // the same debt repaid takes a different amount of collateral at that block's price
          const want = (BigInt(x.repaidAssets) * bonusFactor(BigInt(x.m.lltv)) / WAD) * ORACLE_SCALE / s.price;
          seized = want < s.collateral ? want : s.collateral;
        }
        at.set(x, { open, seized });
      }
      return at;
    }));
    return states.get(k);
  };
  const net = async (x, l, b, whole) => {
    const at = await state(l, b);
    if (!at.get(x).open) return null;
    const list = whole ? l : l.filter((y) => at.get(y).open);
    const total = list.reduce((s, y) => s + at.get(y).seized, 0n);
    if (!total) return null;
    const value = list.reduce((s, y) => s + y.repaidUsd, 0);
    const k = `${b}|${x.m.collateralAsset.address}|${x.m.loanAsset.address}|${total}`;
    if (!asked.has(k)) asked.set(k, quoter.sell(x.m.collateralAsset.address, x.m.loanAsset.address, total, BigInt(b), value >= large));
    const out = await asked.get(k);
    if (out === null) return null;
    return afterPayment(chain, ((Number(out) * Number(at.get(x).seized)) / Number(total) - Number(x.repaidAssets)) / 10 ** x.m.loanAsset.decimals * x.usd - x.gasUsd, x);
  };
  // Whole groups run side by side, because the events of one group mostly wait for the same answers.
  await pool(jobs, 60, (l) => Promise.all(l.filter((x) => x.win).map(async (x) => {
    for (const [whole, d, v] of [[true, 'paidDelay', 'paidNet'], [false, 'openDelay', 'openNet']]) {
      const first = await firstPaying(candidates(x.block, x.delay), async (b) => (await net(x, l, b, whole)) > 0);
      x[d] = first === null ? 0 : x.block - first;
      x[v] = await net(x, l, x.block - 1, whole);
    }
    if (++n % 200 === 0) say(chain, `profitable delay ${n}/${total}`);
  })));
}
