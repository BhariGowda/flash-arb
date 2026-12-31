// What addresses that started inside the window really earned, one row per operator.
import { Cache, hex, pool } from './rpc.js';
import { MORPHO } from './collect.js';
import { direct } from './math.js';
import { slim, TRANSFER } from './measure.js';

const SQD = { base: 'https://portal.sqd.dev/datasets/base-mainnet/finalized-stream', ethereum: 'https://portal.sqd.dev/datasets/ethereum-mainnet/finalized-stream' };
const SERVICE_NONCE = 2000; // a funder that sent more transactions than this is taken for an exchange or a bridge
const SLICE = 4500; // blocks the archive answers in one go, 15 minutes
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const low = (a) => a.toLowerCase();

/// Runtime bytecode with pushed constants of 5 bytes and more blanked and the compiler metadata cut off.
export function shape(code) {
  const b = Buffer.from(code.slice(2), 'hex');
  const meta = b.length > 2 ? b.readUInt16BE(b.length - 2) + 2 : 0;
  const end = meta < b.length ? b.length - meta : b.length;
  let out = '';
  for (let i = 0; i < end; i++) {
    out += b[i].toString(16).padStart(2, '0');
    const n = b[i] >= 0x60 && b[i] <= 0x7f ? b[i] - 0x5f : 0;
    out += n >= 5 ? '#' : b.subarray(i + 1, i + 1 + n).toString('hex');
    i += n;
  }
  return out;
}

export function quantile(xs, q) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const at = (s.length - 1) * q;
  return s[Math.floor(at)] + (s[Math.ceil(at)] - s[Math.floor(at)]) * (at % 1);
}

/// Evenly spaced slices of a block range, and how much each one stands for.
export function plan(from, to, n) {
  const all = Math.ceil((to - from + 1) / SLICE);
  if (all <= n) return Array.from({ length: all }, (_, i) => ({ from: from + i * SLICE, to: Math.min(to, from + (i + 1) * SLICE - 1), weight: 1 }));
  const step = (to - from + 1) / n;
  return Array.from({ length: n }, (_, i) => { const at = Math.floor(from + (i + 0.5) * step - SLICE / 2); return { from: at, to: at + SLICE - 1, weight: step / SLICE }; });
}

/// Transactions sent to these contracts, failed ones included, from SQD's free archive. The archive is too busy to
/// read the whole window on Base, so this is a sample there. With full every block of the parts is read. Returns [contract, timestamp, ok, fee in ETH, hash, weight].
export async function callsTo(contracts, senders, parts, say = () => {}, { chain = 'base', full = false } = {}) {
  const cache = new Cache('sqd');
  let n = 0;
  // An answer for more contracts holds the answer for fewer of them, and the archive is slow. So the lists asked before are kept.
  const lists = Cache.key(['lists', chain, senders]);
  const [mine, sent] = [new Set(contracts), new Set(senders)];
  const asked = cache.has(lists) ? cache.get(lists) : [];
  const wider = asked.filter((l) => l.length > contracts.length && contracts.every((a) => l.includes(a)));
  if (!wider.length && !asked.some((l) => l.join() === contracts.join())) cache.set(lists, [...asked, contracts]);
  const got = await pool(parts, 4, async (p) => {
    const at = (list) => Cache.key(['part', list, senders, p.from, p.to]);
    const from = [contracts, ...wider].find((list) => cache.has(at(list))) ?? contracts;
    if (!cache.has(at(from))) { cache.set(at(from), await slice(contracts, senders, p.from, p.to, chain, full)); }
    say(++n, parts.length);
    const { rows: all, covered } = cache.get(at(from));
    const rows = from === contracts ? all : all.filter(([who]) => mine.has(who) || sent.has(who));
    return rows.map((r) => [...r, (p.weight * (p.to - p.from + 1)) / covered]);
  });
  return got.flat();
}

// Base made a block every 200 ms from this one on, so the crash days have fixed block numbers.
const FAST = 53_556_127;
const FAST_TS = 1_793_901_600;
export const blockAt = (ts) => FAST + (ts - FAST_TS) * 5;
export const samples = (from, to) => [
  ...plan(from, FAST - 1, 8), ...plan(FAST, blockAt(CRASH[0]) - 1, 40), ...plan(blockAt(CRASH[0]), blockAt(CRASH[1]) - 1, 10), ...plan(blockAt(CRASH[1]), to, 36),
];

