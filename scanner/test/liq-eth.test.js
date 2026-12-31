import './support/liq-dir.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterPayment } from '../liq/math.js';
import { TRANSFER } from '../liq/measure.js';
import { builderIncome, ethMoves, otherCalls, paymentUsd, realized, sidePayments, slimPlain } from '../liq/payments.js';
import { profitableDelays } from '../liq/profitable.js';
import { keptProfit } from '../liq/kept.js';
import { keptUsd } from '../liq/report.js';

const addr = (n) => `0x${n.toString(16).padStart(40, 'a')}`;
const topic = (a) => `0x${a.slice(2).padStart(64, '0')}`;
const num = (v) => `0x${BigInt(v).toString(16).padStart(64, '0')}`;
const [bot, pool, builder, sender, other, coin, weth, dollar, morpho] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(addr);
const send = (token, from, to, v) => [token, [TRANSFER, topic(from), topic(to)], num(v)];
const eth = (x) => `0x${BigInt(Math.round(x * 1e6) * 1e12).toString(16)}`;

test('ETH moves leave out failed calls, delegate calls and everything inside a failed call', () => {
  const call = (from, to, value, more) => ({ type: 'CALL', from, to, value, ...more });
  const root = call(sender, bot, '0x0', { calls: [
    call(bot, builder, '0x5'), { type: 'DELEGATECALL', from: bot, to: other, value: '0x9' }, { type: 'STATICCALL', from: bot, to: other },
    call(bot, other, '0x7', { error: 'execution reverted', calls: [call(other, builder, '0x7')] }),
  ] });
  assert.deepEqual(ethMoves(root), [[bot, builder, '0x5']]);
});

const block = { miner: builder, plain: [] };
const pay = (x) => paymentUsd({ moves: [], receipt: { logs: [] }, block, side: 0n, builders: new Set([builder]), ethUsd: 2000, price: (a) => (a === weth ? 2000 / 1e18 : null), ...x });
test('payments to a builder: ETH inside, tokens, and a separate transfer in the block', () => {
  assert.deepEqual(pay({ moves: [[bot, builder, eth(0.5)], [bot, other, eth(3)]] }), { inside: 1000, side: 0 });
  assert.ok(Math.abs(pay({ receipt: { logs: [send(weth, bot, builder, 10n ** 17n)] } }).inside - 200) < 1e-9);
  assert.deepEqual(pay({ side: 10n ** 18n }), { inside: 0, side: 2000 });
});
test('a payment is only zero when everything was read, otherwise it is unknown', () => {
  assert.deepEqual(pay({}), { inside: 0, side: 0 }, 'read, and nothing was paid');
  assert.ok(pay({ moves: null }).unknown);
  assert.ok(pay({ moves: undefined }).unknown);
  assert.ok(pay({ block: undefined }).unknown);
  assert.ok(pay({ receipt: { logs: [send(coin, bot, builder, 5)] } }).unknown, 'a token nobody can price');
  assert.ok(pay({ moves: [[bot, builder, eth(1)]], ethUsd: null }).unknown);
  assert.ok(pay({ moves: [[builder, bot, eth(1)]] }).unknown, 'the builder took part');
});
test('an unknown payment makes the profit unknown on Ethereum and changes nothing on the other chains', () => {
  for (const payUsd of [undefined, null, NaN]) {
    assert.equal(afterPayment('ethereum', 100, { payUsd }), null);
    for (const chain of ['base', 'robinhood']) assert.equal(afterPayment(chain, 100, { payUsd }), 100);
  }
  assert.equal(afterPayment('ethereum', 100, { payUsd: 0 }), 100);
  assert.equal(afterPayment('ethereum', 100, { payUsd: 90 }), 10);
  assert.equal(afterPayment('ethereum', null, { payUsd: 0 }), null);
});
test('the profitable delay does not take an unknown payment for free', async () => {
  const m = { marketId: num(1), lltv: '860000000000000000', oracle: { address: other }, irmAddress: other, loanAsset: { address: dollar, decimals: 6 }, collateralAsset: { address: coin, decimals: 18 } };
  const run = async (chain, payUsd) => {
    const x = { tx: '0x1', block: 100, m, borrower: bot, win: true, delay: 0, repaidAssets: '1000000000', seizedAssets: '1000', repaidUsd: 1000, usd: 1, gasUsd: 1, payUsd };
    const state = { shares: 10n ** 15n, collateral: 1000n, market: { borrowAssets: 10n ** 9n, borrowShares: 10n ** 15n }, price: 10n ** 36n };
    await profitableDelays({}, { sell: async () => 1_050_000_000n }, chain, [x], 1e9, () => {}, async () => () => state);
    return x.paidNet;
  };
  assert.equal(await run('ethereum', null), null);
  assert.equal(await run('ethereum', undefined), null);
  assert.equal(await run('ethereum', 0), 49);
  assert.equal(await run('ethereum', 40), 9);
  assert.equal(await run('base', undefined), 49);
});

