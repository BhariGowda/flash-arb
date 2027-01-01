// Stages 1 and 2. The tables, the ceiling, the classes and the verdicts of both groups, from saved results. Asks no node.
//
//   node --max-old-space-size=6000 engine/newmarkets/results.js      # writes engine/newmarkets/results.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { idOf, loadMain, loadRaw } from '../unwind/inputs.js';
import { ageDays, ageGroup, AGES, ageTable, ceiling, classify, CLASSES, DAY, isNew, NEW_DAYS, reconcile, verdict, weekOf, winners } from './calc.js';
import { CHAINS, WINDOW } from './chains.js';
import { loadMarkets } from './markets-file.js';

const here = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const num = (x) => (x === '' ? null : Number(x));
const chainOf = Object.fromEntries(Object.entries(CHAINS).map(([k, c]) => [c.name, k]));
const cutoff = Date.parse(WINDOW.from) / 1000 - NEW_DAYS * DAY;

/// The events of data/liquidations.csv.gz with the age of their market. The borrower comes from the raw results of the studies.
/// Those are not in the repository. With borrowers: false they are not read, and every event counts as a position of its own.
export function morphoRows({ borrowers = true } = {}) {
  const markets = new Map(loadMarkets().map((m) => [`${m.chain}|${m.market_id}`, m]));
  const borrower = new Map(!borrowers ? [] : ['scanner/data/liq-eth/results-ethereum.json', 'scanner/data/liq/results-base.json', 'scanner/data/liq/results-robinhood.json'].flatMap((p) => { const r = loadRaw(p); const name = CHAINS[r.chain].name; return r.events.map((x) => [`${name}:${x.tx.toLowerCase()}:${x.logIndex}`, x.borrower.toLowerCase()]); }));
  return loadMain().map((r) => {
    const id = idOf(r), ts = Date.parse(r.time_utc) / 1000;
    if (borrowers && !borrower.has(id)) throw new Error(`${id} has no borrower`);
    return { id, chain: r.chain, time: r.time_utc, ts, block: Number(r.block), txIndex: 0, logIndex: Number(r.log_index), market: r.market_id, symbol: `${r.collateral}/${r.loan}`, borrower: borrower.get(id) ?? id, liquidator: r.liquidator.toLowerCase(), seized: 0n, wait: CHAINS[chainOf[r.chain]].wait, calm: r.calm === 'yes', age: ageDays(ts, markets.get(`${r.chain}|${r.market_id.toLowerCase()}`).ts), delay: num(r.delay_blocks), delayIsMinimum: r.delay_is_minimum === 'yes', repaidUsd: num(r.repaid_usd), bonusUsd: num(r.bonus_usd) };
  });
}
export const eulerRows = () => Object.values(here('euler-rows.json')).flatMap((c) => c.events);

/// Everything that is shown for a list of events that stay in.
function tables(events, operatorOf) {
  const [fresh, old] = [events.filter((e) => isNew(e.age)), events.filter((e) => !isNew(e.age))];
  const { list, ...won } = winners(fresh, old, operatorOf);
  const { list: everybody, ...wonAll } = winners(events, [], operatorOf);
  return { byAge: ageTable(events), byAgeCalm: ageTable(events.filter((e) => e.calm)), winnersNew: { ...won, list }, winnersAll: wonAll };
}
const variants = { 'without the best market': { withoutBest: true }, 'L plus 1': { extra: 1 }, '7 days': { limitDays: 7 }, 'with the crash': { crash: true } };

export function group(all, chains, operatorOf) {
  const events = all.filter((e) => !e.excluded && !e.self);
  const open = ceiling(events);
  // Merging needs the collateral of a position before the event. No position has two such events, so nothing has to be read for it.
  const positions = events.filter((e) => open.ids.includes(e.id)).map((e) => `${e.market}|${e.borrower}`);
  if (new Set(positions).size !== positions.length) throw new Error('two open events of one position: read the collateral before merging');
  const scope = (l) => ({ ...tables(l, operatorOf), ceiling: ceiling(l), notDeciding: Object.fromEntries(Object.entries(variants).map(([k, o]) => [k, ceiling(l, o)])) });
  const r = reconcile(all, CLASSES, (e) => classify(e, open));
  return { verdict: verdict(open, events), all: scope(events), chains: Object.fromEntries(chains.map((c) => [CHAINS[c].name, scope(events.filter((e) => e.chain === CHAINS[c].name))])), reconciliation: r, newEvents: all.filter((e) => isNew(e.age) && !e.excluded).map((e) => ({ id: e.id, chain: e.chain, time: e.time, symbol: e.symbol, age: +e.age.toFixed(2), repaidUsd: e.repaidUsd, bonusUsd: e.bonusUsd, delay: e.delay, calm: e.calm, class: classify(e, open) })) };
}

