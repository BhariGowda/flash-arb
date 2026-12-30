// Log-driven gap watcher. Read-only: it needs no private key and sends no transactions.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, parseAbi, webSocket } from 'viem';
import { Budget, chooseDrops, CU_PER_BYTE, methodCu } from './budget.js';
import { aeroAbi, chains, clean, DATA, S, Scanner, sleep } from './core.js';
import { applyEvent, decode, TOPICS } from './events.js';
import { byTx, GapTracker, LogBuffer, median } from './gaps.js';
import { rateOf } from './math.js';
import { nyseSession } from './session.js';

const W = S.watch;
const OUT = join(DATA, 'watch'); // apart from the poller's files, so `npm run report` never reads these
const stockAbi = parseAbi(['function oraclePaused() view returns (bool)', 'function uiMultiplier() view returns (uint256)']);
const feeAbi = parseAbi(['function fee() view returns (uint24)']);
const ask = (target, functionName) => ({ target, functionName, args: [], a: stockAbi });
const posOf = (log) => Number(log.blockNumber) * 1e6 + Number(log.logIndex);
const usd = (x) => (x === undefined ? undefined : +x.toFixed(4));
const mega = (n) => `${(n / 1e6).toFixed(2)}M`;

export function wssUrl(cfg, env = process.env) {
  const own = env[cfg.rpcEnv.replace('_RPC_URL', '_WSS_URL')];
  return own || (env[cfg.rpcEnv] || cfg.publicRpc || '').replace(/^http/, 'ws');
}

export class Watcher extends Scanner {
  constructor(name, cfg, { tail = false, budget, share = W.dailyCu, fit = false } = {}) {
    super(name, cfg, tail);
    this.budget = budget;
    this.share = share; // CU per day this chain may use
    this.fitting = fit;
    this.maxTradeUsd = W.maxTradeUsd;
    this.buffer = new LogBuffer(W.holdMs);
    this.tracker = new GapTracker();
    this.settling = new Set();
    this.queue = [];
    this.active = 0;
    this.snapId = 0;
    this.seen = 0; // newest block in the logs
    this.total = { gaps: 0, paying: 0, discarded: 0, reconnects: 0, resnapshots: 0, late: 0, drift: 0, errors: 0, unhandled: 0 };
    this.minute = { logs: 0, gaps: 0, sized: 0, discarded: 0, reaction: [], from: Date.now() };
  }

  onRequest(init) {
    for (const r of [JSON.parse(init.body)].flat()) this.budget.add(this.name, 'calls', methodCu(r.method));
  }

  /// Quotes are pinned to a block that one of the provider's nodes may not have yet.
  async send(tx) {
    for (let n = 0; ; n++) {
      try { return await super.send(tx); } catch (e) {
        if (n >= 10 || !/(block|header) not found|unknown block/i.test(clean(e))) throw e;
        await sleep(100);
      }
    }
  }

  fail(what, e) { this.total.errors++; this.log(`error: ${what}: ${clean(e)}`); }

  save(row) {
    const t = new Date().toISOString();
    appendFileSync(join(OUT, `${this.name}-${t.slice(0, 10)}.jsonl`), JSON.stringify({ t, chain: this.name, ...row }) + '\n');
  }

  /// Robinhood stock tokens answer oraclePaused(). Coinbase's on Base answer uiMultiplier(), but so do its wrapped coins (cbXYZ).
  async markStocks() {
    const tokens = [...new Set(this.pairs.map((p) => p.token))];
    const r = await this.multi(tokens.flatMap((t) => [ask(t.addr, 'oraclePaused'), ask(t.addr, 'uiMultiplier')]));
    tokens.forEach((t, i) => {
      t.hasPause = r[2 * i] !== null;
      t.stock = t.hasPause || (r[2 * i + 1] !== null && !t.sym.startsWith('cb'));
    });
    this.log(`${tokens.filter((t) => t.stock).length} of ${tokens.length} tokens are stock tokens`);
  }

  index() {
    this.byKey = new Map(this.pairs.flatMap((pair) => pair.pools.map((pool) => [pool.addr.toLowerCase(), { pool, pair }])));
  }

  /// Finds the pools. This makes many calls, so all chains do it before any of them starts to watch:
  /// otherwise one chain's startup uses up the RPC's throughput and slows the other's quotes.
  async prepare() {
    mkdirSync(OUT, { recursive: true });
    await this.init();
    this.refPair = { ...this.pairs[0], pools: [this.refPool] }; // still used for the native price if its pool is dropped
    this.pairs = this.pairs.filter((p) => p.pools.length >= 2);
    await this.markStocks();
    this.index();
  }

