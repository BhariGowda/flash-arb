import './support/liq-dir.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterPayment } from '../liq/math.js';
import { TRANSFER } from '../liq/measure.js';
import { builderIncome, ethMoves, otherCalls, paymentUsd, realized, sidePayments, slimPlain } from '../liq/payments.js';
import { profitableDelays } from '../liq/profitable.js';
import { keptProfit, sharedKinds } from '../liq/kept.js';
import { keptShare, keptUsd, repriced } from '../liq/report.js';
import { bonusShares, completeness, monthly, randomRanges, stage1Gate } from '../liq/eth.js';
import { judge } from '../liq/kinds.js';
import { bothEnds, pctRange, range, rangeSection, usdRange } from '../liq/ranges.js';
import { agreed, finalGate, strip } from '../liq/eth-gate.js';
import { entries, nonceCheck } from '../liq/eth-newcomers.js';
import { endsSentence, endsText, strange, upperBound, winnableRow } from '../liq/eth-report.js';
import { winnable } from '../liq/math.js';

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

const liquidation = (more) => ({ tx: '0xt', liquidator: bot, from: sender, logIndex: 1, block: 5, ts: 1, repaidUsd: 1000, bonusUsd: 50, gasUsd: 2, seizedAssets: '1000', m: { collateralAsset: { address: coin }, loanAsset: { address: dollar } }, ...more });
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

test('one L1 block is enough to be winnable on Ethereum, the same block is not', () => {
  assert.equal(winnable('ethereum', 1, 0), false);
  assert.equal(winnable('ethereum', 1, 1), true);
  assert.equal(winnable('ethereum', null, 5), false);
});
test('profitableDelay counts L1 blocks from the first one that paid after the payment to the builder', async () => {
  const m = { marketId: num(1), lltv: '860000000000000000', oracle: { address: other }, irmAddress: other, loanAsset: { address: dollar, decimals: 6 }, collateralAsset: { address: coin, decimals: 18 } };
  const run = async (payUsd) => {
    const x = { tx: '0x1', block: 100, m, borrower: bot, win: true, delay: 4, repaidAssets: '1000000000', seizedAssets: '1000', repaidUsd: 1000, usd: 1, gasUsd: 1, payUsd };
    // Unhealthy from block 96 on. The pools pay a little more every block: 10 dollars of profit at 96, 40 at 99.
    const state = (b) => ({ shares: b >= 96 ? 10n ** 15n : 0n, collateral: 1000n, market: { borrowAssets: 10n ** 9n, borrowShares: 10n ** 15n }, price: 10n ** 36n });
    const sell = async (_a, _b, _amount, b) => 1_000_000_000n + (b - 95n) * 10_000_000n;
    await profitableDelays({}, { sell }, 'ethereum', [x], 1e9, () => {}, async () => (b) => state(b));
    return [x.paidDelay, x.paidNet];
  };
  assert.deepEqual(await run(0), [4, 39]);
  assert.deepEqual(await run(25), [2, 14], 'the payment moves the first paying block from 96 to 98');
  assert.deepEqual(await run(39), [0, 0], 'never worth it before the block it was taken in');
});

const at = (min, usd, sec = 0) => ({ ts: 1_800_000_000 + 60 * min + sec, usd });
test('the largest event goes first, then the best minute of what is left', () => {
  // The largest event sits in minute 0. Minute 1 is the best of the rest, although minute 0 was better before.
  const s = strip([at(0, 1000, 5), at(0, 100, 50), at(1, 80, 0), at(1, 90, 59), at(2, 120)]);
  assert.equal(s.total, 1390);
  assert.equal(s.without, 390);
  assert.deepEqual([s.minute.usd, s.minute.n], [170, 2]);
  assert.equal(s.left, 220);
  assert.deepEqual([strip([]).left, strip([]).minute], [0, null]);
  assert.equal(strip([at(0, 5000)]).left, 0);
});
test('a minute is a UTC minute, not sixty seconds from the first event', () => {
  assert.equal(strip([at(0, 1000), at(1, 10, 50), at(2, 10, 10)]).minute.usd, 10);
});
test('winnable per month needs the delay and a profit', () => {
  const e = (paidDelay, paidNet, ts) => ({ win: true, paidDelay, paidNet, ts });
  const events = [e(1, 1900, 0), e(2, 190, 600), e(1, 95, 1200), e(0, 999, 1800), e(3, -5, 2400), { ...e(5, null, 3000), win: false }];
  assert.equal(repriced(events, 57, 1).n, 3);
  assert.ok(Math.abs(winnableRow(events, 1).leftMonth - 50) < 1e-9); // 95 dollars in 57 days
  assert.equal(winnableRow(events, 2).leftMonth, 0);
});

