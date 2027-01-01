// Stage 0 and 2. An independent source for Ethereum: the event index of the Routescan explorer, compared log by log with what the node gave.
// It is a web service and no node, so it costs no compute units. It does not cover Base or Robinhood Chain.
//
//   node engine/newmarkets/second.js      # writes engine/newmarkets/second.json. The logs come from the folder of the meter
import { writeFileSync } from 'node:fs';
import { read } from './census.js';
import { CHAINS } from './chains.js';
import { viem } from './rpc.js';
import { chunks, TOPIC } from './scan.js';

const API = 'https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api?module=logs&action=getLogs';
const PAGE = 1000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(q) {
  for (let n = 0; ; n++) {
    try {
      const r = await (await fetch(`${API}${q}`, { signal: AbortSignal.timeout(30_000) })).json();
      if (Array.isArray(r.result)) return r.result;
      if (/no (records|logs) found/i.test(r.message)) return [];
      throw new Error(String(r.result ?? r.message).slice(0, 120));
    } catch (e) { if (n >= 4) throw e; await wait(1500 * 2 ** n); }
  }
}
/// Short ranges, because this service repeats and leaves out logs when a long answer is read page by page.
async function all(from, to, topic, address) {
  const out = [];
  for (const [a, b] of chunks(from, to, address ? 1_000_000 : 100_000)) for (let p = 1; ; p++) {
    const l = await page(`&fromBlock=${a}&toBlock=${b}&topic0=${topic}${address ? `&address=${address}` : ''}&page=${p}&offset=${PAGE}`);
    out.push(...l);
    await wait(600);
    if (l.length < PAGE) break;
  }
  return out;
}
const c = CHAINS.ethereum;
const r = await read('ethereum');
const key = (l) => [Number(l.blockNumber), l.transactionHash, l.address.toLowerCase(), l.topics.filter(Boolean).join(), l.data].join('|').toLowerCase();
const out = {};
for (const [what, topic, from, address] of [['CreateMarket', TOPIC.market, r.deployed.morpho, c.morpho], ['ProxyCreated of the Euler factory', TOPIC.vault, r.deployed.euler, c.euler], ['Liquidate of Euler, any contract', TOPIC.eulerLiquidate, c.first, null]]) {
  const mine = r.logs.filter((l) => l.topics[0] === topic && (!address || l.address.toLowerCase() === address));
  const got = await all(from, c.last, topic, address);
  // The ID of a market is the hash of its parameters, and a block has every log index once. Rows of the explorer that break this are broken rows.
  const place = new Map();
  for (const l of got) place.set(`${Number(l.blockNumber)}|${Number(l.logIndex)}`, (place.get(`${Number(l.blockNumber)}|${Number(l.logIndex)}`) ?? 0) + 1);
  const broken = got.filter((l) => (topic === TOPIC.market && viem.keccak256(l.data) !== l.topics[1]) || (topic !== TOPIC.market && place.get(`${Number(l.blockNumber)}|${Number(l.logIndex)}`) > 1));
  const theirs = got.filter((l) => !broken.includes(l));
  const [a, b] = [new Map(mine.map((l) => [key(l), l])), new Map(theirs.map((l) => [key(l), l]))];
  const show = (l) => ({ block: Number(l.blockNumber), tx: l.transactionHash });
  out[what] = { from, to: c.last, node: mine.length, explorer: got.length, explorerBroken: broken.length, explorerTwice: theirs.length - b.size, same: [...a.keys()].filter((k) => b.has(k)).length, onlyNode: [...a].filter(([k]) => !b.has(k)).map(([, l]) => show(l)), onlyExplorer: [...b].filter(([k]) => !a.has(k)).map(([, l]) => show(l)) };
  console.log(what, JSON.stringify(out[what]).slice(0, 600));
}
writeFileSync(new URL('second.json', import.meta.url), `${JSON.stringify({ source: 'Routescan, module=logs, chain 1', checks: out }, null, 1)}\n`);
