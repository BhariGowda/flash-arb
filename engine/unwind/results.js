// Turns what replay.js measured into events.json: one record per calm event of the three collaterals, its class, and the crash events next to it.
//   node --max-old-space-size=6000 engine/unwind/results.js
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { classifyAll } from './classify.js';
import { events } from './events.js';
import { GATE } from './gate.js';
import { ask, viem } from './rpc.js';

const L = GATE.waitBlocks.Ethereum;
const DIR = join(homedir(), '.cache', 'flash-lab-unwind');
const here = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const exits = here('exits.json').collaterals;
const round = (v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(12)) : v);
const text = (v) => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : round(x)));
const num = (v) => Number(viem.formatEther(BigInt(v ?? 0)));

/// The exit that a sale would have used up, what it held, and the most it can have paid: our collateral at the vault rate, which is above every real price.
function exitOf(e, at) {
  if (e.collateral.symbol === 'stUSDS') return { name: 'Curve USDS/stUSDS', held: num(at?.curveUsds), paid: num(e.seized) * num(at?.vaultRateUsds), unit: 'USDS' };
  if (e.collateral.symbol === 'ynETHx') return { name: 'Curve ynETHx/WETH', held: num(at?.curveWeth), paid: num(e.seized) * num(at?.vaultRateWeth), unit: 'WETH' };
  return { name: 'Uniswap V4 ROY/USDC', held: 0, paid: 0, unit: 'USDC' };
}

/// Positions that winners put seized collateral into, and whether one of them was liquidated in these events after that. The receipts are saved already.
const SUPPLY = viem.toEventSelector('SupplyCollateral(bytes32,address,address,uint256)');
async function putBack(list) {
  const out = new Map();
  for (const tx of new Set(list.map((e) => e.tx))) for (const l of (await ask('eth_getTransactionReceipt', [tx])).logs) if (l.topics[0] === SUPPLY) {
    const who = `0x${l.topics[3].slice(26)}`;
    const block = Number(l.blockNumber);
    if (!out.has(who)) out.set(who, { position: who, firstBlock: block, liquidatedLater: [] });
    out.get(who).firstBlock = Math.min(block, out.get(who).firstBlock);
  }
  for (const x of out.values()) x.liquidatedLater = list.filter((e) => e.borrower.toLowerCase() === x.position && e.block >= x.firstBlock).map((e) => e.id);
  return [...out.values()];
}

const all = await events({ withCrash: true });
const byId = new Map(all.map((e) => [e.id, e]));
const out = { what: 'Every calm event of the three collaterals, replayed on real state. Amounts are raw units, netUsd is after repayment, gas, the priority fee and the builder payment of the winner.', gateBlock: `end of block W minus ${L}`, collaterals: {} };

for (const symbol of Object.keys(exits)) {
  const file = (x) => join(DIR, `replay-${symbol}${x}.json`);
  const r = JSON.parse(readFileSync(file(''), 'utf8'));
  const crash = existsSync(file('-crash')) ? JSON.parse(readFileSync(file('-crash'), 'utf8')) : { events: [] };
  const reads = new Map(exits[symbol].readAtTheEndOfTheBlockBefore.map((x) => [x.block, x]));
  const record = (x) => {
    const e = byId.get(x.id);
    const at = (k) => x.blocks.find((b) => b.block === e.block - k) ?? null;
    const gate = at(L);
    const pays = x.blocks.filter((b) => b.A.ok && b.A.netUsd > 0).map((b) => b.block);
    const limits = reads.get(e.block - 1);
    return {
      id: e.id, time: e.time, winnerBlock: e.block, txIndex: e.txIndex, market: e.market, loan: e.loan, borrower: e.borrower, winner: e.caller, seized: e.seized, repaid: e.repaid, bonusUsd: e.bonusUsd, loanUsd: x.loanUsd,
      firstLiquidatableBlock: e.block - e.delay, firstLiquidatableIsEarlier: e.delayIsMinimum,
      payment: { builderUsd: x.cost.paymentUsd, builderWei: x.cost.paymentWei, priorityFeeUsd: x.cost.tipUsd, priorityFeeWei: x.cost.tipWei, shareOfTheTransaction: x.cost.share, evidence: x.cost.evidence, unknown: x.cost.unknown },
      limits: limits ? Object.fromEntries(Object.entries(limits).filter(([k]) => !['block', 'oraclePrice'].includes(k))) : null,
      earliestProfitable: pays.length ? { block: Math.min(...pays), blocksBefore: e.block - Math.min(...pays) } : null,
      bestSize: gate?.bestSize ?? null,
      routesAtTheGate: gate ? { A: gate.allRoutes, B: gate.allRoutesB } : null,
      replays: x.blocks.map(({ allRoutes, allRoutesB, bestSize, ...b }) => b),
      exit: exitOf(e, limits),
      gate, next: at(L + 1),
    };
  };
  const list = r.events.map(record);
  const input = (l, which) => l.map((e) => ({ id: e.id, seconds: Date.parse(e.time) / 1000, payment: e.payment, gate: e[which], exit: e.exit }));
  const classes = classifyAll(input(list, 'gate'), r.groups, r.competing);
  const alone = classifyAll(input(list, 'gate'), r.groups, r.competing, { merging: false });
  const later = classifyAll(input(list, 'next'), r.groups, []);
  const finish = (l, c, more = () => ({})) => l.map(({ gate, next, ...e }) => ({ ...e, ...c.get(e.id), ...more(e.id) }));
  const crashList = crash.events.map(record);
  out.collaterals[symbol] = {
    events: finish(list, classes, (id) => ({ withoutMerging: alone.get(id), oneBlockEarlier: later.get(id) })),
    groups: r.groups.filter((g) => g.members.length > 1), competing: r.competing, putBack: await putBack(all.filter((e) => e.calm && e.collateral.symbol === symbol)),
    crash: finish(crashList, classifyAll(input(crashList, 'gate'), crash.groups ?? [], [])),
  };
}
// One event per line, so that a change can be read.
const body = Object.entries(out.collaterals).map(([s, c]) => `  ${JSON.stringify(s)}: {\n${Object.entries(c).map(([k, l]) => `   ${JSON.stringify(k)}: [\n${l.map((x) => `    ${text(x)}`).join(',\n')}\n   ]`).join(',\n')}\n  }`).join(',\n');
writeFileSync(new URL('events.json', import.meta.url), `{\n "what": ${JSON.stringify(out.what)},\n "gateBlock": ${JSON.stringify(out.gateBlock)},\n "collaterals": {\n${body}\n }\n}\n`);
for (const [s, c] of Object.entries(out.collaterals)) { const n = {}; for (const e of c.events) n[e.class] = (n[e.class] ?? 0) + 1; console.log(s, n, 'profitable', c.events.filter((e) => e.class === 'profitable').map((e) => e.netUsd.toFixed(2)).join(), '| without merging', c.events.filter((e) => e.withoutMerging.class === 'profitable').map((e) => e.withoutMerging.netUsd.toFixed(2)).join()); }

