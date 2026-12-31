// Stage 2, step 6: who started inside the window, and what they had left after every failed transaction.
import { daysBetween, callsTo, CRASH, group, inCrash, newcomerRows, plan, quantile, sent } from './newcomers.js';
import { MORPHO } from './collect.js';
import { median } from './math.js';
import { keptUsd } from './report.js';
import { blockAt } from './study.js';

const low = (a) => a.toLowerCase();
const known = (x, v) => (keptUsd(x) === null ? null : v);
export const real = (x) => known(x, x.realUsd);
export const byShare = (x) => known(x, keptUsd(x) * (1 - (x.held ?? 0))); // the phase 2 formula

/// Some operators call a contract of their own that then calls the liquidator. entry contract -> liquidator. A contract
/// that several operators go through is a public one and is left out.
export function entries(events, groups, fresh) {
  const of = new Map(groups.flatMap((g, i) => g.map((a) => [a, i])));
  const users = new Map();
  for (const x of events) {
    const [L, to] = [low(x.liquidator), x.to && low(x.to)];
    if (!to || to === L || to === low(MORPHO.ethereum)) continue;
    if (!users.has(to)) users.set(to, new Set());
    users.get(to).add(L);
  }
  return new Map([...users].filter(([, l]) => new Set([...l].map((a) => of.get(a))).size === 1).map(([to, l]) => [to, [...l].sort()[0]]).filter(([, L]) => fresh.has(L)));
}

export async function newcomers(rpc, res, say) {
  const grouping = await group(rpc, res, res.lastBlock);
  const events = res.events.filter((x) => !x.self);
  const fresh = [...new Set(events.map((x) => low(x.liquidator)))].filter((a) => res.firstSeen[a] >= res.start).sort();
  const via = entries(events, grouping.groups, new Set(fresh));
  const contracts = [...new Set([...fresh, ...via.keys()])].sort();
  const parts = plan(res.firstBlock, res.lastBlock, Infinity); // the whole window, no sample
  const calls = (await callsTo(contracts, fresh, parts, (n, all) => { if (n % 20 === 0) say('ethereum', `transaction archive ${n}/${all}`); }, { chain: 'ethereum', full: true })).map(([who, ...x]) => [via.get(who) ?? who, ...x]);
  const crash = [];
  for (const ts of CRASH) crash.push(await blockAt(rpc, ts, res.firstBlock, res.lastBlock));
  const rows = newcomerRows(res, grouping.groups, calls, real);
  const nonces = await sent(rpc, res, rows, grouping.groups, crash);
  rows.forEach((r, i) => { r.sent = nonces[i]; });
  return { grouping, calls, rows, blocks: parts.reduce((s, p) => s + p.to - p.from + 1, 0) };
}

export function stats(rows, f) {
  const v = rows.map(f);
  return { n: v.length, median: median(v), p75: quantile(v, 0.75), best: v.length ? Math.max(...v) : null, lost: v.filter((x) => x < 0).length, won: v.filter((x) => x >= 300).length };
}

/// Failed transactions seen in the archive against the number of transactions the senders really sent, calm days only.
export function nonceCheck(rows, calls) {
  const of = new Map(rows.flatMap((r, i) => r.addresses.map((a) => [a, i])));
  const seen = rows.map(() => 0);
  for (const [who, ts] of calls) if (of.has(who) && !inCrash(ts)) seen[of.get(who)]++;
  return { sent: rows.reduce((s, r) => s + r.sent.calm, 0), seen: seen.reduce((s, x) => s + x, 0), more: rows.filter((r, i) => seen[i] > r.sent.calm).length, landed: rows.reduce((s, r) => s + new Set(r.calm.map((x) => x.tx)).size, 0) };
}
export { daysBetween };
