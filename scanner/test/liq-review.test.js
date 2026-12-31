import './support/liq-dir.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeFunctionData, encodeFunctionResult, decodeFunctionData, pad, toHex } from 'viem';
import { mcAbi, MULTICALL } from '../liq/abi.js';
import { calmFigures } from '../liq/compare.js';
import { ANYONE, callers, changed, numbers, proxiesOf, simulate } from '../liq/control.js';
import { quotesWeak, withCrash } from '../liq/eth-report.js';
import { exclusion, suspectsOf, WHY } from '../liq/filters.js';
import { direct, operators } from '../liq/math.js';
import { TRANSFER } from '../liq/measure.js';
import { addTo, callsTo, group, plan, senderParts, sent, sharedSenders, walletOnly } from '../liq/newcomers.js';
import { countText, crashTable, exclusions, joins, keptText, labelsOf, loanBound, otherCounts, ownerBound, quoteGap, revised } from '../liq/report.js';
import { rangeSection, rangesOf, standing, withRealized } from '../liq/ranges.js';
import { Cache, isEmpty, paidGap, Rpc } from '../liq/rpc.js';
import { lastBlock } from '../liq/study.js';

const addr = (n) => `0x${n.toString(16).padStart(40, '0')}`;
const word = (n) => pad(toHex(n));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

// Requests
test('the paid endpoint never spends more than the rate', () => {
  assert.equal(paidGap(26, 100), 260);
  assert.equal(paidGap(150, 100), 1500);
  assert.equal(paidGap(0, 100), 0);
  assert.ok(26 / (paidGap(26, 99) / 1000) <= 99);
});
test('an answer with nothing in it is recognised, a real one is not', () => {
  for (const [m, v] of [['eth_getCode', '0x'], ['eth_call', '0x'], ['eth_getTransactionCount', '0x0'], ['eth_createAccessList', { accessList: [] }]]) assert.equal(isEmpty(m, v), true, m);
  for (const [m, v] of [['eth_getCode', '0x60'], ['eth_call', word(0n)], ['eth_getTransactionCount', '0x5'], ['eth_createAccessList', { accessList: [{}] }], ['eth_getBalance', '0x0'], ['eth_getTransactionReceipt', null]]) assert.equal(isEmpty(m, v), false, m);
});
test('an empty answer saved for Ethereum is asked for once more, on Base it is trusted', async () => {
  for (const [chain, asks] of [['ethereum', 1], ['base', 0]]) {
    const rpc = new Rpc(chain);
    const params = [addr(77), '0x1'];
    rpc.cache.set(Cache.key(['eth_getCode', params]), { ok: '0x' });
    let n = 0;
    rpc.ask = async (m, p, via, k) => { n++; rpc.cache.set(k, { ok: '0x' }); return '0x'; };
    assert.equal(await rpc.request('eth_getCode', params), '0x');
    assert.equal(await rpc.request('eth_getCode', params), '0x');
    assert.equal(n, asks, chain);
  }
});

// Who can change a price
test('callers come from owner, updater, storage and bytecode, without duplicates or empty words', () => {
  const got = callers({ code: `0x6073${addr(0).slice(2)}73${'ab'.repeat(20)}73${'ff'.repeat(20)}`, owner: `0x${'CD'.repeat(20)}`, updater: null, slots: [word(5n), pad(`0x${'ef'.repeat(20)}`), pad(`0x${'cd'.repeat(20)}`)] });
  assert.deepEqual([...got], [[ANYONE, 'anyone'], [`0x${'cd'.repeat(20)}`, 'owner()'], [`0x${'ef'.repeat(20)}`, 'storage slot 1'], [`0x${'ab'.repeat(20)}`, 'address in the bytecode']]);
});
test('a small step is tried first, then values near the price', () => {
  const v = numbers(1000n, [word(0n)]);
  assert.equal(v[0], 1n);
  for (const x of [999n, 1001n, 500n, 0n]) assert.ok(v.includes(x), String(x));
  assert.equal(new Set(v).size, v.length);
});
test('only a call that went through can have changed the price', () => {
  const ok = (v) => ({ success: true, returnData: v });
  const no = { success: false, returnData: '0x' };
  assert.equal(changed([ok('1'), ok('0x'), ok('2')]), 0);
  assert.equal(changed([ok('1'), no, ok('2')]), -1);
  assert.equal(changed([ok('1'), ok('0x'), ok('1'), ok('0x'), no]), 1, 'price() that stops working is a change');
  assert.equal(changed([ok('1'), ok('0x'), ok('1')]), -1);
});

