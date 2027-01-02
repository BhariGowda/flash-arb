// Until 2027-01-02 the simulations were sent from the zero address. This looks at pools of Robinhood Chain again at F + L with the ordinary sender of
// simulate.js, compares the answers, and saves the new lines behind the old ones, where the later one counts.
//
//   node --max-old-space-size=9000 engine/newpools/sender.js check              # every PROFITABLE and NOT SELLABLE pool, and random ones of three other groups
//   node --max-old-space-size=9000 engine/newpools/sender.js all <group> <CU>   # a whole group, up to this many compute units in all
//   node --max-old-space-size=9000 engine/newpools/sender.js control            # the real round trips of control.json again
//   node --max-old-space-size=9000 engine/newpools/sender.js hooks              # which older pools reacted to the sender, and by how much
//
// The groups are the classes of results-robinhood.json.gz, kept in sender-groups.json so that a later result does not change them. Writes sender-robinhood.json.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { bestPrefix, classify, gasOf } from './classify.js';
import { saved } from './results.js';
import { cu, DIR, spent, viem } from './rpc.js';
import { sample } from './run.js';
import { screen } from './screen.js';
import { attempts, codeHashes, SENDER } from './simulate.js';

const chain = 'robinhood', c = CHAINS[chain], SEED = 20270102, CENT = 0.01;
const LINES = join(DIR, 'scout', `${chain}-L.jsonl`), OUT = new URL(`sender-${chain}.json`, import.meta.url), GROUPS = join(DIR, 'sender-groups.json');
const SAMPLE = { 'NOT PROFITABLE': 300, 'NO OLDER ROUTE': 100, 'HOOK REFUSES': 200 };
/// What a line says when its pool is looked at alone: its class and what its best round trip leaves after gas, also when that is less than nothing.
export function says(r) {
  const k = classify(chain, r), g = r.trades?.length ? gasOf(chain, r.gas) : null, best = g && Number.isFinite(r.ethUsd) ? bestPrefix(r, g) : null;
  return { cls: k.cls, net: k.net, left: best?.net ?? null, gross: best?.gross ?? 0, passed: (r.passBuy ?? 0) + (r.passSell ?? 0) };
}
/// How two answers differ. counted: the class, or the profit that counts. below: only the part of a trade that stays under its gas moved.
export function differ(a, b, least = CENT) {
  const cls = a.cls !== b.cls, net = Math.abs(a.net - b.net) > least, below = Math.abs(a.gross - b.gross) > least;
  return { cls, net, counted: cls || net, below: below && !cls && !net, passed: a.passed !== b.passed };
}
/// The line with the zero address and the one with the ordinary sender, for each pool.
function lines() {
  const old = new Map(), now = new Map();
  for (const l of readFileSync(LINES, 'utf8').split('\n')) if (l) { const r = JSON.parse(l); (r.from === SENDER ? now : old).set(r.id, r); }
  return { old, now };
}
function groups() {
  if (!existsSync(GROUPS)) {
    const hooks = JSON.parse(readFileSync(new URL(`hooks-${chain}.json`, import.meta.url), 'utf8')).pools, g = {};
    for (const p of saved(chain).pools) (g[hooks[p.id] && p.cls !== 'PROFITABLE' ? 'HOOK REFUSES' : p.cls] ??= []).push(p.id);
    for (const l of Object.values(g)) l.sort();
    writeFileSync(GROUPS, JSON.stringify(g));
  }
  return JSON.parse(readFileSync(GROUPS, 'utf8'));
}
async function look(ids, budget = Infinity) {
  const { pools, links } = candidates(chain), P = new Map(pools.map((p) => [p.id, p])), { old, now } = lines(), code = codeHashes(c).Scout;
  const todo = ids.filter((id) => !now.has(id)), start = Date.now();
  let next = 0, calls = 0, stop = false, keep = [];
  const save = () => { if (keep.length) appendFileSync(LINES, keep.join('')); keep = []; };
  const work = async () => {
    while (next < todo.length && !stop) {
      const p = P.get(todo[next++]), block = old.get(p.id).block;
      if (next % 20 === 0 && await cu() > budget) { stop = true; break; }
      const r = await screen(chain, c, chain, p, p.older, links, block);
      calls += r.calls;
      keep.push(`${JSON.stringify({ id: p.id, block, code, from: SENDER, olderAll: p.older.length, linksTried: true, ...r })}\n`);
      if (keep.length >= 100) { save(); console.log(`${next} of ${todo.length}, ${Math.round((Date.now() - start) / 1000)} s, ${calls * 26} CU`); }
    }
  };
  try { await Promise.all(Array.from({ length: 5 }, work)); } finally { save(); }
  if (stop) console.log('stopped at the budget');
  return calls * 26;
}
function compare(ids) {
  const { old, now } = lines(), n = { pools: 0, cls: 0, net: 0, below: 0, passed: 0, netBefore: 0, netAfter: 0, moves: {} }, changed = [];
  for (const id of ids) {
    if (!now.has(id)) continue;
    const a = says(old.get(id)), b = says(now.get(id)), d = differ(a, b);
    n.pools++; n.cls += d.cls; n.net += d.net; n.below += d.below; n.passed += d.passed; n.netBefore += a.net; n.netAfter += b.net;
    if (d.cls) { const k = `${a.cls} -> ${b.cls}`; n.moves[k] = (n.moves[k] ?? 0) + 1; }
    if (d.counted || d.below || d.passed) changed.push({ id, before: a, after: b, trades: [old, now].map((m) => (m.get(id).trades ?? []).map((t) => t.old)) });
  }
  return { ...n, changed };
}
async function main(what, group, budget) {
  const g = groups(), all = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { sender: SENDER, seed: SEED, groups: {} };
  const todo = what === 'check' ? Object.entries({ PROFITABLE: g.PROFITABLE, 'NOT SELLABLE': g['NOT SELLABLE'], ...Object.fromEntries(Object.entries(SAMPLE).map(([k, n]) => [k, sample(g[k], n, SEED)])) }) : [[group, g[group]]];
  for (const [k, ids] of todo) {
    const used = await look(ids, budget), r = compare(ids);
    all.groups[what === 'all' ? `${k}, all` : k] = { of: g[k].length, cu: used, ...r };
    writeFileSync(OUT, `${JSON.stringify(all, null, 1)}\n`);
    console.log(k, JSON.stringify({ of: g[k].length, cu: used, ...r, changed: r.changed.length }));
  }
}
/// Which older pools reacted. Each round trip that was counted before and changed is sent once from the zero address, once from ours and once from another ordinary
/// address, with the same size at the same block. Only the sender is different.
async function hooks() {
  const all = JSON.parse(readFileSync(OUT, 'utf8')), ids = [...new Set(Object.values(all.groups).flatMap((g) => g.changed).filter((x) => x.before.gross > 0).map((x) => x.id))], { old } = lines();
  const P = new Map(candidates(chain).pools.filter((p) => ids.includes(p.id)).map((p) => [p.id, p])), other = viem.getAddress(`0x${viem.keccak256(viem.toHex('new pool study, a second address without a key')).slice(26)}`);
  const todo = ids.flatMap((id) => old.get(id).trades.map((t) => ({ id, t, r: old.get(id) }))), by = {};
  const work = async () => {
    for (let x = todo.pop(); x; x = todo.pop()) {
      const { id, t, r } = x, o = P.get(id).older.find((p) => p.pool === t.old), hook = o?.kind === 0 && BigInt(o.hooks) ? o.hooks : 'no hook';
      const [zero, ours, second] = await Promise.all([viem.zeroAddress, SENDER, other].map(async (from) => (await attempts(c, chain, r.block, [{ legs: t.legs, amountIn: BigInt(t.amountIn) }], 500_000_000, from))[0]));
      const h = (by[hook] ??= { trades: 0, pools: [], changed: 0, refused: 0, othersDiffer: 0, lost: [] }), usd = (y) => Number(y.profit) * r.quoteUsd;
      h.trades++; h.pools.push(id);
      if (ours.error !== second.error || ours.profit !== second.profit) h.othersDiffer++;
      if (zero.error) continue;
      if (ours.error) { h.changed++; h.refused++; } else if (ours.profit !== zero.profit) { h.changed++; h.lost.push((usd(zero) - usd(ours)) / t.inUsd); }
    }
  };
  await Promise.all(Array.from({ length: 2 }, work));
  all.hooks = Object.fromEntries(Object.entries(by).sort((a, b) => b[1].changed - a[1].changed).map(([k, h]) => { const l = h.lost.sort((a, b) => a - b); return [k, { ...h, pools: new Set(h.pools).size, lost: l.length ? { least: l[0], middle: l[l.length >> 1], most: l.at(-1) } : null }]; }));
  writeFileSync(OUT, `${JSON.stringify(all, null, 1)}\n`); console.log(JSON.stringify(all.hooks, null, 1));
}
async function control() {
  const FILE = new URL('control.json', import.meta.url), all = JSON.parse(readFileSync(FILE, 'utf8')), { pools, links } = candidates(chain);
  all.positive.ordinarySender = [];
  for (const h of all.positive.chosen) {
    const p = pools.find((x) => x.id === h.pool), r = await screen(chain, c, chain, p, p.older, links, h.block - 1), k = classify(chain, r);
    const row = { tx: h.tx, block: h.block, real: h.profit, zeroAddress: h.ours, ours: k.net, class: k.cls, trades: (r.trades ?? []).map((t) => [t.way, t.old, +t.inUsd.toFixed(2), +t.usd.toFixed(2)]) };
    all.positive.ordinarySender.push(row); console.log(JSON.stringify(row));
  }
  writeFileSync(FILE, `${JSON.stringify(all, null, 1)}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [what, group, budget] = process.argv.slice(2);
  await spent('check', `the ordinary sender on ${c.name}, ${what}${group ? ` ${group}` : ''}`, () => (what === 'control' ? control() : what === 'hooks' ? hooks() : main(what, group, Number(budget) || undefined)));
}
