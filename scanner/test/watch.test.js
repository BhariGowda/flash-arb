import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hash, KEY, MockNode, POOL_A, POOL_B } from './mock-node.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const TMP = mkdtempSync(join(tmpdir(), 'watch-test-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
process.env.DATA_DIR = TMP;
process.env.SCAN_CONFIG = join(HERE, 'watch-config.js');
delete process.env.MOCK_WSS_URL;

const printed = [];
const print = console.log;
console.log = (...a) => { printed.push(a.join(' ')); };
after(() => { console.log = print; });

const { Watcher, wssUrl } = await import('../watch.js');
const { chains, settings: { watch: W } } = await import('./watch-config.js');
const { Budget } = await import('../budget.js');
const { clean, Scanner } = await import('../core.js');

const until = async (what, fn) => {
  for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); }
  assert.fail(`timed out: ${what}`);
};

async function setup(t, { daily = 1e9, ...options } = {}) {
  const node = new MockNode();
  node.set(POOL_A, 2000);
  node.set(POOL_B, 2000);
  await node.start();
  process.env.MOCK_RPC_URL = node.url;
  const box = {};
  const budget = new Budget({ daily, onStop: () => box.w.stop('daily CU budget reached') });
  const w = box.w = new Watcher('base', chains.base, { budget, ...options });
  const rows = [];
  w.save = (r) => rows.push(r);
  const run = w.prepare().then(() => w.run());
  t.after(async () => { w.stop('test over'); await run.catch(() => {}); node.stop(); });
  await until('first snapshot', () => w.ready || w.stopped);
  return { node, w, run, budget, gaps: () => rows.filter((r) => r.type === 'gap'), rows };
}

test('measures the exact lifetime of a gap and sizes it at the opening block', async (t) => {
  const { node, w, gaps } = await setup(t);
  node.paused = true;
  node.sync(POOL_A, 2100, 1010, { tx: 77 });
  await until('gap opened', () => w.tracker.open().length === 1);
  await until('gap sized', () => w.tracker.open()[0]?.netUsd > 0);
  node.sync(POOL_B, 2100, 1023, { tx: 88 });
  await until('gap saved', () => gaps().length === 1);
  const [g] = gaps();
  // WETH is dearer in A, so buy in B and sell in A.
  assert.equal(g.route, 'USDC>WETH|dex-b>dex-a');
  assert.deepEqual([g.openBlock, g.closeBlock, g.lifetimeBlocks], [1010, 1023, 13]);
  assert.deepEqual([g.openTx, g.closeTx], [hash(77), hash(88)]);
  assert.equal(g.reactionBlocks, 0, 'the mock chain did not move while we quoted');
  assert.ok(g.netUsd > 0 && Math.abs(g.grossUsd - g.gasUsd - g.netUsd) < 1e-3);
  assert.equal(g.oraclePaused, true);
  assert.match(g.session, /^(regular|extended|closed)$/);
});

test('reactionBlocks is the block when the quote was ready minus the opening block', async (t) => {
  const { node, w, gaps } = await setup(t);
  const tryUsd = w.tryUsd.bind(w);
  w.tryUsd = (...a) => { node.head = 1016; return tryUsd(...a); };
  node.sync(POOL_A, 2100, 1010);
  await until('gap sized', () => w.tracker.open()[0]?.netAtReaction !== undefined);
  node.sync(POOL_B, 2100, 1040);
  await until('gap saved', () => gaps().length === 1);
  assert.equal(gaps()[0].reactionBlocks, 6);
});

test('a price move inside one transaction is not a gap', async (t) => {
  const { node, w, gaps } = await setup(t);
  node.sync(POOL_A, 2100, 1010, { tx: 5, logIndex: 1 });
  node.sync(POOL_B, 2100, 1010, { tx: 5, logIndex: 2 });
  await until('block processed', () => w.buffer.done === 1010);
  assert.equal(w.tracker.open().length + gaps().length, 0);
});

test('out of order arrival gives the same result as ordered arrival', async (t) => {
  const { node, gaps } = await setup(t);
  const a = node.sync(POOL_A, 2100, 1010, { tx: 1, logIndex: 3, send: false });
  const b = node.sync(POOL_B, 2100, 1012, { tx: 2, logIndex: 0, send: false });
  node.send(b);
  node.send(a);
  await until('gap saved', () => gaps().length === 1);
  assert.deepEqual([gaps()[0].openBlock, gaps()[0].closeBlock, gaps()[0].openTx], [1010, 1012, hash(1)]);
});

