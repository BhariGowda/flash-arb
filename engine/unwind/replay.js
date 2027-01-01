// Stage 3: replays the events of one collateral on the real state of earlier blocks.
//   forge build test/unwind/Unwind.sol
//   node --max-old-space-size=6000 engine/unwind/replay.js <collateral> [first N events | crash]
// Writes what it measured to ~/.cache/flash-lab-unwind/replay-<collateral>.json. results.js turns that into events.json.
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { A, events } from './events.js';
import { blocksToReplay, competing, merge } from './merge.js';
import { ethUsd, payments, study } from './payments.js';
import { ask, cu, each, hex, spent, view, viem } from './rpc.js';
import { MORPHO, multi, run } from './simulate.js';
import { bookStUsds, PARTS, plansRoy, plansStUsds, plansYnEthx, withFlash } from './venues.js';
import { GATE } from './gate.js';

const L = GATE.waitBlocks.Ethereum;
const SMALL = [32n, 64n, 128n, 256n, 1024n, 4096n];
const JOBS = 120; // in one call, so that it stays under the gas limit of the node
const position = viem.parseAbi(['function position(bytes32,address) view returns (uint256,uint128,uint128)']);
const market_ = 'idToMarketParams(bytes32) view returns (address,address,address,address,uint256)';
const markets = new Map();
const marketOf = (id) => { if (!markets.has(id)) markets.set(id, view(MORPHO, market_, [id], 26_317_000).then(([loanToken, collateralToken, oracle, irm, lltv]) => ({ loanToken, collateralToken, oracle, irm, lltv }))); return markets.get(id); };
const units = (e) => (e.loan === 'USDC' ? 6 : 18);

/// Dollars per whole loan token, from the saved study. Amounts below a dollar are too small for that, so those take the price of the nearest larger event.
const saved = new Map(study.events.map((x) => [`${x.tx}:${x.logIndex}`, x]));
const priced = (await events({ withCrash: true })).map((e) => ({ e, x: saved.get(`${e.tx}:${e.logIndex}`) })).filter(({ x }) => x.repaidUsd > 1).map(({ e, x }) => ({ market: e.market, at: Date.parse(e.time), usd: x.repaidUsd / Number(viem.formatUnits(e.repaid, units(e))) }));
export function loanPrice(e) {
  if (e.loan !== 'msETH') return 1;
  const at = Date.parse(e.time);
  return priced.filter((y) => y.market === e.market).reduce((m, n) => (Math.abs(n.at - at) < Math.abs(m.at - at) ? n : m)).usd;
}

/// The base fee of the block after this one.
export function nextBaseFee(h) {
  const [base, used, target] = [BigInt(h.baseFeePerGas), BigInt(h.gasUsed), BigInt(h.gasLimit) / 2n];
  if (used === target) return base;
  if (used > target) { const up = (base * (used - target)) / target / 8n; return base + (up > 0n ? up : 1n); }
  return base - (base * (target - used)) / target / 8n;
}
const headers = new Map();
const header = (b) => { if (!headers.has(b)) headers.set(b, ask('eth_getBlockByNumber', [hex(b), false]).then((h) => ({ hash: h.hash, time: Number(h.timestamp), fee: nextBaseFee(h) }))); return headers.get(b); };

async function runAll(jobs, block) {
  const parts = [];
  for (let i = 0; i < jobs.length; i += JOBS) parts.push(run(jobs.slice(i, i + JOBS), block));
  return (await Promise.all(parts)).flat();
}

/// The jobs of one event at one block: every plan on path A, and path B for the first plan or for all of them.
async function jobsOf(e, block, { everyB = false, ladder = false } = {}) {
  const market = await marketOf(e.market);
  const book = e.collateral.symbol === 'stUSDS' ? await bookStUsds(e.seized, block) : null;
  const plansFor = (parts) => (book ? plansStUsds(book, e.seized, market.loanToken, parts) : e.collateral.symbol === 'ynETHx' ? plansYnEthx() : plansRoy());
  const job = (steps, flash, seized = e.seized) => ({ flash, keep: false, minLeft: 0n, market, borrower: e.borrower, seized, steps });
  const flash = (e.repaid * 12n) / 10n + 1_000n;
  const out = [];
  plansFor(PARTS).forEach((p, i) => { out.push({ e, path: 'A', name: p.name, job: job(p.steps, false) }); if (everyB || i === 0) out.push({ e, path: 'B', name: p.name, job: job(withFlash(p.steps, flash), true) }); });
  if (ladder) {
    for (let k = PARTS - 1; k > 0; k--) { const size = (e.seized * BigInt(k)) / BigInt(PARTS); if (size) for (const p of plansFor(k).slice(0, book ? 3 : 1)) out.push({ e, path: 'size', part: k / PARTS, name: p.name, job: job(p.steps, false, size) }); }
    for (const d of SMALL) if (e.seized / d) out.push({ e, path: 'size', part: 1 / Number(d), name: plansFor(PARTS)[0].name, job: job(plansFor(PARTS)[0].steps, false, e.seized / d) });
  }
  return out;
}

