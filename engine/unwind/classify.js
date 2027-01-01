// From what was measured to the class of an event. Nothing here reads a file or the network.
import { overdrawn } from './merge.js';

const paysOff = (x) => !!x?.ok && x.netUsd > 0;
const whyNot = (x) => (!x.ok ? `path A fails: ${x.why}` : `path A repays the liquidation, but ${x.netUsd.toFixed(2)} dollars are left after gas and what the winner paid`);

/// One event that is not merged. x: { payment: { unknown }, gate: { A, B } at the end of block W minus L, or null when it was not replayed,
/// after: the same trade on the state after the competing trades before it, if there were any, overdrawn: the exit had been used up by our own sales }.
/// Path B is never looked at, whatever it did.
export function classify({ payment, gate, after = null, overdrawn: used = false }) {
  if (!gate?.A) return { class: 'NOT CHECKED', netUsd: 0, reason: 'it was not replayed at the block that decides' };
  if (payment?.unknown !== null && payment?.unknown !== undefined) return { class: 'UNKNOWN', netUsd: 0, reason: `payment to the builder: ${payment.unknown}` };
  if (!paysOff(gate.A)) return { class: 'not profitable', netUsd: 0, reason: whyNot(gate.A) };
  if (after && !after.ok && /healthy/.test(after.why ?? '')) return { class: 'UNKNOWN', netUsd: 0, reason: 'it could not be replayed after the competing trade before it, because the position could not be liquidated yet at that block' };
  if (after && !paysOff(after)) return { class: 'not profitable', netUsd: 0, reason: `after the competing trades before it, ${whyNot(after)}` };
  if (used) return { class: 'UNKNOWN', netUsd: 0, reason: 'our own sales of the 24 hours before had already used up what this exit held' };
  return { class: 'profitable', netUsd: after ? Math.min(gate.A.netUsd, after.netUsd) : gate.A.netUsd, reason: null };
}

/// Classes of all events of one collateral. events: [{ id, seconds, payment, gate, exit: { name, paid, held } }], groups and competing as merge.js and
/// replay.js give them. merging false leaves the merging out, for comparison only.
export function classifyAll(events, groups, competing, { merging = true } = {}) {
  const canonicalOf = new Map(groups.flatMap((g) => g.members.map((id) => [id, g.canonical])));
  const after = new Map(competing.flatMap((c) => c.order.slice(1).map((r) => [r.id, r])));
  const first = new Map(events.map((e) => {
    const c = canonicalOf.get(e.id) ?? e.id;
    if (merging && c !== e.id) return [e.id, { class: 'merged', canonical: c, netUsd: 0, reason: 'the same collateral of the same position could have been taken with the canonical event' }];
    return [e.id, classify({ payment: e.payment, gate: e.gate, after: merging ? after.get(e.id) : null })];
  }));
  // Only sales that would have been sent use up an exit.
  const used = overdrawn(events.filter((e) => first.get(e.id).class === 'profitable').map((e) => ({ id: e.id, time: e.seconds, exit: e.exit.name, paid: e.exit.paid, held: e.exit.held })));
  for (const id of used) first.set(id, classify({ ...events.find((e) => e.id === id), after: merging ? after.get(id) : null, overdrawn: true }));
  return first;
}
