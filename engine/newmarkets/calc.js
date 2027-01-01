// The sums of the study. Nothing here reads a file or the network.
import { DAYS, GATE, perMonth, verdict as gateVerdict } from '../unwind/gate.js';
import { merge } from '../unwind/merge.js';

export const DAY = 86_400;
export const NEW_DAYS = 30; // decides. 7 days is only shown
export const SMALL = 30; // a group with fewer events is called too small to compare
export const AGES = ['0 to 7 days', '8 to 30 days', '31 to 90 days', 'older'];

/// Age of a market or vault at a liquidation, in days. Both times are block timestamps in seconds.
export function ageDays(ts, createdTs) {
  if (!Number.isFinite(ts) || !Number.isFinite(createdTs) || ts < createdTs) throw new Error(`no age from ${ts} and ${createdTs}`);
  return (ts - createdTs) / DAY;
}
/// The row of the age table. Exactly 7, 30 and 90 days still belong to the younger row.
export const ageGroup = (days) => AGES[days <= 7 ? 0 : days <= 30 ? 1 : days <= 90 ? 2 : 3];
export const isNew = (days, limit = NEW_DAYS) => days <= limit;

const sum = (v) => v.reduce((s, x) => s + x, 0);
export const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

/// One row of the age table. events: [{ repaidUsd, bonusUsd, delay, wait }], wait is L of the chain. An unknown delay is in no share and is counted.
export function ageRow(events) {
  const known = events.filter((e) => e.delay !== null);
  return {
    events: events.length, unknownDelay: events.length - known.length, noValue: events.filter((e) => e.repaidUsd === null).length,
    repaidUsd: sum(events.map((e) => e.repaidUsd ?? 0)), bonusUsd: sum(events.map((e) => e.bonusUsd ?? 0)),
    sameBlock: known.filter((e) => e.delay === 0).length, open: known.filter((e) => e.delay >= e.wait).length, known: known.length, medianDelay: median(known.map((e) => e.delay)), tooSmall: known.length < SMALL,
  };
}
export const ageTable = (events) => Object.fromEntries(AGES.map((g) => [g, ageRow(events.filter((e) => ageGroup(e.age) === g))]));

/// Who won. operatorOf(address) gives the operator, or null when it is not known. An unknown one stays apart and is counted.
/// old: the events of older markets, to see who wins there as well.
export function winners(events, old, operatorOf) {
  const by = new Map();
  let unknown = 0;
  for (const e of events) {
    const o = operatorOf(e.liquidator);
    if (o === null) { unknown++; continue; }
    const w = by.get(o) ?? by.set(o, { operator: o, events: 0, seizedUsd: 0 }).get(o);
    w.events++; w.seizedUsd += (e.repaidUsd ?? 0) + (e.bonusUsd ?? 0);
  }
  const also = new Set(old.map((e) => operatorOf(e.liquidator)).filter((o) => o !== null));
  const all = [...by.values()];
  const top = (k) => { const s = sum(all.map((w) => w[k])); return s > 0 ? sum(all.map((w) => w[k]).sort((a, b) => b - a).slice(0, 3)) / s : null; };
  return { operators: all.length, unknown, topByEvents: top('events'), topByValue: top('seizedUsd'), alsoInOld: all.filter((w) => also.has(w.operator)).length, list: all.sort((a, b) => b.events - a.events || (a.operator < b.operator ? -1 : 1)) };
}

/// Why an event does not reach the simulation, tested in this order, or null. Everything here is known before any simulation.
export function early(e) {
  if (!e.calm) return 'crash period';
  if (!isNew(e.age)) return 'older than 30 days';
  if (e.delay === null) return 'delay unknown';
  if (e.delay < e.wait) return 'delay under L';
  return null;
}

