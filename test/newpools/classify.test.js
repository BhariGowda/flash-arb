// node --test test/newpools/classify.test.js
// The class of a pool from what its call said. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, gasOf, TX_BYTES } from '../../engine/newpools/classify.js';

const old = { pool: 'o', ok: true, route: true, price: 1 };
const line = (x = {}) => ({ olds: [old], olderLeft: 0, quoteHeldUsd: 100, otherHeld: 50, bestOlderPrice: 1, ethUsd: 2000, failed: false, trades: [{}], grossUsd: 10, gasUnits: 400_000, gas: ['0', '0', '0', '0', '0', '1000000000'], ...x });
const cls = (x, o) => { const r = classify('robinhood', x && line(x), o); return r.eligible ? r.cls : r.reason; };

test('each outcome has its class', () => {
  assert.equal(classify('robinhood', undefined).cls, 'NOT CHECKED');
  assert.equal(classify('robinhood', { error: 'x', olderLeft: 0 }).cls, 'UNKNOWN');
  assert.equal(cls({}), 'PROFITABLE');
  assert.equal(cls({ trades: [], grossUsd: 0 }), 'NOT PROFITABLE');
  assert.equal(cls({ grossUsd: 0.5 }), 'NOT PROFITABLE'); // gas is about $0.87
  assert.equal(cls({ failed: true }), 'UNKNOWN');
  assert.equal(cls({ gas: null }), 'UNKNOWN');
  assert.equal(cls({ olds: [{ ...old, ok: false }] }), 'notUsable');
  assert.equal(cls({ olds: [{ ...old, ok: false }], olderLeft: 3 }), 'UNKNOWN');
  assert.equal(cls({ trades: [], grossUsd: 0, olderLeft: 3 }), 'UNKNOWN');
});
test('only a known bound under $5 drops a pool', () => {
  assert.equal(cls({ quoteHeldUsd: 4.99, otherHeld: 4 }), 'DROPPED');
  assert.equal(cls({ quoteHeldUsd: 5, otherHeld: 4 }), 'PROFITABLE');
  assert.equal(cls({ quoteHeldUsd: 4, otherHeld: 50, bestOlderPrice: null, trades: [], grossUsd: 0 }), 'NOT PROFITABLE');
  assert.equal(classify('robinhood', line({ quoteHeldUsd: 4, bestOlderPrice: null, failed: true })).bound, null);
});
test('gas and the fee for the data come off, and only PROFITABLE has a net profit', () => {
  const r = classify('robinhood', line());
  assert.ok(Math.abs(r.net - (10 - ((400_000 + 21_000 + 16 * TX_BYTES) * 1e9 / 1e18) * 2000)) < 1e-9);
  assert.deepEqual(gasOf('robinhood', ['7', '2', '0', '0', '0', '5']), { price: 5, data: 7 + 2 * TX_BYTES });
  assert.deepEqual(gasOf('base', ['9'], 4n), { price: 4, data: 9 });
  assert.equal(gasOf('base', ['9']), null); // no base fee, no result
  assert.equal(classify('base', line({ gas: ['9'] })).cls, 'UNKNOWN');
  assert.equal(classify('robinhood', line({ trades: [], grossUsd: 0 })).net, 0);
});