  async run() {
    if (this.stopped) return;
    this.minute.from = Date.now();
    this.budget.start(this.name);
    this.every(W.feeRefreshMs, () => this.refreshFees());
    if (!this.fitting) this.every(W.clFeeMs, () => this.refreshClFees()); // too expensive to run all day
    if (this.fitting) this.fitTimer = setTimeout(() => { this.fit(); this.every(W.fitEveryMs, () => this.fit()); }, W.fitAfterMs);
    this.every(60_000, () => this.heartbeat());

    for (let wait = 0; !this.stopped;) {
      const began = Date.now();
      try { await this.connection(); } catch (e) { if (!this.stopped) this.fail('websocket', e); }
      this.ready = false;
      this.discard(this.tracker.seed([]), this.stopped ? 'open at the end' : this.planned ? 'pools dropped' : 'connection lost');
      if (this.stopped) break;
      if (this.planned) { this.planned = false; wait = 0; continue; }
      // Exponential backoff, forgotten after a connection that held for a minute.
      wait = Date.now() - began > 60_000 ? 500 : Math.min(Math.max(wait * 2, 500), 30_000);
      this.total.reconnects++;
      this.log(`websocket lost, open gaps discarded, reconnecting in ${wait} ms`);
      await Promise.race([sleep(wait), this.whenStopped]);
    }
    await this.finish();
  }

  every(ms, fn) {
    const t = setInterval(async () => { try { await fn(); } catch (e) { this.fail('timer', e); } }, ms);
    (this.timers ??= []).push(t);
  }

  whenStopped = new Promise((r) => { this.stopNow = r; });

  stop(reason) {
    if (this.stopped) return;
    this.stopped = reason;
    this.log(`stopping: ${reason}`);
    this.stopNow();
    this.drop?.();
  }

  /// One websocket connection. Resolves when it ends.
  async connection() {
    const client = createClient({ transport: webSocket(wssUrl(this.cfg), { reconnect: false, retryCount: 0 }) });
    this.buffer.reset();
    this.seenAt = Date.now();
    const rpc = await client.transport.getRpcClient();
    if (this.stopped) return rpc.close();
    let end;
    const ended = new Promise((r) => { end = r; });
    this.drop = end;
    rpc.socket.addEventListener('message', (m) => this.budget.add(this.name, 'logs', String(m.data).length * CU_PER_BYTE));
    rpc.socket.addEventListener('close', end);
    const alive = setInterval(async () => {
      // A quiet market and a dead connection look the same, so ask when nothing came for a minute.
      if (Date.now() - this.seenAt < 60_000) return;
      this.seenAt = Date.now();
      this.budget.add(this.name, 'calls', methodCu('eth_blockNumber'));
      try { await rpc.requestAsync({ body: { method: 'eth_blockNumber', params: [] }, timeout: 10_000 }); } catch { end(); }
    }, 5_000);
    try {
      const pools = [...this.byKey.values()].map((x) => x.pool);
      const plain = pools.filter((x) => !x.id).map((x) => x.addr);
      const v4 = pools.filter((x) => x.id);
      const filters = [
        plain.length && { address: plain, topics: [[TOPICS.v2, TOPICS.aero, TOPICS.v3, TOPICS.cake]] },
        v4.length && { address: v4[0].venue.manager, topics: [[TOPICS.v4], v4.map((x) => x.id)] },
      ].filter(Boolean);
      for (const f of filters) {
        this.budget.add(this.name, 'calls', methodCu('eth_subscribe'));
        await client.transport.subscribe({ params: ['logs', f], onData: ({ result }) => this.onLog(result), onError: end });
      }
      await this.snapshot();
      if (this.remeasure) { this.remeasure = false; this.budget.start(this.name); }
      await ended;
    } finally {
      this.drop = null;
      clearInterval(alive);
      this.snapId++; // a snapshot that is still loading belongs to this connection
      rpc.close();
    }
  }

