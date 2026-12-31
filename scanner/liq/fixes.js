// The Base and Robinhood Chain study measured again with the two kept-profit fixes of the Ethereum study.
// Work in a copy: LIQ_DIR=<copy of data/liq> node liq/fixes.js run base, the same for robinhood, then compare > phase2-fixes.json. compare
// takes a chain too, and join puts such parts together: node liq/fixes.js join base.json robinhood.json
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chains, clean } from '../core.js';
import { calmFigures, operatorShare } from './compare.js';
import { byShare, real } from './eth-newcomers.js';
import { flows } from './kept.js';
import { kinds } from './kinds.js';
import { median, topShare } from './math.js';
import { slim } from './measure.js';
import { addTo, callsTo, group, inCrash, newcomerRows, quantile, samples } from './newcomers.js';
import { analyse, BIGGEST, groups as groupBy, keptShare, keptUsd, revised, sum } from './report.js';
import { withDelays, withRealized } from './ranges.js';
import { DIR, Rpc } from './rpc.js';
import { run } from './study.js';

/// shared: true leaves every shared address out. 'known' leaves out only vaults, routers and the like, so what nobody can
/// attribute counts as the winner's. The first is the low end of the kept profit, the second the high end. main is the count of the
/// study itself, measured once more because the study did not save what was realized.
const FIXES = { main: { tokens: false, shared: false }, tokens: { tokens: true, shared: false }, shared: { tokens: false, shared: true }, both: { tokens: true, shared: true }, known: { tokens: false, shared: 'known' }, knownTokens: { tokens: true, shared: 'known' } };
if (resolve(DIR) === fileURLToPath(new URL('../data/liq', import.meta.url))) throw new Error('use a copy of data/liq');
const file = (chain, v) => join(DIR, v === 'none' ? `results-${chain}.json` : `kept-${chain}-${v}.json`);
const read = (chain, v) => JSON.parse(readFileSync(file(chain, v)));
const load = (chain, v) => (v === 'none' ? withRealized(read(chain, v), read(chain, 'main')) : withDelays(read(chain, v), read(chain, 'none')));
const low = (a) => a.toLowerCase();
const key = (x) => `${x.tx}|${x.logIndex}`;

/// What a shared address means has to be the same for the kept profit and for the question who is one operator. Where its money is left
/// out it joins nobody, where it counts as the winner's it joins everybody who is credited with it.
const JOINED = { none: 'paid', tokens: 'paid', shared: 'none', both: 'none', known: 'all', knownTokens: 'all' };

async function figures(chain, v, before, rpc, wallets = JOINED[v]) {
  const res = await addTo(rpc, v === 'none' ? before : load(chain, v));
  const was = new Map(before.events.map((x) => [key(x), keptUsd(x)]));
  const events = res.events.filter((x) => !x.self);
  const calm = events.filter((x) => !inCrash(x.ts));
  let rows = null;
  let calls = []; // failed transactions are only known on Base, elsewhere the newcomer figures are an upper limit
  const { groups } = await group(rpc, res, res.lastBlock, { wallets });
  if (chain === 'base') {
    const fresh = [...new Set(res.events.map((x) => low(x.liquidator)))].filter((a) => res.firstSeen[a] >= res.start).sort();
    calls = await callsTo(fresh, fresh, samples(res.firstBlock, res.lastBlock));
    rows = newcomerRows(res, groups, calls, keptUsd);
  }
  const months = rows?.map((r) => r.monthCalm);
  const start = (f, k) => quantile(newcomerRows(res, groups, calls, f).map((r) => r[k]), 0.75);
  const p75s = (k) => ({ kept: start(keptUsd, k), share: start(byShare, k), cash: start(real, k) });
  const verdict = rows ? revised(res, rows) : analyse(res);
  const count = (f) => events.filter((x) => f(was.get(key(x)), keptUsd(x))).length;
  return { chain, v, wallets, operators: groups.length, addresses: groups.flat().length, quarter: { calm: p75s('monthCalm'), crash: p75s('month') }, events: events.length, changed: count((a, b) => a !== null && b !== null && Math.abs(a - b) > 0.01), nowUnknown: count((a, b) => a !== null && b === null), nowKnown: count((a, b) => a === null && b !== null), kept60: sum(events, keptUsd), keptCalm: sum(calm, keptUsd), shares: calmFigures(res, groups).shares,
    median: months ? median(months) : null, p75: months ? quantile(months, 0.75) : null, best: months ? Math.max(...months) : null, share60: operatorShare(events, groups, keptUsd),
    ofBonus: keptShare(calm), shareCalm: operatorShare(calm, groups, keptUsd), byAddress: [events, calm].map((l) => topShare([...groupBy(l, (x) => low(x.liquidator))].map(([, y]) => sum(y, keptUsd)), 3)), p75Real: rows ? start(byShare, 'monthCalm') : null,
    biggest: chain === 'base' ? { kept60: sum(events.filter((x) => low(x.liquidator) === BIGGEST), keptUsd), keptCalm: sum(calm.filter((x) => low(x.liquidator) === BIGGEST), keptUsd) } : null, newcomers: rows?.length ?? null, go: verdict.go, checks: verdict.checks.map((c) => c.ok) };
}

