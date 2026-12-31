// NYSE session in New York time. Dates from the NYSE holiday calendar for 2026 to 2028.
const HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25',
]);
// Regular trading ends at 13:00 and late trading at 17:00 on these days.
const EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03', '2028-11-24']);

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', hourCycle: 'h23', weekday: 'short',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/// 'regular', 'extended' (04:00 to 20:00 around it) or 'closed'
export function nyseSession(ms) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  if (p.year < '2026' || p.year > '2028') return 'unknown'; // the holiday list ends here
  if (p.weekday.startsWith('Sat') || p.weekday.startsWith('Sun') || HOLIDAYS.has(day)) return 'closed';
  const min = Number(p.hour) * 60 + Number(p.minute);
  const [close, late] = EARLY.has(day) ? [13 * 60, 17 * 60] : [16 * 60, 20 * 60];
  if (min >= 9 * 60 + 30 && min < close) return 'regular';
  return min >= 4 * 60 && min < late ? 'extended' : 'closed';
}