/// The ceiling, a filter and never profit: bonus of the calm events of new markets with a delay of at least L, merged like in the gate, without the
/// largest one. heldBefore(event) is the collateral of the position at the end of the block before the event.
/// Only shown: limitDays 7, extra blocks on top of L, crash true for all 60 days, withoutBest true to leave out the market with the most bonus.
export function ceiling(events, { heldBefore = () => 0n, limitDays = NEW_DAYS, extra = 0, crash = false, withoutBest = false } = {}) {
  const open = events.filter((e) => (crash || e.calm) && isNew(e.age, limitDays) && e.delay !== null && e.delay >= e.wait + extra);
  const groups = merge(open, heldBefore);
  const canonical = new Set(groups.map((g) => g.canonical));
  let own = open.filter((e) => canonical.has(e.id));
  let best = null;
  if (withoutBest) {
    const by = new Map();
    for (const e of own) by.set(e.market, (by.get(e.market) ?? 0) + (e.bonusUsd ?? 0));
    best = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
    own = own.filter((e) => e.market !== best);
  }
  own.sort((a, b) => (b.bonusUsd ?? 0) - (a.bonusUsd ?? 0) || (a.id < b.id ? -1 : 1));
  const rest = own.slice(1);
  const of = (l) => sum(l.map((e) => e.bonusUsd ?? 0));
  const month = (m) => of(rest.filter((e) => e.time.slice(0, 7) === m));
  const monthUsd = perMonth(of(rest), crash ? DAYS.all : DAYS.calm);
  const unknownBonus = own.filter((e) => e.bonusUsd === null).length;
  return { events: open.length, ids: open.map((e) => e.id), mergedInto: Object.fromEntries(groups.flatMap((g) => g.members.filter((id) => id !== g.canonical).map((id) => [id, g.canonical]))), unknownBonus, leftOutMarket: best, bonusUsd: of(own), removed: own[0]?.id ?? null, removedUsd: own[0]?.bonusUsd ?? 0, monthUsd, novemberUsd: month('2026-11'), decemberUsd: month('2026-12'), left: monthUsd > GATE.usdAMonth || unknownBonus > 0 };
}

export const CLASSES = ['not a vault of Euler', 'left out by the price rule', 'self-liquidation', 'crash period', 'older than 30 days', 'delay unknown', 'delay under L', 'merged', 'under the ceiling', 'NOT CHECKED', 'UNKNOWN', 'not profitable', 'profitable'];
/// The class of one event. c is the ceiling of its group, simulated(id) what Stage 3 found, if it ran.
export function classify(e, c, simulated = () => null) {
  if (e.excluded) return 'left out by the price rule';
  if (e.self) return 'self-liquidation';
  const first = early(e);
  if (first) return first;
  if (e.id in c.mergedInto) return 'merged';
  if (!c.left) return 'under the ceiling';
  return simulated(e.id)?.class ?? 'NOT CHECKED';
}
/// The verdict of a group: its ceiling, and then the gate of the unwind study with the classes of its calm events in new markets.
export function verdict(c, events, simulated = () => null) {
  const asked = events.filter((e) => !early(e) && !e.excluded && !e.self).map((e) => ({ id: e.id, time: e.time, class: classify(e, c, simulated), netUsd: simulated(e.id)?.netUsd ?? 0 }));
  // The gate knows this class under the name it has in the unwind study. Both add nothing.
  const v = gateVerdict(asked.map((e) => ({ ...e, class: e.class === 'under the ceiling' ? 'collateral dropped in Stage 1' : e.class })));
  return { ...v, verdict: c.left ? v.verdict : 'NO-GO', why: [...(c.left ? [] : [`the ceiling is at or under $${GATE.usdAMonth} a month`]), ...v.why], simulated: c.left };
}

/// Every event in exactly one class. classOf gives the class of each event. Throws when the sum does not match.
export function reconcile(events, classes, classOf) {
  const count = Object.fromEntries(classes.map((c) => [c, {}]));
  for (const e of events) {
    const c = classOf(e);
    if (!(c in count)) throw new Error(`${e.id} has no class`);
    count[c][e.chain] = (count[c][e.chain] ?? 0) + 1;
  }
  const total = sum(Object.values(count).flatMap((x) => Object.values(x)));
  if (total !== events.length) throw new Error(`${total} events in classes, ${events.length} in the input`);
  return { count, total };
}

/// Monday of the week of a time in seconds, UTC.
export const weekOf = (ts) => { const d = new Date(ts * 1000); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

/// The same random numbers in every run.
export function random(seed) { let s = seed; return () => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return s / 2_147_483_648; }; }
