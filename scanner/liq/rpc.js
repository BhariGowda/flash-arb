// Cached, budgeted JSON-RPC and HTTP access for the liquidation study. Read-only.
// Every answer is appended to data/liq/, so a rerun costs nothing.
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Budget, methodCu } from '../budget.js';
import { chains, clean, sleep } from '../core.js';

export const DIR = process.env.LIQ_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'liq');
const READONLY = !!process.env.LIQ_READONLY; // reads another study's cache and never adds to it
if (!READONLY) mkdirSync(DIR, { recursive: true });

const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
export class BudgetError extends Error {}

/// One JSON object per line: { k: hash of the request, v: answer }.
export class Cache {
  constructor(name) {
    this.file = join(DIR, `${name}.jsonl`);
    this.map = new Map();
    if (!existsSync(this.file)) return;
    // Read in pieces, because the file outgrows the longest string Node allows.
    const add = (line) => { if (line.length) try { const { k, v } = JSON.parse(line.toString('utf8')); this.map.set(k, v); } catch { /* a line cut off by a crash */ } };
    const fd = openSync(this.file, 'r');
    const buf = Buffer.alloc(1 << 26);
    let rest = Buffer.alloc(0);
    for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) {
      const all = Buffer.concat([rest, buf.subarray(0, n)]);
      let at = 0;
      for (let end; (end = all.indexOf(10, at)) >= 0; at = end + 1) add(all.subarray(at, end));
      rest = Buffer.from(all.subarray(at));
    }
    add(rest);
    closeSync(fd);
  }
  static key(x) { return createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32); }
  has(k) { return this.map.has(k); }
  get(k) { return this.map.get(k); }
  set(k, v) { this.map.set(k, v); if (!READONLY) appendFileSync(this.file, `${JSON.stringify({ k, v })}\n`); }
}

// With LIQ_CU_TOTAL the limit is for the whole study: the clock stands still, so the counter never starts again at midnight.
const total = process.env.LIQ_CU_TOTAL;
export const budget = new Budget({ daily: Number(total || process.env.DAILY_CU_BUDGET || 200_000), file: READONLY ? undefined : join(DIR, 'cu.json'), ...(total && { now: () => 0 }) });

