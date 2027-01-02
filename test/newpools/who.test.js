// Who made the real round trips: the receiver of a profit, groups of addresses, and links to the makers of a pool.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usd } from '../../engine/newpools/report.js';
import { joined, receiver, verdictOf } from '../../engine/newpools/who.js';

const A = (n) => `0x${String(n).padStart(40, '0')}`, pad = (a) => `0x${a.slice(2).padStart(64, '0')}`, TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', V3 = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const MANAGER = A(9), QUOTE = A(7), TOKEN = A(8), PAIR = A(6), send = (from, to, n, token = QUOTE) => ({ address: token, topics: [TRANSFER, pad(from), pad(to)], data: `0x${n.toString(16).padStart(64, '0')}` });
const worth = (t, v) => (t === QUOTE ? Number(v) : undefined), swap = { address: PAIR, topics: [V3], data: '0x' };

test('the receiver is who keeps the quote tokens in the end, not a pool and not a stop on the way', () => {
  const logs = [swap, send(MANAGER, A(1), 100), send(A(1), PAIR, 100), send(PAIR, A(1), 150), send(A(1), MANAGER, 100), send(A(1), A(2), 50), send(PAIR, A(3), 900, TOKEN)];
  assert.equal(receiver(logs, 50, worth, MANAGER), A(2));
  assert.equal(receiver(logs, 150, worth, MANAGER), undefined); // it got less than half of the profit, so the rest went somewhere else
  assert.equal(receiver([swap], 50, worth, MANAGER), undefined); // paid in ETH itself
});
test('groups that share a name become one, also over a third one', () => {
  assert.deepEqual(joined([['a', 'x'], ['b', 'y'], ['c', 'x'], ['d', 'y', 'e'], ['f']]), [2, 2, 1]);
  assert.deepEqual(joined([['a', 'x'], ['b', 'y'], ['x', 'y']]), [3]);
});
test('a link needs the same sender, an own contract or money, and everything weaker is not clear', () => {
  const no = { same: false, own: false, shared: false, paid: false, other: false, failed: false };
  assert.equal(verdictOf(no), 'no link found');
  for (const k of ['same', 'own', 'paid']) assert.equal(verdictOf({ ...no, [k]: true }), 'linked');
  for (const k of ['shared', 'other', 'failed']) assert.equal(verdictOf({ ...no, [k]: true }), 'not clear');
});
test('a bound over a million has no digits', () => {
  assert.deepEqual([usd(1_000_000), usd(1_000_000.01), usd(5e20), usd(Infinity), usd(13.7123)], ['$1,000,000.00', 'over $1 million', 'over $1 million', 'no limit', '$13.71']);
});
