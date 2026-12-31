// Sells seized collateral at a past block with the scanner's own pool list and quoting code.
import { createPublicClient, custom } from 'viem';
import { Scanner } from '../core.js';
import { bestSplit } from './math.js';
import { BudgetError, Cache, isRevert } from './rpc.js';

const PER_CALL = 24; // quotes in one eth_call. Too many at once run out of gas on public nodes
const POOLS = 6;     // deepest pools tried per pair

const text = (v) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `${x}n` : x));
const value = (s) => JSON.parse(s, (_, x) => (typeof x === 'string' && /^-?\d+n$/.test(x) ? BigInt(x.slice(0, -1)) : x));

export class Quoter extends Scanner {
  constructor(chain, rpc, tokens, pin) {
    const base = rpc.cfg;
    super(chain, { ...base, tokens: { [base.native]: base.tokens[base.native], [base.stable]: base.tokens[base.stable] } });
    this.minPools = 1;
    this.pin = pin; // pools are looked up at the end of the window, not at the newest block, so reruns hit the cache
    this.extra = tokens;
    this.queue = new Map();
    this.asked = new Map();
    this.quotes = new Cache(`quotes-${chain}`);
    this.missed = 0;
    this.client = createPublicClient({ transport: custom({ request: ({ method, params }) => rpc.request(method, params) }, { retryCount: 0 }) });
  }
  log() {}
  refresh(pairs) { return super.refresh(pairs, BigInt(this.pin)); }

  async start() {
    await this.init();
    const have = new Set([this.native, this.stable].map((t) => t.addr.toLowerCase()));
    this.tokens = { native: this.native, stable: this.stable };
    for (const t of this.extra) if (!have.has(t.address.toLowerCase())) this.tokens[t.address.toLowerCase()] = { sym: t.symbol, addr: t.address, dec: t.decimals };
    await this.discover();
    this.byKey = new Map(this.pairs.map((p) => {
      p.pools = p.pools.map((x) => [x, this.usd(x.bal, p.loan)]).sort((a, b) => b[1] - a[1]).slice(0, POOLS).map(([x]) => x);
      return [`${p.loan.addr}|${p.token.addr}`.toLowerCase(), p];
    }));
  }

  /// Every pool the quotes can use, by address or V4 id.
  covered() { return new Set([...this.byKey.values()].flatMap((p) => p.pools.map((x) => (x.id ?? x.addr).toLowerCase()))); }

  /// Quotes asked for in the same tick at the same block share eth_calls. Each quote is cached on its own, because which
  /// ones meet in a tick depends on timing and must not change the answer.
  multi(calls, blockNumber = BigInt(this.pin), split = false) {
    if (!split) return super.multi(calls, blockNumber, false);
    return Promise.all(calls.map((c) => {
      const k = Cache.key(text([c.target, c.functionName, c.args, blockNumber]));
      if (this.quotes.has(k)) return value(this.quotes.get(k));
      if (this.asked.has(k)) return this.asked.get(k);
      const job = new Promise((ok, no) => {
        const key = String(blockNumber);
        if (!this.queue.has(key)) { this.queue.set(key, []); setImmediate(() => this.flush(key)); }
        this.queue.get(key).push({ c, k, ok, no });
      }).finally(() => this.asked.delete(k));
      this.asked.set(k, job);
      return job;
    }));
  }
  async flush(key) {
    const jobs = this.queue.get(key);
    this.queue.delete(key);
    const parts = [];
    for (let i = 0; i < jobs.length; i += PER_CALL) parts.push(jobs.slice(i, i + PER_CALL));
    await Promise.all(parts.map((part) => this.settle(part, BigInt(key))));
  }
  /// Answers every job. Never through this.multi, which would wait for the same jobs again.
  async settle(part, block) {
    const done = (j, v) => { this.quotes.set(j.k, text(v)); j.ok(v); };
    let res;
    try {
      res = await super.multi(part.map((j) => j.c), block, false);
    } catch (e) {
      const chain = [];
      for (let x = e; x; x = x.cause) chain.push(x);
      const broke = chain.find((x) => x instanceof BudgetError);
      if (broke) { for (const j of part) j.no(broke); return; }
      if (part.length > 1) { // too heavy for one call
        const half = part.length >> 1;
        await Promise.all([this.settle(part.slice(0, half), block), this.settle(part.slice(half), block)]);
        return;
      }
      if (isRevert(chain.map((x) => `${x.details ?? ''} ${x.message ?? ''}`).join(' '))) return done(part[0], null);
      this.missed++; // the endpoints gave no answer, so nothing is cached and the next run asks again
      return part[0].ok(null);
    }
    // One greedy quote can starve the others, so a failure only counts when the quote fails alone too.
    await Promise.all(part.map((j, i) => (res[i] === null && part.length > 1 ? this.settle([j], block) : done(j, res[i]))));
  }

  /// Output of one hop, spread over the pools in quarters when the trade is large. null when no pool can do it.
  async hop(from, to, amount, block, large) {
    if (from === to) return amount;
    if (!amount) return null;
    const sell = this.byKey.get(`${to.addr}|${from.addr}`.toLowerCase());
    const buy = this.byKey.get(`${from.addr}|${to.addr}`.toLowerCase());
    const pair = sell ?? buy;
    if (!pair?.pools.length) return null;
    const amounts = large ? [amount / 4n, amount / 2n, (amount * 3n) / 4n, amount] : [amount];
    const rows = await Promise.all(pair.pools.map((p) => this.quote(p, pair, !sell, amounts, block).then((r) => r.map((x) => (x === undefined || x === 0n ? null : x)))));
    return bestSplit(rows);
  }

  find(address) { const a = address.toLowerCase(); return Object.values(this.tokens).find((t) => t.addr.toLowerCase() === a); }

  /// Best output for selling `amount` of one token into another, straight or through the native token and the stablecoin.
  async sell(fromAddr, toAddr, amount, block, large) {
    const [from, to] = [this.find(fromAddr), this.find(toAddr)];
    if (!from || !to) return null;
    const max = (...xs) => xs.reduce((m, x) => (x !== null && (m === null || x > m) ? x : m), null);
    const hubs = [this.stable, this.native];
    const first = await Promise.all(hubs.map((h) => this.hop(from, h, amount, block, large)));
    const cross = await Promise.all(hubs.map((h, i) => (from === h ? null : this.hop(hubs[1 - i], h, first[1 - i], block, large))));
    const at = hubs.map((_, i) => max(first[i], cross[i]));
    if (to === hubs[0] || to === hubs[1]) return at[hubs.indexOf(to)];
    return max(...(await Promise.all(hubs.map((h, i) => this.hop(h, to, at[i], block, large)))));
  }
}
