// Step 3: state around each liquidation, how long it was available, what caused it, and what it paid.
import { encodeFunctionData, parseAbi } from 'viem';
import { debt, delayBlocks, feed, impliedPrice, isLiquidatable, next, startSearch, trigger } from './math.js';
import { MORPHO } from './collect.js';
import { multicall } from './oracles.js';
import { hex, pool } from './rpc.js';

const abi = parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'function accrueInterest(MarketParams)',
  'function market(bytes32) view returns (uint128, uint128, uint128, uint128, uint128, uint128)',
  'function position(bytes32, address) view returns (uint256, uint128, uint128)',
  'function price() view returns (uint256)',
  'function oraclePaused() view returns (bool)',
]);
const enc = (functionName, args = []) => encodeFunctionData({ abi, functionName, args });
const words = (data) => Array.from({ length: (data.length - 2) / 64 }, (_, i) => BigInt(`0x${data.slice(2 + 64 * i, 66 + 64 * i)}`));
const PRICE = enc('price');
const PAUSED = enc('oraclePaused');
const PER_CALL = 150;

/// State at the end of a block for many positions: [{ block, m, borrower }]. accrueInterest runs first inside the same
/// simulated call, so the totals include interest up to that block's timestamp.
export async function snapshots(rpc, chain, wants) {
  const out = new Map();
  const byBlock = new Map();
  for (const w of wants) { if (!byBlock.has(w.block)) byBlock.set(w.block, []); byBlock.get(w.block).push(w); }
  const jobs = [...byBlock].flatMap(([block, list]) => {
    list.sort((a, b) => (a.m.marketId + a.borrower < b.m.marketId + b.borrower ? -1 : 1));
    return Array.from({ length: Math.ceil(list.length / PER_CALL) }, (_, i) => [block, list.slice(i * PER_CALL, (i + 1) * PER_CALL)]);
  });
  await pool(jobs, 48, async ([block, list]) => {
    const markets = [...new Map(list.map((w) => [w.m.marketId, w.m])).values()];
    const to = MORPHO[chain];
    const calls = markets.flatMap((m) => [
      [to, enc('accrueInterest', [{ loanToken: m.loanAsset.address, collateralToken: m.collateralAsset.address, oracle: m.oracle.address, irm: m.irmAddress, lltv: BigInt(m.lltv) }])],
      [to, enc('market', [m.marketId])], [m.oracle.address, PRICE], [m.collateralAsset.address, PAUSED],
    ]);
    const at = calls.length;
    for (const w of list) calls.push([to, enc('position', [w.m.marketId, w.borrower])]);
    const r = await multicall(rpc, calls, block);
    const known = new Map(markets.map((m, i) => {
      const [, , borrowAssets, borrowShares] = words(r[4 * i + 1]);
      return [m.marketId, { market: { borrowAssets, borrowShares }, price: r[4 * i + 2] ? BigInt(r[4 * i + 2].slice(0, 66)) : null, paused: r[4 * i + 3]?.length === 66 ? BigInt(r[4 * i + 3]) === 1n : null }];
    }));
    list.forEach((w, i) => {
      const [, shares, collateral] = words(r[at + i]);
      out.set(`${block}|${w.m.marketId}|${w.borrower}`, { shares, collateral, ...known.get(w.m.marketId) });
    });
  });
  return (block, m, borrower) => out.get(`${block}|${m.marketId}|${borrower}`);
}

/// One item per position and block. Adds delay, trigger and the state one block before.
export async function delays(rpc, chain, items) {
  const seen = new Map();
  const key = (x, block) => `${block}|${x.id}`;
  let open = items.map((x) => { x.id = `${x.m.marketId}|${x.borrower}`; x.search = startSearch(x.block); return x; });
  while (open.length) {
    const get = await snapshots(rpc, chain, open.map((x) => ({ block: next(x.search), m: x.m, borrower: x.borrower })));
    for (const x of open) {
      const n = next(x.search);
      const s = get(n, x.m, x.borrower);
      seen.set(key(x, n), s);
      if (n === x.block - 1) x.before = s;
      feed(x.search, isLiquidatable({ ...s, lltv: BigInt(x.m.lltv) }));
    }
    open = open.filter((x) => next(x.search) !== null);
  }
  for (const x of items) {
    x.delay = delayBlocks(x.search);
    x.capped = !!x.search.capped;
    const lltv = BigInt(x.m.lltv);
    if (x.delay > 0) {
      const [a, b] = [seen.get(key(x, x.search.bad - 1)), seen.get(key(x, x.search.bad))];
      x.trigger = a && b ? trigger(a, b, lltv) : 'unknown';
      continue;
    }
    // It was safe one block earlier. Its own numbers tell which price it used.
    const used = impliedPrice(x.repaid, x.seized, lltv);
    const was = x.before.price;
    if (was === null) { x.trigger = used === null ? 'unknown' : 'oracle came back'; continue; }
    if (used === null) { x.trigger = 'unknown'; continue; }
    const slack = was / (x.repaid < x.seized ? x.repaid : x.seized) * 2n + 1n;
    const moved = used > was + slack || used < was - slack;
    if (moved && isLiquidatable({ ...x.before, price: used, lltv })) { x.trigger = 'oracle'; continue; }
    const owes = debt(x.before.shares, x.before.market);
    const may = (((x.before.collateral * was) / 10n ** 36n) * lltv) / 10n ** 18n;
    if (!moved && owes > 0n && Number(may - owes) / Number(owes) < 1e-7) { x.trigger = 'interest'; continue; }
    x.trigger = 'user';
  }
}

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export { TRANSFER };

/// Only the parts of a receipt the study uses are kept in the cache.
export const slim = (r) => ({
  from: r.from, to: r.to, status: r.status, index: r.transactionIndex, gasUsed: r.gasUsed, price: r.effectiveGasPrice, l1Fee: r.l1Fee ?? null, operatorFee: r.operatorFeeScalar ?? null,
  logs: r.logs.map((l) => [l.address, l.topics, l.topics[0] === TRANSFER ? l.data : l.data.slice(0, 66)]),
});
export const slimBlock = (b) => ({ timestamp: b.timestamp, baseFee: b.baseFeePerGas });