const event = (block, more) => ({ block, tx: `0x${block}`, market: '0xm', borrower: '0xb', liquidator: '0xl', repaidAssets: '1', repaidShares: '1', seizedAssets: '1', badDebtAssets: '0', badDebtShares: '0', ...more });
test('completeness: an event the API does not have, or one the chain does not have, is found', () => {
  const api = [event(5), event(15), event(25)];
  const good = [{ from: 0, to: 9, logs: [event(5)] }, { from: 10, to: 19, logs: [event(15, { liquidator: '0xL' })] }];
  assert.equal(completeness(api, good).ok, true, 'address case does not matter');
  const missing = completeness(api, [{ from: 0, to: 9, logs: [event(5), event(6)] }]);
  assert.deepEqual([missing.ok, missing.rows[0].missing], [false, 1]);
  const extra = completeness(api, [{ from: 0, to: 19, logs: [event(5)] }]);
  assert.deepEqual([extra.ok, extra.rows[0].extra], [false, 1]);
  assert.equal(completeness(api, [{ from: 0, to: 9, logs: [event(5, { seizedAssets: '2' })] }]).ok, false, 'a different amount');
});
test('random ranges stay inside the window and are the same on every run', () => {
  const r = randomRanges(1000, 50_000, 3, 10_000);
  assert.deepEqual(r, randomRanges(1000, 50_000, 3, 10_000));
  for (const { from, to } of r) assert.ok(from >= 1000 && to <= 50_000 && to - from === 9999);
});

test('stage 1 needs both conditions, at their exact limits', () => {
  const go = (bonusMonth, address, operator) => stage1Gate({ bonusMonth, shares: { address, operator } }).go;
  assert.equal(go(1000.01, 0.5, 0.89), true);
  assert.equal(go(1000, 0.5, 0.5), false);
  assert.equal(go(5000, 0.5, 0.9), false, 'operators count when they are more concentrated');
  assert.equal(go(5000, 0.95, 0.5), false);
  assert.equal(go(5000, null, null), false);
});
test('bonus shares add up the addresses of an operator', () => {
  const rows = [['0xA', 40], ['0xb', 30], ['0xc', 20], ['0xd', 10]].map(([liquidator, bonusUsd]) => ({ liquidator, bonusUsd }));
  assert.deepEqual(bonusShares(rows, [['0xa', '0xb'], ['0xc'], ['0xd']]), { address: 0.9, operator: 1 });
});