// Free public archive endpoints for Base and Ethereum. They cost no Alchemy compute units, so they serve the bulk of the
// historical reads, and sourceCheck in study.js compares a sample of their answers with Alchemy.
const PUBLIC = {
  ethereum: { call: ['https://rpc.sentio.xyz/mainnet', 'https://eth-mainnet.public.blastapi.io', 'https://ethereum.rpc.thirdweb.com', 'https://mainnet.gateway.tenderly.co'], logs: ['https://rpc.mevblocker.io', 'https://public-eth.nownodes.io'], trace: ['https://eth.drpc.org'], sim: ['https://mainnet.gateway.tenderly.co'] },
  base: { call: ['https://mainnet.base.org', 'https://base-mainnet.public.blastapi.io', 'https://base.gateway.tenderly.co', 'https://base.drpc.org', 'https://base-public.nodies.app', 'https://rpc.sentio.xyz/base', 'https://base.rpc.thirdweb.com', 'https://base-pokt.nodies.app'], sim: ['https://base.gateway.tenderly.co'], late: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'], logs: ['https://base.gateway.tenderly.co', 'https://mainnet.base.org'] },
  robinhood: { call: [], logs: ['https://rpc.mainnet.chain.robinhood.com'] },
};
export const LOG_SPAN = { ethereum: 10_000, base: 10_000, robinhood: 400_000 };

// A public node that was used for Ethereum answered with nothing (no code, a nonce of zero, an empty access list) where it had no state.
// It is gone from the list. Such an answer in the cache counts only when it has been asked for again since.
const DOUBTED = new Set(['ethereum']);
export const isEmpty = (method, v) => ((method === 'eth_getCode' || method === 'eth_call') && v === '0x') || (method === 'eth_getTransactionCount' && BigInt(v ?? 1) === 0n) || (method === 'eth_createAccessList' && v?.accessList?.length === 0);

/// Milliseconds the paid endpoint waits after a request, so that it never spends more than rate CU in a second.
export const paidGap = (cu, rate) => Math.ceil((1000 * cu) / rate);
const CU_RATE = Number(process.env.LIQ_CU_RATE || 100);
const cuOf = (method) => (method === 'alchemy_getAssetTransfers' ? 150 : methodCu(method));

// The newest block changes all the time, so those answers are not cached.
const moves = (method, params) => method === 'eth_blockNumber' || method === 'eth_gasPrice' || /"(latest|pending|safe|finalized)"/.test(JSON.stringify(params ?? []));
const isSlow = (status, msg) => status === 429 || status >= 500 || /rate limit|request limit|too many|per second|throughput|capacity|timeout|timed out|temporar|busy/i.test(msg);
export const isRevert = (msg) => /revert|out of gas|invalid opcode|stack (under|over)flow/i.test(msg);

/// One endpoint with its own pace. It slows down when told to and speeds up again slowly.
class Lane {
  constructor(url, gap, onSend, cost = () => 0) { Object.assign(this, { url, gap, min: gap, next: 0, onSend, cost, ok: 0, slow: 0 }); }
  async send(method, params) {
    const wait = this.next - Date.now();
    this.next = Math.max(Date.now(), this.next) + Math.max(this.gap, this.cost(method));
    if (wait > 0) await sleep(wait);
    this.onSend?.(method);
    let status = 0, body;
    try {
      const res = await fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(30_000), body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      status = res.status;
      body = await res.json();
    } catch (e) { this.back(); return { slow: true, msg: clean(e) }; }
    if (body?.error || body?.result === undefined) {
      const msg = clean({ message: String(body?.error?.message || body?.error?.code || `HTTP ${status}`) });
      if (isSlow(status, msg)) { this.back(); return { slow: true, msg }; }
      return { msg, revert: isRevert(msg) };
    }
    this.ok++;
    this.gap = Math.max(this.min, this.gap * 0.98);
    return { result: body.result };
  }
  back() { this.slow++; this.gap = Math.min(3000, this.gap * 1.5 + 20); this.next = Math.max(this.next, Date.now() + this.gap); }
}

export class Rpc {
  constructor(chain) {
    this.chain = chain;
    this.cfg = chains[chain];
    this.cache = new Cache(`rpc-${chain}`);
    this.flying = new Map();
    let n = 0;
    this.main = new Lane(process.env[this.cfg.rpcEnv] || this.cfg.publicRpc, 70, (m) => { budget.add(chain, 'calls', cuOf(m)); if (total || ++n % 10 === 0) budget.save(); }, (m) => paidGap(cuOf(m), CU_RATE));
    const lanes = new Map();
    const open = (u) => { if (!lanes.has(u)) lanes.set(u, new Lane(u, 90)); return lanes.get(u); };
    this.free = PUBLIC[chain].call.map(open);
    this.forLogs = PUBLIC[chain].logs.map(open);
    this.forSims = (PUBLIC[chain].sim ?? []).map(open);
    this.forLater = (PUBLIC[chain].late ?? PUBLIC[chain].sim ?? []).map(open);
    this.forTraces = (PUBLIC[chain].trace ?? []).map(open);
  }

  /// tag keeps a second answer to the same question apart, to compare two endpoints.
  /// via: 'free' uses the public endpoints when the chain has any, 'main' uses Alchemy, 'logs' the wide-range ones, 'check' only the last of those, to compare it with the rest, 'trace' the ones that replay transactions, 'sim' the one that runs simulations, 'late' the ones that simulate a later block with replaced code.
  async request(method, params = [], { via = 'free', fresh = moves(method, params), slim, tag } = {}) {
    const k = Cache.key(tag ? [method, params, tag] : [method, params]);
    const again = DOUBTED.has(this.chain) && !fresh && this.cache.has(k) && isEmpty(method, this.cache.get(k).ok) ? Cache.key([k, 'asked again']) : null;
    if (!fresh && this.cache.has(k) && (!again || this.cache.has(again))) return this.open(this.cache.get(k));
    if (this.flying.has(k)) return this.flying.get(k);
    const job = this.ask(method, params, via, fresh ? null : k, slim).then((v) => { if (DOUBTED.has(this.chain) && !fresh && isEmpty(method, v)) this.cache.set(Cache.key([k, 'asked again']), true); return v; }).finally(() => this.flying.delete(k));
    this.flying.set(k, job);
    return job;
  }

  open(v) {
    if (v.error) throw Object.assign(new Error(v.error), { details: v.error });
    return v.ok;
  }

  async ask(method, params, via, k, slim = (x) => x) {
    const lanes = via === 'check' ? this.forLogs.slice(-1) : via === 'logs' ? this.forLogs : via === 'sim' && this.forSims.length ? this.forSims : via === 'late' && this.forLater.length ? this.forLater : via === 'trace' && this.forTraces.length ? this.forTraces : via === 'free' && this.free.length ? this.free : [this.main];
    let msg = '';
    for (let n = 0; n < 9; n++) {
      if (lanes[0] === this.main && budget.spent) { budget.save(); throw new BudgetError(`the ${budget.daily} CU budget for today is used`); }
      const lane = lanes.reduce((m, x) => (x.next < m.next ? x : m)); // the one that is free first
      const got = await lane.send(method, params);
      // A multicall always returns something, so nothing at all means the node does not have that state.
      if (got.result === '0x' && method === 'eth_call' && params[0].to?.toLowerCase() === MULTICALL) { lane.back(); got.result = undefined; got.msg = 'empty multicall'; got.slow = true; }
      if (got.result !== undefined && (got.result !== null || method.startsWith('trace'))) { const v = slim(got.result); if (k) this.cache.set(k, { ok: v }); return v; }
      msg = got.msg ?? 'empty answer';
      // Only an EVM result is final. Anything else, such as a pruned node, may work on the next endpoint.
      if (got.revert) { if (k) this.cache.set(k, { error: msg }); throw Object.assign(new Error(msg), { details: msg }); }
      if (!got.slow && lanes.length === 1) break;
      if (lanes.length === 1 || n >= lanes.length) await sleep(Math.min(8000, 300 * 2 ** n));
    }
    throw Object.assign(new Error(msg), { details: msg });
  }

  /// Transactions an address had sent up to a block. The node that is gone from the Ethereum list also answered with counts from some
  /// other block, which nothing in the answer shows. So there every count is read again from one endpoint that agreed with Alchemy.
  async nonce(address, block) {
    return Number(await this.request('eth_getTransactionCount', [address, hex(block)], DOUBTED.has(this.chain) ? { via: 'sim', tag: 'nonce' } : {}));
  }

  /// Logs over any range, split into pieces the endpoint accepts.
  async logs(filter, from, to) {
    const span = LOG_SPAN[this.chain];
    const parts = [];
    for (let a = from; a <= to; a += span) parts.push([a, Math.min(a + span - 1, to)]);
    const got = await pool(parts, 12, ([a, b]) => this.request('eth_getLogs', [{ ...filter, fromBlock: hex(a), toBlock: hex(b) }], { via: 'logs' }));
    return got.flat();
  }
}
export const hex = (n) => `0x${n.toString(16)}`;

const web = new Cache('http');
/// Cached GET or JSON POST against a public API. Never used for the RPC providers.
export async function http(url, body, { fresh = false, tries = 5 } = {}) {
  const k = Cache.key([url, body ?? null]);
  if (!fresh && web.has(k)) return web.get(k);
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(url, body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) }
        : { signal: AbortSignal.timeout(60_000) });
      const text = await res.text();
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${text.slice(0, 200)}`), { status: res.status });
      const v = JSON.parse(text);
      if (!v?.errors) web.set(k, v); // GraphQL reports failures with HTTP 200
      return v;
    } catch (e) {
      if (n >= tries - 1 || (e.status >= 400 && e.status < 500 && e.status !== 429)) throw e;
      await sleep(1000 * 2 ** n);
    }
  }
}

/// Runs fn over the list with at most n at a time and keeps the order of the results.
export async function pool(list, n, fn) {
  const out = Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } }));
  return out;
}
