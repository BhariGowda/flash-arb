// The rules that decide the Ethereum study. No I/O. The limits were written down before the Ethereum results were known, but after Base
// had been studied. The calm period comes from Base, where the crash held most of the profit. What was added later says so below.
export const HOLDS = 'HOLDS', FAILS = 'FAILS', UNPROVEN = 'NOT PROVEN';
export const LIMIT = { month: 300, share: 0.9, coverage: 0.7, newcomers: 20 };
const minute = (ts) => Math.floor(ts / 60);

/// What is left of a list of { ts, usd } without its largest event, and then without the best single UTC minute of the rest.
export function strip(list) {
  const rows = [...list].sort((a, b) => b.usd - a.usd || a.ts - b.ts);
  const total = rows.reduce((s, x) => s + x.usd, 0);
  const rest = rows.slice(1);
  const by = new Map();
  for (const x of rest) by.set(minute(x.ts), (by.get(minute(x.ts)) ?? 0) + x.usd);
  const best = [...by].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? null;
  const without = rest.reduce((s, x) => s + x.usd, 0);
  return { total, n: rows.length, largest: rows[0]?.usd ?? 0, without, minute: best && { ts: best[0] * 60, usd: best[1], n: rest.filter((x) => minute(x.ts) === best[0]).length }, left: without - (best?.[1] ?? 0) };
}

/// The same gate computed in several ways. A condition that does not come out the same every time is not proven.
export function agreed(gates) {
  const checks = gates[0].checks.map((c, i) => (gates.every((g) => g.checks[i].status === c.status) ? c : { ...c, status: UNPROVEN, flips: true }));
  return { go: checks.every((c) => c.status === HOLDS), checks };
}

/// left: winnable dollars a month after strip(). shares: top 3 operators by each measure, null when unknown.
/// coverage: part of the calm gross bonus with a usable quote. p75: where the top quarter of all newcomers starts.
/// upper: the same as left, with every open liquidation sold at the oracle price for free. When only that is above the limit, a sale we
/// cannot quote could change the answer, so it is not proven. This was added after the results were known, on request. It can only turn
/// FAILS into NOT PROVEN, never into HOLDS, and both are a no.
/// NOT PROVEN counts as a no. A share over the limit fails even when another measure is missing.
export function finalGate({ left, upper = left, coverage, shares, newcomers, p75 }) {
  const quoted = coverage !== null && coverage >= LIMIT.coverage;
  const known = Object.values(shares).filter((x) => x !== null);
  const worst = known.length ? Math.max(...known) : null;
  const checks = [
    { id: 'winnable', value: left, status: !quoted ? UNPROVEN : left > LIMIT.month ? HOLDS : upper > LIMIT.month ? UNPROVEN : FAILS },
    { id: 'top3', value: worst, status: worst !== null && worst >= LIMIT.share ? FAILS : !quoted || worst === null || known.length < Object.keys(shares).length ? UNPROVEN : HOLDS },
    { id: 'newcomers', value: p75, status: newcomers < LIMIT.newcomers || p75 === null ? UNPROVEN : p75 >= LIMIT.month ? HOLDS : FAILS },
  ];
  return { go: checks.every((c) => c.status === HOLDS), checks };
}