const fine = { left: 301, coverage: 0.7, shares: { quotes: 0.5, kept: 0.6, bonus: 0.89 }, newcomers: 20, p75: 300 };
const status = (more) => finalGate({ ...fine, ...more }).checks.map((c) => c.status);
test('the final gate needs all three', () => {
  assert.equal(finalGate(fine).go, true);
  assert.deepEqual(status({ left: 300 }), ['FAILS', 'HOLDS', 'HOLDS']);
  assert.deepEqual(status({ shares: { quotes: 0.5, kept: 0.9, bonus: 0.6 } }), ['HOLDS', 'FAILS', 'HOLDS'], 'the highest measure counts');
  assert.deepEqual(status({ p75: 299.99 }), ['HOLDS', 'HOLDS', 'FAILS']);
  for (const x of [{ left: 300 }, { shares: { quotes: 0.95, kept: 0, bonus: 0 } }, { p75: 0 }]) assert.equal(finalGate({ ...fine, ...x }).go, false);
});
test('NOT PROVEN counts as a no and is not softened by good numbers', () => {
  assert.deepEqual(status({ coverage: 0.699, left: 1e6 }), ['NOT PROVEN', 'NOT PROVEN', 'HOLDS']);
  assert.deepEqual(status({ newcomers: 19, p75: 1e6 }), ['HOLDS', 'HOLDS', 'NOT PROVEN']);
  assert.deepEqual(status({ coverage: null }), ['NOT PROVEN', 'NOT PROVEN', 'HOLDS']);
  assert.deepEqual(status({ shares: { quotes: null, kept: 0.5, bonus: 0.5 } }), ['HOLDS', 'NOT PROVEN', 'HOLDS']);
  assert.deepEqual(status({ coverage: 0.1, shares: { quotes: 0.2, kept: 0.95, bonus: 0.5 } })[1], 'FAILS', 'too concentrated by a measure that needs no quote');
  for (const x of [{ coverage: 0.699, left: 1e6 }, { newcomers: 19, p75: 1e6 }]) assert.equal(finalGate({ ...fine, ...x }).go, false);
});

test('an entry contract belongs to the one operator that uses it, a public one to nobody', () => {
  const e = (liquidator, to) => ({ liquidator, to });
  const got = entries([e('0xA', '0xE1'), e('0xb', '0xe1'), e('0xa', '0xE2'), e('0xc', '0xe2'), e('0xc', '0xc'), e('0xd', '0xe3')], [['0xa', '0xb'], ['0xc'], ['0xd']], new Set(['0xa', '0xb', '0xc']));
  assert.deepEqual([...got], [['0xe1', '0xa']]);
});
test('archive transactions are compared with the nonces of the senders', () => {
  const calm = Date.UTC(2026, 10, 10) / 1000;
  const rows = [{ addresses: ['0xa'], sent: { calm: 5 }, calm: [{ tx: '1' }, { tx: '1' }] }, { addresses: ['0xb'], sent: { calm: 1 }, calm: [] }];
  const c = nonceCheck(rows, [['0xa', calm], ['0xb', calm], ['0xb', calm], ['0xb', Date.UTC(2026, 11, 4) / 1000], ['0xz', calm]]);
  assert.deepEqual(c, { sent: 6, seen: 3, more: 1, landed: 1 });
});
test('an address that only receives is the winner\'s when one operator uses it, not when several do', async () => {
  const row = (tx, liquidator, from) => liquidation({ tx, liquidator, from, payUsd: 0, sideUsd: 0 });
  const [a, b] = [row('0x1', bot, sender), row('0x2', other, addr(20))];
  const purse = addr(21);
  const logs = (L, to) => [send(coin, morpho, L, 1000), send(coin, L, pool, 1000), send(dollar, pool, L, 1050), send(dollar, L, morpho, 1000), send(dollar, L, to, 50), [pool, ['0x01'], '0x']];
  const run = async (second) => {
    const l = { '0x1': logs(bot, purse), '0x2': logs(other, second) };
    const price = (x, t) => ({ [coin]: 1.05, [dollar]: 1, eth: 1 })[t] ?? null;
    await keptProfit({}, [a, b], (t) => ({ from: t === '0x1' ? sender : addr(20), logs: l[t] }), { morpho, weth, price, ethUsd: () => 1, moves: () => [] });
    return a.seenUsd;
  };
  assert.ok(Math.abs(await run(addr(22)) - 48) < 1e-6);
  assert.ok(Math.abs(await run(purse) + 2) < 1e-6, 'shared by two operators, so not counted as kept');
});
test('a token of the winner without a price makes the kept profit unknown, dust does not', async () => {
  const strange = addr(30);
  const x = await keep(liquidation({ payUsd: 0, sideUsd: 0 }), [send(strange, pool, bot, 10n ** 18n), [pool, ['0x01'], '0x']], []);
  assert.equal(keptUsd(x), null);
  const y = await keep(liquidation({ payUsd: 0, sideUsd: 0 }), [send(strange, pool, bot, 5), [pool, ['0x01'], '0x']], []);
  assert.equal(y.dark, false);
});