/// A chain with one oracle. set(who, data) returns the new price, or null when the call reverts. seen(price, tx) is what price() shows.
const world = ({ owner, set, seen = (p) => p, dead = false }) => ({ free: [1], request: async (method, params) => {
  if (method === 'eth_getCode') return '0x6000';
  if (method === 'eth_getStorageAt') return word(0n);
  const [tx, , over] = params;
  if (!over) return tx.data === '0x8da5cb5b' ? pad(owner) : tx.data === '0xa035b1fe' && !dead ? word(1000n) : '0x';
  let price = 1000n;
  const { args } = decodeFunctionData({ abi: mcAbi, data: tx.data });
  return encodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', result: args[0].map(({ target, callData }) => {
    if (target.toLowerCase() === MULTICALL.toLowerCase()) return { success: true, returnData: encodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', result: [{ success: true, returnData: word(seen(price, tx)) }] }) };
    const next = set(tx.to, callData);
    if (next === null) return { success: false, returnData: '0x' };
    price = next;
    return { success: true, returnData: '0x' };
  }) });
} });
const O = addr(0xabc1), boss = `0x${'c0'.repeat(20)}`;
const sim = (w, setters = ['set(uint256)'], sources = []) => simulate(world({ owner: boss, ...w }), { oracle: O, contract: O, setters, block: 5, sources });
test('the simulation finds who moves the price', async () => {
  const got = await sim({ set: (who, d) => (who === boss ? BigInt(`0x${d.slice(10)}`) : null) });
  assert.deepEqual([got.who, got.role, got.setter], [boss, 'owner()', 'set(uint256)']);
  const open = await sim({ set: (who, d) => BigInt(`0x${d.slice(10)}`) });
  assert.equal(open.role, 'anyone');
});
test('a voting or endpoint delegate is not price control', async () => {
  const got = await sim({ set: (who) => (who === boss ? 1000n : null) }, ['setDelegate(address)'], [addr(0xfeed)]);
  assert.deepEqual([got.who, got.accepted, got.price], [undefined, ['setDelegate(address)'], true]);
});
test('a delegate that swaps the source of the price is price control', async () => {
  const got = await sim({ set: (who, d) => (who === boss && d.endsWith('feed') ? 7n : null) }, ['setDelegate(address)'], [addr(0xfeed)]);
  assert.equal(got.who, boss);
});
test('a price that hides the change from its owner is still found', async () => {
  const got = await sim({ set: (who, d) => (who === boss ? BigInt(`0x${d.slice(10)}`) : null), seen: (p, tx) => (tx.from === boss ? 1000n : p) });
  assert.equal(got.who, boss);
});
test('a dead owner and a price that reverts are said so', async () => {
  const dead = `0x${'0'.repeat(36)}dead`;
  const got = await simulate(world({ owner: dead, set: (who, d) => (who === dead ? BigInt(`0x${d.slice(10)}`) : null) }), { oracle: O, contract: O, setters: ['set(uint256)'], block: 5 });
  assert.equal(got.burned, dead);
  assert.deepEqual(await sim({ set: () => null, dead: true }), { tried: 0, accepted: [], price: false });
});

