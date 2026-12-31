// Stage 1 of the Ethereum study: is there enough bonus, spread over enough liquidators, to look any further?
import { MORPHO } from './collect.js';
import { isSelf } from './filters.js';
import { topShare } from './math.js';
import { slim } from './measure.js';
import { daysBetween, group, inCrash } from './newcomers.js';
import { filterMarkets } from './oracles.js';
import { hex, pool } from './rpc.js';
import { bringsPrice, END, events, fromLog, lastBlock, LIQUIDATE, priceRows, same, say, spotCheck, START } from './study.js';

export const CU = { stage1: 1_000, stage2: 400_000 };
export const CALM_DAYS = daysBetween(START, END, true);
export const monthly = (usd) => (usd * 30) / CALM_DAYS;
const total = (l, f) => l.reduce((s, x) => s + (f(x) ?? 0), 0);

/// Does the API know every event the chain logged in these block ranges? Both lists hold { block, tx, logIndex, ... }.
export function completeness(api, ranges) {
  const known = new Set(api.map(same));
  const rows = ranges.map(({ from, to, logs }) => {
    const seen = new Set(logs.map(same));
    const mine = api.filter((x) => x.block >= from && x.block <= to);
    return { from, to, chain: logs.length, api: mine.length, missing: logs.filter((l) => !known.has(same(l))).length, extra: mine.filter((x) => !seen.has(same(x))).length };
  });
  return { rows, ok: rows.every((r) => r.missing === 0 && r.extra === 0) };
}

/// Block ranges that a fixed seed picks, so a rerun checks the same ones.
export function randomRanges(first, last, n, size, seed = 20261231) {
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  return Array.from({ length: n }, () => { const from = first + Math.floor(rnd() * (last - first - size + 2)); return { from, to: from + size - 1 }; });
}

/// Share of the gross bonus that the three largest addresses and the three largest operators hold.
export function bonusShares(rows, groups) {
  const by = new Map();
  for (const x of rows) { const k = x.liquidator.toLowerCase(); by.set(k, (by.get(k) ?? 0) + (x.bonusUsd ?? 0)); }
  return { address: topShare([...by.values()], 3), operator: topShare(groups.map((g) => total(g, (a) => by.get(a))), 3) };
}

/// Both must hold. An unknown share does not hold.
export function stage1Gate({ bonusMonth, shares }) {
  const values = Object.values(shares);
  const worst = values.length && values.every((x) => x !== null) ? Math.max(...values) : null;
  const checks = [
    { ok: bonusMonth > 1000, id: 'bonus', value: bonusMonth },
    { ok: worst !== null && worst < 0.9, id: 'top3', value: worst },
  ];
  return { go: checks.every((c) => c.ok), checks };
}

export async function stage1(rpc) {
  const chain = 'ethereum';
  const code = await rpc.request('eth_getCode', [MORPHO.ethereum, hex(26_314_395)]);
  const owner = await rpc.request('eth_call', [{ to: MORPHO.ethereum, data: '0x8da5cb5b' }, hex(26_314_395)]);
  const { rows: all, check, end } = await events(chain, rpc);
  const ranges = await pool(randomRanges(check.first, check.last, 3, 10_000), 3, async (r) => ({ ...r, logs: (await rpc.request('eth_getLogs', [{ address: MORPHO.ethereum, topics: [LIQUIDATE], fromBlock: hex(r.from), toBlock: hex(r.to) }], { via: 'check', tag: 'check' })).map(fromLog) }));
  const complete = completeness(all, ranges);
  if (!complete.ok || check.onlyChain || check.onlyApi) throw new Error(`the API and the chain do not agree: ${JSON.stringify({ check, complete })}`);
  const spot = await spotCheck(rpc, all, 10);
  if (spot.ok !== spot.asked) throw new Error(`only ${spot.ok} of ${spot.asked} random events match their receipt`);
  say(chain, 'events', JSON.stringify(check), 'random events', JSON.stringify(spot));

  const markets = [...new Map(all.map((x) => [x.market, x.m])).values()];
  const { excluded, facts } = await filterMarkets(chain, rpc, markets, end, lastBlock(all));
  const rows = all.filter((x) => !excluded[x.market] && x.m.collateralAsset);
  await priceRows(chain, rpc, rows);
  const receipts = new Map();
  await pool([...new Set(rows.map((x) => x.tx))], 40, async (t) => receipts.set(t, await rpc.request('eth_getTransactionReceipt', [t], { slim })));
  for (const x of rows) { const r = receipts.get(x.tx); x.from = r.from; x.to = r.to; x.self = isSelf(x); x.sameTx = bringsPrice(x, r, facts); }
  const calm = rows.filter((x) => !x.self && !inCrash(x.ts));
  // Grouped over the whole window, so a link seen in the crash also counts in the calm period.
  const { groups, links } = await group(rpc, { events: rows }, end, { free: true });
  const shares = bonusShares(calm, groups);
  const bonus = total(calm, (x) => x.bonusUsd);
  const gate = stage1Gate({ bonusMonth: monthly(bonus), shares });
  return { morpho: { size: (code.length - 2) / 2, owner: `0x${owner.slice(26)}` }, check, complete, spot, markets, excluded, all, rows, calm, groups, links, shares, bonus, gate, facts, receipts, end };
}
