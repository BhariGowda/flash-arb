// Sells seized collateral at a past block with the scanner's own pool list and quoting code.
import { createPublicClient, custom } from 'viem';
import { Scanner } from '../core.js';
import { bestSplit } from './math.js';

const PER_CALL = 24; // quotes in one eth_call. Too many at once run out of gas on public nodes
const POOLS = 6;     // deepest pools tried per pair

export class Quoter extends Scanner {
  constructor(chain, rpc, tokens, pin) {
    const base = rpc.cfg;
    super(chain, { ...base, tokens: { [base.native]: base.tokens[base.native], [base.stable]: base.tokens[base.stable] } });
    this.minPools = 1;
    this.pin = pin; // pools are looked up at the end of the window, not at the newest block, so reruns hit the cache
    this.extra = tokens;
    this.queue = new Map();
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

  /// Quotes asked for in the same tick at the same block share eth_calls.
  multi(calls, blockNumber = BigInt(this.pin), split = false) {
    if (!split) return super.multi(calls, blockNumber, false);
    return new Promise((ok, no) => {
      const key = String(blockNumber);
      if (!this.queue.has(key)) { this.queue.set(key, []); setImmediate(() => this.flush(key)); }
      this.queue.get(key).push({ calls, ok, no });
    });
  }
  async flush(key) {
    const jobs = this.queue.get(key);
    this.queue.delete(key);
    try {
      const all = jobs.flatMap((j) => j.calls);
      const parts = [];
      for (let i = 0; i < all.length; i += PER_CALL) parts.push(all.slice(i, i + PER_CALL));
      const got = (await Promise.all(parts.map(async (part) => {
        const res = await super.multi(part, BigInt(key), true);
        // One greedy quote can starve the ones after it, so a failure only counts when it fails alone too.
        if (part.length > 1 && res.some((x) => x !== null)) {
          await Promise.all(res.map(async (x, i) => { if (x === null) [res[i]] = await super.multi([part[i]], BigInt(key), true); }));
        }
        return res;
      }))).flat();
      let at = 0;
      for (const j of jobs) { j.ok(got.slice(at, at + j.calls.length)); at += j.calls.length; }
    } catch (e) { for (const j of jobs) j.no(e); }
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