/// The same world where a value counts only later, or only in what Morpho is told.
const morpho = addr(0xb1);
const later = (w, sees) => { const base = world({ owner: boss, ...w, seen: () => 1000n }); return { ...base, request: async (method, params) => {
  if (method === 'eth_getBlockByNumber') return { timestamp: '0x64' };
  if (method === 'eth_simulateV1') return [{ calls: params[0].blockStateCalls[0].calls.map(() => ({ status: '0x1' })) }, { calls: [{ status: '0x1', returnData: word(params[0].blockStateCalls[0].calls.length && sees === 'delay' ? 2000n : 1000n) }] }];
  const over = params[2];
  if (sees !== 'delay' && over?.[morpho] && params[0].from === sees) {
    const { args } = decodeFunctionData({ abi: mcAbi, data: params[0].data });
    return encodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', result: args[0].map(({ target }, i) => ({ success: true, returnData: target.toLowerCase() === morpho ? encodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', result: [{ success: true, returnData: word(1000n + BigInt(i)) }] }) : '0x' })) });
  }
  return base.request(method, params);
} }; };
const deep = (sees) => simulate(later({ set: (who) => (who === boss ? 1n : null) }, sees), { oracle: O, contract: O, setters: ['set(uint256)'], block: 5, morpho });
test('a price that changes only after a delay is found', async () => {
  const got = await deep('delay');
  assert.deepEqual([got.who, got.how, BigInt(got.from), BigInt(got.to)], [boss, 'delay', 1000n, 2000n]);
});
test('a price that changes only for Morpho in one account\'s transaction is found', async () => {
  const got = await deep(boss);
  assert.deepEqual([got.who, got.how, got.sender], [boss, 'morpho', boss]);
  const none = await deep(addr(0x999));
  assert.deepEqual([none.who, none.accepted], [undefined, ['set(uint256)']]);
});
test('the proxy in front of a contract is found by its storage slot', async () => {
  const rpc = { free: [1], request: async (m, [a]) => (a === L2 ? pad(L1) : word(0n)) };
  assert.deepEqual(await proxiesOf(rpc, L1, [L1, L2, L3], 5), [L2]);
});
test('an immutable owner is a caller', () => {
  assert.equal(callers({ code: `0x7f${pad(boss).slice(2)}`, owner: null, updater: null, slots: [] }).get(boss), 'constant in the bytecode');
});

