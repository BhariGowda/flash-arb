// Stage 0. New markets that the published studies left out because of their price or loan token. They stay out. This only says how much that was.
// The time of each liquidation comes from Morpho's API, the number of events and the value from the saved results of the studies.
//
//   node engine/newmarkets/leftout.js      # no node needed, writes engine/newmarkets/leftout.json
import { readFileSync, writeFileSync } from 'node:fs';
import { ageDays, isNew } from './calc.js';
import { CHAINS, WINDOW } from './chains.js';
import { loadMarkets } from './markets-file.js';

const { leftOut } = JSON.parse(readFileSync(new URL('inputs.json', import.meta.url), 'utf8'));
const markets = new Map(loadMarkets().map((m) => [`${m.chain}|${m.market_id}`, m]));
const [from, to] = [WINDOW.from, WINDOW.to].map((t) => Date.parse(t) / 1000);
const out = {};
for (const [chain, list] of Object.entries(leftOut)) {
  const c = CHAINS[chain];
  const young = list.map((m) => ({ ...m, created: markets.get(`${c.name}|${m.market.toLowerCase()}`).ts })).filter((m) => isNew(Math.max(0, from - m.created) / 86_400));
  const r = young.length ? await (await fetch('https://api.morpho.org/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(40_000), body: JSON.stringify({ query: `{ marketTransactions(first: 1000, orderBy: Timestamp, orderDirection: Asc, where: { chainId_in: [${c.id}], type_in: [Liquidation], marketUniqueKey_in: [${young.map((m) => `"${m.market}"`)}], timestamp_gte: ${from}, timestamp_lte: ${to - 1} }) { pageInfo { countTotal } items { timestamp txHash logIndex market { marketId } data { ... on MarketTransactionLiquidationData { repaidAssets } } } } }` }) })).json() : { data: { marketTransactions: { items: [], pageInfo: { countTotal: 0 } } } };
  if (r.errors) throw new Error(JSON.stringify(r.errors[0]).slice(0, 200));
  const tx = r.data.marketTransactions;
  out[chain] = { marketsLeftOut: list.length, eventsLeftOut: list.reduce((s, m) => s + m.events, 0), new: [] };
  for (const m of young) {
    const events = tx.items.filter((x) => x.market.marketId.toLowerCase() === m.market.toLowerCase());
    const fresh = events.filter((x) => isNew(ageDays(x.timestamp, m.created)));
    if (!fresh.length) continue;
    // The studies saved the value per market. It is shared out by the repaid tokens, which is exact when all events are new.
    const all = events.reduce((s, x) => s + Number(x.data.repaidAssets), 0);
    const part = all ? fresh.reduce((s, x) => s + Number(x.data.repaidAssets), 0) / all : 0;
    out[chain].new.push({ market: m.market, pair: m.pair, why: m.why, events: fresh.length, eventsAllAges: events.length, eventsInStudy: m.events, unpriced: m.unpriced, repaidUsd: +((m.repaidUsd ?? 0) * part).toFixed(2), bonusUsd: +((m.bonusUsd ?? 0) * part).toFixed(2) });
  }
  const n = out[chain].new;
  const sum = (k) => n.reduce((s, m) => s + m[k], 0);
  console.log(chain, `${n.length} new markets left out, ${sum('events')} events, repaid $${sum('repaidUsd').toFixed(2)}, bonus $${sum('bonusUsd').toFixed(2)}, count differs from the study in ${n.filter((m) => m.eventsAllAges !== m.eventsInStudy).length} markets, without a price ${sum('unpriced')} events`);
}
writeFileSync(new URL('leftout.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
