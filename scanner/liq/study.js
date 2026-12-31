// Runs steps 1 to 5 for one chain and writes data/liq/results-<chain>.json.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toFunctionSelector } from 'viem';
import { chains } from '../core.js';
import { nyseSession } from '../session.js';
import { collect, history, MORPHO } from './collect.js';
import { isSelf } from './filters.js';
import { afterPayment, bonusFactor, impliedPrice, MIN_DELAY, winnable } from './math.js';
import { delays, slim, slimBlock, TRANSFER } from './measure.js';
import { keptProfit, swapPools } from './kept.js';
import { inCrash } from './newcomers.js';
import { filterMarkets, multicall } from './oracles.js';
import { blockMoves, ETH, otherCalls, paymentUsd, sameMoves, sidePayments, slimPlain } from './payments.js';
import { kinds } from './kinds.js';
import { profitableDelays } from './profitable.js';
import { Quoter } from './quoter.js';
import { BudgetError, budget, Cache, DIR, hex, http, pool, Rpc } from './rpc.js';

export const END = Date.UTC(2026, 11, 30, 18) / 1000; // the window is fixed, so a rerun sees the same events
export const DAYS = 60;
export const START = END - DAYS * 86_400;
export const LIQUIDATE = '0xa4946ede45d0c6f06a0f5ce92c9ad3b4751452d2fe0e25010783bcab57a67e41';
const CHUNK = 300; // blocks measured together. Must stay fixed, because it decides how requests are grouped in the cache
const LARGE_USD = 5_000;

export const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/// First block at or after a timestamp.
export async function blockAt(rpc, ts, lo, hi) {
  while (lo < hi) {
    const m = Math.floor((lo + hi) / 2);
    const b = await rpc.request('eth_getBlockByNumber', [hex(m), false], { slim: slimBlock });
    if (Number(b.timestamp) >= ts) hi = m; else lo = m + 1;
  }
  return lo;
}
const RANGE = { ethereum: [[26_290_000, 26_350_000], [26_730_000, 26_748_000]], base: [[53_330_000, 53_350_000], [77_310_000, 77_325_000]], robinhood: [[102_730_000, 102_760_000], [149_940_000, 149_952_000]] };

/// Hourly dollar prices from DefiLlama, as a function of time.
export async function priceSeries(id) {
  const points = [];
  for (let t = START - 7200; t < END; t += 400 * 3600) {
    const r = await http(`https://coins.llama.fi/chart/${id}?start=${t}&span=400&period=1h&searchWidth=1800`);
    points.push(...(Object.values(r.coins ?? {})[0]?.prices ?? []));
  }
  points.sort((a, b) => a.timestamp - b.timestamp);
  return (ts) => {
    let best = null;
    for (const p of points) { if (best && Math.abs(p.timestamp - ts) > Math.abs(best.timestamp - ts)) break; best = p; }
    return best && Math.abs(best.timestamp - ts) < 6 * 3600 ? best.price : null;
  };
}

const word = (data, i) => BigInt(`0x${data.slice(2 + 64 * i, 66 + 64 * i)}`);
export const fromLog = (l) => ({ tx: l.transactionHash, logIndex: Number(l.logIndex), block: Number(l.blockNumber), market: l.topics[1], liquidator: `0x${l.topics[2].slice(26)}`, borrower: `0x${l.topics[3].slice(26)}`,
  repaidAssets: word(l.data, 0).toString(), repaidShares: word(l.data, 1).toString(), seizedAssets: word(l.data, 2).toString(), badDebtAssets: word(l.data, 3).toString(), badDebtShares: word(l.data, 4).toString() });
export const same = (x) => [x.tx, x.market, x.borrower, x.liquidator, x.repaidAssets, x.repaidShares, x.seizedAssets, x.badDebtAssets, x.badDebtShares].join().toLowerCase();

