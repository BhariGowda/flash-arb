// Stage 1. Which of the markets created since 30 days before the window had a single borrow over $10,000 in their first 30 days.
// The borrows come from Morpho's API, because reading them as logs would take the whole budget. Prices are daily ones from DefiLlama.
//
//   node engine/newmarkets/borrows.js      # no node needed, writes engine/newmarkets/borrows.json
import { writeFileSync } from 'node:fs';
import { chains } from '../../scanner/core.js';
import { CHAINS, WINDOW } from './chains.js';
import { loadMarkets } from './markets-file.js';
import { DAY, NEW_DAYS } from './calc.js';
import { each } from './rpc.js';

const from = Date.parse(WINDOW.from) / 1000 - NEW_DAYS * DAY, end = Date.parse(WINDOW.to) / 1000;
const get = async (url, body) => { for (let n = 0; ; n++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(30_000), ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }); if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 150)}`); const j = await r.json(); if (j.errors) throw new Error(JSON.stringify(j.errors[0]).slice(0, 200)); return j; } catch (e) { if (n >= 3) throw e; await new Promise((d) => setTimeout(d, 1000 * 2 ** n)); } } };

const out = {};
for (const [chain, c] of Object.entries(CHAINS)) {
  const markets = loadMarkets().filter((m) => m.chain === c.name && m.ts >= from);
  const borrows = new Map(markets.map((m) => [m.market_id, []]));
  const byId = new Map(markets.map((m) => [m.market_id, m]));
  const batches = Array.from({ length: Math.ceil(markets.length / 40) }, (_, i) => markets.slice(40 * i, 40 * (i + 1)));
  let asked = 0;
  await each(batches, async (l) => {
    // Short slices of time, because a page cannot start after row 10,000.
    const walk = async (a, b) => {
      const page = (skip) => get('https://api.morpho.org/graphql', { query: `{ marketTransactions(first: 1000, skip: ${skip}, orderBy: Timestamp, orderDirection: Asc, where: { chainId_in: [${c.id}], type_in: [Borrow], marketUniqueKey_in: [${l.map((m) => `"${m.market_id}"`)}], timestamp_gte: ${a}, timestamp_lte: ${b} }) { pageInfo { countTotal } items { timestamp txHash logIndex market { marketId loanAsset { address decimals } } data { ... on MarketTransactionTransferData { assets } } } } }` });
      const first = (await page(0)).data.marketTransactions;
      const total = first.pageInfo.countTotal;
      if (total > 5000 && b > a) { const m = Math.floor((a + b) / 2); await walk(a, m); await walk(m + 1, b); return; }
      const rest = [];
      for (let s = 1000; s < total; s += 1000) rest.push(...(await page(s)).data.marketTransactions.items);
      asked += total;
      for (const x of [...first.items, ...rest]) { const m = byId.get(x.market.marketId.toLowerCase()); if (x.timestamp - m.ts <= NEW_DAYS * DAY) borrows.get(m.market_id).push({ ts: x.timestamp, amount: Number(x.data.assets) / 10 ** x.market.loanAsset.decimals }); }
    };
    await walk(from, end);
  }, 4);
  const tokens = [...new Set(markets.filter((m) => borrows.get(m.market_id).length).map((m) => m.loan_token))].sort();
  const stable = chains[chain].tokens[chains[chain].stable].toLowerCase();
  const price = new Map();
  // At most 500 points in one answer, so five tokens with 95 days each.
  await each(Array.from({ length: Math.ceil(tokens.length / 5) }, (_, i) => tokens.slice(5 * i, 5 * i + 5)), async (l) => {
    const r = await get(`https://coins.llama.fi/chart/${l.map((t) => `${chain}:${t}`).join(',')}?start=${from - DAY}&span=95&period=1d&searchWidth=43200`);
    for (const [k, v] of Object.entries(r.coins ?? {})) if ((v.confidence ?? 0) >= 0.9) price.set(k.split(':')[1].toLowerCase(), v.prices);
  }, 4);
  const at = (t, ts) => { if (t === stable) return 1; const l = price.get(t); if (!l?.length) return null; const p = l.reduce((a, b) => (Math.abs(b.timestamp - ts) < Math.abs(a.timestamp - ts) ? b : a)); return Math.abs(p.timestamp - ts) <= 2 * DAY ? p.price : null; };
  out[chain] = { borrowsRead: asked, loanTokens: tokens.length, loanTokensWithPrice: tokens.filter((t) => t === stable || price.has(t)).length, markets: Object.fromEntries(markets.map((m) => { const l = borrows.get(m.market_id).map((b) => { const p = at(m.loan_token, b.ts); return p === null ? null : b.amount * p; }); const known = l.filter((x) => x !== null); return [m.market_id, { borrows: l.length, unpriced: l.length - known.length, largestUsd: known.length ? +Math.max(...known).toFixed(2) : null }]; })) };
  console.log(chain, `${markets.length} markets, ${asked} borrows, over $10,000: ${Object.values(out[chain].markets).filter((m) => m.largestUsd > 10_000).length}, without any price: ${Object.values(out[chain].markets).filter((m) => m.borrows && m.largestUsd === null).length}, loan tokens with a price ${out[chain].loanTokensWithPrice} of ${tokens.length}`);
}
writeFileSync(new URL('borrows.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