// Reasons
const part = (address, x = {}) => ({ address, setters: [], spot: [], average: [], rate: false, isPool: false, isToken: false, ...x });
test('the reason follows what the simulation found', () => {
  const setter = part('0xo', { setters: ['set(uint256)'] });
  const why = (reads, c) => exclusion({ loan: O, genuineLoans: new Set([O]), oracle: { address: '0xo', self: setter, reads }, control: new Map(c ? [['0xo', c]] : []) });
  const outside = [part('0xf', { feedOwnerOk: true })];
  assert.equal(why(outside, { who: boss, role: 'owner()', setter: 'set(uint256)' }).why, WHY.owner);
  assert.equal(why(outside, { by: 'a role does' }).why, WHY.owner);
  assert.equal(why(outside, { tried: 3, accepted: ['set(uint256)'] }).why, WHY.unclear);
  assert.equal(why([], { tried: 3, accepted: ['set(uint256)'] }).why, WHY.unclear, 'the same with and without an outside source');
  assert.equal(why([], { tried: 3, accepted: [] }).why, WHY.fixed);
  assert.match(why([], { who: boss, role: 'owner()', setter: 'set(uint256)', proxy: '0xp', how: 'delay' }).detail, /through the proxy 0xp, not at once but after a delay/);
  assert.match(why([], { burned: '0xdead', setter: 'set(uint256)' }).detail, /nobody has its key/);
});
test('functions of tokens and pools raise no suspicion, a foreign feed does', () => {
  const token = part('0xt', { isToken: true, setters: ['setDelegate(address)'] });
  assert.deepEqual(suspectsOf({ self: part('0xo'), reads: [token, part('0xp', { isPool: true, setters: ['set(uint256)'] })] }), []);
  assert.deepEqual(suspectsOf({ self: part('0xo'), reads: [part('0xf', { feedOwnerOk: false })] }).map((x) => x.address), ['0xf']);
});
test('the last liquidation of each market', () => {
  const last = lastBlock([{ market: 'a', block: 3 }, { market: 'a', block: 9 }, { market: 'b', block: 4 }, { market: 'a', block: 5 }]);
  assert.deepEqual([last('a'), last('b')], [9, 4]);
});
test('the table of excluded markets has events, repaid value and what is unknown', () => {
  const m = (id, why, repaidUsd, bonusUsd, unpriced = 0, detail = 'd') => ({ id, pair: 'A/B', events: 2, repaidUsd, bonusUsd, unpriced, borrowers: { '0xb': repaidUsd }, excluded: { why, detail } });
  const text = exclusions({ markets: [m('0x1', WHY.owner, 100, 5, 0, '0xo has setDelegate(address)'), m('0x2', WHY.owner, 50, 2), m('0x3', WHY.loan, 0, 0, 2), m('0x4', WHY.unclear, 7, 1), { id: '0x5', events: 9, excluded: null }] });
  assert.match(text, /an owner or role can change the price or its source \| 2 \| 4 \| \$150\.00 \| \$7\.00/);
  assert.match(text, /loan token not verified by our rule \| 1 \| 2 \| unknown \| unknown/);
  assert.match(text, /In 1 of them the function is setDelegate/);
  assert.match(text, /1 stay unclear, with \$7\.00 repaid/);
  assert.doesNotMatch(text, /fake or unverified/i);
});
test('what unverified loan tokens could change at most', () => {
  assert.match(loanBound([{ bonusUsd: 1291, unpriced: 14 }]), /at most 2 operators to \$300 a month/);
  assert.match(loanBound([{ bonusUsd: 10, unpriced: 0 }]), /no operator/);
  assert.match(loanBound([{ bonusUsd: 0, unpriced: 4 }]), /4 events there have no price/);
  assert.equal(loanBound([]), '');
});

test('what an owner controls is left out by judgement, with a limit on what it could change', () => {
  assert.match(ownerBound([{ bonusUsd: 7754 }]), /is a judgement.*accept can also be changed by their owners.*at most 12 operators/);
  assert.match(ownerBound([{ bonusUsd: 11 }]), /no operator/);
  assert.equal(ownerBound([]), '');
});
test('a function that never moved the price is not said to have done so', () => {
  const m = (id, why, detail) => ({ id, pair: 'A/B', events: 1, repaidUsd: 1, bonusUsd: 1, unpriced: 0, borrowers: {}, excluded: { why, detail } });
  const quiet = exclusions({ markets: [m('0x1', WHY.unclear, '0xo has set(uint256). A simulated set(uint256) went through and price() stayed the same')] });
  assert.match(quiet, /In 1 \(`0x1`, full bonus \$1\.00\) no call we could simulate moved the price/);
  const late = exclusions({ markets: [m('0x2', WHY.owner, 'changed price(), not at once but after a delay')] });
  assert.match(late, /In 1 market only the second look showed the change: `0x2`/);
  assert.match(late, /No market is left out for a function that did not move its price/);
});