async function slice(contracts, senders, from, to, chain, full) {
  const rows = [];
  const mine = new Set(contracts);
  const filters = [{ to: contracts }];
  if (senders.length) filters.push({ from: senders, to: [low(MORPHO[chain])] });
  let at = from;
  for (let tries = 0; at <= to;) {
    let lines;
    try {
      const res = await fetch(SQD[chain], { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(90_000), body: JSON.stringify({ type: 'evm', fromBlock: at, toBlock: to, fields: { block: { number: true, timestamp: true }, transaction: { hash: true, from: true, to: true, status: true, gasUsed: true, effectiveGasPrice: true, ...(chain === 'base' && { l1Fee: true }) } }, transactions: filters }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      lines = (await res.text()).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
      if (!lines.length) throw new Error('empty answer'); // the last block of a range always comes back
    } catch (e) {
      if (++tries > 60) throw new Error(`transaction archive: ${e.message}`);
      await sleep(10_000); // what the archive asks for when it is overloaded, which is often
      continue;
    }
    tries = 0;
    for (const b of lines) for (const t of b.transactions ?? []) {
      rows.push([mine.has(low(t.to)) ? low(t.to) : low(t.from), b.header.timestamp, t.status, (Number(t.gasUsed) * Number(t.effectiveGasPrice) + Number(t.l1Fee ?? 0)) / 1e18, t.hash]);
    }
    at = lines.at(-1).header.number + 1;
    // One answer ends where an archive file ends. That is enough for a sample, the weight follows the blocks it covered.
    if (!full && at - from >= 500) break;
  }
  return { rows, covered: Math.min(at, to + 1) - from };
}

/// Adds the called address to events that were saved without it.
export async function addTo(rpc, res) {
  await pool(res.events.filter((x) => x.to === undefined), 40, async (x) => { x.to = (await rpc.request('eth_getTransactionReceipt', [x.tx], { slim })).to; });
  return res;
}

/// Groups liquidators into operators. Links: same bytecode, same sender, same receive-only wallet, same first funder.
/// A sender counts only when it called the liquidator itself, and a wallet only for liquidators that paid it themselves. What a pool or
/// a router pays to an address is a fee of its own, and every liquidator that trades there would look like one operator.
/// With free: true only the links that need no paid request are used: same bytecode and same sender.
/// wallets says what an address means that several liquidators pay into, and has to fit the way the kept profit was counted:
/// 'paid' joins those that paid it themselves, 'none' joins nobody because the address is taken for a stranger's, and 'all' joins everybody
/// whose kept profit includes it, because it is taken for the wallet of one owner.
export async function group(rpc, res, end, { free = false, wallets = 'paid' } = {}) {
  const events = res.events.filter((x) => !x.self);
  const all = [...new Set(events.map((x) => low(x.liquidator)))];
  const up = new Map(all.map((a) => [a, a]));
  const root = (a) => { while (up.get(a) !== a) a = up.get(a); return a; };
  const links = { bytecode: 0, sender: 0, wallet: 0, funder: 0 };
  const evidence = []; // every link that was found, also those between addresses that were already together
  const join = (list, why, via) => {
    if (list.length > 1) evidence.push({ why, via, list });
    for (const b of list.slice(1)) { const [p, q] = [root(list[0]), root(b)]; if (p !== q) { up.set(q, p); links[why]++; } }
  };
  const by = (pairs) => { const m = new Map(); for (const [k, v] of pairs) { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); } return [...m].map(([k, s]) => [k, [...s]]); };

  const code = new Map();
  await pool(all, 20, async (a) => code.set(a, await rpc.request('eth_getCode', [a, hex(end)])));
  // Tiny code is a proxy or a delegated wallet, which says nothing about who runs it.
  for (const [k, l] of by(all.filter((a) => code.get(a).length > 600).map((a) => [shape(code.get(a)), a]))) join(l, 'bytecode', k);

  const own = events.filter(direct);
  for (const [s, l] of by(own.map((x) => [low(x.from), low(x.liquidator)]))) join(l, 'sender', s);
  const result = () => { const m = new Map(); for (const a of all) { const r = root(a); if (!m.has(r)) m.set(r, []); m.get(r).push(a); } return [...m.values()]; };
  if (free) return { groups: result(), links, evidence };
  const service = new Set();
  const plain = async (f) => { // a person's wallet: no code, and not as busy as an exchange, a bridge or a fee collector
    const [c, n] = await Promise.all([rpc.request('eth_getCode', [f, hex(end)]), rpc.nonce(f, end)]);
    if ((c !== '0x' && !c.startsWith('0xef0100')) || n > SERVICE_NONCE) service.add(f);
  };
  const shared = wallets === 'none' ? [] : res.wallets.filter(([, l]) => l.length > 1);
  if (wallets === 'paid') await pool(shared, 20, ([w]) => plain(w));
  const wanted = new Map(shared.filter(([w]) => !service.has(w)).map(([w]) => [w, new Set()]));
  const users = new Set(wallets === 'paid' ? shared.flatMap(([, l]) => l) : []);
  await pool(events.filter((x) => users.has(low(x.liquidator))), 40, async (x) => {
    const r = await rpc.request('eth_getTransactionReceipt', [x.tx], { slim });
    const at = (t) => `0x${t.slice(26)}`;
    const mine = new Set([low(x.liquidator), ...(direct(x) ? [low(x.from)] : [])]);
    for (const [, t] of r.logs) if (t[0] === TRANSFER && t.length === 3 && mine.has(at(t[1]))) wanted.get(at(t[2]))?.add(low(x.liquidator));
  });
  for (const [w, l] of shared) if (!service.has(w)) join(wallets === 'all' ? l : l.filter((a) => wanted.get(w).has(a)), 'wallet', w);

  const count = new Map();
  for (const x of own) { const k = `${low(x.liquidator)}|${low(x.from)}`; count.set(k, (count.get(k) ?? 0) + 1); }
  const senders = [];
  for (const a of all) {
    const l = [...count].filter(([k]) => k.startsWith(a)).sort((p, q) => q[1] - p[1]).slice(0, 1).map(([k]) => k.split('|')[1]);
    for (const s of l.length ? l : [a]) senders.push([a, s]); // only seen in auctions: who first funded the contract
  }
  const funded = await pool(senders, 6, async ([a, s]) => {
    const got = await rpc.request('alchemy_getAssetTransfers', [{ fromBlock: '0x0', toBlock: hex(end), toAddress: s, category: ['external', 'internal'], maxCount: '0x1', order: 'asc', excludeZeroValue: true }], { via: 'main' });
    return [got.transfers[0] ? low(got.transfers[0].from) : null, a];
  });
  const known = funded.filter(([f]) => f);
  await pool([...new Set(known.map(([f]) => f))], 20, plain);
  for (const [f, l] of by(known)) if (!service.has(f)) join(l, 'funder', f);
  return { groups: result(), links, evidence, services: [...service], funders: { asked: senders.length, found: known.length, service: known.filter(([f]) => service.has(f)).length } };
}

/// How many transactions each operator's senders sent, from their nonces. Exact, unlike the sample, but it cannot tell a
/// failed liquidation from anything else they did. A relay can send for several operators. Its transactions are divided between them by the
/// liquidations it sent for each, newcomer or not, so every transaction is counted once. Returns operator index -> { all, calm }.
export async function sent(rpc, res, rows, groups, [crash, after] = [blockAt(CRASH[0]), blockAt(CRASH[1])]) {
  const parts = senderParts(res.events, groups);
  const at = [res.firstBlock - 1, crash - 1, after - 1, res.lastBlock];
  return pool(rows, 12, async (r) => {
    const who = [...new Set(r.events.filter(paidGas).map((x) => low(x.from)))];
    const n = await Promise.all(who.map((a) => Promise.all(at.map((b) => rpc.nonce(a, b)))));
    n.forEach((x, k) => { if (x.some((v, i) => i && v < x[i - 1])) throw new Error(`the nonce of ${who[k]} goes down, so an endpoint answered for another block`); });
    const span = (i, j) => n.reduce((s, x, k) => s + (x[j] - x[i]) * parts(who[k], r.addresses[0]), 0);
    return { all: span(0, 3), calm: span(0, 3) - span(1, 2) };
  });
}

/// The shared wallets without which liquidators would not be one operator, with the liquidators that paid into each.
export function walletOnly({ evidence }) {
  const up = new Map();
  const root = (a) => { while (up.has(a)) a = up.get(a); return a; };
  for (const e of evidence) if (e.why !== 'wallet') for (const b of e.list.slice(1)) { const [p, q] = [root(e.list[0]), root(b)]; if (p !== q) up.set(q, p); }
  return evidence.filter((e) => e.why === 'wallet').map((e) => ({ wallet: e.via, list: e.list, apart: new Set(e.list.map(root)).size })).filter((x) => x.apart > 1);
}

const paidGas = (x) => !x.self && (!(x.bidUsd > 0) || x.paysGas);

/// How many senders paid the gas of more than one operator.
export function sharedSenders(events, groups) {
  const of = new Map(groups.flatMap((g, i) => g.map((a) => [a, i])));
  const ops = new Map();
  for (const x of events.filter(paidGas)) { const s = low(x.from); if (!ops.has(s)) ops.set(s, new Set()); ops.get(s).add(of.get(low(x.liquidator))); }
  return [...ops.values()].filter((s) => s.size > 1).length;
}

/// (sender, liquidator) -> the part of the sender's liquidations that belongs to the operator of that liquidator.
export function senderParts(events, groups) {
  const of = new Map(groups.flatMap((g, i) => g.map((a) => [a, i])));
  const txs = new Map();
  for (const x of events.filter(paidGas)) {
    const s = low(x.from);
    if (!txs.has(s)) txs.set(s, new Map());
    const m = txs.get(s);
    const o = of.get(low(x.liquidator));
    if (!m.has(o)) m.set(o, new Set());
    m.get(o).add(x.tx);
  }
  return (sender, liquidator) => {
    const m = txs.get(low(sender));
    const all = m ? [...m.values()].reduce((s, l) => s + l.size, 0) : 0;
    return all ? (m.get(of.get(low(liquidator)))?.size ?? 0) / all : 0;
  };
}

export const CRASH = [Date.UTC(2026, 11, 3) / 1000, Date.UTC(2026, 11, 6) / 1000]; // December 3 to 5
export const inCrash = (ts) => ts >= CRASH[0] && ts < CRASH[1];

/// Days between the start and the end, with or without the crash days.
export function daysBetween(start, end, calm) {
  const overlap = Math.max(0, Math.min(end, CRASH[1]) - Math.max(start, CRASH[0]));
  return (end - start - (calm ? overlap : 0)) / 86_400;
}

/// One row per operator without an address older than the window. kept(x) is the profit of an event or null.
export function newcomerRows(res, groups, calls, kept) {
  const done = new Set(res.events.map((x) => x.tx));
  const cost = new Map();
  for (const [who, ts, ok, eth, hash, weight = 1] of calls) {
    if (done.has(hash)) continue;
    const c = cost.get(who) ?? { nCalls: 0, calls: 0, failed: 0, failedCalm: 0, nFailed: 0, other: 0, otherCalm: 0 };
    const usd = weight * eth * res.ethUsd[new Date(ts * 1000).toISOString().slice(0, 10)];
    const bad = Number(ok) === 0;
    c[bad ? 'failed' : 'other'] += usd;
    if (!inCrash(ts)) c[bad ? 'failedCalm' : 'otherCalm'] += usd;
    if (bad) c.nFailed += weight;
    c.nCalls += weight;
    c.calls += usd;
    cost.set(who, c);
  }
  const mine = new Map();
  for (const x of res.events) { if (x.self) continue; const k = low(x.liquidator); if (!mine.has(k)) mine.set(k, []); mine.get(k).push(x); }
  const rows = [];
  for (const g of groups) {
    const start = Math.min(...g.map((a) => res.firstSeen[a] ?? Infinity));
    if (start < res.start) continue;
    const events = g.flatMap((a) => mine.get(a) ?? []);
    const add = (f) => g.reduce((s, a) => s + (cost.get(a)?.[f] ?? 0), 0);
    const total = (l) => l.reduce((s, x) => s + (kept(x) ?? 0), 0);
    const calm = events.filter((x) => !inCrash(x.ts));
    // Somebody who began two weeks ago is not projected to a month.
    const month = (v, c) => (v * 30) / Math.max(30, daysBetween(start, res.end, c));
    const all = total(events) - add('failed');
    const quiet = total(calm) - add('failedCalm');
    rows.push({ nCalls: add('nCalls'), calls: add('calls'), addresses: g, start, events, calm, all, quiet, month: month(all, false), monthCalm: month(quiet, true), nFailed: add('nFailed'), failed: add('failed'), failedCalm: add('failedCalm'), other: add('other'), otherCalm: add('otherCalm'), unknown: events.filter((x) => kept(x) === null).length, unknownCalm: calm.filter((x) => kept(x) === null).length });
  }
  return rows.sort((p, q) => q.monthCalm - p.monthCalm);
}
