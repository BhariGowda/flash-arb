import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anyRouteError, chainRun, figures, judge, slow, stillPaidAnyRoute } from '../arb.js';
import { mergeGaps } from '../gaps.js';

const T = Date.UTC(2026, 11, 31, 15);
const gap = (o) => ({ type: 'gap', t: new Date(T).toISOString(), chain: 'base-tail', openBlock: 1, token: '0xAA', lifetimeBlocks: 10, reactionBlocks: 3, netUsd: 1, netAtReaction: -1, ...o });
const hb = (o) => ({ type: 'hb', t: new Date(T).toISOString(), chain: 'base-tail', seconds: 60, discarded: 2, total: { errors: 0 }, ...o });

test('figures count same-block gaps, errors, and money that is still there', () => {
  const f = figures(mergeGaps([
    gap(), gap({ openBlock: 2, netUsd: 4, netAtReaction: 0.5 }), gap({ openBlock: 3, netUsd: 2, netAtReaction: 0.2, lifetimeBlocks: 1 }),
    gap({ openBlock: 4, netUsd: undefined, netAtReaction: undefined, reactionBlocks: undefined, lifetimeBlocks: 0, skipped: 'closed in the same block' }),
    gap({ openBlock: 5, netUsd: undefined, netAtReaction: undefined, reactionBlocks: undefined, skipped: 'rpc error' }), gap({ openBlock: 6, netUsd: -1, netAtReaction: undefined }),
  ]));
  assert.deepEqual([f.gaps, f.sameBlock, f.open, f.rpcErrors, f.paying, f.paper, f.reachable, f.reaction], [6, 1, 5, 1, 3, 7, 5, 3]);
  assert.equal(f.stillPaid.toFixed(2), '0.70');
  assert.equal(f.withoutLargest.toFixed(2), '0.20');
});
test('a missing second quote is unknown, not zero', () => {
  const f = figures(mergeGaps([gap({ netUsd: 3, netAtReaction: undefined }), gap({ openBlock: 2, netUsd: 8, netAtReaction: undefined }), gap({ openBlock: 3, netUsd: 5, netAtReaction: 0.5 }), gap({ openBlock: 4, netUsd: -1, netAtReaction: undefined })]));
  assert.deepEqual([f.stillPaid, f.unknown, f.unknownPaper, f.atMost], [0.5, 2, 11, 3.5]);
});
test('the best route at the quote can differ from the best one on paper', () => {
  const rows = [gap({ netUsd: 5, netAtReaction: -1 }), gap({ netUsd: 1, netAtReaction: 0.3 })];
  assert.equal(figures(mergeGaps(rows)).stillPaid, 0);
  assert.equal(stillPaidAnyRoute(rows), 0.3);
});
test('a run starts one heartbeat before the first one, and stock tokens are counted apart', () => {
  const r = chainRun([hb(), hb({ t: new Date(T + 60_000).toISOString() }), gap(), gap({ openBlock: 2, session: 'regular' })]);
  assert.deepEqual([r.from, r.to, r.minutes, r.discarded, r.all.gaps, r.stocks.gaps], [T - 60_000, T + 60_000, 2, 4, 2, 1]);
});
test('slow minutes are the ones in which the error counter went up', () => {
  const at = (n, errors) => hb({ t: new Date(T + n * 60_000).toISOString(), total: { errors } });
  const s = slow([gap({ reactionBlocks: 4 }), gap({ reactionBlocks: 9 })], [at(0, 0), at(1, 3), at(2, 3), at(3, 5)]);
  assert.deepEqual([s.errors, s.minutes, s.first, s.last, s.worst], [5, 2, T, T + 180_000, 9]);
  assert.deepEqual([slow([gap()], [at(0, 0)]).minutes, slow([gap()], [at(0, 0)]).first], [0, null]);
});
test('an error on one route of a priced gap is counted apart from a gap without a price', () => {
  const lost = { skipped: 'rpc error', netUsd: undefined, reactionBlocks: undefined };
  const rows = [gap(), gap(lost), gap({ openBlock: 2, ...lost }), gap({ openBlock: 3 })];
  assert.equal(figures(mergeGaps(rows)).rpcErrors, 1);
  assert.equal(anyRouteError(rows), 2);
});
test('the rule needs $14.30 without the largest gap, and a bad connection makes a fail inconclusive', () => {
  const run = (still, errors = 0, reaction = 2, atMost = still) => ({ all: { open: 100, rpcErrors: errors, reaction }, stocks: { stillPaid: still, withoutLargest: still, atMost } });
  assert.equal(judge({ base: run(0), robinhood: run(0) }).verdict, 'NO-GO');
  assert.equal(judge({ base: run(14.3), robinhood: run(0) }).verdict, 'GO');
  assert.equal(judge({ base: run(14.29), robinhood: run(0) }).verdict, 'NO-GO');
  assert.equal(judge({ base: run(0, 5), robinhood: run(0) }).verdict, 'NO-GO');
  assert.equal(judge({ base: run(0, 6), robinhood: run(0) }).verdict, 'INCONCLUSIVE');
  assert.equal(judge({ base: run(0, 0, 5), robinhood: run(0, 0, 10) }).verdict, 'NO-GO');
  assert.equal(judge({ base: run(0, 0, 6), robinhood: run(0) }).verdict, 'INCONCLUSIVE');
  assert.equal(judge({ base: run(0, 0, 2, 7), robinhood: run(0, 0, 2, 7.3) }).verdict, 'INCONCLUSIVE');
  assert.equal(judge({ base: run(0, 0, 2, 7), robinhood: run(0, 0, 2, 7.2) }).verdict, 'NO-GO');
});