  /// Reads every pool at one block. Logs keep collecting meanwhile, and the ones after that block are replayed.
  async snapshot() {
    this.ready = false;
    this.discard(this.tracker.seed([]), 'new snapshot');
    // A lagging node can report an old head. Never go back behind logs we already have.
    const head = Math.max(Number(await this.client.getBlockNumber({ cacheTime: 0 })), this.seen);
    const id = ++this.snapId;
    const { block: at, reads } = await this.readPools(this.pairs, BigInt(head));
    if (id !== this.snapId) return; // a newer snapshot has started
    this.applyReads(reads);
    const block = Number(at);
    this.snapBlock = block;
    this.buffer.skipTo(block);
    for (const { pool } of this.byKey.values()) pool.lastPos = (block + 1) * 1e6 - 1;
    this.seen = Math.max(this.seen, block);
    this.tracker.seed(this.pairs);
    this.ready = true;
    this.log(`snapshot of ${this.byKey.size} pools at block ${block}`);
    this.flushSoon();
  }

  resnapshot(why) {
    if (!this.ready) return;
    this.total.resnapshots++;
    this.log(`new snapshot: ${why}`);
    this.snapshot().catch((e) => { this.fail('snapshot', e); this.drop?.(); });
  }

  /// These gaps have no exact lifetime, so they are logged apart and never counted. What is known about them
  /// shows whether throwing them away skews the result.
  discard(gaps, why) {
    this.total.discarded += gaps.length;
    this.minute.discarded += gaps.length;
    for (const g of gaps) {
      const atLeast = (g.closeBlock ?? Math.max(this.seen, g.openBlock)) - g.openBlock;
      this.settling.add(g);
      Promise.resolve(g.sizing).then(() => {
        this.settling.delete(g);
        this.save({ type: 'discarded', why, route: g.key, token: g.pair.token.addr, openBlock: g.openBlock, livedAtLeast: atLeast, reactionBlocks: g.reactionBlocks, sizeUsd: usd(g.sizeUsd), netUsd: usd(g.netUsd), skipped: g.skipped });
      }).catch((e) => this.fail('saving a discarded gap', e));
    }
  }

  onLog(log) {
    this.seenAt = Date.now();
    this.minute.logs++;
    const state = this.buffer.add(log, Date.now());
    if (state === 'ok') { this.seen = Math.max(this.seen, Number(log.blockNumber)); return this.flushSoon(); }
    if (!this.ready) return; // the snapshot in progress will include it
    if (state === 'removed') {
      const block = Number(log.blockNumber);
      for (const g of this.settling) if (g.closeBlock >= block) g.dead = 'removed block';
      this.resnapshot(`block ${block} was removed`);
    } else {
      if (Number(log.blockNumber) <= this.snapBlock) return; // the snapshot has it already
      this.total.late++;
      try { this.onLate(log); } catch (e) { this.fail('late log', e); this.resnapshot('a log could not be processed'); }
    }
  }

  /// About one block in twenty has a log that arrives a few hundred ms after the rest. The price is still
  /// right afterwards, but what happened to that pair in between is unknown, so its gaps do not count.
  onLate(log) {
    const ev = decode(log);
    const known = ev && this.byKey.get(ev.pool);
    if (!known) return;
    const block = Number(log.blockNumber);
    if (posOf(log) > known.pool.lastPos) this.apply(known, ev, log);
    this.discard(this.tracker.forget(known.pair), 'late log');
    for (const g of this.settling) if (g.pair === known.pair && g.closeBlock >= block) g.dead = 'late log';
  }

  apply({ pool, pair }, ev, log) {
    applyEvent(pool, pair, ev);
    pool.lastPos = posOf(log);
    pool.count = (pool.count ?? 0) + 1;
    if (pool === this.refPool && pool.rate) this.setNative(this.refPool, this.refPair);
  }

  /// One timer at a time. Restarting it on every log would hold everything back while a burst lasts.
  flushSoon() {
    this.flushTimer ??= setTimeout(() => { this.flushTimer = null; this.flush(); }, W.holdMs / 4);
  }

  flush() {
    if (!this.ready) return;
    try { for (const b of this.buffer.take(Date.now())) this.onBlock(b); } catch (e) { this.fail('logs', e); this.resnapshot('a log could not be processed'); }
    if (this.buffer.size) this.flushSoon();
  }