const s = (x) => (x === undefined || x === null ? null : String(x));
/// What is left of a job in dollars. cost holds the payment and the tip of the winner.
function shape(x, r, h, cost) {
  const gas = Number(r.gasUsed) + r.callGas;
  const price = loanPrice(x.e);
  const inUsd = (v) => Number(viem.formatUnits(v, units(x.e))) * price;
  const gasUsd = ((gas * Number(h.fee)) / 1e18) * ethUsd(x.e.time);
  const base = { route: x.name, ...(x.part && { part: x.part }), ok: r.ok, gas, gasUsd };
  if (!r.ok) return { ...base, seizedTried: s(x.job.seized), why: r.why, got: s(r.got), need: s(r.need) };
  const leftUsd = inUsd(r.left);
  return { ...base, seized: s(r.seized), liquidationRepaid: s(r.repaid), ...(x.path === 'B' && { flashLoanRepaid: s(r.flashRepaid) }), got: s(r.got), left: s(r.left), unsold: s(r.unsold), leftUsd, netUsd: leftUsd - gasUsd - cost.paymentUsd - cost.tipUsd };
}
const ratio = (x) => (x.got && x.need && BigInt(x.need) ? Number((BigInt(x.got) * 1_000_000n) / BigInt(x.need)) : -1);
/// The best of several plans: the highest profit, or else the one that came closest to the repayment.
export const best = (l) => l.reduce((a, b) => { if (!a) return b; if (a.ok !== b.ok) return a.ok ? a : b; return (a.ok ? b.netUsd > a.netUsd : ratio(b) > ratio(a)) ? b : a; }, null);

async function at(list, block, costs, how) {
  const h = await header(block);
  const jobs = (await Promise.all(list.map((e) => jobsOf(e, block, how)))).flat();
  const r = await runAll(jobs.map((x) => x.job), block);
  return new Map(list.map((e) => {
    const mine = jobs.map((x, i) => [x, r[i]]).filter(([x]) => x.e === e).map(([x, y]) => ({ path: x.path, ...shape(x, y, h, costs.get(e.id)) }));
    const of = (p) => mine.filter((x) => x.path === p).map(({ path, ...x }) => x);
    return [e.id, { block, hash: h.hash, time: h.time, baseFeeNext: String(h.fee), A: best(of('A')), B: best(of('B')), ...(how?.everyB && { allRoutes: of('A'), allRoutesB: of('B') }), ...(how?.ladder && { bestSize: best([...of('A'), ...of('size')]) }) }];
  }));
}