// Operators
const L1 = addr(0x101), L2 = addr(0x102), L3 = addr(0x103), relay = addr(0x200), eoa = addr(0x300), shared = addr(0x400), fees = addr(0x500), poolAt = addr(0x600);
test('a sender counts only when it called the liquidator itself', () => {
  assert.equal(direct({ liquidator: L1, from: eoa, to: L1 }), true);
  assert.equal(direct({ liquidator: L1, from: L1, to: shared }), true);
  assert.equal(direct({ liquidator: L1, from: eoa, to: shared }), false);
  assert.equal(direct({ liquidator: L1, from: relay, sameTx: true }), false, 'an auction without the called address');
  const op = operators([{ liquidator: L1, from: relay, to: shared }, { liquidator: L2, from: relay, to: shared }, { liquidator: L2, from: eoa, to: L2 }, { liquidator: L3, from: eoa, to: L3 }]);
  const of = (a) => op.get(a);
  assert.notEqual(of(L1), of(L2));
  assert.equal(of(L2), of(L3));
});
const topic = (a) => pad(a);
const pay = (from, to) => [addr(9), [TRANSFER, topic(from), topic(to)], '0x01'];
const chainOf = (receipts) => ({ request: async (m, p) => (m === 'eth_getTransactionReceipt' ? receipts[p[0]] : m === 'eth_getCode' ? '0x' : { transfers: [] }), nonce: async () => 1 });
const grouped = (receipts, events, wallets) => group(chainOf(receipts), { events, wallets, firstSeen: {}, funderOf: [] }, 9);
test('a relay and a fee address paid by a pool join nobody', async () => {
  const events = [{ liquidator: L1, from: relay, to: shared, tx: '1' }, { liquidator: L2, from: relay, to: shared, tx: '2' }];
  const g = await grouped({ 1: { logs: [pay(poolAt, fees)] }, 2: { logs: [pay(poolAt, fees)] } }, events, [[fees, [L1, L2]]]);
  assert.equal(g.groups.length, 2);
  assert.deepEqual(g.evidence, []);
});
test('a wallet both liquidators paid joins them, and the evidence names it', async () => {
  const events = [{ liquidator: L1, from: addr(1), to: L1, tx: '1' }, { liquidator: L2, from: addr(2), to: L2, tx: '2' }, { liquidator: L3, from: addr(3), to: L3, tx: '3' }];
  const g = await grouped({ 1: { logs: [pay(L1, fees)] }, 2: { logs: [pay(L2, fees)] }, 3: { logs: [pay(poolAt, fees)] } }, events, [[fees, [L1, L2, L3]]]);
  assert.equal(g.groups.length, 2);
  assert.deepEqual(g.evidence, [{ why: 'wallet', via: fees, list: [L1, L2] }]);
  const text = joins(events.map((x) => ({ ...x, v: 1 })), g, (x) => x.v, 'Kept', labelsOf(events, g.groups));
  assert.match(text, new RegExp(`both paid into \`${fees}\``));
  assert.match(text, /one address, no join/);
});
test('a shared wallet means the same for the joins as for the money', async () => {
  const events = [L1, L2, L3].map((liquidator, i) => ({ liquidator, from: addr(i + 1), to: liquidator, tx: String(i + 1) }));
  const receipts = { 1: { logs: [pay(L1, fees)] }, 2: { logs: [pay(L2, fees)] }, 3: { logs: [pay(poolAt, fees)] } };
  const by = (wallets) => group(chainOf(receipts), { events, wallets: [[fees, [L1, L2, L3]]] }, 9, { wallets });
  assert.deepEqual((await Promise.all(['none', 'paid', 'all'].map(by))).map((g) => g.groups.length), [3, 2, 1]);
});
test('a join rests only on a wallet when nothing else ties the liquidators together', () => {
  const wallet = (via, list) => ({ why: 'wallet', via, list });
  const got = walletOnly({ evidence: [{ why: 'sender', via: eoa, list: [L1, L2] }, wallet('w1', [L1, L2]), wallet('w2', [L2, L3])] });
  assert.deepEqual(got, [{ wallet: 'w2', list: [L2, L3], apart: 2 }]);
});
test('a relay is charged once, divided by the liquidations it sent', async () => {
  const e = (tx, liquidator, from, x = {}) => ({ tx, liquidator, from, ...x });
  const events = [e('1', L1, relay), e('1', L1, relay), e('2', L1, relay), e('3', L2, relay), e('4', L3, relay), e('5', L2, eoa), e('6', L1, relay, { self: true }), e('7', L2, eoa, { bidUsd: 5, paysGas: false })];
  const groups = [[L1], [L2], [L3]];
  const part = senderParts(events, groups);
  assert.deepEqual([part(relay, L1), part(relay, L2), part(eoa, L2), part(eoa, L1)], [0.5, 0.25, 1, 0]);
  assert.equal(sharedSenders(events, groups), 1);
  const rpc = { nonce: async (a, b) => (a === relay ? 100 * b : b) };
  const rows = [L1, L2].map((a) => ({ addresses: [a], events: events.filter((x) => x.liquidator === a) }));
  const got = await sent(rpc, { events, firstBlock: 1, lastBlock: 10 }, rows, groups, [3, 5]);
  assert.deepEqual(got.map((x) => x.all), [500, 260], 'the third operator is no newcomer and carries the rest');
  assert.deepEqual(got.map((x) => x.calm), [400, 208]);
});
test('a nonce that goes down is an error, not a number of transactions', async () => {
  const events = [{ tx: '1', liquidator: L1, from: eoa }];
  await assert.rejects(sent({ nonce: async (a, b) => 100 - b }, { events, firstBlock: 1, lastBlock: 10 }, [{ addresses: [L1], events }], [[L1]], [3, 5]), /goes down/);
});
test('nonces on Ethereum are read again from one endpoint, on Base the saved ones count', async () => {
  for (const [chain, n] of [['ethereum', 7], ['base', 5]]) {
    const rpc = new Rpc(chain);
    rpc.cache.set(Cache.key(['eth_getTransactionCount', [eoa, '0x9']]), { ok: '0x5' });
    rpc.ask = async () => '0x7';
    assert.equal(await rpc.nonce(eoa, 9), n, chain);
  }
});
test('an operator has one name, its busiest address', () => {
  const events = [{ liquidator: L2 }, { liquidator: L2.toUpperCase().replace('0X', '0x') }, { liquidator: L1 }, { liquidator: L3, self: true }];
  const l = labelsOf(events, [[L1, L2], [L3]]);
  assert.deepEqual([l.get(L1), l.get(L2), l.get(L3)], [L2, L2, L3]);
  assert.equal(labelsOf([], [[L2, L1]]).get(L2), L1, 'the lowest address when two are even');
});
test('events saved without the called address get it from the receipt', async () => {
  const res = await addTo(chainOf({ 1: { to: shared } }), { events: [{ tx: '1' }, { tx: '2', to: L2 }] });
  assert.deepEqual(res.events.map((x) => x.to), [shared, L2]);
});
test('an archive answer for more contracts serves fewer of them', async () => {
  const [part] = plan(1000, 2000, 1);
  const cache = new Cache('sqd');
  const wide = ['0xa', '0xb', '0xc'];
  cache.set(Cache.key(['lists', 'test', ['0xs']]), [wide]);
  cache.set(Cache.key(['part', wide, ['0xs'], part.from, part.to]), { rows: [['0xa', 1], ['0xb', 2], ['0xs', 3]], covered: part.to - part.from + 1 });
  const rows = await callsTo(['0xa', '0xc'], ['0xs'], [part], undefined, { chain: 'test' });
  assert.deepEqual(rows.map((r) => r.slice(0, 2)), [['0xa', 1], ['0xs', 3]]);
});

