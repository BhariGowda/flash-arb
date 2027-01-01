import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, tradesOlder } from '../../engine/newpools/winners.js';

test('the distance of the first swap from the first liquidity', () => {
  const f = { b: 100, x: '0xa' };
  assert.deepEqual([null, { b: 100, x: '0xa' }, { b: 100, x: '0xb' }, { b: 105, x: '0xb' }, { b: 106, x: '0xb' }].map((s) => distance(f, s, 5)), ['none seen', 'same transaction', 'same block', 'up to F + L', 'later']);
});
test('a receipt trades an older pool when it holds an event of one', () => {
  const older = [{ kind: 0, pool: '0xid' }, { kind: 1, pool: '0xv3' }];
  assert.equal(tradesOlder([{ address: '0xManager', topics: ['t', '0xid'] }], older, '0xmanager'), true);
  assert.equal(tradesOlder([{ address: '0xmanager', topics: ['t', '0xnew'] }, { address: '0xtoken', topics: ['t'] }], older, '0xmanager'), false);
  assert.equal(tradesOlder([{ address: '0xV3', topics: ['t'] }], older, '0xmanager'), true);
});
