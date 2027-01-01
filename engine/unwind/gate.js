// The sums behind the verdicts. Nothing here reads a file or the network.
// The gate was fixed before any result was known. Changing a number here changes the gate, so do not.
export const GATE = { usdAMonth: 300, minDelay: { Ethereum: 1, Base: 3, 'Robinhood Chain': 5 } };
export const DAYS = { calm: 57, all: 60 }; // the window of the studies, and the same without December 3 to 5
const MONTH = 30;

const sum = (v) => v.reduce((s, x) => s + x, 0);
export const perMonth = (total, days) => (total * MONTH) / days;
export const withoutLargest = (v) => { const s = [...v].sort((a, b) => b - a); return s.slice(1); };

/// Leaves out every event of the minute that paid the most. `list` is [{ time, usd }].
export function withoutBestMinute(list) {
  const by = new Map();
  for (const x of list) by.set(x.time.slice(0, 16), (by.get(x.time.slice(0, 16)) ?? 0) + x.usd);
  const best = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  return list.filter((x) => x.time.slice(0, 16) !== best);
}

/// Stage 1: what the bonus alone could give, before every cost.
export function ceiling(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (r.calm !== 'yes' || r.quote_profit_usd !== '' || r.delay_blocks === '' || Number(r.delay_blocks) < 1) continue;
    const k = `${r.chain}|${r.collateral_address}`;
    if (!groups.has(k)) groups.set(k, { chain: r.chain, collateral: r.collateral, address: r.collateral_address, loans: new Set(), bonus: [], unknown: 0 });
    const g = groups.get(k);
    g.loans.add(r.loan);
    if (r.bonus_usd === '') g.unknown++; else g.bonus.push(Number(r.bonus_usd));
  }
  return [...groups.values()].map(({ bonus, loans, unknown, ...g }) => ({
    ...g, loans: [...loans].sort(), events: bonus.length + unknown, unknownBonus: unknown,
    bonusUsd: sum(bonus), largestUsd: Math.max(0, ...bonus),
    monthUsd: perMonth(sum(bonus), DAYS.calm), monthWithoutLargestUsd: perMonth(sum(withoutLargest(bonus)), DAYS.calm),
  })).sort((a, b) => b.monthWithoutLargestUsd - a.monthWithoutLargestUsd || (a.address < b.address ? -1 : 1));
}

/// One event counts only when the trade was simulated, paid after every cost, and stood open long enough.
/// Anything unknown is zero. `net` is in dollars, `openBlocks` is the profitable delay.
export const counted = (e, minDelay) => (e.status === 'simulated' && e.openBlocks !== null && e.openBlocks >= minDelay && e.net !== null && e.net > 0 ? e.net : 0);

/// The verdict of one collateral. `events` is [{ time, calm, status, net, openBlocks }].
export function verdict(events, minDelay) {
  const paid = (list, d) => list.map((e) => ({ time: e.time, usd: counted(e, d) })).filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd);
  const month = (list, days) => perMonth(sum(list.map((x) => x.usd)), days);
  const calm = paid(events.filter((e) => e.calm), minDelay);
  const decides = month(calm.slice(1), DAYS.calm);
  return {
    go: decides > GATE.usdAMonth,
    paidEvents: calm.length,
    monthUsd: month(calm, DAYS.calm),
    monthWithoutLargestUsd: decides,
    monthAlsoWithoutBestMinuteUsd: month(withoutBestMinute(calm.slice(1)), DAYS.calm),
    monthTwoBlocksWithoutLargestUsd: month(paid(events.filter((e) => e.calm), Math.max(2, minDelay)).slice(1), DAYS.calm),
    monthWithCrashWithoutLargestUsd: month(paid(events, minDelay).slice(1), DAYS.all),
  };
}
