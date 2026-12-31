// The Base and Robinhood Chain study measured again with the two kept-profit fixes of the Ethereum study.
// Work in a copy: LIQ_DIR=<copy of data/liq> node liq/fixes.js run base none shared tokens both, then ... compare > phase2-fixes.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chains, clean } from '../core.js';
import { calmFigures } from './compare.js';
import { flows } from './kept.js';
import { median, operators } from './math.js';
import { slim } from './measure.js';
import { callsTo, group, inCrash, newcomerRows, quantile, samples } from './newcomers.js';
import { analyse, keptUsd, revised, sum } from './report.js';
import { DIR, hex, Rpc } from './rpc.js';
import { run } from './study.js';

const FIXES = { none: { tokens: false, shared: false }, shared: { tokens: false, shared: true }, tokens: { tokens: true, shared: false }, both: { tokens: true, shared: true } };
if (resolve(DIR) === fileURLToPath(new URL('../data/liq', import.meta.url))) throw new Error('use a copy of data/liq');
const file = (chain, v) => join(DIR, `fix-${chain}-${v}.json`);
const load = (chain, v) => JSON.parse(readFileSync(file(chain, v)));
const low = (a) => a.toLowerCase();
const key = (x) => `${x.tx}|${x.logIndex}`;

async function figures(chain, v, before) {
  const res = v === 'none' ? before : load(chain, v);
  const was = new Map(before.events.map((x) => [key(x), keptUsd(x)]));
  const events = res.events.filter((x) => !x.self);
  const calm = events.filter((x) => !inCrash(x.ts));
  let [groups, rows] = [null, null];
  if (chain === 'base') {
    groups = (await group(new Rpc('base'), res, res.lastBlock)).groups;
    const fresh = [...new Set(res.events.map((x) => low(x.liquidator)))].filter((a) => res.firstSeen[a] >= res.start).sort();
    rows = newcomerRows(res, groups, await callsTo(fresh, fresh, samples(res.firstBlock, res.lastBlock)), keptUsd);
  }
  const months = rows?.map((r) => r.monthCalm);
  const verdict = rows ? revised(res, rows) : analyse(res);
  const count = (f) => events.filter((x) => f(was.get(key(x)), keptUsd(x))).length;
  return { chain, v, events: events.length, changed: count((a, b) => a !== null && b !== null && Math.abs(a - b) > 0.01), nowUnknown: count((a, b) => a !== null && b === null), nowKnown: count((a, b) => a === null && b !== null), kept60: sum(events, keptUsd), keptCalm: sum(calm, keptUsd), shares: calmFigures(res, groups).shares,
    median: months ? median(months) : null, p75: months ? quantile(months, 0.75) : null, best: months ? Math.max(...months) : null, newcomers: rows?.length ?? null, go: verdict.go, checks: verdict.checks.map((c) => c.ok) };
}

/// The shared addresses behind the events whose kept profit moved, biggest first.
async function addresses(chain) {
  const [a, b] = [load(chain, 'none'), load(chain, 'shared')];
  const rpc = new Rpc(chain);
  const weth = chains[chain].tokens[chains[chain].native];
  const real = a.events.filter((x) => !x.self);
  const op = operators(real);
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
  return Promise.all([...out].sort((x, y) => y[1] - x[1]).map(async ([address, usd]) => ({ chain, address, usd, txs: users.get(address).txs, liquidators: users.get(address).liquidators.size, code: (await rpc.request('eth_getCode', [address, hex(a.lastBlock)])).length > 48 })));
}

const [what, chain, ...variants] = process.argv.slice(2);
try {
  if (what === 'run') for (const v of variants) writeFileSync(file(chain, v), JSON.stringify(await run(chain, { strict: FIXES[v] })));
  if (what === 'compare') {
    const list = ['base', 'robinhood'].filter((c) => existsSync(file(c, 'none')));
    const runs = [];
    for (const c of list) { const before = load(c, 'none'); for (const v of Object.keys(FIXES)) runs.push(await figures(c, v, before)); }
    console.log(JSON.stringify({ runs, addresses: (await Promise.all(list.map(addresses))).flat().sort((x, y) => y.usd - x.usd) }));
  }
} catch (e) { console.error(clean(e)); process.exitCode = 1; }
