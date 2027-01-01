// The sums behind the verdicts. Nothing here reads a file or the network.
// The gate was fixed before any result was known. Changing a number here changes the gate, so do not.
export const GATE = { usdAMonth: 300, waitBlocks: { Ethereum: 1, Base: 3, 'Robinhood Chain': 5 } }; // waitBlocks is L
export const DAYS = { calm: 57, all: 60 }; // the window of the studies without December 3 to 5, and with them
const MONTH = 30;

/// Every event ends in exactly one class. They are tested in this order.
export const CLASSES = ['crash period', 'delay under 1 block', 'delay unknown', 'has a quote', 'collateral dropped in Stage 1', 'no atomic exit found', 'merged', 'NOT CHECKED', 'UNKNOWN', 'not profitable', 'profitable'];

const sum = (v) => v.reduce((s, x) => s + x, 0);
export const perMonth = (total, days) => (total * MONTH) / days;
const monthOf = (time) => time.slice(0, 7);
const byUsd = (a, b) => b.usd - a.usd || (a.id < b.id ? -1 : 1);

/// The class that the open data alone decides, or null.
export function earlyClass(r) {
  if (r.calm !== 'yes') return 'crash period';
  if (r.delay_blocks !== '' && Number(r.delay_blocks) < 1) return 'delay under 1 block';
  if (r.delay_blocks === '') return 'delay unknown';
  if (r.quote_profit_usd !== '') return 'has a quote';
  return null;
}

/// Stage 1. The most the bonus could be, before every cost. It is a filter and never a profit.
export function ceiling(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (earlyClass(r)) continue;
    const k = `${r.chain}|${r.collateral_address.toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, { chain: r.chain, collateral: r.collateral, address: r.collateral_address, loans: new Set(), bonus: [], bonusUnknown: 0 });
    const g = groups.get(k);
    g.loans.add(r.loan);
    if (r.bonus_usd === '') g.bonusUnknown++; else g.bonus.push(Number(r.bonus_usd));
  }
  return [...groups.values()].map(({ bonus, loans, bonusUnknown, ...g }) => {
    const largest = Math.max(0, ...bonus);
    // With one unknown bonus, either that one is removed and the known ones are left, or it is smaller than the largest known one. So the sum of
    // the known ones is the most that can be left. With two or more unknown there is no upper limit, and the collateral is never dropped.
    const without = perMonth(sum(bonus) - (bonusUnknown ? 0 : largest), DAYS.calm);
    return { ...g, loans: [...loans].sort(), events: bonus.length + bonusUnknown, bonusUnknown, bonusUsd: sum(bonus), largestUsd: largest, monthWithoutLargestUsd: without, kept: bonusUnknown > 1 || without > GATE.usdAMonth };
  }).sort((a, b) => b.monthWithoutLargestUsd - a.monthWithoutLargestUsd || (a.address < b.address ? -1 : 1));
}

/// What an event adds. Only the class "profitable" adds anything. Losing trades are not sent, so they add nothing either.
export const counted = (e) => (e.class === 'profitable' && e.netUsd > 0 ? e.netUsd : 0);

/// The three numbers of the gate. The largest event of the whole window is removed once, and all three use what is left.
export function numbers(events, { days = DAYS.calm, alsoBestMinute = false } = {}) {
  const paid = events.map((e) => ({ id: e.id, time: e.time, usd: counted(e) })).filter((x) => x.usd > 0).sort(byUsd);
  const [largest, ...rest] = paid;
  let left = rest, minute = null;
  if (alsoBestMinute && rest.length) {
    const by = new Map();
    for (const x of rest) by.set(x.time.slice(0, 16), (by.get(x.time.slice(0, 16)) ?? 0) + x.usd);
    minute = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    left = rest.filter((x) => x.time.slice(0, 16) !== minute);
  }
  const of = (l) => sum(l.map((x) => x.usd));
  return {
    profitable: paid.length, removed: largest?.id ?? null, removedUsd: largest?.usd ?? 0, removedMinute: minute,
    a: perMonth(of(left), days), b: of(left.filter((x) => monthOf(x.time) === '2026-11')), c: of(left.filter((x) => monthOf(x.time) === '2026-12')),
  };
}

/// GO or NO-GO for one collateral. events holds every calm event of it that is not merged away: [{ id, time, class, netUsd }].
export function verdict(events) {
  const n = numbers(events);
  const over = { a: n.a > GATE.usdAMonth, b: n.b > GATE.usdAMonth, c: n.c > GATE.usdAMonth };
  const count = (c) => events.filter((e) => e.class === c).length;
  const notChecked = count('NOT CHECKED');
  const unclassified = events.filter((e) => !CLASSES.includes(e.class)).length;
  const why = [];
  for (const k of ['a', 'b', 'c']) if (!over[k]) why.push(`${k} is not over $${GATE.usdAMonth}`);
  if (notChecked) why.push(`${notChecked} calm events were not checked`);
  if (unclassified) why.push(`${unclassified} calm events have no class`);
  return { verdict: why.length ? 'NO-GO' : 'GO', why, ...n, over, unknown: count('UNKNOWN'), notChecked };
}

/// Puts every input event in exactly one class and counts them. classOf(row) gives the class of an event that the open data alone does not decide.
export function reconcile(rows, classOf) {
  const count = Object.fromEntries(CLASSES.map((c) => [c, {}]));
  for (const r of rows) {
    const c = earlyClass(r) ?? classOf(r);
    if (!CLASSES.includes(c)) throw new Error(`event ${r.tx} ${r.log_index} has no class`);
    count[c][r.chain] = (count[c][r.chain] ?? 0) + 1;
  }
  const total = sum(Object.values(count).flatMap((x) => Object.values(x)));
  if (total !== rows.length) throw new Error(`${total} events in classes, ${rows.length} in the input`);
  return { count, total };
}