test('a late log fixes the price and voids only what it makes uncertain', async (t) => {
  const { node, w, gaps, rows } = await setup(t);
  node.sync(POOL_A, 2100, 1010);
  await until('gap opened', () => w.tracker.open().length === 1);
  node.sync(POOL_B, 2100, 1015, { logIndex: 1 });
  await until('gap closed', () => w.tracker.open().length === 0);
  node.sync(POOL_B, 2050, 1015, { logIndex: 0 }); // older than what we have, so the price must not move
  await until('late log seen', () => w.total.late === 1);
  const rate = (p) => w.byKey.get(p.toLowerCase()).pool.rate.buy;
  assert.equal(rate(POOL_A), rate(POOL_B));
  node.sync(POOL_B, 2200, 1015, { logIndex: 5 }); // newer than what we have
  await until('second late log', () => w.total.late === 2);
  assert.ok(rate(POOL_B) < rate(POOL_A));
  await until('settled', () => w.settling.size === 0);
  assert.equal(gaps().length, 0);
  assert.equal(w.tracker.open().length, 0);
  assert.equal(w.total.resnapshots, 0);
  const lost = rows.filter((r) => r.type === 'discarded');
  assert.ok(lost.length >= 1 && lost.every((r) => r.why === 'late log'));
  assert.deepEqual([lost[0].openBlock, lost[0].livedAtLeast], [1010, 5]);
  node.sync(POOL_B, 2100, 1020);
  node.sync(POOL_A, 2200, 1030);
  node.sync(POOL_B, 2200, 1033);
  await until('measuring again', () => gaps().length === 1);
  assert.equal(gaps()[0].lifetimeBlocks, 3);
});

test('a steady stream of logs does not hold back processing', async (t) => {
  const { node, w } = await setup(t);
  let block = 1010;
  const stream = setInterval(() => node.sync(POOL_A, 2000 + block / 1e4, block++), 4); // faster than holdMs
  await until('early blocks processed while logs keep coming', () => w.buffer.done >= 1030);
  assert.ok(block - w.buffer.done < 30, `${block - w.buffer.done} blocks behind`);
  clearInterval(stream);
});

test('a snapshot from an old connection cannot overwrite a newer one', async (t) => {
  const { node, w } = await setup(t);
  const read = w.readPools.bind(w);
  let release;
  w.readPools = async (...a) => { const r = await read(...a); w.readPools = read; await new Promise((go) => { release = go; }); return r; };
  w.resnapshot('test');
  await until('slow snapshot is waiting', () => release);
  node.dropAll();
  await until('noticed', () => node.connections === 2 || w.total.reconnects === 1);
  node.sync(POOL_A, 2100, 1020, { send: false });
  await until('reconnected', () => w.ready);
  const { buy } = w.byKey.get(POOL_A.toLowerCase()).pool.rate;
  release();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(w.snapBlock, 1020);
  assert.equal(w.byKey.get(POOL_A.toLowerCase()).pool.rate.buy, buy);
});

test('a removed log leads to a new snapshot and its gap is thrown away', async (t) => {
  const { node, w, gaps } = await setup(t);
  const l = node.sync(POOL_A, 2100, 1010);
  await until('gap opened', () => w.tracker.open().length === 1);
  node.set(POOL_A, 2000, 1010); // the block was replaced by one without that trade
  node.send({ ...l, removed: true });
  await until('second snapshot', () => w.ready && w.total.resnapshots === 1);
  assert.equal(w.tracker.open().length, 0);
  assert.equal(w.total.discarded, 1);
  assert.equal(gaps().length, 0);
  assert.equal(w.byKey.get(POOL_A.toLowerCase()).pool.rate.buy, w.byKey.get(POOL_B.toLowerCase()).pool.rate.buy);
});

test('a lost connection is replaced, and the downtime never counts as lifetime', async (t) => {
  const { node, w, gaps } = await setup(t);
  node.sync(POOL_A, 2100, 1010);
  await until('gap opened', () => w.tracker.open().length === 1);
  node.dropAll();
  await until('noticed', () => !w.ready);
  node.sync(POOL_B, 2100, 1050, { send: false }); // closed while we were blind
  await until('reconnected', () => w.ready && node.connections === 2);
  assert.equal(w.total.discarded, 1);
  assert.equal(w.total.reconnects, 1);
  assert.equal(gaps().length, 0);
  assert.equal(w.snapBlock, 1050);
  node.sync(POOL_A, 2200, 1060);
  node.sync(POOL_B, 2200, 1064);
  await until('new gap measured', () => gaps().length === 1);
  assert.equal(gaps()[0].lifetimeBlocks, 4);
});