// What the reports say
const ev = (x) => ({ bonusUsd: 100, gasUsd: 0, repaidUsd: 100, self: false, ...x });
test('unknown is never shown as zero', () => {
  assert.equal(keptText([ev({ seenUsd: null }), ev({ seenUsd: null })]), 'unknown');
  assert.equal(keptText([ev({ seenUsd: 5 }), ev({ seenUsd: null })]), '$5.00 (1 unknown)');
  assert.equal(keptText([ev({ seenUsd: 5 })]), '$5.00');
  assert.equal(keptText([]), '$0.00');
});
test('unsold collateral is named with its real size, or said not to explain the gap', () => {
  assert.match(quoteGap([ev({ netUsd: -100, seenUsd: 50, held: 0.02 })]), /\$1\.00 of that, 2\.0%, was unsold/);
  assert.match(quoteGap([ev({ netUsd: -100, seenUsd: 50, held: 0 })]), /does not explain it/);
  assert.equal(quoteGap([ev({ netUsd: 1, seenUsd: 50 })]), null);
});
test('coverage is not quality', () => {
  assert.match(quotesWeak({ coverage: 0.9, calm: [ev({ netUsd: -100, seenUsd: 50 })] }), /weak evidence/);
  assert.doesNotMatch(quotesWeak({ coverage: 0.9, calm: [ev({ netUsd: 40, seenUsd: 50 })] }), /weak evidence/);
});
test('the crash table shows both periods and which one decides', () => {
  const text = crashTable([{ name: 'Base', decides: 'the first column decides', go: [false, true], conditions: [['x', '> 1', ['$1', false], ['$2', true]], ['y', '> 1', ['$1', '**not proven**'], ['$2', true]]] }]);
  assert.match(text, /Base: x \| > 1 \| \$1, \*\*fails\*\* \| \$2, holds/);
  assert.match(text, /\$1, \*\*not proven\*\*/);
  assert.match(text, /all conditions\*\*, the first column decides \|  \| \*\*NO-GO\*\* \| \*\*GO\*\*/);
});
const t = (d, h = 0) => Date.UTC(2026, 11, d, h) / 1000;
const span = { start: Date.UTC(2026, 9, 31, 18) / 1000, end: Date.UTC(2026, 11, 30, 18) / 1000 };
test('the crash decides the verdict for Base only when it is counted', () => {
  const win = (ts, usd) => ev({ ts, tx: String(ts), liquidator: L1, netUsd: usd, seenUsd: usd, delay: 99, paid: { delay: 99, usd }, win: true });
  const res = { chain: 'base', ...span, events: [win(t(4), 9000), win(t(4, 1), 9000), win(t(10), 5), win(t(11), 5)] };
  const rows = [{ month: 900, monthCalm: 1 }, { month: 900, monthCalm: 1 }];
  assert.equal(revised(res, rows).go, false);
  assert.equal(revised(res, rows, true).s.p75, 900);
  assert.equal(revised(res, rows).s.p75, 1);
});
test('Ethereum with the crash counts all days and every newcomer month', () => {
  const e = (ts, L, usd) => ev({ ts, tx: String(ts), liquidator: L, netUsd: usd, seenUsd: usd, payUsd: 0, delay: 0, usable: true });
  const res = { ...span, events: [e(t(4), L1, 100), e(t(10), L2, 100)] };
  const got = withCrash(res, { grouping: { groups: [[L1], [L2]] }, rows: [{ month: 400, monthCalm: 0 }] });
  assert.equal(got.p75, 400);
  assert.equal(got.go, false);
});
test('what went elsewhere is one net amount', () => {
  const e = ev({ ts: t(10), tx: '1', liquidator: L1, chain: 'base', bonusUsd: 100, bidUsd: 10, payUsd: 10, netUsd: 1, seenUsd: 20, delay: 0, pools: -30, others: 80, gap: 0 });
  const f = calmFigures({ chain: 'base', ...span, events: [e] }, null);
  near(f.elsewhere.share, f.elsewhere.usd / 100);
});
const quarter = (kept, share, cash) => ({ calm: { kept: 1, share: 1, cash: 1 }, crash: { kept, share, cash } });
const way = (v, q, x = {}) => ({ chain: 'base', v, quarter: q, go: false, checks: [true, false], kept60: 1, keptCalm: 1, share60: 0.5, shareCalm: 0.4, byAddress: [0.3, 0.2], operators: 2, newcomers: 2, median: 0, p75: 1, ...x });
test('a GO that depends on how profit is counted says so', () => {
  const fixes = { runs: [way('none', quarter(380, 380, 380)), way('shared', quarter(310, 200, 150)), way('known', quarter(370, 290, 160))], addresses: [] };
  const counts = otherCounts(fixes);
  assert.deepEqual(counts.map(([, , v]) => v), [310, 370, 200, 290, 150, 160]);
  assert.match(countText(counts, 380).join(), /depends on how profit is counted.*\$380\.00\. 4 of the 6 other ways.*At \$300 or more: kept/);
  assert.match(countText(counts.slice(0, 2), 380).join(), /holds in all 2 other ways/);
  assert.deepEqual(countText(counts, 299), []);
});
test('the top 3 share of a range counts operators, the share by address has its own name', () => {
  const r = rangesOf({ runs: [way('shared', quarter(1, 1, 1)), way('known', quarter(1, 1, 1), { shareCalm: 0.6 })] }, 'base');
  assert.deepEqual([r.calm.top3, r.calm.top3Address], [[0.4, 0.6], [0.2, 0.2]]);
});
test('joins that rest on a wallet are listed with the figures without them', () => {
  const address = { chain: 'base', address: fees, usd: 7, txs: 1, liquidators: 2, known: false, kind: 'plain wallet', joins: 2 };
  const runs = ['none', 'unjoined', 'shared', 'known'].map((v) => way(v, quarter(1, 1, 1)));
  const text = rangeSection({ runs, addresses: [address] }, { base: [{ wallet: fees, list: [L1, L2], apart: 2 }] }).join('\n');
  assert.match(text, /Joins that rest only on a shared wallet/);
  assert.match(text, /low end: no joins, no money/);
  assert.match(text, /\| Main count \|/);
  assert.match(standing(address), /unclear, joins 2 liquidators/);
  assert.match(standing({ ...address, joins: 0, busy: true }), /joins nobody in the main count \(a contract or too busy/);
  assert.match(standing({ ...address, known: true }), /not the winner's/);
});
test('what was realized is taken only from a run with the same kept profit', () => {
  const x = { tx: '1', logIndex: 0, seenUsd: 5 };
  assert.equal(withRealized({ events: [x] }, { events: [{ ...x, realUsd: 3 }] }).events[0].realUsd, 3);
  assert.throws(() => withRealized({ events: [x] }, { events: [{ ...x, seenUsd: 6 }] }), /not the one of the study/);
  assert.throws(() => withRealized({ events: [x] }, { events: [{ ...x, seenUsd: null }] }), /not the one of the study/);
});

test('newcomer figures without failed transactions are written as an upper limit', () => {
  const runs = ['base', 'robinhood'].flatMap((chain) => ['none', 'unjoined', 'shared', 'known'].map((v) => way(v, quarter(1, 1, 1), { chain, p75: 23.5, limit: chain !== 'base', checks: [true, false, true] })));
  const text = rangeSection({ runs, addresses: [] }, { base: [{ wallet: eoa, list: [L1, L2], apart: 2 }], robinhood: [{ wallet: eoa, list: [L1, L2], apart: 2 }] }).join('\n');
  assert.match(text, /Robinhood Chain, newcomers, top 25% starts at, calm \| at most \$23\.50/);
  assert.match(text, /Base, newcomers, top 25% starts at, calm \| \$23\.50/);
  assert.match(text, /Robinhood Chain, main count, with those joins \| 2 \| 2 \| at most \$1\.00/);
  assert.match(text, /Base, main count, with those joins \| 2 \| 2 \| \$1\.00/);
  assert.doesNotMatch(text, /not measured \|/);
});
