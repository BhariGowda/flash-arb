import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { differ } from '../../engine/newpools/sender.js';
import { SENDER } from '../../engine/newpools/simulate.js';

const a = { cls: 'NOT PROFITABLE', net: 0, gross: 0.002, passed: 4 };
test('another class or more than one cent of profit is a change that counts, in both directions', () => {
  assert.deepEqual(differ(a, a), { cls: false, net: false, counted: false, below: false, passed: false });
  assert.equal(differ(a, { ...a, cls: 'PROFITABLE', net: 0.001 }).counted, true);
  const p = { cls: 'PROFITABLE', net: 1, gross: 1.1, passed: 4 };
  assert.equal(differ(p, { ...p, net: 1.02 }).counted, true);
  assert.equal(differ(p, { ...p, net: 0.98 }).counted, true);
  assert.equal(differ(p, { ...p, net: 1.005 }).counted, false);
});
test('a round trip that moved but stays under its gas is told apart', () => {
  const d = differ(a, { ...a, gross: 0.5 });
  assert.equal(d.counted, false); assert.equal(d.below, true);
  assert.equal(differ(a, { ...a, passed: 5 }).passed, true);
});
test('the sender is not the zero address, and no program sends a simulation without one', () => {
  assert.match(SENDER, /^0x[0-9a-fA-F]{40}$/); assert.notEqual(BigInt(SENDER), 0n);
  const dir = new URL('../../engine/newpools/', import.meta.url);
  const code = readFileSync(new URL('simulate.js', dir), 'utf8');
  assert.equal(code.match(/ask\('eth_call', \[\{/g).length, code.match(/ask\('eth_call', \[\{ from,/g).length);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /from: viem\.zeroAddress|from = undefined/, f);
});