  onBlock({ block, logs }) {
    const fresh = [];
    for (const { tx, logs: mine } of byTx(logs)) {
      const touched = new Set();
      for (const log of mine) {
        const ev = decode(log);
        const known = ev && this.byKey.get(ev.pool);
        if (!known) continue;
        this.apply(known, ev, log);
        touched.add(known.pair);
      }
      for (const pair of touched) {
        const { opened, closed } = this.tracker.update(pair, block, tx);
        const at = mine[0].blockTimestamp ? Number(mine[0].blockTimestamp) * 1000 : Date.now();
        for (const g of opened) { g.at = at; g.edge = g.route.edge; fresh.push(g); }
        for (const g of closed) this.settle(g);
      }
    }
    // Every gap that outlives its opening block gets a quote. One that closed inside it cannot: the quoter
    // only sees the state at the end of a block.
    for (const g of fresh.sort((a, b) => b.edge - a.edge)) {
      if (g.closeBlock !== undefined) { g.skipped = 'closed in the same block'; continue; }
      g.sizing = new Promise((done) => this.queue.push({ g, done }));
    }
    this.pump();
  }

  /// The next gap to size. When the budget gets tight, stock tokens go first, and the last bit is theirs alone.
  next() {
    const share = this.budget.used / this.budget.daily;
    if (share >= W.stockFirstAt) {
      const i = this.queue.findIndex((x) => x.g.pair.token.stock);
      if (i >= 0) return this.queue.splice(i, 1)[0];
      if (share >= W.stockOnlyAt) {
        for (const { g, done } of this.queue.splice(0)) { g.skipped = 'budget kept for stock tokens'; done(); }
        return null;
      }
    }
    return this.queue.shift();
  }

  pump() {
    while (this.active < W.sizers && this.queue.length) {
      const job = this.next();
      if (!job) return;
      const { g, done } = job;
      this.active++;
      this.sizeGap(g).catch((e) => { g.skipped = 'rpc error'; this.fail(`sizing ${g.key}`, e); })
        .finally(() => { this.active--; done(); this.pump(); });
    }
  }

  async sizeGap(g) {
    if (this.stopped) { g.skipped = 'the run ended first'; return; }
    const block = BigInt(g.openBlock);
    const [best, paused] = await Promise.all([
      this.size(g.route, g.pair, block),
      g.pair.token.hasPause ? this.multi([ask(g.pair.token.addr, 'oraclePaused')], block) : null,
    ]);
    if (paused) g.oraclePaused = paused[0];
    const latest = Math.max(Number(await this.client.getBlockNumber({ cacheTime: 0 })), this.seen);
    g.reactionBlocks = latest - g.openBlock;
    this.minute.sized++;
    this.minute.reaction.push(g.reactionBlocks);
    if (best.failed) { g.skipped = `quoter failed on ${best.failed}`; return; }
    g.gasUsd = await this.gasUsd();
    g.sizeUsd = best.sizeUsd;
    g.grossUsd = best.grossUsd;
    g.netUsd = best.grossUsd - g.gasUsd;
    if (g.netUsd <= 0) return;
    this.log(`GAP ${g.key} size $${g.sizeUsd.toFixed(0)} net $${g.netUsd.toFixed(3)} block ${g.openBlock}, quoted ${g.reactionBlocks} blocks later`);
    // The edge can stay slightly positive after somebody took the profit, so ask what the same trade pays now.
    const [again] = await this.tryUsd(g.route, g.pair, [g.sizeUsd], BigInt(latest));
    if (!again.failed) g.netAtReaction = again.grossUsd - g.gasUsd;
  }

  /// Writes a closed gap once its quote is in, and after a pause in case the closing block is removed.
  settle(g) {
    this.settling.add(g);
    Promise.all([g.sizing, sleep(W.settleMs)]).then(() => {
      this.settling.delete(g);
      if (g.dead) return this.discard([g], g.dead);
      const { pair, route } = g;
      this.total.gaps++;
      this.minute.gaps++;
      if (g.netUsd > 0) this.total.paying++;
      this.save({
        type: 'gap', route: g.key, token: pair.token.addr, buy: route.buy.addr, sell: route.sell.addr,
        openBlock: g.openBlock, openTx: g.openTx, closeBlock: g.closeBlock, closeTx: g.closeTx,
        lifetimeBlocks: g.lifetimeBlocks, reactionBlocks: g.reactionBlocks, edgeBps: +(g.edge * 1e4).toFixed(3),
        sizeUsd: usd(g.sizeUsd), grossUsd: usd(g.grossUsd), gasUsd: usd(g.gasUsd), netUsd: usd(g.netUsd), netAtReaction: usd(g.netAtReaction),
        skipped: g.skipped, session: pair.token.stock ? nyseSession(g.at) : undefined, oraclePaused: g.oraclePaused,
      });
    }).catch((e) => this.fail('saving a gap', e));
  }

