import assert from 'node:assert/strict';
import test from 'node:test';
import { Pace, REFUSED } from '../../engine/newpools/pace.js';

test('never more than 5 requests at once and never over 300 CU in any second', async () => {
  const p = new Pace({ width: 5, perSecond: 300 }), at = [];
  let open = 0, most = 0;
  await Promise.all(Array.from({ length: 30 }, () => p.run(26, async () => { at.push(Date.now()); most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 20)); open--; return { value: 1 }; })));
  assert.equal(at.length, 30);
  assert.ok(most <= 5);
  for (const t of at) assert.ok(at.filter((x) => x >= t && x < t + 1000).length * 26 <= 300);
});
test('a refusal makes it slower, and good answers bring the speed back but not over the limit', async () => {
  const p = new Pace({ width: 5, perSecond: 300, sleep: async () => {}, now: (() => { let t = 0; return () => (t += 500); })() });
  await p.run(26, async () => ({ refused: true, value: 1 }));
  assert.deepEqual([p.width, p.perSecond], [4, 150]);
  for (let i = 0; i < 1000; i++) await p.run(1, async () => ({ value: 1 }));
  assert.deepEqual([p.width, p.perSecond], [5, 300]);
  assert.match('Your app has exceeded its compute units per second capacity', REFUSED);
});
test('a request that throws gives its place back', async () => {
  const p = new Pace({ width: 1, perSecond: 300 });
  await assert.rejects(p.run(1, async () => { throw new Error('x'); }));
  assert.equal(await p.run(1, async () => ({ value: 7 })), 7);
});
