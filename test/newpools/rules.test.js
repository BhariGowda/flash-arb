// node --test test/newpools/rules.test.js
// Which pools are studied, when they got liquidity and a swap, and how events are read. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunks, INITIALIZE, parse, poolId } from '../../engine/newpools/census.js';
import { CHAINS, DYNAMIC_FEE, ZERO } from '../../engine/newpools/chains.js';
import { before, firstLiquidity, firstSwap, Index } from '../../engine/newpools/pools.js';
import { holes } from '../../engine/newpools/reconcile.js';
import { asset, sides, staticReason } from '../../engine/newpools/rules.js';
import { viem } from '../../engine/newpools/rpc.js';
import { change, roundTrips } from '../../engine/newpools/screen.js';

const c = CHAINS.base;
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', WETH = c.weth, X = '0xf000000000000000000000000000000000000001', Y = '0xf000000000000000000000000000000000000002', HOOK = '0x00000000000000000000000000000000000000c0';
const row = (x = {}) => ({ id: '0x1', c0: ZERO, c1: X, fee: 3000, spacing: 60, hooks: ZERO, ...x });

test('pools with hooks, a dynamic fee or no quote asset are out, each with its own reason', () => {
  assert.equal(staticReason(row(), c), undefined);
  assert.equal(staticReason(row({ hooks: HOOK }), c), 'hooks');
  assert.equal(staticReason(row({ fee: DYNAMIC_FEE }), c), 'dynamic');
  assert.equal(staticReason(row({ fee: DYNAMIC_FEE, hooks: HOOK }), c), 'hooks');
  assert.equal(staticReason(row({ c0: X, c1: Y }), c), 'quote');
  assert.equal(staticReason(row({ bad: 'malformed' }), c), 'malformed');
});

test('ETH and WETH are one asset, and the dollar is the quote when both sides are quote assets', () => {
  assert.equal(asset(ZERO, c), WETH);
  assert.equal(asset(WETH, c), WETH);
  assert.equal(asset(X, c), X);
  assert.deepEqual(sides(row(), c), { quote: ZERO, other: X, zeroIsQuote: true });
  assert.deepEqual(sides(row({ c0: USDC, c1: X }), c).quote, USDC);
  assert.deepEqual(sides(row({ c0: ZERO, c1: USDC }), c), { quote: USDC, other: ZERO, zeroIsQuote: false });
  assert.equal(sides(row({ c0: X, c1: Y }), c), null);
});

test('an older pool is found through ETH or WETH, and only when it was created in an earlier block', () => {
  const i = new Index(c);
  i.add({ pool: 'a', c0: WETH, c1: X, block: 10 });
  i.add({ pool: 'b', c0: ZERO, c1: X, block: 20 });
  const names = (...a) => i.older(...a).map((p) => p.pool).join('');
  assert.equal(names(X, 21, 'new'), 'ab');
  assert.equal(names(X, 20, 'new'), 'a'); // the same block is not older
  assert.equal(names(X, 21, 'b'), 'a');
  assert.equal(names(ZERO, 21, 'new'), names(WETH, 21, 'new'));
  assert.equal(names(Y, 21, 'new'), '');
});

test('the first liquidity is the first positive change, and the first swap is the first in chain order', () => {
  const e = (b, l, d) => ({ b, l, d });
  assert.equal(firstLiquidity([e(1, 1, '0'), e(2, 1, '-5'), e(3, 4, '7'), e(4, 1, '9')]).b, 3);
  assert.equal(firstLiquidity([e(1, 1, '0')]), undefined);
  assert.deepEqual(firstSwap([e(5, 9), e(5, 2), e(7, 1)]), e(5, 2));
  assert.equal(firstSwap([]), undefined);
  assert.ok(before({ block: 1, log: 2 }, { block: 1, log: 3 }) && !before({ block: 2, log: 1 }, { block: 1, log: 3 }));
});

test('an Initialize log becomes a row, and a wrong one is refused or marked', () => {
  const key = { c0: ZERO, c1: X, fee: 500, spacing: 10, hooks: ZERO };
  const id = poolId(key), pad = (a) => `0x${'0'.repeat(24)}${a.slice(2)}`;
  const log = { address: c.manager, blockNumber: '0x64', blockTimestamp: '0x1', logIndex: '0x2', transactionIndex: '0x0', transactionHash: '0xaa', topics: [INITIALIZE, id, pad(ZERO), pad(X)], data: viem.encodeAbiParameters(viem.parseAbiParameters('uint24,int24,address,uint160,int24'), [500, 10, ZERO, 2n ** 96n, 0]) };
  const r = parse(log, [100, 100], c.manager);
  assert.deepEqual([r.id, r.c1, r.fee, r.spacing, r.sqrt, r.bad], [id, X, 500, 10, (2n ** 96n).toString(), undefined]);
  assert.throws(() => parse(log, [101, 200], c.manager));
  assert.throws(() => parse({ ...log, address: X }, [100, 100], c.manager));
  assert.ok(parse({ ...log, topics: [INITIALIZE, `0x${'11'.repeat(32)}`, pad(ZERO), pad(X)] }, [100, 100], c.manager).bad);
  assert.equal(parse({ ...log, data: '0x' }, [100, 100], c.manager).bad, 'malformed');
});

test('chunks cover a range once, and a hole or an overlap is found', () => {
  assert.deepEqual(chunks(1, 25, 10), [[1, 10], [11, 20], [21, 25]]);
  assert.deepEqual(holes(chunks(1, 25, 10), 1, 25), []);
  assert.deepEqual(holes([[1, 10], [21, 25]], 1, 30), [[11, 20, 'missing'], [26, 30, 'missing']]);
  assert.deepEqual(holes([[1, 10], [5, 25]], 1, 25), [[5, 10, 'twice']]);
});

test('a round trip starts and ends with the quote token of the new pool, in both directions', () => {
  const p = (pool, c0, c1, x = {}) => ({ kind: 0, pool, c0, c1, fee: 500, spacing: 10, hooks: ZERO, ...x });
  const fresh = { ...p('new', ZERO, X), quote: ZERO, other: X }, link = p('link', ZERO, USDC);
  const names = (l) => l.map((x) => [x.key.currency0, x.key.currency1, x.zeroForOne]);
  const weth = roundTrips(fresh, p('old', WETH, X), [link], c);
  assert.deepEqual(names(weth.buyNew), [[ZERO, X, true], [WETH, X, false]]);
  assert.deepEqual(names(weth.buyOld), [[WETH, X, true], [ZERO, X, false]]);
  const usd = roundTrips(fresh, p('old', USDC, X), [link], c);
  assert.deepEqual(names(usd.buyNew), [[ZERO, X, true], [USDC, X, false], [ZERO, USDC, false]]);
  assert.deepEqual(names(usd.buyOld), [[ZERO, USDC, true], [USDC, X, true], [ZERO, X, false]]);
  assert.equal(roundTrips(fresh, p('old', X, Y), [link], c), null); // no way from Y to ETH
  assert.equal(change(Y, ZERO, [link, p('l2', USDC, Y)], c).length, 2); // over the dollar
});