  /// Aerodrome CL fees follow the price's distance from its recent average, so they move within seconds.
  async refreshClFees() {
    if (!this.ready) return;
    const cl = [...this.byKey.values()].filter((x) => ['cl', 'meta'].includes(x.pool.venue.type));
    if (!cl.length) return;
    const id = this.snapId;
    const fees = await this.multi(cl.map(({ pool }) => ({ target: pool.addr, functionName: 'fee', args: [], a: feeAbi })));
    if (!this.ready || id !== this.snapId) return;
    const pairs = new Set();
    cl.forEach(({ pool, pair }, i) => {
      if (fees[i] === null || Number(fees[i]) === pool.feePpm) return;
      pool.feePpm = Number(fees[i]);
      if (pool.rate) pool.rate = rateOf(pool);
      pairs.add(pair);
    });
    for (const pair of pairs) this.discard(this.tracker.reseed(pair), 'fee change');
  }

  /// Dynamic fees can change without a log. The same read shows whether any price in memory went wrong.
  async refreshFees() {
    if (!this.ready) return;
    const { block, reads } = await this.readPools([this.refPair, ...this.pairs], true);
    const aero = [...this.byKey.values()].map((x) => x.pool).filter((x) => x.venue.type === 'aero');
    const aeroFees = await this.multi(aero.map((x) => ({ target: x.venue.factory, functionName: 'getFee', args: [x.addr, x.isStable], a: aeroAbi })), block);
    const changed = new Set();
    aero.forEach((x, i) => {
      if (aeroFees[i] === null || Number(aeroFees[i]) * 100 === x.feePpm) return;
      x.feePpm = Number(aeroFees[i]) * 100;
      changed.add(x);
    });
    await sleep(2000); // logs of that block may still be on their way
    if (!this.ready) return;
    const wrong = [];
    for (const { pool, patch } of reads) {
      if (!patch) continue;
      if (!this.byKey.has(pool.addr.toLowerCase())) { Object.assign(pool, patch); pool.rate = rateOf(pool); continue; }
      const { mid, rate, ...fees } = patch;
      const pair = this.byKey.get(pool.addr.toLowerCase()).pair;
      Object.assign(pool, fees);
      if (pool.rate && !pool.isStable) pool.rate = rateOf(pool);
      if (pool.lastPos >= (Number(block) + 1) * 1e6) continue; // it moved after the read
      if (pool.isStable && changed.has(pool)) { pool.rate = rate; continue; }
      const truth = pool.isStable ? rate : rateOf({ ...pool, mid });
      if (!pool.rate || Math.abs(truth.buy / pool.rate.buy - 1) > 1e-6 || Math.abs(truth.sell / pool.rate.sell - 1) > 1e-6) wrong.push(`${pair.loan.sym}/${pair.token.sym} ${pool.label}`);
    }
    if (this.refPool.rate) this.setNative(this.refPool, this.refPair);
    if (wrong.length) {
      this.total.drift += wrong.length;
      return this.resnapshot(`${wrong.length} pools did not match the chain (${wrong.slice(0, 3).join(', ')})`);
    }
    for (const pair of this.pairs) this.discard(this.tracker.reseed(pair), 'fee change');
    this.log(`fees refreshed, ${reads.length} pools match the chain at block ${block}`);
  }

  /// Only with --fit. Drops the pools that cost the most when the chain does not fit in its share of the budget.
  fit() {
    const p = this.budget.projected(this.name);
    if (!this.ready || p.total <= this.share) return;
    const all = [...this.byKey.values()];
    const count = all.reduce((n, x) => n + (x.pool.count ?? 0), 0) || 1;
    const target = Math.max(this.share - p.calls, this.share / 2);
    const drops = chooseDrops(all.map(({ pool, pair }) => ({ pool, pair, cost: (p.logs * (pool.count ?? 0)) / count })), target);
    if (!drops.length) return;
    const gone = new Set(drops.map((d) => d.pool));
    this.log(`${mega(p.total)} CU a day does not fit in ${mega(this.share)}. Dropped ${drops.length} of ${all.length} pools:`);
    for (const d of drops) this.log(`  dropped ${d.pair.loan.sym}/${d.pair.token.sym} ${d.pool.label} (${mega(d.cost)} CU a day)`);
    this.save({ type: 'drop', pools: drops.map((d) => `${d.pair.loan.sym}/${d.pair.token.sym} ${d.pool.label}`) });
    for (const pair of this.pairs) pair.pools = pair.pools.filter((x) => !gone.has(x));
    this.pairs = this.pairs.filter((x) => x.pools.length >= 2);
    this.index();
    for (const { pool } of this.byKey.values()) pool.count = 0;
    if (!this.pairs.length) return this.stop('no pools are left that fit the budget');
    this.planned = this.remeasure = true; // subscribe again with the shorter list
    this.drop?.();
  }

