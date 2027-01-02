// The report on the trial: classes, compute units for one pool, the expected work for all candidates, and what the pools with a bound under $5 add up to.
//
//   node engine/newpools/trial.js robinhood 200 1      # chain, number of pools, seed. No network. Writes trial-<chain>.json
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { isCalm, MIN_BOUND, month, perMonth } from './calc.js';
import { classify } from './classify.js';
import { results, sample } from './run.js';

const CALL = 26; // compute units of one eth_call
const GROUPS = [[1, 40], [41, 100], [101, 400], [401, 1000], [1001, Infinity]]; // by the number of older pools
/// What a list of { older, calls } of a sample says about all pools, group by group, because few pools with long lists need most of the calls.
/// Groups without a pool in the sample take the calls for one older pool from the group before.
export function expected(seen, all) {
  let calls = 0, rate = 0;
  for (const [a, b] of GROUPS) {
    const s = seen.filter((x) => x.older >= a && x.older <= b), n = all.filter((x) => x >= a && x <= b);
    if (s.length) { rate = s.reduce((t, x) => t + x.calls, 0) / s.reduce((t, x) => t + x.older, 0); calls += (s.reduce((t, x) => t + x.calls, 0) / s.length) * n.length * (b === Infinity ? 0 : 1); }
    if (!s.length || b === Infinity) calls += n.reduce((t, x) => t + x * rate, 0);
  }
  return Math.round(calls);
}
/// The pools with a finite bound under $5: how many, their sum, and the sum for all candidates in the three numbers of the gate.
export function small(rows, times) {
  const l = rows.filter((r) => r.bound !== null && r.bound < MIN_BOUND), sum = (x) => x.reduce((s, r) => s + r.bound, 0) * times, calm = l.filter((r) => isCalm(r.ts));
  return { pools: l.length, sum: sum(l) / times, all: { pools: Math.round(l.length * times), sum: sum(l), perMonth: perMonth(sum(calm)), november: sum(calm.filter((r) => month(r.ts) === '2026-11')), december: sum(calm.filter((r) => month(r.ts) === '2026-12')) } };
}
async function main(chain, n, seed) {
  const { pools } = await candidates(chain), by = new Map(results(chain, 'L').map((r) => [r.id, r]));
  const picked = sample([...pools].sort((x, y) => (x.id < y.id ? -1 : 1)), n, seed).map((p) => ({ p, r: by.get(p.id) }));
  if (picked.some((x) => !x.r)) throw new Error('the trial is not finished');
  const classes = {};
  for (const { r } of picked) { const k = classify(chain, r, { baseFee: 0n }); classes[k.cls] = (classes[k.cls] ?? 0) + 1; }
  const calls = picked.reduce((s, x) => s + x.r.calls, 0), all = expected(picked.map(({ r }) => ({ older: r.olderAll, calls: r.calls })), pools.map((p) => p.older.length));
  const out = { chain, seed, candidates: pools.length, trial: n, classes, calls, cuForOnePool: (calls * CALL) / n, moreThan40Older: picked.filter((x) => x.r.olderAll > 40).length, expectedCalls: all, expectedCu: all * CALL, boundsUnder5: small(picked.map(({ p, r }) => ({ ts: p.first.t, bound: r.bound })), pools.length / n) };
  writeFileSync(new URL(`trial-${chain}.json`, import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
  console.log(JSON.stringify(out, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2], Number(process.argv[3]), Number(process.argv[4]));