/// Step 1. The chain's own logs are the source. The API adds the market details and is compared with them.
export async function events(chain, rpc) {
  const id = chains[chain].chainId;
  const api = await collect(id, START, END);
  const [lo, hi] = RANGE[chain];
  const [first, end] = [await blockAt(rpc, START, ...lo), await blockAt(rpc, END, ...hi)];
  const logs = (await rpc.logs({ address: MORPHO[chain], topics: [LIQUIDATE] }, first, end - 1)).map(fromLog);
  const known = new Map(api.events.map((x) => [same(x), x]));
  const onChain = new Set(logs.map(same));
  const markets = new Map(api.events.map((x) => [x.market, x.m]));
  const missingMarket = [];
  const rows = logs.map((l) => { const a = known.get(same(l)); const m = markets.get(l.market); if (!m) missingMarket.push(l.market); return { ...l, ts: a?.ts ?? null, m }; });
  const check = { api: api.events.length, apiCount: api.expected, chain: logs.length, onlyChain: logs.filter((l) => !known.has(same(l))).length, onlyApi: [...known.keys()].filter((k) => !onChain.has(k)).length, noMarket: missingMarket.length, first, last: end - 1 };
  return { rows: rows.filter((x) => x.m), check, end: end - 1 };
}

/// Takes random events and compares every field with the receipt that Alchemy returns.
export async function spotCheck(rpc, rows, n = 20) {
  let seed = 20261230;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const picks = Array.from({ length: Math.min(n, rows.length) }, () => rows[Math.floor(rnd() * rows.length)]);
  let ok = 0;
  for (const x of picks) {
    const r = await rpc.request('eth_getTransactionReceipt', [x.tx], { via: 'main', tag: 'alchemy' });
    if (r.logs.some((l) => l.topics[0] === LIQUIDATE && l.address.toLowerCase() === MORPHO[rpc.chain].toLowerCase() && same(fromLog(l)) === same(x))) ok++;
  }
  return { asked: picks.length, ok };
}

/// Reads position, market and oracle price of random events again on Alchemy and compares them with the bytes used.
async function sourceCheck(rpc, rows) {
  if (!rpc.free.length) return null; // everything came from Alchemy already
  const picks = Array.from({ length: Math.min(40, rows.length) }, (_, i) => rows[Math.floor(((i + 0.5) * rows.length) / 40)]);
  const same = await pool(picks, 4, async (x) => {
    const calls = [[MORPHO[rpc.chain], `0x93c52062${x.market.slice(2)}${x.borrower.slice(2).padStart(64, '0')}`], [MORPHO[rpc.chain], `0x5c60e39a${x.market.slice(2)}`], [x.m.oracle.address, '0xa035b1fe']];
    const [a, b] = await Promise.all([multicall(rpc, calls, x.block - 1), multicall(rpc, calls, x.block - 1, { via: 'main', tag: 'alchemy' })]);
    return JSON.stringify(a) === JSON.stringify(b);
  });
  return { asked: picks.length, ok: same.filter(Boolean).length };
}

/// Gives every event its time and its dollar amounts. The stablecoin counts as one dollar, everything else is looked up by
/// the hour. Returns the price of ETH as a function of time.
export async function priceRows(chain, rpc, rows) {
  const cfg = chains[chain];
  const usdOf = new Map();
  for (const a of new Set(rows.map((x) => x.m.loanAsset.address))) usdOf.set(a, a.toLowerCase() === cfg.tokens[cfg.stable].toLowerCase() ? () => 1 : await priceSeries(`${chain}:${a}`));
  const ethUsd = await priceSeries('coingecko:ethereum');
  for (const x of rows) {
    x.ts ??= Number((await rpc.request('eth_getBlockByNumber', [hex(x.block), false], { slim: slimBlock })).timestamp);
    const usd = usdOf.get(x.m.loanAsset.address)(x.ts);
    x.usd = usd;
    x.repaidUsd = usd === null ? null : (Number(x.repaidAssets) / 10 ** x.m.loanAsset.decimals) * usd;
    x.badDebtUsd = usd === null ? null : (Number(x.badDebtAssets) / 10 ** x.m.loanAsset.decimals) * usd;
    x.bonusUsd = usd === null ? null : x.repaidUsd * (Number(bonusFactor(BigInt(x.m.lltv))) / 1e18 - 1);
  }
  return ethUsd;
}