test('a vault token used once is not a wallet when others of its kind are shared', async () => {
  const [a, b, c, d] = [addr(41), addr(42), addr(43), addr(44)];
  const codes = { [a]: '0x' + 'ab'.repeat(500), [b]: '0x' + 'cd'.repeat(500), [c]: '0x', [d]: '0x' + 'ab'.repeat(30) };
  const list = [{ liquidator: bot, f: { emitters: new Set(), net: new Map([a, b, c, d].map((w) => [w, new Map([[dollar, 5n]])])) } }];
  const users = new Map([[a, new Set([1, 2])], [b, new Set([1])], [c, new Set([1])], [d, new Set([1])]]);
  assert.deepEqual(await sharedKinds(list, users, new Set(), async (w) => codes[w]), [b]);
});

test('a condition that flips between two ways of counting is not proven', () => {
  const [good, bad] = [finalGate(fine), finalGate({ ...fine, left: 0 })];
  assert.deepEqual(agreed([good, good, bad]).checks.map((c) => c.status), ['NOT PROVEN', 'HOLDS', 'HOLDS']);
  assert.equal(agreed([good, good, bad]).go, false);
  assert.deepEqual(agreed([bad, bad]).checks.map((c) => c.status), ['FAILS', 'HOLDS', 'HOLDS']);
  assert.equal(agreed([good, good]).go, true);
});
test('a condition that differs between the ends is named at both, and the low end keeps its status', () => {
  const at = (kept) => finalGate({ ...fine, p75: 0, shares: { quotes: 0.79, kept, bonus: 0.65 } });
  const d = (low, high) => ({ checks: at(low).checks, plain: at(low), high: at(high) });
  assert.equal(endsText(d(0.858, 0.915), 1), 'HOLDS at the low end, FAILS at the high end');
  assert.equal(endsText(d(0.858, 0.915), 2), 'FAILS');
  assert.equal(endsSentence(d(0.858, 0.915)), 'The verdict is NO-GO at both ends, but 1 of 3 conditions does not come out the same: the top 3 share holds at the low end, fails at the high end. The gate uses the low end.');
  assert.equal(endsSentence(d(0.858, 0.86)), 'The verdict is NO-GO at both ends, and every condition comes out the same.');
  assert.equal(endsText({ ...d(0.858, 0.915), high: null }, 1), 'HOLDS');
});
test('a profit above the bonus or a real loss is strange, a normal one is not', () => {
  const s = (seenUsd) => strange({ bonusUsd: 100, seenUsd });
  assert.deepEqual([s(151), s(149), s(-51), s(-49), s(null), s(undefined)], [true, false, true, false, false, false]);
});