  heartbeat() {
    const p = this.budget.projected(this.name);
    const { logs, gaps, sized, discarded, reaction, from } = this.minute;
    this.save({ type: 'hb', seconds: Math.round((Date.now() - from) / 1000), logs, gaps, sized, discarded, pools: this.byKey.size, projectedCu: Math.round(p.total), stillOpen: this.tracker.open().length, total: { ...this.total } });
    this.log(`last minute: ${logs} logs, ${gaps} gaps closed, ${sized} sized, median reaction ${median(reaction) ?? '-'} blocks | projected ${mega(p.total)} CU a day (${mega(p.logs)} logs, ${mega(p.calls)} calls), ${mega(this.budget.used)} of ${mega(this.budget.daily)} used today`);
    this.minute = { logs: 0, gaps: 0, sized: 0, discarded: 0, reaction: [], from: Date.now() };
    this.budget.save();
  }

  async finish() {
    clearTimeout(this.fitTimer);
    for (const t of this.timers ?? []) clearInterval(t);
    for (const { g, done } of this.queue.splice(0)) { g.skipped = 'the run ended first'; done(); }
    for (let i = 0; i < 100 && (this.settling.size || this.active); i++) await sleep(100);
    this.heartbeat();
  }
}

export async function main(args = process.argv.slice(2)) {
  const names = args.filter((a) => !a.startsWith('--'));
  const picked = names.length ? names : W.chains;
  const bad = picked.filter((n) => !W.chains.includes(n));
  if (bad.length) { console.log(`cannot watch ${bad.join(', ')}, use: ${W.chains.join(', ')}`); process.exitCode = 1; return; }
  mkdirSync(OUT, { recursive: true });
  const watchers = [];
  const say = (...a) => console.log(new Date().toISOString().slice(11, 19), '[budget]', ...a);
  const stopAll = (why) => watchers.forEach((w) => w.stop(why));
  const budget = new Budget({
    daily: W.dailyCu, file: join(OUT, 'cu.json'),
    onWarn: (b) => say(`WARN ${mega(b.used)} CU used today, 80 percent of the ${mega(b.daily)} budget`),
    onStop: (b) => { say(`${mega(b.used)} CU used today, the ${mega(b.daily)} budget is gone. Raise DAILY_CU_BUDGET or start again tomorrow (UTC).`); stopAll('daily CU budget reached'); },
  });
  if (budget.spent) { say(`the ${mega(budget.daily)} CU budget for today is already used. Raise DAILY_CU_BUDGET or start again tomorrow (UTC).`); return; }
  // viem's errors carry the full RPC URL, so nothing may reach Node's default crash output.
  const onReject = (e) => { console.log('UNHANDLED', clean(e)); for (const w of watchers) w.total.unhandled++; process.exitCode = 1; };
  process.on('unhandledRejection', onReject);
  process.on('uncaughtException', onReject);
  const onSignal = () => stopAll('interrupted');
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  for (const name of picked) {
    const cfg = chains[name];
    if (!wssUrl(cfg)) { console.log(`[${name}] skipped: ${cfg.rpcEnv} is not set in .env`); continue; }
    watchers.push(new Watcher(name, cfg, { tail: args.includes('--tail'), budget, share: W.dailyCu / picked.length, fit: args.includes('--fit') }));
  }
  const guard = (w, job) => job.catch(async (e) => {
    w.stop('error');
    console.log(`[${w.name}] stopped:`, clean(e));
    process.exitCode = 1;
  });
  await Promise.all(watchers.map((w) => guard(w, w.prepare())));
  const timer = process.env.WATCH_MINUTES && setTimeout(() => stopAll('WATCH_MINUTES is over'), Number(process.env.WATCH_MINUTES) * 60_000);
  await Promise.all(watchers.map((w) => guard(w, w.run())));
  clearTimeout(timer);
  budget.save();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { await main(); process.exit(); }