/// Block of the last liquidation of a market.
export const lastBlock = (rows) => { const m = new Map(); for (const x of rows) m.set(x.market, Math.max(m.get(x.market) ?? 0, x.block)); return (id) => m.get(id); };

/// Every market with its number of events and, for the ones left out, the repaid value and the full bonus in dollars.
export async function marketList(chain, rpc, all, markets, excluded) {
  const out = all.filter((x) => excluded[x.market]).map((x) => ({ ...x }));
  await priceRows(chain, rpc, out);
  return markets.map((m) => {
    const ev = all.filter((x) => x.market === m.marketId);
    const left = out.filter((x) => x.market === m.marketId);
    const total = (f) => left.reduce((s, x) => s + (x[f] ?? 0), 0);
    return { id: m.marketId, pair: `${m.collateralAsset?.symbol}/${m.loanAsset.symbol}`, listed: m.listed, lltv: Number(m.lltv) / 1e18, events: ev.length, repaid: ev.reduce((s, x) => s + Number(x.repaidAssets), 0) / 10 ** m.loanAsset.decimals,
      ...(excluded[m.marketId] && { repaidUsd: total('repaidUsd'), bonusUsd: total('bonusUsd'), unpriced: left.filter((x) => x.repaidUsd === null).length, borrowers: Object.fromEntries([...new Set(left.map((x) => x.borrower.toLowerCase()))].map((b) => [b, left.reduce((s, x) => s + (x.borrower.toLowerCase() === b ? x.repaidUsd ?? 0 : 0), 0)])) }), excluded: excluded[m.marketId] ?? null };
  });
}

/// Hourly prices of every token that moved in these transactions: address -> [price(ts), decimals]. Tokens without a price are left out.
async function tokenPrices(chain, rpc, rows) {
  const tokens = new Set();
  await pool([...new Set(rows.map((x) => x.tx))], 40, async (t) => {
    const r = await rpc.request('eth_getTransactionReceipt', [t], { slim });
    for (const [a, topics] of r.logs) if (topics[0] === TRANSFER && topics.length === 3) tokens.add(a.toLowerCase());
  });
  const list = [...tokens].sort();
  const known = {};
  for (let i = 0; i < list.length; i += 50) Object.assign(known, (await http(`https://coins.llama.fi/prices/current/${list.slice(i, i + 50).map((a) => `${chain}:${a}`).join(',')}`)).coins);
  const out = new Map();
  await pool(Object.entries(known).filter(([, v]) => v.decimals !== undefined && v.confidence >= 0.9), 2, async ([id, v]) => out.set(id.split(':')[1].toLowerCase(), [await priceSeries(id), v.decimals]));
  say(chain, `${tokens.size} tokens moved, ${out.size} have a price`);
  return out;
}

/// Was the price update inside the liquidator's own transaction? facts come from filterMarkets.
export const bringsPrice = (x, receipt, facts) => {
  const sources = new Set(facts.get(x.m.oracle.address.toLowerCase()).reads.filter((q) => !q.isToken && !q.isPool).map((q) => q.address));
  return receipt.logs.some((l) => sources.has(l[0].toLowerCase()));
};

