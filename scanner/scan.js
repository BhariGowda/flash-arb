// Read-only arbitrage scanner. It never needs or uses a private key.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPublicClient, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, http, isAddressEqual, keccak256, parseAbi, parseAbiParameters, zeroAddress } from 'viem';
import { crossings, geomSizes, midFromSqrt, rates, v2Out, v4Fee } from './math.js';
import { findTokens, safeSymbol, transferProblem } from './tail.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const envFile = join(HERE, '..', '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const { chains, settings: S } = await import(process.env.SCAN_CONFIG ? pathToFileURL(process.env.SCAN_CONFIG).href : './config.js');

const DATA = process.env.DATA_DIR || join(HERE, 'data');
mkdirSync(DATA, { recursive: true });

const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const GAS_ORACLE = '0x420000000000000000000000000000000000000F';
const mcAbi = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[])',
]);
const abi = parseAbi([
  'function getBlockNumber() view returns (uint256)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function token0() view returns (address)',
  'function factory() view returns (address)',
  'function getPair(address,address) view returns (address)',
  'function getReserves() view returns (uint112, uint112)',
  'function getAmountOut(uint256,address) view returns (uint256)',
  'function fee() view returns (uint24)',
  'function slot0() view returns (uint160)',
  'function getL1FeeUpperBound(uint256) view returns (uint256)',
]);
const v3Abi = parseAbi([
  'function getPool(address,address,uint24) view returns (address)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 limit)) returns (uint256, uint160, uint32, uint256)',
]);
const clAbi = parseAbi([
  'function getPool(address,address,int24) view returns (address)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, int24 tickSpacing, uint160 limit)) returns (uint256, uint160, uint32, uint256)',
]);
const metaAbi = parseAbi([
  'function factoryRegistry() view returns (address)',
  'function quoteExactInputSingleV3(address, address, uint256, uint160) returns (uint256, uint160, uint32)',
]);
const v4Abi = parseAbi([
  'function poolManager() view returns (address)',
  'function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)',
  'function getLiquidity(bytes32) view returns (uint128)',
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Params { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(Params) returns (uint256, uint256)',
]);
const v4Id = (k) => keccak256(encodeAbiParameters(parseAbiParameters('address, address, uint24, int24, address'), [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks]));
const aeroAbi = parseAbi([
  'function getPool(address,address,bool) view returns (address)',
  'function getFee(address,bool) view returns (uint256)',
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// viem wraps errors several levels deep. The useful parts are the HTTP status and the node's own message.
function why(e) {
  let status, details, x = e;
  for (let n = 0; x && n < 8; n++, x = x.cause) { status ??= x.status; details ??= x.details; }
  return { status, details: String(details || '') };
}
// RPC errors contain the full URL, so strip the key before printing.
const clean = (e) => {
  const { status, details } = why(e);
  const text = [String(e?.shortMessage || e?.message || e).split('\n')[0], status && `HTTP ${status}`, details].filter(Boolean).join(' | ');
  return text.replace(/https?:\/\/\S+/g, '<rpc>').replace(/\/v2\/[\w-]+/g, '/v2/***').slice(0, 300);
};
const isRateLimit = (e) => {
  const { status, details } = why(e);
  return status === 429 || /rate limit|too many requests|compute units per second|throughput/i.test(details);
};
const call = (target, functionName, args = [], a = abi) => ({ target, functionName, args, a });

class Scanner {
  constructor(name, cfg, tail = false) {
    this.name = tail ? `${name}-tail` : name; // separate logs, so the two lists never mix in the report
    this.cfg = cfg;
    this.tail = tail;
    this.checked = new Map(); // token and pool -> transfer problem, '' when clean
    this.client = createPublicClient({ transport: http(process.env[cfg.rpcEnv] || cfg.publicRpc, { retryCount: 2, timeout: 15_000 }) });
    this.pairs = [];
    this.nativeUsd = 0;
    this.cooldown = new Map();
    this.lost = 0; // quotes the RPC could not serve
    this.lostWhy = '';
    this.stats = { rounds: 0, errors: 0, found: 0, best: -Infinity, bestRoute: '', near: null, unquotable: new Set() };
  }

  log(...a) { console.log(new Date().toISOString().slice(11, 19), `[${this.name}]`, ...a); }

  /// eth_call that waits and retries when the RPC says to slow down.
  async send(tx) {
    for (let n = 0; ; n++) {
      try { return await this.client.call(tx); } catch (e) {
        if (!isRateLimit(e) || n >= 5) throw e;
        await sleep(500 * 2 ** n);
      }
    }
  }

  /// One result per call. null means that call failed.
  async multi(calls, blockNumber, split = false) {
    const out = [];
    for (let i = 0; i < calls.length; i += 300) {
      const part = calls.slice(i, i + 300);
      const data = encodeFunctionData({
        abi: mcAbi, functionName: 'aggregate3',
        args: [part.map((c) => ({ target: c.target, allowFailure: true, callData: encodeFunctionData({ abi: c.a, functionName: c.functionName, args: c.args }) }))],
      });
      let res;
      try {
        res = await this.send({ to: MULTICALL, data, blockNumber });
      } catch (e) {
        // Quoting a huge trade in a thin pool can exceed the node's limits. Split so only that quote is lost.
        if (!split || isRateLimit(e)) throw e;
        if (part.length === 1) { this.lost++; this.lostWhy = clean(e); out.push(null); continue; }
        const half = part.length >> 1;
        out.push(...(await this.multi(part.slice(0, half), blockNumber, true)), ...(await this.multi(part.slice(half), blockNumber, true)));
        continue;
      }
      const rows = decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data: res.data });
      rows.forEach((r, j) => {
        try {
          out.push(r.success && r.returnData !== '0x' ? decodeFunctionResult({ abi: part[j].a, functionName: part[j].functionName, data: r.returnData }) : null);
        } catch { out.push(null); }
      });
    }
    return out;
  }

  async init() {
    const id = await this.client.getChainId();
    if (id !== this.cfg.chainId) throw new Error(`${this.cfg.rpcEnv} points at chain ${id}, expected ${this.cfg.chainId}`);

    const names = Object.keys(this.cfg.tokens);
    const res = await this.multi(names.flatMap((n) => [call(this.cfg.tokens[n], 'symbol'), call(this.cfg.tokens[n], 'decimals')]));
    this.tokens = {};
    names.forEach((n, i) => {
      const [sym, dec] = [res[2 * i], res[2 * i + 1]];
      if (sym?.toLowerCase() !== n.toLowerCase() || dec === null) return this.log(`WARN dropped ${n}: on-chain symbol is ${sym}`);
      this.tokens[n] = { sym: n, addr: this.cfg.tokens[n], dec: Number(dec) };
    });
    this.native = this.tokens[this.cfg.native];
    this.stable = this.tokens[this.cfg.stable];
    if (!this.native || !this.stable) throw new Error('native or stable token failed the on-chain check');

    const ask = this.cfg.venues.flatMap((v) => {
      if (v.type === 'v4') return [call(v.quoter, 'poolManager', [], v4Abi), call(v.view, 'poolManager', [], v4Abi)];
      if (v.type === 'meta') return [call(v.quoter, 'factoryRegistry', [], metaAbi), null];
      return [v.quoter ? call(v.quoter, 'factory') : null, null];
    });
    const answers = await this.multi(ask.filter(Boolean));
    const got = ask.map((c) => (c ? answers.shift() : undefined));
    this.venues = this.cfg.venues.filter((v, i) => {
      const [a, b] = [got[2 * i], got[2 * i + 1]];
      const same = (x, y) => x && isAddressEqual(x, y);
      const ok = v.type === 'v4' ? same(a, v.manager) && same(b, v.manager) : v.type === 'meta' ? !!a : !v.quoter || same(a, v.factory);
      if (!ok) this.log(`WARN dropped venue ${v.name}: its contracts do not match on-chain`);
      return ok;
    });
    await this.reload();
  }

  async reload() {
    if (this.tail) await this.loadTail();
    await this.discover();
    if (this.tail) await this.dropBadTokens();
    this.log(`watching ${this.pairs.reduce((n, p) => n + p.pools.length, 0)} pools in ${this.pairs.length} pairs, ${this.native.sym} = $${this.nativeUsd.toFixed(2)}`);
  }

  async loadTail() {
    const { native, stable } = this;
    const majors = new Set(Object.values(this.cfg.tokens).map((a) => a.toLowerCase()));
    const addrs = (await findTokens(this.cfg.paprika, S.tail)).filter((a) => !majors.has(a)).slice(0, S.tail.maxTokens);
    const res = await this.multi(addrs.flatMap((a) => [call(a, 'symbol'), call(a, 'decimals')]));
    this.tokens = { [native.sym]: native, [stable.sym]: stable };
    addrs.forEach((a, i) => {
      if (res[2 * i + 1] === null) return;
      const sym = `${safeSymbol(res[2 * i])}.${a.slice(2, 6)}`; // names repeat, so tag each with its address
      this.tokens[a] = { sym, addr: a, dec: Number(res[2 * i + 1]) };
    });
    this.log(`${Object.keys(this.tokens).length - 2} candidate tokens found, looking for ones with two or more pools...`);
  }

  /// Transfer taxes and blocked sells make fake gaps that never close. Remove those tokens.
  async dropBadTokens() {
    const reasons = {};
    this.log('testing transfers on every pool, this can take a minute the first time...');
    for (const p of this.pairs.slice(1)) {
      // A trap can sit on a single pool, so test each one. V4 pools share the manager contract.
      const holders = new Set(p.pools.map((x) => (x.id ? x.venue.manager : x.addr)));
      for (const holder of holders) {
        const key = `${p.token.addr}|${holder}`;
        if (!this.checked.has(key)) {
          let problem;
          try {
            const [bal] = await this.multi([call(p.token.addr, 'balanceOf', [holder])]);
            problem = await transferProblem((tx) => this.send(tx), p.token.addr, holder, bal ?? 0n);
          } catch (e) { problem = `not testable: ${clean(e)}`; }
          this.checked.set(key, problem);
        }
        if (this.checked.get(key)) { reasons[p.token.sym] = this.checked.get(key); break; }
      }
    }
    this.pairs = this.pairs.filter((p, k) => k === 0 || !reasons[p.token.sym]);
    const list = Object.entries(reasons);
    if (list.length) this.log(`rejected ${list.length} tokens: ${list.slice(0, 8).map(([k, v]) => `${k} (${v})`).join(', ')}${list.length > 8 ? ', ...' : ''}`);
  }

  async discover() {
    const { native, stable } = this;
    const others = Object.values(this.tokens).filter((t) => t !== native && t !== stable);
    const pairs = [[stable, native], ...others.flatMap((t) => [[stable, t], [native, t]])].map(([loan, token]) => ({ loan, token, pools: [] }));

    const want = [];
    for (const p of pairs) for (const v of this.venues) {
      const [a, b] = [p.loan.addr, p.token.addr];
      const add = (label, extra, c) => want.push({ p, pool: { label, venue: v, ...extra }, c });
      if (v.type === 'v2') add(v.name, { feePpm: v.feePpm }, call(v.factory, 'getPair', [a, b]));
      if (v.type === 'v3') for (const t of v.tiers) add(`${v.name}-${t}`, { tier: t, feePpm: t }, call(v.factory, 'getPool', [a, b, t], v3Abi));
      if (v.type === 'meta') for (const t of v.tiers) add(`${v.name}-${t}`, { tier: t }, call(v.factory, 'getPool', [a, b, t], clAbi));
      if (v.type === 'v4') {
        // V4 can hold plain ETH/BNB as well as the wrapped token, and those are separate pools.
        const nat = p.loan === native || p.token === native;
        for (const [fee, tickSpacing] of v.tiers) for (const raw of nat ? [false, true] : [false]) {
          const [la, ta] = [p.loan, p.token].map((t) => (raw && t === native ? zeroAddress : t.addr));
          const loanIs0 = BigInt(la) < BigInt(ta);
          const key = { currency0: loanIs0 ? la : ta, currency1: loanIs0 ? ta : la, fee, tickSpacing, hooks: zeroAddress };
          add(`${v.name}-${fee}${raw ? '-eth' : ''}`, { key, id: v4Id(key), loanIs0 }, call(v.view, 'getSlot0', [v4Id(key)], v4Abi));
        }
      }
      if (v.type === 'cl') for (const t of v.tiers) add(`${v.name}-${t}`, { tier: t }, call(v.factory, 'getPool', [a, b, t], clAbi));
      if (v.type === 'aero') for (const st of [false, true]) add(`${v.name}-${st ? 's' : 'v'}`, { isStable: st }, call(v.factory, 'getPool', [a, b, st], aeroAbi));
    }
    const addrs = await this.multi(want.map((w) => w.c));
    const live = want.filter((w, i) => {
      if (w.pool.id) { w.pool.addr = w.pool.id; w.sqrt = addrs[i]?.[0]; return w.sqrt > 0n; }
      w.pool.addr = addrs[i];
      return addrs[i] && addrs[i] !== zeroAddress;
    });

    const probe = (t) => 10n ** BigInt(t.dec) / (t === native ? 10n : 1n); // small amount for stable-curve pools
    const info = await this.multi(live.flatMap(({ p, pool }) => (pool.id ? [
      call(pool.venue.view, 'getLiquidity', [pool.id], v4Abi), ...Array(3).fill(call(MULTICALL, 'getBlockNumber')),
    ] : [
      call(pool.addr, 'token0'),
      call(p.loan.addr, 'balanceOf', [pool.addr]),
      pool.venue.type === 'aero' ? call(pool.venue.factory, 'getFee', [pool.addr, pool.isStable], aeroAbi) : call(pool.addr, 'fee'),
      call(pool.addr, 'getAmountOut', [probe(p.loan) * 100n, p.loan.addr]),
    ])));
    live.forEach(({ p, pool, sqrt }, i) => {
      const [t0, bal, fee, out] = info.slice(4 * i, 4 * i + 4);
      if (pool.id) {
        if (!t0) return; // no liquidity in range
        // All V4 tokens sit in one contract, so size the pool from its liquidity instead of a balance.
        pool.bal = pool.loanIs0 ? (t0 << 96n) / sqrt : (t0 * sqrt) >> 96n;
        p.pools.push(pool);
        return;
      }
      if (!t0 || bal === null) return;
      pool.loanIs0 = isAddressEqual(t0, p.loan.addr);
      pool.bal = bal;
      if (pool.venue.type === 'aero') {
        if (fee === null) return;
        pool.feePpm = Number(fee) * 100; // bps to ppm
        pool.probeLoan = probe(p.loan) * 100n;
        pool.probeTok = out;
        if (pool.isStable && !out) return;
      }
      p.pools.push(pool);
    });

    // Price the native token from the deepest stable/native pool.
    await this.refresh(pairs.slice(0, 1));
    const deep = pairs[0].pools.filter((x) => x.rate && !x.id).sort((x, y) => (y.bal > x.bal ? 1 : -1))[0];
    if (!deep) throw new Error('no stable/native pool found, cannot price gas');
    this.setNative(deep, pairs[0]);
    this.refPool = deep;
    for (const p of pairs) p.pools = p.pools.filter((x) => x === deep || this.usd(x.bal, p.loan) >= S.minPoolUsd);
    this.pairs = pairs.filter((p) => p === pairs[0] || p.pools.length >= 2);
    this.discoveredAt = Date.now();
  }

  setNative(pool, pair) {
    this.nativeUsd = (pool.rate.sell / (1 - (pool.feePpm || 0) / 1e6)) * 10 ** (pair.token.dec - pair.loan.dec);
  }
  usd(raw, t) { return (Number(raw) / 10 ** t.dec) * (t === this.native ? this.nativeUsd : 1); }
  raw(usd, t) { return BigInt(Math.floor((usd / (t === this.native ? this.nativeUsd : 1)) * 10 ** Math.min(t.dec, 9))) * 10n ** BigInt(Math.max(t.dec - 9, 0)); }

  /// Reads every pool in one block snapshot and returns that block number.
  async refresh(pairs) {
    const at0 = this.cfg.arbitrum ? await this.client.getBlockNumber({ cacheTime: 0 }) : undefined;
    const calls = [call(MULTICALL, 'getBlockNumber')];
    const read = [];
    for (const p of pairs) for (const x of p.pools) {
      const at = calls.length;
      const type = x.venue.type;
      if (type === 'v3') calls.push(call(x.addr, 'slot0'));
      else if (type === 'v4') calls.push(call(x.venue.view, 'getSlot0', [x.id], v4Abi));
      else if (type === 'cl' || type === 'meta') calls.push(call(x.addr, 'slot0'), call(x.addr, 'fee'));
      else if (x.isStable) calls.push(call(x.addr, 'getAmountOut', [x.probeLoan, p.loan.addr]), call(x.addr, 'getAmountOut', [x.probeTok, p.token.addr]));
      else calls.push(call(x.addr, 'getReserves'));
      read.push([x, at]);
    }
    const r = await this.multi(calls, at0);
    for (const [x, at] of read) {
      x.rate = null;
      const a = r[at];
      if (a === null) continue;
      if (x.venue.type === 'v4') {
        const [sqrt, , pf, lp] = a;
        if (sqrt > 0n) x.rate = rates(midFromSqrt(sqrt, x.loanIs0), v4Fee(pf, lp, x.loanIs0), v4Fee(pf, lp, !x.loanIs0));
      } else if (['v3', 'cl', 'meta'].includes(x.venue.type)) {
        if (x.venue.type !== 'v3') { if (r[at + 1] === null) continue; x.feePpm = Number(r[at + 1]); }
        if (a > 0n) x.rate = rates(midFromSqrt(a, x.loanIs0), x.feePpm);
      } else if (x.isStable) {
        if (a > 0n && r[at + 1]) x.rate = { buy: Number(a) / Number(x.probeLoan), sell: Number(r[at + 1]) / Number(x.probeTok) };
      } else {
        const [rl, rt] = x.loanIs0 ? a : [a[1], a[0]];
        if (rl > 0n && rt > 0n) x.rate = rates(Number(rt) / Number(rl), x.feePpm);
      }
    }
    return at0 ?? r[0];
  }

  /// Exact output for each [amountIn] on one pool, using the DEX's own quoter.
  async quote(pool, pair, isBuy, amounts, block) {
    const [i, o] = isBuy ? [pair.loan, pair.token] : [pair.token, pair.loan];
    const type = pool.venue.type;
    if (type === 'v2') {
      const [r] = await this.multi([call(pool.addr, 'getReserves')], block);
      if (!r) return amounts.map(() => null);
      const inIs0 = isBuy === pool.loanIs0;
      return amounts.map((a) => v2Out(a, inIs0 ? r[0] : r[1], inIs0 ? r[1] : r[0], pool.feePpm));
    }
    const r = await this.multi(amounts.map((a) => (type === 'aero'
      ? call(pool.addr, 'getAmountOut', [a, i.addr])
      : type === 'meta' ? call(pool.venue.quoter, 'quoteExactInputSingleV3', [pool.addr, i.addr, a, 0n], metaAbi)
      : type === 'v4' ? call(pool.venue.quoter, 'quoteExactInputSingle', [{ poolKey: pool.key, zeroForOne: isBuy === pool.loanIs0, exactAmount: a, hookData: '0x' }], v4Abi)
      : call(pool.venue.quoter, 'quoteExactInputSingle', [type === 'v3'
        ? { tokenIn: i.addr, tokenOut: o.addr, amountIn: a, fee: pool.tier, limit: 0n }
        : { tokenIn: i.addr, tokenOut: o.addr, amountIn: a, tickSpacing: pool.tier, limit: 0n }], type === 'v3' ? v3Abi : clAbi))), block, true);
    return r.map((x) => (Array.isArray(x) ? x[0] : x)); // null means the quoter reverted
  }

  async tryUsd(route, pair, sizes, block) {
    const amounts = sizes.map((u) => this.raw(u, pair.loan));
    const mid = await this.quote(route.buy, pair, true, amounts, block);
    const back = await this.quote(route.sell, pair, false, mid.map((m) => m ?? 0n), block);
    return sizes.map((u, i) => ({
      sizeUsd: u,
      failed: mid[i] === null ? route.buy.label : mid[i] > 0n && back[i] === null ? route.sell.label : null,
      grossUsd: this.usd((back[i] ?? 0n) - amounts[i], pair.loan) - (u * S.flashFeeBps) / 1e4,
    }));
  }

  async gasUsd() {
    if (this.gas && Date.now() - this.gas.at < 30_000) return this.gas.usd;
    const price = await this.client.getGasPrice();
    let wei = price * S.gasUnits;
    if (this.cfg.l1Fee) {
      const [l1] = await this.multi([call(GAS_ORACLE, 'getL1FeeUpperBound', [900n])]);
      wei += l1 ?? 0n;
    }
    this.gas = { at: Date.now(), usd: (Number(wei) / 1e18) * this.nativeUsd };
    return this.gas.usd;
  }

  async size(route, pair, block) {
    const grid = geomSizes(S.minTradeUsd, S.maxTradeUsd, 12);
    const pick = (rows) => rows.reduce((m, r) => (r.grossUsd > m.grossUsd ? r : m));
    const rows = await this.tryUsd(route, pair, grid, block);
    if (rows.every((x) => x.failed)) return { failed: rows[0].failed };
    const first = pick(rows);
    const i = grid.indexOf(first.sizeUsd);
    const fine = geomSizes(grid[Math.max(i - 1, 0)], grid[Math.min(i + 1, 11)], 9);
    return pick([first, ...(await this.tryUsd(route, pair, fine, block))]);
  }

  async round() {
    const block = await this.refresh(this.pairs);
    if (this.refPool.rate) this.setNative(this.refPool, this.pairs[0]);
    this.stats.rounds++;
    for (const pair of this.pairs) {
      const { best, routes } = crossings(pair.pools);
      if (best > this.stats.best) {
        this.stats.best = best;
        this.stats.bestRoute = `${pair.loan.sym}/${pair.token.sym}`;
      }
      let sized = 0;
      for (const route of routes) {
        const key = `${pair.loan.sym}>${pair.token.sym}|${route.buy.label}>${route.sell.label}`;
        // Dust pools can sit "crossed" for hours. Do not pay to re-quote an unchanged loser.
        const cd = this.cooldown.get(key);
        if (cd && Date.now() - cd.at < 60_000 && Math.abs(cd.edge - route.edge) < 1e-4) continue;
        if (++sized > 3) break; // counted after the cooldown check, so dead pools cannot crowd out real ones
        const best1 = await this.size(route, pair, block);
        if (best1.failed) {
          this.stats.unquotable.add(`${pair.loan.sym}/${pair.token.sym} ${best1.failed}`);
          this.cooldown.set(key, { at: Date.now(), edge: route.edge });
          continue;
        }
        const gasUsd = await this.gasUsd();
        const netUsd = best1.grossUsd - gasUsd;
        if (!this.stats.near || netUsd > this.stats.near.netUsd) this.stats.near = { key, netUsd, gasUsd, ...best1 };
        if (netUsd <= 0) { this.cooldown.set(key, { at: Date.now(), edge: route.edge }); continue; }
        this.cooldown.delete(key);
        this.stats.found++;
        this.save({ type: 'gap', block: Number(block), route: key, sizeUsd: +best1.sizeUsd.toFixed(2), grossUsd: +best1.grossUsd.toFixed(4), gasUsd: +gasUsd.toFixed(4), netUsd: +netUsd.toFixed(4), edgeBps: +(route.edge * 1e4).toFixed(2), token: pair.token.addr, buy: route.buy.addr, sell: route.sell.addr });
        this.log(`GAP ${key} size $${best1.sizeUsd.toFixed(0)} net $${netUsd.toFixed(3)} (gas $${gasUsd.toFixed(4)}) block ${block}`);
      }
    }
  }

  /// One snapshot: the best possible route at each trade size, across every pair and pool.
  async sizeTable(sizes = [25, 250, 2_500, 25_000, 100_000, 250_000]) {
    await this.init();
    const block = await this.refresh(this.pairs);
    const gas = await this.gasUsd();
    const best = sizes.map(() => null);
    this.log('checking every pool at every size, this can take a minute or two...');
    for (const pair of this.pairs) {
      const amounts = sizes.map((u) => this.raw(u, pair.loan));
      const buys = [];
      for (const p of pair.pools) buys.push(await this.quote(p, pair, true, amounts, block));
      // For a given seller, the best buyer is the top one, or the runner-up when they are the same pool.
      const top = sizes.map((_, i) => pair.pools.map((_, k) => k).filter((k) => buys[k][i] > 0n)
        .sort((x, y) => (buys[y][i] > buys[x][i] ? 1 : -1)).slice(0, 2));
      for (const [s, seller] of pair.pools.entries()) {
        const buyer = top.map((t) => t.find((k) => k !== s));
        const back = await this.quote(seller, pair, false, buyer.map((k, i) => (k === undefined ? 0n : buys[k][i])), block);
        sizes.forEach((_, i) => {
          if (buyer[i] === undefined || !back[i]) return;
          const gross = this.usd(back[i] - amounts[i], pair.loan);
          if (!best[i] || gross > best[i].gross) best[i] = { gross, route: `${pair.loan.sym}>${pair.token.sym} ${pair.pools[buyer[i]].label} > ${seller.label}` };
        });
      }
    }
    console.log(`\n${this.name}, block ${block}, gas $${gas.toFixed(4)}`);
    console.table(sizes.map((u, i) => (best[i] ? {
      loan: `$${u.toLocaleString('en-US')}`,
      bestRoute: best[i].route,
      beforeCosts: +best[i].gross.toFixed(4),
      'net, free lender': +(best[i].gross - gas).toFixed(4),
      'net, 0.05% lender': +(best[i].gross - gas - u * 0.0005).toFixed(4),
    } : { loan: `$${u.toLocaleString('en-US')}`, bestRoute: 'no route' })));
    if (this.lost) this.log(`${this.lost} quotes were refused by the RPC and left out. Last reason: ${this.lostWhy}`);
  }

  save(row) {
    const t = new Date().toISOString();
    appendFileSync(join(DATA, `${this.name}-${t.slice(0, 10)}.jsonl`), JSON.stringify({ t, chain: this.name, ...row }) + '\n');
  }

  heartbeat() {
    const s = this.stats;
    const bestBps = Number.isFinite(s.best) ? +(s.best * 1e4).toFixed(2) : null;
    this.save({ type: 'hb', rounds: s.rounds, errors: s.errors, found: s.found, bestBps, bestNetUsd: s.near ? +s.near.netUsd.toFixed(4) : null });
    this.log(`last minute: ${s.rounds} rounds, ${s.found} gap logs, ${s.errors} errors, closest ${bestBps} bps after fees (${s.bestRoute})`);
    if (s.near) this.log(`  best real quote: ${s.near.key} size $${s.near.sizeUsd.toFixed(0)}, gross $${s.near.grossUsd.toFixed(4)}, gas $${s.near.gasUsd.toFixed(4)}, net $${s.near.netUsd.toFixed(4)}`);
    if (s.unquotable.size) this.log(`  quoter failed at every size: ${[...s.unquotable].join(', ')}`);
    this.stats = { rounds: 0, errors: 0, found: 0, best: -Infinity, bestRoute: '', near: null, unquotable: new Set() };
  }

  async run() {
    await this.init();
    let hb = Date.now();
    for (;;) {
      const t = Date.now();
      try {
        if (t - this.discoveredAt > S.rediscoverMs) await this.reload();
        await this.round();
      } catch (e) {
        this.stats.errors++;
        this.log('error:', clean(e));
        await sleep(3000);
      }
      if (Date.now() - hb >= 60_000) { this.heartbeat(); hb = Date.now(); }
      if (process.env.MAX_ROUNDS && --process.env.MAX_ROUNDS <= 0) { this.heartbeat(); return; }
      await sleep(Math.max(0, Math.max(S.intervalMs, this.cfg.blockMs || 0) - (Date.now() - t)));
    }
  }
}

const args = process.argv.slice(2);
const sizesOnly = args.includes('--sizes');
const tail = args.includes('--tail');
const names = args.filter((a) => !a.startsWith('--'));
const picked = names.length ? names : Object.keys(chains);
const runOne = async (name) => {
  const cfg = chains[name];
  if (!cfg) return console.log(`unknown chain ${name}, use: ${Object.keys(chains).join(', ')}`);
  if (!process.env[cfg.rpcEnv] && !cfg.publicRpc) return console.log(`[${name}] skipped: ${cfg.rpcEnv} is not set in .env`);
  try { await (sizesOnly ? new Scanner(name, cfg, tail).sizeTable() : new Scanner(name, cfg, tail).run()); } catch (e) { console.log(`[${name}] stopped:`, clean(e)); process.exitCode = 1; }
};
// The size check is heavy, so do one chain at a time. The scanner watches chains side by side.
if (sizesOnly) for (const name of picked) await runOne(name);
else await Promise.all(picked.map(runOne));