test('what a shared address is: tokens and published contracts are known, wallets are not', () => {
  const k = (x) => judge({ size: 500, symbol: null, name: null, ...x }).known;
  assert.equal(k({ size: 0 }), false);
  assert.equal(k({ size: 23 }), false, 'a delegated wallet');
  assert.equal(k({}), false);
  assert.equal(k({ symbol: 'aEthUSDC' }), true);
  assert.equal(k({ name: 'PoolFees' }), true);
  assert.equal(k({ twin: 'PoolFees' }), true, 'an unpublished copy of a known contract');
  assert.equal(k({ name: 'GnosisSafeProxy' }), false);
  assert.equal(k({ name: 'ERC1967Proxy' }), false);
});
const count = (v, kept60, go = false, checks = [true, false]) => ({ chain: 'base', v, kept60, keptCalm: kept60 / 2, share60: kept60 / 1e5, shareCalm: 0.5, biggest: { kept60: 7, keptCalm: 3 }, median: 1, p75: 2, go, checks });
test('the range covers every way of counting but not the main count', () => {
  const fixes = { runs: [count('none', 99_000), count('tokens', 98_000), count('shared', 13_551), count('both', 13_549), count('known', 37_800), count('knownTokens', 37_792)], addresses: [] };
  assert.equal(usdRange(range(fixes, 'base', (x) => x.kept60)), '$13.5K to $37.8K');
  assert.equal(pctRange(range(fixes, 'base', (x) => x.shareCalm)), '50.0%', 'one number when both ends are the same');
  assert.equal(range(fixes, 'robinhood', (x) => x.kept60), null);
  assert.deepEqual(bothEnds(fixes, 'base'), { same: true, go: false, flips: [false, false] });
  assert.match(rangeSection(fixes).join(), /NO-GO at both ends, and every condition/);
});
test('a verdict that changes inside the range is said so', () => {
  const fixes = { runs: [count('none', 1), count('shared', 1), count('both', 1), count('known', 2, true, [true, true]), count('knownTokens', 2, true, [true, true])], addresses: [] };
  assert.equal(bothEnds(fixes, 'base').same, false);
  assert.match(rangeSection(fixes).join(), /the verdict changes inside the range/);
});
test('at the high end a shared wallet is the winner\'s and a known contract is not', async () => {
  const purse = addr(51);
  const rows = [['0x1', bot, sender], ['0x2', other, addr(20)]].map(([tx, liquidator, from]) => liquidation({ tx, liquidator, from, payUsd: 0, sideUsd: 0 }));
  const run = async (known) => {
    const logs = (L) => [send(coin, morpho, L, 1000), send(coin, L, pool, 1000), send(dollar, pool, L, 1050), send(dollar, L, morpho, 1000), send(dollar, L, purse, 50), [pool, ['0x01'], '0x']];
    await keptProfit({}, rows, (t) => ({ from: t === '0x1' ? sender : addr(20), logs: logs(t === '0x1' ? bot : other) }), { morpho, weth, price: (x, t) => ({ [coin]: 1.05, [dollar]: 1, eth: 1 })[t] ?? null, ethUsd: () => 1, moves: () => [], strict: { tokens: true, shared: 'known' }, codeOf: async () => '0x' + 'ab'.repeat(100), kindsOf: async (l) => new Map(l.map((a) => [a, { known }])) });
    return rows[0].seenUsd;
  };
  assert.ok(Math.abs(await run(false) - 48) < 1e-6);
  assert.ok(Math.abs(await run(true) + 2) < 1e-6);
});

test('a month is always counted from the calm days', () => {
  assert.ok(Math.abs(monthly(57) - 30) < 1e-9);
  assert.deepEqual([57, 114].map((v) => Math.round(monthly(v))), [30, 60]);
});

test('winnable profit that hangs on sales we cannot quote is not proven, and never a yes', () => {
  assert.deepEqual(status({ left: 0.25, upper: 11_286 }), ['NOT PROVEN', 'HOLDS', 'HOLDS']);
  assert.equal(finalGate({ ...fine, left: 0.25, upper: 11_286 }).go, false);
  assert.deepEqual(status({ left: 0.25, upper: 299 }), ['FAILS', 'HOLDS', 'HOLDS']);
  assert.deepEqual(status({ left: 301, upper: 11_286 }), ['HOLDS', 'HOLDS', 'HOLDS']);
  const e = (ts, bonusUsd, more) => ({ ts, bonusUsd, gasUsd: 1, payUsd: 0, delay: 1, ...more });
  assert.ok(Math.abs(upperBound([e(0, 1000), e(600, 500), e(1200, 58), e(1800, 9999, { delay: 0 }), e(2400, 9999, { payUsd: null })]) - 30) < 1e-9);
});
test('the kept share leaves an event with an unknown profit out of both numbers', () => {
  const e = (bonusUsd, seenUsd) => ({ bonusUsd, seenUsd, gasUsd: 0 });
  assert.deepEqual(keptShare([e(100, 20), e(100, 40), e(200, null)]), { share: 0.3, left: 0.5 });
  assert.deepEqual(keptShare([e(100, null)]), { share: null, left: 1 });
});