/// The shared addresses behind the events whose kept profit moved, biggest first.
async function addresses(chain, rpc) {
  const [a, b] = [await addTo(rpc, load(chain, 'none')), load(chain, 'shared')];
  const weth = chains[chain].tokens[chains[chain].native];
  const real = a.events.filter((x) => !x.self);
  const [none, paid] = await Promise.all(['none', 'paid'].map((wallets) => group(rpc, a, a.lastBlock, { wallets })));
  const op = new Map(none.groups.flatMap((l, i) => l.map((y) => [y, i])));
  const joins = new Map(paid.evidence.filter((e) => e.why === 'wallet').map((e) => [e.via, e.list.length]));
  const after = new Map(b.events.map((x) => [key(x), keptUsd(x)]));
  const moved = new Map();
  for (const x of real) { const [p, q] = [keptUsd(x), after.get(key(x))]; if (p !== null) moved.set(x.tx, (moved.get(x.tx) ?? 0) + p - (q ?? 0)); }
  const users = new Map();
  const receivers = new Map();
  for (const x of new Map(real.map((y) => [y.tx, y])).values()) {
    const f = flows(await rpc.request('eth_getTransactionReceipt', [x.tx], { slim }), weth);
    for (const [who, m] of f.net) {
      if (who === low(x.liquidator) || /^0x0{30}/.test(who)) continue;
      const u = users.get(who) ?? { ops: new Set(), liquidators: new Set(), txs: 0 };
      u.ops.add(op.get(low(x.liquidator))); u.liquidators.add(low(x.liquidator)); u.txs++;
      users.set(who, u);
      const v = [...m.values()].filter((y) => y !== 0n);
      if (v.length && v.every((y) => y > 0n) && !f.emitters.has(who)) receivers.set(x.tx, [...(receivers.get(x.tx) ?? []), who]);
    }
  }
  const out = new Map();
  for (const [tx, usd] of moved) {
    if (Math.abs(usd) < 0.01) continue;
    const l = (receivers.get(tx) ?? []).filter((w) => users.get(w).ops.size > 1);
    for (const w of l) out.set(w, (out.get(w) ?? 0) + usd / l.length); // several in one transaction share it equally
  }
  const what = await kinds(chain, rpc, a.lastBlock)([...out.keys()]);
  return [...out].sort((x, y) => y[1] - x[1]).map(([address, usd]) => ({ chain, address, usd, txs: users.get(address).txs, liquidators: users.get(address).liquidators.size, joins: joins.get(address) ?? 0, busy: paid.services.includes(address), ...what.get(address) }));
}

const [what, chain] = process.argv.slice(2);
try {
  if (what === 'run') {
    const res = read(chain, 'none');
    const rpc = new Rpc(chain);
    const { groups } = await group(rpc, await addTo(rpc, res), res.lastBlock, { wallets: 'none' });
    await run(chain, { others: Object.fromEntries(Object.entries(FIXES).map(([k, how]) => [k, { ...how, groups }])), onlyOthers: true });
  }
  if (what === 'compare') {
    const list = ['base', 'robinhood'].filter((c) => existsSync(file(c, 'both')) && (!chain || c === chain));
    const [runs, shared] = [[], []];
    for (const c of list) {
      const [before, rpc] = [load(c, 'none'), new Rpc(c)];
      for (const v of Object.keys(JOINED)) { runs.push(await figures(c, v, before, rpc)); console.error(c, v); }
      // The study's own count without the joins that rest only on a wallet, the money still counted.
      runs.push({ ...await figures(c, 'none', before, rpc, 'none'), v: 'unjoined' });
      shared.push(...await addresses(c, rpc));
    }
    console.log(JSON.stringify({ runs, addresses: shared.sort((x, y) => y.usd - x.usd) }));
  }
  if (what === 'join') {
    const parts = process.argv.slice(3).map((f) => JSON.parse(readFileSync(f)));
    console.log(JSON.stringify({ runs: parts.flatMap((x) => x.runs), addresses: parts.flatMap((x) => x.addresses).sort((x, y) => y.usd - x.usd) }));
  }
} catch (e) { console.error(clean(e), e.stack?.split('\n')[1]); process.exitCode = 1; }