test('waits for a node that does not have the block yet', async (t) => {
  const { node, w } = await setup(t);
  node.missingBlocks = 2;
  node.sync(POOL_A, 2100, 1010);
  await until('gap sized', () => w.tracker.open()[0]?.netUsd > 0);
  assert.equal(w.total.errors, 0);
});

test('a moving CL fee is applied, and never counts as an opening or closing', async (t) => {
  const { node, w, gaps, rows } = await setup(t);
  const { pool } = w.byKey.get(POOL_A.toLowerCase());
  node.sync(POOL_A, 2100, 1010);
  await until('gap opened', () => w.tracker.open().length === 1);
  pool.venue = { ...pool.venue, type: 'cl' };
  w.multi = async (calls) => calls.map(() => 90_000);
  await w.refreshClFees();
  assert.equal(pool.feePpm, 90_000);
  assert.equal(w.tracker.open().length, 0);
  await until('logged apart', () => rows.some((r) => r.type === 'discarded' && r.why === 'fee change'));
  w.multi = async (calls) => calls.map(() => 3000);
  await w.refreshClFees();
  assert.equal(w.tracker.open().length + gaps().length, 0);
});

const quiet = () => ({ addr: '0x01', dec: 18 });
const tick = () => new Promise((r) => setTimeout(r, 0));

test('every route that outlives its block is sized, also right after a loss', async (t) => {
  const { node, w, gaps } = await setup(t);
  const [pair] = w.pairs;
  const a = w.byKey.get(POOL_A.toLowerCase()).pool;
  for (let i = 1; i <= 4; i++) pair.pools.push({ ...a, label: `dex-${i}`, addr: `0x${String(i).padStart(40, '0')}` });
  w.index();
  const sized = [];
  w.sizeGap = async (g) => { sized.push(g.key); g.netUsd = -1; };
  node.sync(POOL_A, 2100, 1010);
  await until('all five routes sized', () => sized.length === 5);
  node.sync(POOL_A, 2000, 1012);
  await until('closed', () => gaps().length === 5);
  node.sync(POOL_A, 2100, 1014);
  await until('all five sized again', () => sized.length === 10);
  assert.ok(gaps().every((g) => g.netUsd === -1 && g.skipped === undefined));
});

test('a gap that closes in its opening block is saved with the reason', async (t) => {
  const { node, w, gaps } = await setup(t);
  w.sizeGap = () => assert.fail('must not be sized');
  node.sync(POOL_A, 2100, 1010, { tx: 1, logIndex: 0 });
  node.sync(POOL_A, 2000, 1010, { tx: 2, logIndex: 1 });
  await until('gap saved', () => gaps().length === 1);
  assert.deepEqual([gaps()[0].lifetimeBlocks, gaps()[0].skipped], [0, 'closed in the same block']);
});

test('stock tokens are sized first when the budget is tight, and alone at the end of it', async () => {
  for (const [used, order, skipped] of [[0.5, ['x', 'stock', 'y'], []], [0.8, ['stock', 'x', 'y'], []], [0.95, ['stock'], ['x', 'y']]]) {
    const w = new Watcher('base', chains.base, { budget: { used, daily: 1 } });
    const done = [];
    w.sizeGap = async (g) => { done.push(g.key); await tick(); };
    w.active = W.sizers - 1; // one at a time
    const all = ['x', 'stock', 'y'].map((key) => ({ key, pair: { token: { stock: key === 'stock' } } }));
    await Promise.all(all.map((g) => new Promise((r) => { w.queue.push({ g, done: r }); if (g === all.at(-1)) w.pump(); })));
    assert.deepEqual(done, order);
    assert.deepEqual(all.filter((g) => g.skipped === 'budget kept for stock tokens').map((g) => g.key), skipped);
  }
});

