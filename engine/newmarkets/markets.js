// Stage 0. Turns the kept logs into one row per market, and checks them against Morpho's API and against the liquidations.
//
//   node engine/newmarkets/markets.js      # needs the meter, writes markets.csv.gz and census.json
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { toCsv } from '../../scanner/tables.js';
import { loadMain } from '../unwind/inputs.js';
import { read } from './census.js';
import { CHAINS } from './chains.js';
import { spent, viem } from './rpc.js';
import { holes, TOPIC } from './scan.js';

const low = (a) => a.toLowerCase();
const utc = (ts) => new Date(ts * 1000).toISOString().replace('.000Z', 'Z');
const inputs = JSON.parse(readFileSync(new URL('inputs.json', import.meta.url), 'utf8'));
const PARAMS = viem.parseAbiParameters('(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)');
const COLUMNS = ['chain', 'market_id', 'created_block', 'created_block_hash', 'created_utc', 'created_tx', 'loan_token', 'collateral_token', 'oracle', 'irm', 'lltv', 'source'];

async function api(chainId) {
  const ask = async (skip) => {
    const r = await (await fetch('https://api.morpho.org/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(40_000), body: JSON.stringify({ query: `{ markets(first: 1000, skip: ${skip}, orderBy: UniqueKey, where: { chainId_in: [${chainId}] }) { pageInfo { countTotal } items { marketId creationTimestamp creationBlockNumber lltv irmAddress oracle { address } loanAsset { address } collateralAsset { address } } } }` }) })).json();
    if (r.errors) throw new Error(`Morpho API: ${JSON.stringify(r.errors[0]).slice(0, 200)}`);
    return r.data.markets;
  };
  const first = await ask(0);
  const rest = await Promise.all(Array.from({ length: Math.ceil(first.pageInfo.countTotal / 1000) - 1 }, (_, i) => ask(1000 * (i + 1))));
  const all = new Map([first, ...rest].flatMap((p) => p.items).map((m) => [low(m.marketId), m]));
  if (all.size !== first.pageInfo.countTotal) throw new Error(`the Morpho API gave ${all.size} of ${first.pageInfo.countTotal} markets`);
  return all;
}

const rows = [], census = {};
const liquidated = { ethereum: new Set(), base: new Set(), robinhood: new Set() };
const chainOf = Object.fromEntries(Object.entries(CHAINS).map(([k, c]) => [c.name, k]));
for (const r of loadMain()) liquidated[chainOf[r.chain]].add(low(r.market_id));
for (const [c, l] of Object.entries(inputs.leftOut)) for (const m of l) liquidated[c].add(low(m.market));

await spent('0', 'market list and its checks', async () => {
  for (const [chain, c] of Object.entries(CHAINS)) {
    const [r, second] = await Promise.all([read(chain), api(c.id)]);
    const mine = new Map();
    for (const l of r.logs) {
      if (l.topics[0] !== TOPIC.market || low(l.address) !== c.morpho) continue;
      const [p] = viem.decodeAbiParameters(PARAMS, l.data);
      const id = low(l.topics[1]);
      if (viem.keccak256(l.data) !== id) throw new Error(`${id} is not the hash of its parameters`);
      if (mine.has(id)) throw new Error(`${id} was created twice`);
      if (!l.blockTimestamp || !l.blockHash) throw new Error(`no time or hash for block ${l.blockNumber}`);
      mine.set(id, { chain: c.name, market_id: id, created_block: Number(l.blockNumber), created_block_hash: l.blockHash, created_utc: utc(Number(l.blockTimestamp)), created_tx: l.transactionHash, loan_token: low(p.loanToken), collateral_token: low(p.collateralToken), oracle: low(p.oracle), irm: low(p.irm), lltv: p.lltv.toString(), source: 'log' });
    }
    const gaps = r.parts.filter((p) => p.what.includes('market')).flatMap((p) => p.notRead.map(([a, b]) => [a, b])).sort((a, b) => a[0] - b[0]);
    const unread = (n) => gaps.some(([a, b]) => n >= a && n <= b);
    const inRange = [...second.values()].filter((m) => m.creationBlockNumber <= c.last);
    const onlyApi = inRange.filter((m) => !mine.has(low(m.marketId)));
    const onlyApiWhereRead = onlyApi.filter((m) => !unread(m.creationBlockNumber));
    const onlyLogs = [...mine.keys()].filter((id) => !second.has(id));
    const differ = [...mine.values()].filter((m) => { const a = second.get(m.market_id); return a && (a.creationBlockNumber !== m.created_block || utc(Number(a.creationTimestamp)) !== m.created_utc || low(a.loanAsset.address) !== m.loan_token || BigInt(a.lltv) !== BigInt(m.lltv)); });
    // Markets of the ranges that were not read come from the second source alone. Nothing on the chain was compared with them.
    const fill = onlyApi.filter((m) => unread(m.creationBlockNumber)).sort((a, b) => a.creationBlockNumber - b.creationBlockNumber || (a.marketId < b.marketId ? -1 : 1));
    for (const m of fill) mine.set(low(m.marketId), { chain: c.name, market_id: low(m.marketId), created_block: m.creationBlockNumber, created_block_hash: '', created_utc: utc(Number(m.creationTimestamp)), created_tx: '', loan_token: low(m.loanAsset.address), collateral_token: m.collateralAsset ? low(m.collateralAsset.address) : '', oracle: m.oracle ? low(m.oracle.address) : '', irm: low(m.irmAddress), lltv: String(m.lltv), source: 'morpho api' });
    const list = [...mine.values()].sort((a, b) => a.created_block - b.created_block || (a.market_id < b.market_id ? -1 : 1));
    rows.push(...list);
    const covered = r.parts.filter((p) => p.what.includes('market'));
    const blocks = covered.reduce((s, p) => s + p.to - p.from + 1, 0) - gaps.reduce((s, [a, b]) => s + b - a + 1, 0);
    census[chain] = {
      deploymentBlock: r.deployed.morpho, endBlock: c.last, holesBetweenScans: holes(covered.map((p) => [p.from, p.to]), r.deployed.morpho, c.last),
      scans: r.parts.map(({ notRead, ...p }) => ({ ...p, notReadRanges: notRead.length })), notRead: gaps, blocksRead: blocks, blocksAll: c.last - r.deployed.morpho + 1,
      markets: list.length, fromLogs: list.filter((m) => m.source === 'log').length, fromApiOnly: fill.length,
      secondSource: { what: 'markets of the Morpho API created up to the end block', markets: inRange.length, onlyInApiWhereLogsWereRead: onlyApiWhereRead.map((m) => ({ market: low(m.marketId), block: m.creationBlockNumber })), notInApi: onlyLogs, sameDetails: [...mine.values()].filter((m) => m.source === 'log' && second.has(m.market_id)).length - differ.length, differentDetails: differ.length },
      liquidatedMarkets: liquidated[chain].size, liquidatedWithoutCreation: [...liquidated[chain]].filter((id) => !mine.has(id)),
    };
    console.log(chain, JSON.stringify({ ...census[chain], scans: undefined, notRead: gaps.length }));
  }
});
writeFileSync(new URL('markets.csv.gz', import.meta.url), gzipSync(toCsv(COLUMNS, rows), { level: 9 }));
writeFileSync(new URL('census.json', import.meta.url), `${JSON.stringify(census, null, 1)}\n`);
