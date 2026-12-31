// Step 1: every Morpho Blue liquidation in the window, from Morpho's public GraphQL API.
import { http, pool } from './rpc.js';

export const MORPHO = { ethereum: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb', base: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb', robinhood: '0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010' };
const API = 'https://api.morpho.org/graphql';
const FIELDS = `txHash logIndex blockNumber timestamp user { address }
  market { marketId lltv listed irmAddress oracle { address type } warnings { type level }
    loanAsset { address symbol decimals } collateralAsset { address symbol decimals } }
  data { ... on MarketTransactionLiquidationData { liquidator repaidAssets repaidShares seizedAssets badDebtAssets badDebtShares } }`;

/// Walks the window in slices, because the API caps how far a page may skip.
export async function collect(chainId, from, to) {
  const rows = new Map();
  const page = async (a, b, skip) => {
    const query = `{ marketTransactions(first: 1000, skip: ${skip}, orderBy: Timestamp, orderDirection: Asc, where: { chainId_in: [${chainId}], type_in: [Liquidation], timestamp_gte: ${a}, timestamp_lte: ${b} }) { pageInfo { countTotal } items { ${FIELDS} } } }`;
    const res = await http(API, { query });
    if (res.errors) throw new Error(`Morpho API: ${JSON.stringify(res.errors[0]).slice(0, 400)}`);
    return res.data.marketTransactions;
  };
  let expected = 0;
  const walk = async (a, b) => {
    const first = await page(a, b, 0);
    const total = first.pageInfo.countTotal;
    if (total > 3000 && b > a) { // skip is capped at 10000, so halve busy slices
      const mid = Math.floor((a + b) / 2);
      await Promise.all([walk(a, mid), walk(mid + 1, b)]);
      return;
    }
    expected += total;
    // Pages come back a few rows short, so step by what was asked for, not by what arrived.
    const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => page(a, b, 1000 * (i + 1))));
    for (const x of [first, ...rest].flatMap((r) => r.items)) rows.set(`${x.txHash}:${x.logIndex}`, x);
  };
  const days = [];
  for (let a = from; a < to; a += 86_400) days.push([a, Math.min(a + 86_400, to) - 1]);
  await pool(days, 8, ([a, b]) => walk(a, b));
  const out = [...rows.values()].map((x) => ({
    tx: x.txHash, logIndex: x.logIndex, block: x.blockNumber, ts: x.timestamp, borrower: x.user.address, ...x.data,
    market: x.market.marketId, m: x.market,
  })).sort((p, q) => p.block - q.block || p.logIndex - q.logIndex);
  return { events: out, expected };
}

/// First liquidation ever of every liquidator, in seconds. Reads the whole history from the API.
export async function history(chainId, to) {
  const first = {};
  const query = (a, b, skip) => `{ marketTransactions(first: 1000, skip: ${skip}, orderBy: Timestamp, orderDirection: Asc, where: { chainId_in: [${chainId}], type_in: [Liquidation], timestamp_gte: ${a}, timestamp_lte: ${b} }) { pageInfo { countTotal } items { timestamp data { ... on MarketTransactionLiquidationData { liquidator } } } } }`;
  const page = async (a, b, skip) => {
    const res = await http(API, { query: query(a, b, skip) });
    if (res.errors) throw new Error(`Morpho API: ${JSON.stringify(res.errors[0]).slice(0, 400)}`);
    return res.data.marketTransactions;
  };
  const walk = async (a, b) => {
    const one = await page(a, b, 0);
    const total = one.pageInfo.countTotal;
    if (total > 3000 && b > a) { const mid = Math.floor((a + b) / 2); await walk(a, mid); await walk(mid + 1, b); return; }
    const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => page(a, b, 1000 * (i + 1))));
    for (const x of [one, ...rest].flatMap((r) => r.items)) { const k = x.data.liquidator.toLowerCase(); if (!(first[k] <= x.timestamp)) first[k] = x.timestamp; }
  };
  await walk(1_704_067_200, to - 1); // Morpho Blue went live in January 2024
  return first;
}