test('the poller keeps its limit of three routes and its pause after a loss', async () => {
  const s = new Scanner('base', chains.base);
  const token = (sym) => ({ ...quiet(), sym });
  const pool = (label, buy, sell) => ({ label, addr: label, rate: { buy, sell } });
  s.pairs = [{ loan: token('L'), token: token('T'), pools: [pool('a', 1.1, 0.9), pool('b', 1, 1), pool('c', 1, 1), pool('d', 1, 1), pool('e', 1, 1), pool('f', 1, 1)] }];
  s.refPool = {};
  s.refresh = async () => 1;
  s.gasUsd = async () => 1;
  let n = 0;
  s.size = async () => { n++; return { grossUsd: 0, sizeUsd: 25 }; };
  await s.round();
  assert.equal(n, 3);
  await s.round();
  assert.equal(n, 5, 'only the two routes that were not tried yet');
  await s.round();
  assert.equal(n, 5);
});

test('every pool stays watched by default, and only --fit drops the busy ones', async (t) => {
  for (const [options, expected] of [[{}, undefined], [{ fit: true, share: 1 }, 'no pools are left that fit the budget']]) {
    W.fitAfterMs = 60;
    const { node, w, rows } = await setup(t, options);
    for (let i = 0; i < 12; i++) { if (!w.stopped) node.sync(POOL_A, 2000 + i / 100, 1010 + i); await new Promise((r) => setTimeout(r, 10)); }
    assert.equal(w.stopped, expected);
    assert.equal(rows.filter((r) => r.type === 'drop').length, options.fit ? 1 : 0);
    assert.equal(w.byKey.size, options.fit ? 0 : 2);
  }
  W.fitAfterMs = 3_600_000;
});

test('stops cleanly when the daily budget is gone', async (t) => {
  const { node, w, run, budget, rows } = await setup(t);
  budget.daily = budget.used + 100;
  for (let i = 0; i < 20 && !w.stopped; i++) { node.sync(POOL_A, 2000 + i / 100, 1010 + i); await new Promise((r) => setTimeout(r, 5)); }
  await run;
  assert.equal(w.stopped, 'daily CU budget reached');
  assert.ok(budget.used < budget.daily + 200);
  assert.equal(rows.at(-1).type, 'hb');
  assert.equal(w.total.errors, 0);
});

test('the websocket URL comes from its own variable or from the RPC URL', () => {
  const cfg = { rpcEnv: 'BASE_RPC_URL' };
  assert.equal(wssUrl(cfg, { BASE_RPC_URL: 'https://x/v2/k' }), 'wss://x/v2/k');
  assert.equal(wssUrl(cfg, { BASE_RPC_URL: 'https://x/v2/k', BASE_WSS_URL: 'wss://y' }), 'wss://y');
  assert.equal(wssUrl(cfg, {}), '');
});

test('clean() hides websocket URLs too', () => {
  assert.equal(clean(new Error(`closed wss://host/v2/${KEY} now`)), 'closed <rpc> now');
});

const cli = (env, script = 'watch.js') => new Promise((done) => {
  const p = spawn(process.execPath, [join(HERE, '..', script), 'base'], { env: { ...process.env, ...env } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => done({ code, out }));
});

test('the command stops at the budget, stays quiet about the key and leaves the poller report alone', async () => {
  const node = new MockNode();
  node.set(POOL_A, 2000);
  node.set(POOL_B, 2000);
  await node.start();
  const dir = join(TMP, 'cli');
  const tick = setInterval(() => { node.sync(POOL_A, 2000 + (node.head % 2) * 100, node.head + 1); }, 20);
  const env = { MOCK_RPC_URL: node.url, DATA_DIR: dir, DAILY_CU_BUDGET: '3000' };
  const first = await cli(env);
  clearInterval(tick);
  const again = await cli(env);
  const report = await cli(env, 'gaps-report.js');
  const old = await cli(env, 'report.js');
  node.stop();
  const dead = await cli({ ...env, DATA_DIR: join(TMP, 'dead') }); // nothing listens there any more
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /WARN .* 80 percent/);
  assert.match(first.out, /stopping: daily CU budget reached/);
  assert.match(again.out, /budget for today is already used/);
  assert.match(report.out, /REACHABLE net/);
  assert.doesNotMatch(old.out, /base/);
  assert.equal(dead.code, 1);
  assert.match(dead.out, /stopped:/);
  const files = readdirSync(TMP, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), 'utf8'));
  assert.ok(files.length >= 2);
  for (const text of [first.out, again.out, report.out, old.out, dead.out, ...printed, ...files]) assert.ok(!text.includes(KEY), 'RPC key leaked');
  for (const text of [first.out, dead.out, ...printed]) assert.doesNotMatch(text, /(https?|wss?):\/\//);
});