const liquidation = (more) => ({ tx: '0xt', liquidator: bot, block: 5, ts: 1, repaidUsd: 1000, bonusUsd: 50, gasUsd: 2, seizedAssets: '1000', m: { collateralAsset: { address: coin }, loanAsset: { address: dollar } }, ...more });
const keep = async (row, logs, moves) => {
  const price = (x, t) => ({ [coin]: 1.05, [dollar]: 1, [weth]: 2000 / 1e18, eth: 2000 / 1e18 })[t] ?? null;
  await keptProfit({ request: async () => { throw new Error('no balance is needed'); } }, [row], () => ({ from: sender, logs }), { morpho, weth, price, ethUsd: () => 2000, market: async () => 1.05, moves: () => moves, builders: new Set([builder]) });
  return row;
};
test('what the builder got is a cost and never lands in the kept profit', async () => {
  // Seized 1,000 coins, sold them for 1,050 dollars of which 50 came as ETH, paid the builder 40 of it.
  const logs = [send(coin, morpho, bot, 1000), send(coin, bot, pool, 1000), send(dollar, pool, bot, 1000), send(dollar, bot, morpho, 1000), [pool, ['0x01'], '0x']];
  const moves = [[pool, bot, eth(0.025)], [bot, builder, eth(0.02)]];
  const x = await keep(liquidation({ payUsd: 40, sideUsd: 0 }), logs, moves);
  assert.ok(Math.abs(x.seenUsd - 8) < 1e-6);
  assert.ok(Math.abs(x.realUsd - 8) < 1e-6);
  assert.equal(x.bidUsd, 40);
  const apart = await keep(liquidation({ payUsd: 45, sideUsd: 5 }), logs, moves);
  assert.ok(Math.abs(apart.seenUsd - 3) < 1e-6, 'a separate transfer is charged as well');
});
test('kept profit is unknown when the payment is', async () => {
  const x = await keep(liquidation({ payUsd: null, sideUsd: null }), [send(coin, morpho, bot, 1000)], null);
  assert.equal(x.seenUsd, null);
  assert.equal(x.realUsd, null);
  assert.equal(keptUsd(x), null);
});
test('realized profit leaves out what sits in unsold collateral', () => {
  assert.equal(realized(50, 0), 50);
  assert.equal(realized(50, 50), 0, 'sold just enough to repay');
  assert.equal(realized(50, 1050), 0, 'paid from stock');
  assert.equal(realized(-30, 1000), -30, 'a loss even with the stock counted');
  assert.equal(realized(null, 0), null);
});
test('a separate transfer is charged once, to the first liquidation of that sender in the block', () => {
  const plain = slimPlain({ miner: builder.toUpperCase().replace('0X', '0x'), transactions: [{ hash: '0xp', from: sender, to: builder, input: '0x', value: '0x64' }, { hash: '0xq', from: other, to: builder, input: '0x', value: '0x64' }, { hash: '0xr', from: sender, to: builder, input: '0x01', value: '0x64' }] });
  const [a, b] = [{ tx: '0xa', block: 7, index: 3, from: sender }, { tx: '0xb', block: 7, index: 9, from: sender }];
  for (const txs of [[a, b], [b, a]]) assert.deepEqual([...sidePayments(txs, new Map([[7, plain]]), new Set())], [['0xa', 100n]]);
});
test('another contract call of the same sender in the block is a payment too, and unknown when it cannot be replayed', () => {
  const [t, u] = [{ tx: '0xa', block: 7, index: 3, from: sender }, { tx: '0xu', block: 8, index: 1, from: bot }];
  const blocks = new Map([[7, { miner: builder, plain: [], calls: [['0xa', sender], ['0xc', sender], ['0xd', other]] }], [8, { miner: builder, plain: [], calls: [['0xu', bot]] }]]);
  const others = otherCalls([t, u], blocks);
  assert.deepEqual(others, [{ hash: '0xc', block: 7, from: sender }]);
  const side = (moves) => sidePayments([t, u], blocks, new Set([builder]), others, new Map([['0xc', moves]])).get('0xa');
  assert.equal(side([[bot, builder, '0x64']]), 100n);
  assert.equal(side([]), undefined, 'read, and nothing was paid');
  assert.equal(side(null), null);
  assert.ok(pay({ side: null }).unknown);
});
test('builder income counts what was sent back', () => {
  assert.equal(builderIncome([[bot, builder, '0xa'], [builder, bot, '0x3']], { logs: [] }, new Set([builder])).eth, 7n);
});