/// calmFirst measures the days outside the crash first. trace reads the ETH transfers that left no log, and
/// charges the winner with what the block builder got.
export async function run(chain, { minutes = 1e9, calmFirst = false, trace = false, strict = { tokens: trace, shared: trace }, others = {}, onlyOthers = false } = {}) {
  const until = Date.now() + minutes * 60_000;
  const rpc = new Rpc(chain);
  const cfg = chains[chain];
  const { rows: all, check, end } = await events(chain, rpc);
  say(chain, 'events', JSON.stringify(check));
  const spot = await spotCheck(rpc, all).catch((e) => ({ error: e.message }));
  say(chain, 'random events confirmed on Alchemy', JSON.stringify(spot));

  const markets = [...new Map(all.map((x) => [x.market, x.m])).values()];
  const { excluded, facts } = await filterMarkets(chain, rpc, markets, end, lastBlock(all));
  const described = await marketList(chain, rpc, all, markets, excluded);
  const rowsIn = all.filter((x) => !excluded[x.market] && x.m.collateralAsset);
  say(chain, `markets ${markets.length}, excluded ${Object.keys(excluded).length}, events left ${rowsIn.length}`);

  // Stock tokens have uiMultiplier(), a split factor. Coinbase's wrapped coins (cb...) have it too and are not stocks.
  const coins = [...new Map(rowsIn.map((x) => [x.m.collateralAsset.address, x.m.collateralAsset.symbol])).entries()];
  const split = await multicall(rpc, coins.map(([a]) => [a, toFunctionSelector('uiMultiplier()')]), end);
  const stocks = new Set(coins.filter(([, sym], i) => split[i] && !sym.startsWith('cb')).map(([a]) => a));
  say(chain, `stock collateral: ${coins.filter(([a]) => stocks.has(a)).map(([, sym]) => sym).join(', ') || 'none'}`);

  const ethUsd = await priceRows(chain, rpc, rowsIn);

  // With traces the winner's money is followed in every token that moved, not only the loan, the collateral and ETH.
  const extra = [strict, ...Object.values(others)].some((o) => o.tokens) ? await tokenPrices(chain, rpc, rowsIn) : new Map();
  const priced = { on: strict.tokens };
  const known = (token, ts) => { if (!priced.on) return null; const e = extra.get(token); const p = e?.[0](ts); return p ? p / 10 ** e[1] : null; };

  // For payments: a token without a price gives null, never zero.
  const strictUsd = (x, token) => {
    const is = (a) => token === a.toLowerCase();
    if (is(cfg.tokens[cfg.stable])) return 1e-6;
    if (is(cfg.tokens[cfg.native])) { const e = ethUsd(x.ts); return e === null ? null : e / 1e18; }
    if (is(x.m.loanAsset.address)) return x.usd === null ? null : x.usd / 10 ** x.m.loanAsset.decimals;
    return known(token, x.ts);
  };

  // Measure by block, the blocks with the most repaid value first.
  const perBlock = new Map();
  for (const x of rowsIn) {
    if (!perBlock.has(x.block)) perBlock.set(x.block, []);
    perBlock.get(x.block).push(x);
  }
  const worth = (list) => list.reduce((s, x) => s + (x.repaidUsd ?? 0), 0);
  const late = (l) => (calmFirst && inCrash(l[0].ts) ? 1 : 0);
  const order = [...perBlock.values()].sort((a, b) => late(a) - late(b) || worth(b) - worth(a) || a[0].block - b[0].block);

  const quoter = new Quoter(chain, rpc, [...new Map(rowsIn.flatMap((x) => [x.m.loanAsset, x.m.collateralAsset]).map((t) => [t.address, t])).values()], end);
  await quoter.start();
  const hist = await history(cfg.chainId, END);
  const done = [];
  const cached = new Map();
  let stopped = null;
  let sources = null;
  let wallets = [];
  let funderOf = [];
  const save = (list = done, name = `results-${chain}`, who = [wallets, funderOf]) => {
    const out = list.map((x) => ({ tx: x.tx, logIndex: x.logIndex, block: x.block, ts: x.ts, market: x.market, pair: `${x.m.collateralAsset.symbol}/${x.m.loanAsset.symbol}`, collateral: x.m.collateralAsset.address, lltv: Number(x.m.lltv) / 1e18, listed: x.m.listed,
      liquidator: x.liquidator, from: x.from, borrower: x.borrower, self: x.self, repaidUsd: x.repaidUsd, bonusUsd: x.bonusUsd, badDebtUsd: x.badDebtUsd, gasUsd: x.gasUsd, tipUsd: x.tipUsd, netUsd: x.netUsd, seenUsd: x.seenUsd,
      delay: x.delay, capped: x.capped, trigger: x.trigger, sameTx: x.sameTx, paused: x.paused, session: x.session, stock: x.stock, win: x.win, early: x.early, crowd: x.crowd, bidUsd: x.bidUsd, paysGas: x.paysGas, pools: x.pools, others: x.others, gap: x.gap, rest: x.rest, held: x.held, swaps: x.swaps, paidDelay: x.paidDelay, paidNet: x.paidNet, openDelay: x.openDelay, openNet: x.openNet, implied: x.implied?.toString() ?? null,
      to: trace ? cached.get(x.tx)?.to : undefined, payUsd: x.payUsd, payUnknown: x.payUnknown, sideUsd: x.sideUsd, dark: x.dark, realUsd: x.realUsd, usable: x.usable }));
    const res = { chain, check, spot, sources, ...(trace && { replayed, builders: builders.size }), stopped, start: START, end: END, keptEvents: rowsIn.length, keptRepaidUsd: worth(rowsIn), doneRepaidUsd: worth(done), unpriced: rowsIn.filter((x) => x.usd === null).length,
      markets: described,
      firstSeen: hist, firstBlock: check.first, lastBlock: check.last, wallets: who[0], funderOf: who[1], ethUsd: Object.fromEntries(Array.from({ length: DAYS + 1 }, (_, i) => [new Date((START + i * 86_400) * 1000).toISOString().slice(0, 10), ethUsd(Math.min(END, START + i * 86_400))])), events: out };
    writeFileSync(join(DIR, `${name}.json`), JSON.stringify(res));
    return res;
  };
  // Fee recipients of all studied blocks. Winners also pay a builder at an address that is not the one of this block.
  const blocks = new Map();
  if (trace) await pool([...perBlock.keys()], 8, async (b) => blocks.set(b, await rpc.request('eth_getBlockByNumber', [hex(b), true], { slim: slimPlain, tag: 'calls' })));
  const builders = new Set([...blocks.values()].map((b) => b.miner));
  const moves = new Map();
  const lostBlocks = []; // payments in these stay unknown, and the next run asks again
  const replayed = { asked: 0, ok: 0 };
  try {
    for (let i = 0; i < order.length; i += CHUNK) {
      if (Date.now() > until) { stopped = 'time limit'; break; }
      const rows = order.slice(i, i + CHUNK).flat();
      await measure(rows);
      done.push(...rows);
      if (lostBlocks.length) say(chain, `ETH transfers of ${lostBlocks.length} blocks could not be read`);
      if (!onlyOthers) save(); // a stopped run still leaves a usable result
      const n = done.length;
      say(chain, `${n}/${rowsIn.length} events, ${((100 * worth(done)) / worth(rowsIn)).toFixed(1)}% of repaid value, ${Math.round(budget.used)} CU today, free lanes ${rpc.free.map((l) => `${l.ok}/${l.slow}`).join(' ')}`);
    }
  } catch (e) {
    if (!(e instanceof BudgetError)) throw e;
    stopped = e.message;
  }
  budget.save();

  async function measure(rows) {
    const txs = [...new Set(rows.map((x) => x.tx))];
    const receipts = new Map();
    const heads = new Map();
    await Promise.all([
      pool(txs, 40, async (t) => receipts.set(t, await rpc.request('eth_getTransactionReceipt', [t], { slim }))),
      pool([...new Set(rows.map((x) => x.block))], 20, async (b) => heads.set(b, await rpc.request('eth_getBlockByNumber', [hex(b), false], { slim: slimBlock }))),
    ]);
    for (const x of rows) { x.from = receipts.get(x.tx).from; x.self = isSelf(x); }
    const mine = rows.filter((x) => !x.self);
    const paid = new Map();
    if (trace) {
      const real = [...new Map(mine.map((x) => [x.tx, { tx: x.tx, block: x.block, ts: x.ts, from: x.from, index: Number(receipts.get(x.tx).index) }])).values()];
      const mined = new Map([...new Set(real.map((t) => t.block))].map((b) => [b, blocks.get(b)]));
      const others = otherCalls(real, mined);
      await pool([...mined.keys()], 8, async (b) => {
        const all = await blockMoves(rpc, b);
        if (!all) lostBlocks.push(b);
        for (const h of [...real.filter((t) => t.block === b).map((t) => t.tx), ...others.filter((o) => o.block === b).map((o) => o.hash)]) moves.set(h, all && (all.get(h) ?? []));
      });
      for (const t of real) { // some transactions were also replayed on a public node, to check the first source
        const k = Cache.key(['debug_traceTransaction', [t.tx, { tracer: 'callTracer' }]]);
        if (rpc.cache.has(k) && moves.get(t.tx)) { replayed.asked++; if (sameMoves(rpc.cache.get(k).ok, moves.get(t.tx))) replayed.ok++; }
      }
      const side = sidePayments(real, mined, builders, others, moves);
      for (const t of real) {
        const x = mine.find((y) => y.tx === t.tx);
        paid.set(t.tx, paymentUsd({ moves: moves.get(t.tx), receipt: receipts.get(t.tx), block: blocks.get(t.block), side: side.get(t.tx), builders, ethUsd: ethUsd(t.ts), price: (a) => strictUsd(x, a) }));
      }
    }

    // Delay and trigger, once per position and block.
    const items = new Map();
    for (const x of mine) {
      const k = `${x.block}|${x.market}|${x.borrower}`;
      const at = items.get(k);
      const seized = BigInt(x.seizedAssets);
      if (!at || seized > at.seized) items.set(k, { block: x.block, m: x.m, borrower: x.borrower, seized, repaid: BigInt(x.repaidAssets) });
      x.item = k;
    }
    await delays(rpc, chain, [...items.values()]);

    // Seized collateral is sold per transaction, because that is how it was sold.
    const sales = new Map();
    for (const x of mine) {
      const k = `${x.tx}|${x.m.collateralAsset.address}|${x.m.loanAsset.address}`;
      const s = sales.get(k) ?? { block: x.block, m: x.m, seized: 0n, value: 0 };
      s.seized += BigInt(x.seizedAssets);
      s.value += (x.repaidUsd ?? 0) + (x.bonusUsd ?? 0);
      sales.set(k, s);
      x.sale = k;
    }
    await pool([...sales.values()], 40, async (s) => {
      try { s.out = await quoter.sell(s.m.collateralAsset.address, s.m.loanAsset.address, s.seized, BigInt(s.block - 1), s.value >= LARGE_USD); } catch (e) { if (e instanceof BudgetError) throw e; s.out = null; }
    });

    const repaidPerTx = new Map();
    for (const x of mine) repaidPerTx.set(x.tx, (repaidPerTx.get(x.tx) ?? 0) + (x.repaidUsd ?? 0));
    const count = new Map();
    for (const x of mine) count.set(x.tx, (count.get(x.tx) ?? 0) + 1);
    for (const x of mine) {
      const r = receipts.get(x.tx);
      const item = items.get(x.item);
      const s = sales.get(x.sale);
      const part = repaidPerTx.get(x.tx) > 0 ? x.repaidUsd / repaidPerTx.get(x.tx) : 1 / count.get(x.tx);
      const eth = ethUsd(x.ts);
      const gasWei = BigInt(r.gasUsed) * BigInt(r.price) + BigInt(r.l1Fee ?? 0);
      const tipWei = BigInt(r.gasUsed) * (BigInt(r.price) > BigInt(heads.get(x.block).baseFee ?? 0) ? BigInt(r.price) - BigInt(heads.get(x.block).baseFee ?? 0) : 0n);
      x.gasUsd = (Number(gasWei) / 1e18) * eth * part;
      x.tipUsd = (Number(tipWei) / 1e18) * eth * part;
      if (trace) { const p = paid.get(x.tx); x.payUnknown = p.unknown; x.sideUsd = p.unknown ? null : p.side * part; x.payUsd = p.unknown ? null : (p.inside + p.side) * part; }
      const scale = 10 ** x.m.loanAsset.decimals;
      const outShare = s.out === null || s.seized === 0n ? null : (Number(s.out) / scale) * (Number(x.seizedAssets) / Number(s.seized));
      x.quoted = outShare !== null;
      x.netUsd = outShare === null || x.usd === null ? null : afterPayment(chain, (outShare - Number(x.repaidAssets) / scale) * x.usd - x.gasUsd, x);
      x.delay = item.delay;
      x.capped = item.capped;
      x.trigger = item.trigger;
      x.paused = item.before?.paused ?? null;
      x.sameTx = bringsPrice(x, r, facts);
      x.implied = impliedPrice(BigInt(x.repaidAssets), BigInt(x.seizedAssets), BigInt(x.m.lltv));
      x.session = nyseSession(x.ts * 1000);
      x.stock = stocks.has(x.m.collateralAsset.address);
      x.win = winnable(chain, x.netUsd, x.delay);
    }
    // Many liquidations in one block sell into the same pools. Here they all share the price of one combined sale.
    const crowds = new Map();
    for (const x of mine.filter((y) => y.win)) crowds.set(`${x.block}|${x.m.collateralAsset.address}|${x.m.loanAsset.address}`, null);
    await pool([...crowds.keys()], 20, async (k) => {
      const list = mine.filter((x) => `${x.block}|${x.m.collateralAsset.address}|${x.m.loanAsset.address}` === k);
      const seized = list.reduce((t, x) => t + BigInt(x.seizedAssets), 0n);
      const out = await quoter.sell(list[0].m.collateralAsset.address, list[0].m.loanAsset.address, seized, BigInt(list[0].block - 1), true).catch((e) => { if (e instanceof BudgetError) throw e; return null; });
      if (out === null) return;
      for (const x of list) x.crowd = afterPayment(chain, ((Number(out) * (Number(x.seizedAssets) / Number(seized)) - Number(x.repaidAssets)) / 10 ** x.m.loanAsset.decimals) * x.usd - x.gasUsd, x);
    });
    // Was it already worth taking when a newcomer would have had to act? Same sale, that many blocks earlier.
    await pool(mine.filter((x) => x.win), 20, async (x) => {
      const block = BigInt(x.block - 1 - MIN_DELAY[chain]);
      const out = await quoter.sell(x.m.collateralAsset.address, x.m.loanAsset.address, BigInt(x.seizedAssets), block, x.repaidUsd >= LARGE_USD).catch((e) => { if (e instanceof BudgetError) throw e; return null; });
      x.early = out === null ? null : afterPayment(chain, (Number(out - BigInt(x.repaidAssets)) / 10 ** x.m.loanAsset.decimals) * x.usd - x.gasUsd, x);
    });
  }

  // Profit kept, once all transactions are known, because shared addresses give away who is who.
  const [st, nat] = [cfg.tokens[cfg.stable].toLowerCase(), cfg.tokens[cfg.native].toLowerCase()];
  const tokenUsd = (x, token) => {
    if (token === x.m.collateralAsset.address.toLowerCase() && (x.implied !== null || (token !== st && token !== nat))) return x.implied === null ? null : (Number(x.implied) / 10 ** (36 + x.m.loanAsset.decimals)) * (x.usd ?? 0);
    if (token === st) return 1e-6;
    if (token === nat) return ethUsd(x.ts) / 1e18;
    if (token === x.m.loanAsset.address.toLowerCase()) return (x.usd ?? 0) / 10 ** x.m.loanAsset.decimals;
    if (token === ETH) return ethUsd(x.ts) / 1e18;
    return known(token, x.ts);
  };
  const real = done.filter((x) => !x.self);
  await pool([...new Set(real.map((x) => x.tx))], 40, async (t) => cached.set(t, await rpc.request('eth_getTransactionReceipt', [t], { slim })));
  // What the pools pay for about $1,000 of the collateral at the end of the liquidation block, per raw unit.
  const smallSale = new Map();
  const market = (x, oracle) => {
    const k = `${x.block}|${x.m.collateralAsset.address}|${x.m.loanAsset.address}`;
    if (!smallSale.has(k)) smallSale.set(k, (async () => {
      const some = BigInt(Math.floor(1000 / oracle));
      const out = some > 0n && x.usd ? await quoter.sell(x.m.collateralAsset.address, x.m.loanAsset.address, some, BigInt(x.block), false).catch((e) => { if (e instanceof BudgetError) throw e; return null; }) : null;
      const p = out === null ? null : (Number(out) / 10 ** x.m.loanAsset.decimals * x.usd) / Number(some);
      return p !== null && p > 0.9 * oracle && p < 1.1 * oracle ? p : null; // anything else is a dead pool, not a price
    })());
    return smallSale.get(k);
  };
  // A quote counts as usable when a small sale at the same moment pays about the oracle price. In a fixed order, because the
  // first event that asks decides how much that small sale is.
  if (trace) await Promise.all(real.map(async (x) => { const p = tokenUsd(x, x.m.collateralAsset.address.toLowerCase()); x.usable = x.quoted && x.usd !== null && !!p && (await market(x, p)) !== null; }));
  const kindsOf = kinds(chain, rpc, end);
  const first = new Map(smallSale); // every way of counting starts from the same small sales
  const keep = (rows, how) => { priced.on = how.tokens; smallSale.clear(); for (const [k, v] of first) smallSale.set(k, v); return keptProfit(rpc, rows, (t) => cached.get(t), { morpho: MORPHO[chain], weth: cfg.tokens[cfg.native], price: tokenUsd, ethUsd, market, strict: how, kindsOf, ...(trace && { moves: (t) => moves.get(t), builders }), ...(how.shared && { codeOf: (a) => rpc.request('eth_getCode', [a, hex(Math.max(...real.map((x) => x.block)))]) }) }); };
  // The same with other rules for who the winner is, each in its own file next to the results.
  for (const [name, how] of Object.entries(others)) {
    const rows = done.map((x) => ({ ...x }));
    const f = await keep(rows.filter((x) => !x.self), how);
    save(rows, `kept-${chain}-${name}`, [[...f.wallets].map(([w, l]) => [w, [...l]]), [...f.funder]]);
    say(chain, `kept profit, ${name}, done`);
  }
  if (onlyOthers) { budget.save(); return null; }
  const found = await keep(real, strict);
  const covered = quoter.covered();
  const traded = new Map([...cached].map(([t, r]) => { const l = [...swapPools(r)]; return [t, [l.length, l.filter((a) => !covered.has(a)).length]]; }));
  for (const x of real) x.swaps = traded.get(x.tx); // pools used, and how many of them the quotes do not know
  wallets = [...found.wallets].map(([w, l]) => [w, [...l]]);
  funderOf = [...found.funder];
  save();
  say(chain, 'kept profit done');
  try { await profitableDelays(rpc, quoter, chain, real, LARGE_USD, say); } catch (e) { if (!(e instanceof BudgetError)) throw e; stopped = e.message; }
  say(chain, `profitable delay done, ${quoter.missed} quotes without an answer from any endpoint`);
  sources = await sourceCheck(rpc, done).catch((e) => ({ error: e.message }));
  say(chain, 'state compared with Alchemy', JSON.stringify(sources));
  const res = save();
  say(chain, `done${stopped ? `, stopped early: ${stopped}` : ''}. ${Math.round(budget.used)} CU used today`);
  return res;
}