/// Creations per week, with what happened to them while they were new. Without a source for the borrows their number is null, which means NOT CHECKED.
export function weeks(created, borrowed, liquidated) {
  const out = {};
  for (const m of created) { const w = (out[weekOf(m.ts)] ??= { created: 0, borrowedOver10k: borrowed ? 0 : null, liquidated: 0 }); w.created++; if (borrowed?.(m)) w.borrowedOver10k++; if (liquidated(m)) w.liquidated++; }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

if (process.argv[1]?.endsWith('results.js')) {
  const out = {};
  const operators = here('operators.json');
  const published = new Map(Object.entries(operators).flatMap(([c, o]) => o.groups.flatMap((g) => g.map((a) => [`${CHAINS[c].name}|${a}`, `${CHAINS[c].name}|${g[0]}`]))));
  const rows = morphoRows();
  // The grouping is per chain, so the address is looked up with its chain.
  const withChain = rows.map((e) => ({ ...e, liquidator: `${e.chain}|${e.liquidator}` }));
  out.morpho = group(withChain, ['ethereum', 'base', 'robinhood'], (a) => published.get(a) ?? null);
  // Where the creation was not read from a log, the age rests on the time that the Morpho API gives.
  const fromApi = new Set(loadMarkets().filter((m) => m.source !== 'log').map((m) => `${m.chain}|${m.market_id}`));
  const apiOnly = rows.filter((e) => fromApi.has(`${e.chain}|${e.market.toLowerCase()}`));
  out.morpho.ageFromApiOnly = { events: apiOnly.length, byAge: Object.fromEntries(AGES.map((a) => [a, apiOnly.filter((e) => ageGroup(e.age) === a).length])) };
  const borrows = here('borrows.json'), leftOut = here('leftout.json');
  const fresh = new Set([...rows.filter((e) => isNew(e.age)).map((e) => `${e.chain}|${e.market.toLowerCase()}`)]);
  const freshOut = new Set(Object.entries(leftOut).flatMap(([c, l]) => l.new.map((m) => `${CHAINS[c].name}|${m.market.toLowerCase()}`)));
  out.morpho.created = Object.fromEntries(Object.entries(CHAINS).map(([c, x]) => {
    const mine = loadMarkets().filter((m) => m.chain === x.name && m.ts >= cutoff);
    return [x.name, { weeks: weeks(mine, (m) => borrows[c].markets[m.market_id].largestUsd > 10_000, (m) => fresh.has(`${x.name}|${m.market_id}`) || freshOut.has(`${x.name}|${m.market_id}`)), liquidatedStayingIn: mine.filter((m) => fresh.has(`${x.name}|${m.market_id}`)).length, liquidatedLeftOut: mine.filter((m) => freshOut.has(`${x.name}|${m.market_id}`)).length, borrowsWithoutPrice: mine.filter((m) => { const b = borrows[c].markets[m.market_id]; return b.borrows && b.largestUsd === null; }).length }];
  }));
  if (existsSync(new URL('euler-rows.json', import.meta.url))) {
    const events = eulerRows().map((e) => ({ ...e, liquidator: `${e.chain}|${e.operator}`, seized: BigInt(e.seized) }));
    out.euler = group(events, ['ethereum', 'base'], (a) => a);
    const files = { ethereum: here('euler-ethereum.json'), base: here('euler-base.json') };
    out.euler.created = Object.fromEntries(Object.entries(files).map(([c, f]) => { const hit = new Set(events.filter((e) => isNew(e.age)).map((e) => e.market)); return [CHAINS[c].name, { weeks: weeks(f.vaults.filter((v) => v.fresh).map((v) => ({ ts: v.created.ts, id: v.address })), null, (v) => hit.has(v.id)) }]; }));
    const other = Object.fromEntries(Object.entries(files).map(([c, f]) => [CHAINS[c].name, f.notEuler.length]));
    for (const [c, n] of Object.entries(other)) if (n) { out.euler.reconciliation.count['not a vault of Euler'][c] = n; out.euler.reconciliation.total += n; }
    // Only shown: what if a new collateral vault made the market new as well?
    const wide = events.filter((e) => !e.excluded && !e.self).map((e) => ({ ...e, age: Math.min(e.age, e.collateralAge ?? Infinity) }));
    out.euler.newCollateral = { events: wide.filter((e) => isNew(e.age)).length, ceiling: ceiling(wide) };
    const gone = events.filter((e) => e.excluded);
    out.euler.leftOut = Object.fromEntries(Object.keys(files).map((c) => { const l = gone.filter((e) => e.chain === CHAINS[c].name); const f = files[c]; const oracle = l.map((e) => { const x = f.events.find((y) => y.id === e.id); return x.value && f.vaults.find((v) => v.address === x.vault).unit === '0x0000000000000000000000000000000000000348' ? [Number(x.value.repaid) / 1e18, Number(x.value.seized) / 1e18] : null; }); return [CHAINS[c].name, { events: l.length, new: l.filter((e) => isNew(e.age)).length, why: [...new Set(l.map((e) => e.excluded.why))], symbols: [...new Set(l.map((e) => e.symbol))], repaidByOracleUsd: oracle.reduce((s, x) => s + (x?.[0] ?? 0), 0), bonusByOracleUsd: oracle.reduce((s, x) => s + (x ? x[1] - x[0] : 0), 0), withoutValue: oracle.filter((x) => !x).length }]; }));
  }
  writeFileSync(new URL('results.json', import.meta.url), `${JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 1)}\n`);
  for (const [g, r] of Object.entries(out)) {
    console.log(`\n${g}: ${r.verdict.verdict}, ${r.verdict.why.join(', ')}. Ceiling $${r.all.ceiling.monthUsd.toFixed(2)} from ${r.all.ceiling.events} events`, Object.entries(r.all.notDeciding).map(([k, c]) => `${k} $${c.monthUsd.toFixed(2)}`).join(', '));
    console.log(JSON.stringify(r.reconciliation));
    console.table(Object.fromEntries(Object.entries({ all: r.all, ...r.chains }).flatMap(([c, x]) => Object.entries(x.byAge).map(([a, t]) => [`${c} ${a}`, { events: t.events, repaid: Math.round(t.repaidUsd), bonus: Math.round(t.bonusUsd), same: t.sameBlock, open: t.open, median: t.medianDelay }]))));
    for (const [c, x] of Object.entries({ all: r.all, ...r.chains })) console.log(c, 'new:', JSON.stringify({ ...x.winnersNew, list: undefined }), 'all:', JSON.stringify(x.winnersAll));
  }
  if (out.euler) console.log(JSON.stringify(out.euler.newCollateral), JSON.stringify(out.euler.leftOut));
}
