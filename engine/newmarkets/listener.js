// Stage 4. What it would cost to be told about every new market and vault. Arithmetic only, from the real events of the window. Nothing was subscribed.
//
//   node engine/newmarkets/listener.js      # writes engine/newmarkets/listener.json. The logs come from the folder of the meter
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { read } from './census.js';
import { CHAINS } from './chains.js';
import { TOPIC } from './scan.js';

/// Alchemy's published prices, read on 2027-01-01.
export const PRICE = {
  plan: 'Free', method: 'eth_subscribe with the type "logs", over a WebSocket', cuPerByte: 0.04, subscribeCu: 10, getLogsCu: 60, getLogsBlocks: 10, freeCuAMonth: 30_000_000,
  paid: { plan: 'Pay As You Go', usdPerMillionCu: 0.525, getLogsBlocks: 'unlimited on these three chains' },
  pages: { price: 'https://www.alchemy.com/docs/reference/compute-unit-costs', method: 'https://www.alchemy.com/docs/reference/logs', plan: 'https://www.alchemy.com/docs/reference/pricing-plans', blockRange: 'https://www.alchemy.com/docs/reference/eth-getlogs' },
};
const BUDGET = 50_000, DAYS = 60;

/// Bytes of the event itself: 32 for every topic, and the data.
export const encodedBytes = (l) => l.topics.length * 32 + (l.data.length - 2) / 2;
/// Bytes of the message that carries it, in the form of the documentation of eth_subscribe.
export const messageBytes = (l) => Buffer.byteLength(JSON.stringify({ jsonrpc: '2.0', method: 'eth_subscription', params: { result: l, subscription: `0x${'0'.repeat(32)}` } }));
export const requestsFor = (blocks) => Math.ceil(blocks / PRICE.getLogsBlocks);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chains = {};
  for (const [chain, c] of Object.entries(CHAINS)) {
    const { logs } = await read(chain);
    const mine = logs.filter((l) => Number(l.blockNumber) >= c.first && ((l.topics[0] === TOPIC.market && l.address.toLowerCase() === c.morpho) || (l.topics[0] === TOPIC.vault && l.address.toLowerCase() === c.euler)));
    const of = (topic) => { const l = mine.filter((x) => x.topics[0] === topic); const s = (f) => l.reduce((t, x) => t + f(x), 0); return { events: l.length, perDay: l.length / DAYS, encodedBytes: s(encodedBytes), messageBytes: s(messageBytes), encodedEach: l.length ? s(encodedBytes) / l.length : null, messageEach: l.length ? s(messageBytes) / l.length : null }; };
    const day = new Map();
    for (const l of mine) { const d = new Date(Number(l.blockTimestamp) * 1000).toISOString().slice(0, 10); day.set(d, (day.get(d) ?? 0) + messageBytes(l)); }
    const blocksPerDay = (c.last - c.first + 1) / DAYS;
    const bytes = mine.reduce((t, l) => t + messageBytes(l), 0);
    chains[c.name] = {
      morpho: of(TOPIC.market), euler: c.euler ? of(TOPIC.vault) : null, busiestDayBytes: Math.max(0, ...day.values()), blocksPerDay,
      subscription: { cuPerDay: (bytes / DAYS) * PRICE.cuPerByte, cuBusiestDay: Math.max(0, ...day.values()) * PRICE.cuPerByte },
      backfillOneHour: { requests: requestsFor(blocksPerDay / 24), cu: requestsFor(blocksPerDay / 24) * PRICE.getLogsCu },
      polling: { requestsPerDay: requestsFor(blocksPerDay), cuPerDay: requestsFor(blocksPerDay) * PRICE.getLogsCu },
    };
  }
  const all = Object.values(chains);
  const sum = (f) => all.reduce((s, c) => s + f(c), 0);
  const total = { subscribeOnceADayCu: all.length * PRICE.subscribeCu, deliveredCuPerDay: sum((c) => c.subscription.cuPerDay), deliveredCuBusiestDays: sum((c) => c.subscription.cuBusiestDay), backfillOneHourCu: sum((c) => c.backfillOneHour.cu), pollingCuPerDay: sum((c) => c.polling.cuPerDay) };
  writeFileSync(new URL('listener.json', import.meta.url), `${JSON.stringify({ price: PRICE, budgetPerDay: BUDGET, days: DAYS, chains, total }, null, 1)}\n`);
  console.log(JSON.stringify(total)); for (const [n, c] of Object.entries(chains)) console.log(n, JSON.stringify(c));
}