async function main() {
  const [symbol, arg] = process.argv.slice(2);
  const crash = arg === 'crash';
  let list = (await events({ withCrash: crash })).filter((e) => e.collateral.symbol === symbol && (!crash || (!e.calm && e.delay >= 1)));
  if (arg && !crash) list = list.slice(0, Number(arg));
  const paid = await payments(list);
  const started = Date.now();
  const what = `${crash ? 'crash events' : arg ? `estimate from ${arg} event` : 'replay'}, ${symbol}`;
  const result = await spent('Stage 3', what, async () => {
    const costs = new Map();
    for (const tx of new Set(list.map((e) => e.tx))) {
      const r = await ask('eth_getTransactionReceipt', [tx]);
      const mine = list.filter((e) => e.tx === tx);
      const h = await header(mine[0].block - 1);
      const tipWei = (BigInt(r.effectiveGasPrice) - h.fee) * BigInt(r.gasUsed);
      const p = paid.get(tx);
      const all = study.events.filter((x) => x.tx === tx);
      const whole = all.reduce((t, x) => t + x.repaidUsd, 0);
      for (const e of mine) {
        // One payment for several liquidations in a transaction is shared by what each of them repaid.
        const share = all.length === 1 ? 1 : all.find((x) => x.logIndex === e.logIndex).repaidUsd / whole;
        costs.set(e.id, { share, paymentWei: s(p.wei), paymentUsd: (p.usd ?? 0) * share, tipWei: s(tipWei), tipUsd: (Number(tipWei) / 1e18) * ethUsd(e.time) * share, evidence: p.evidence ?? null, unknown: p.unknown ?? null });
      }
    }
    const clusters = [...Map.groupBy(list, (e) => e.block).values()];
    const done = await each(clusters, async (group) => {
      const W = group[0].block;
      const found = new Map(group.map((e) => [e.id, []]));
      const visit = async (l, block, how) => { for (const [id, v] of await at(l, block, costs, how)) found.get(id).push(v); };
      const wanted = new Map();
      for (const e of group) for (const b of crash ? [W - L, W - L - 1] : blocksToReplay(W, e.delay)) (wanted.get(b) ?? wanted.set(b, []).get(b)).push(e);
      await Promise.all([...wanted].map(([b, l]) => visit(l, b, b === W - L ? { everyB: true, ladder: true } : undefined)));
      // Close in on the first profitable block, between the oldest profitable replay and the unprofitable one before it.
      const pays = (v) => v.A.ok && v.A.netUsd > 0;
      if (!crash) for (const e of group) for (;;) {
        const l = found.get(e.id).sort((a, b) => a.block - b.block);
        const i = l.findIndex(pays);
        if (i <= 0 || l[i].block - l[i - 1].block <= 1) break;
        await visit([e], (l[i].block + l[i - 1].block) >> 1);
      }
      return group.map((e) => ({ id: e.id, cost: costs.get(e.id), loanUsd: loanPrice(e), blocks: found.get(e.id).sort((a, b) => b.block - a.block) }));
    }, 3);
    const out = { symbol, events: done.flat() };
    if (!crash) {
      const before = [...new Set(list.map((e) => e.block - 1))];
      const held = new Map();
      await each(before, async (b) => { const l = list.filter((e) => e.block - 1 === b); const v = await multi(l.map((e) => [MORPHO, position, [e.market, e.borrower]]), b); l.forEach((e, i) => held.set(e.id, v[i][2])); });
      const groups = merge(list, (e) => held.get(e.id));
      out.groups = groups.map((g) => ({ ...g, evidence: Object.fromEntries(Object.entries(g.evidence).map(([k, v]) => [k, typeof v === 'bigint' ? String(v) : v])) }));
      // Different positions in the same replayed window share the exit, so they run one after another on the state before the first of them.
      const canonical = new Set(groups.map((g) => g.canonical));
      out.competing = await each(competing(list.filter((e) => canonical.has(e.id)), 10), async (l) => {
        const block = l[0].block - L;
        const h = await header(block);
        const jobs = await Promise.all(l.map(async (e) => {
          const own = out.events.find((x) => x.id === e.id).blocks.find((b) => b.block === e.block - L);
          const all = await jobsOf(e, block);
          const x = all.find((y) => y.path === 'A' && y.name === own.A.route) ?? all[0];
          // Only a trade that pays all its costs would have been sent, so only that one changes the state for the next.
          const costUsd = costs.get(e.id).paymentUsd + costs.get(e.id).tipUsd + own.A.gasUsd;
          return { ...x, job: { ...x.job, keep: true, minLeft: BigInt(Math.ceil((costUsd / loanPrice(e)) * 10 ** 6)) * 10n ** BigInt(units(e) - 6) } };
        }));
        const r = await run(jobs.map((x) => x.job), block);
        return { block, hash: h.hash, order: l.map((e, i) => ({ id: e.id, sent: r[i].kept, ...shape(jobs[i], r[i], h, costs.get(e.id)) })) };
      });
    }
    return out;
  });
  const name = `replay-${symbol}${crash ? '-crash' : arg ? '-estimate' : ''}.json`;
  writeFileSync(join(homedir(), '.cache', 'flash-lab-unwind', name), JSON.stringify(result));
  const gate = result.events.map((x) => x.blocks.find((b) => b.block === list.find((e) => e.id === x.id).block - L));
  console.log(what, result.events.length, 'events,', result.events.reduce((t, x) => t + x.blocks.length, 0), 'replays, path A pays back at the gate block', gate.filter((b) => b.A.ok).length, 'with a net profit', gate.filter((b) => b.A.ok && b.A.netUsd > 0).length, `${((Date.now() - started) / 1000).toFixed(0)}s, counter ${await cu()}`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
