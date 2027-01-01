// Which events are one chance and which ones compete for the same exit. Nothing here reads a file or the network.
const key = (e) => `${e.market}|${e.borrower.toLowerCase()}`;
const inOrder = (a, b) => a.block - b.block || a.txIndex - b.txIndex || a.logIndex - b.logIndex;

/// Later liquidations of the same position are merged into the first one, if the position could already be liquidated at that time and already held
/// everything that was seized up to and including the later event. So one liquidator could have taken all of it at once. heldBefore(event) is the
/// collateral of the position at the end of the block before the event. The largest seizure carries the result, the first one of equals.
export function merge(events, heldBefore) {
  const groups = [];
  const open = new Map();
  for (const e of [...events].sort(inOrder)) {
    const g = open.get(key(e));
    if (g && e.block - e.delay <= g.first.block && g.taken + e.seized <= g.held) { g.members.push(e); g.taken += e.seized; continue; }
    const fresh = { first: e, held: heldBefore(e), taken: e.seized, members: [e] };
    open.set(key(e), fresh);
    groups.push(fresh);
  }
  return groups.map(({ first, held, taken, members }) => {
    const canonical = members.reduce((best, e) => (e.seized > best.seized ? e : best));
    return { canonical: canonical.id, members: members.map((e) => e.id), evidence: { market: first.market, borrower: first.borrower, endOfBlock: first.block - 1, collateralThen: held, seizedByAll: taken, liquidatableSince: Math.max(...members.map((e) => e.block - e.delay)) } };
  });
}

/// Events of different positions in one collateral that are at most `window` blocks apart, in time order. Each list shares one evolving state.
export function competing(events, window) {
  const out = [];
  for (const e of [...events].sort(inOrder)) {
    const last = out.at(-1);
    if (last && e.block - last.at(-1).block <= window) last.push(e); else out.push([e]);
  }
  return out.filter((l) => l.length > 1);
}

/// Ids of events that sold through an exit after our own sales of the 24 hours before had already used up what it held at the start of them.
/// sales: [{ id, time in seconds, exit, paid, held }], where paid is what the exit paid us and held what it had before the sale.
export function overdrawn(sales) {
  const out = new Set();
  const l = [...sales].sort((a, b) => a.time - b.time);
  l.forEach((s, i) => {
    const day = l.slice(0, i + 1).filter((x) => x.exit === s.exit && x.time > s.time - 86_400);
    if (day.reduce((t, x) => t + x.paid, 0) > day[0].held) out.add(s.id);
  });
  return out;
}

/// The blocks to replay: the 10 before the winner, then twice as far back each time, and the first block at whose end the position could be liquidated.
export function blocksToReplay(block, delay, each = 10) {
  const back = Array.from({ length: each }, (_, i) => i + 1);
  for (let k = each * 2; k < delay; k *= 2) back.push(k);
  if (delay > each) back.push(delay);
  return back.map((k) => block - k);
}
