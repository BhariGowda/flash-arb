// Who can change the price an oracle returns? A function with a telling name proves nothing, so it is called in a simulation, as every
// account the contract gives away, between two reads of price(). Read-only: nothing is ever sent.
import { decodeFunctionResult, encodeFunctionData, pad, toFunctionSelector, toHex } from 'viem';
import { mcAbi, MULTICALL } from './abi.js';
import { hex } from './rpc.js';

const PRICE = '0xa035b1fe';
export const ANYONE = '0x00000000000000000000000000000000deadbeef';
// Accounts nobody has a key for. A setter that only these may call is closed for good.
const BURNED = new Set(['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead']);
// A Chainlink proxy takes a new source in two steps, both by its owner.
export const SWAP = 'proposeAggregator(address), confirmAggregator(address)';
const low = (a) => a.toLowerCase();

/// Accounts that may be allowed to call a contract: anyone, owner(), updater(), addresses in the first storage slots, addresses in the
/// bytecode. Returns address -> where it was found.
export function callers({ code, owner, updater, slots }) {
  const out = new Map([[ANYONE, 'anyone']]);
  const add = (a, role) => { if (a && !/^0x0{16}/.test(a) && !/^0xf{20}/.test(a) && !out.has(low(a))) out.set(low(a), role); };
  add(owner, 'owner()');
  add(updater, 'updater()');
  slots.forEach((v, i) => { if (/^0x0{24}[0-9a-f]{40}$/.test(v)) add(`0x${v.slice(26)}`, `storage slot ${i}`); });
  for (const [, a] of code.matchAll(/73([0-9a-f]{40})/g)) add(`0x${a}`, 'address in the bytecode');
  return out;
}

/// Values to try in a setter that takes a number: near what the contract stores and what price() returned, so limits are met.
/// One comes first: some setters take a step in basis points, and a large first value uses up the only change they allow.
export function numbers(price, slots, extra = []) {
  const near = (v) => [v - v / 1000n, v + v / 1000n, v / 2n, v - 1n, v + 1n];
  const seen = [price, ...extra, ...slots.map((s) => BigInt(s))].filter((v) => v !== null && v > 0n && v < 1n << 200n);
  return [...new Set([1n, ...seen.flatMap(near), 0n, 10n ** 8n, 10n ** 18n, 2n * 10n ** 26n])];
}

/// Did price() change after a call that went through? results: price, call, price, call, price ...
export function changed(results) {
  const read = (r) => (r.success ? r.returnData : 'reverts');
  for (let i = 1; i + 1 < results.length; i += 2) if (results[i].success && read(results[i + 1]) !== read(results[i - 1])) return (i - 1) / 2;
  return -1;
}

/// Tries every setter of a contract. price() must work at the block. Returns { who, role, setter, from, to }, { burned }, or
/// { tried, accepted } when no call moved the price. accepted lists the setters that went through without effect.
export async function simulate(rpc, { oracle, contract, setters, block, sources = [], extra = [] }) {
  const ask = (method, params, via = 'free') => rpc.request(method, params, { via: rpc.free.length ? via : 'main', ...(via === 'sim' && { tag: 'sim' }) });
  const at = hex(block);
  const view = async (to, data) => { const r = await ask('eth_call', [{ to, data }, at]).catch(() => null); return r?.length >= 66 ? r.slice(0, 66) : null; };
  const [helper, code, owner, updater, was, ...slots] = await Promise.all([
    ask('eth_getCode', [MULTICALL, at]), ask('eth_getCode', [contract, at]), view(contract, toFunctionSelector('owner()')), view(contract, toFunctionSelector('updater()')), view(oracle, PRICE),
    ...Array.from({ length: 8 }, (_, i) => ask('eth_getStorageAt', [contract, hex(i), at])),
  ]);
  if (was === null) return { tried: 0, accepted: [], price: false };
  const addr = (v) => (v ? `0x${v.slice(26)}` : null);
  const price = BigInt(was);
  const accepted = new Set();
  const nums = numbers(price, slots, extra).map((v) => pad(toHex(v)));
  // Some oracles show another price depending on who asks, who sent the transaction and even which node simulates it. So price() is read
  // through Multicall3's own address, with a neutral sender first, and always on the same node.
  const read = encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [[{ target: oracle, allowFailure: true, callData: PRICE }]] });
  const inner = (r) => (r.success ? decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data: r.returnData })[0] : r);
  const play = async (who, calls, sender) => {
    const list = [[MULTICALL, read], ...calls.flatMap((c) => [[contract, c], [MULTICALL, read]])];
    const data = encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [list.map(([target, callData]) => ({ target, allowFailure: true, callData }))] });
    const r = await ask('eth_call', [{ ...(sender && { from: who }), to: who, data }, at, { [who]: { code: helper } }], 'sim');
    return decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data: r }).map((x, i) => (i % 2 ? x : inner(x)));
  };
  const who = callers({ code, owner: addr(owner), updater: addr(updater), slots });
  for (const a of BURNED) if (addr(owner) === a) who.set(a, 'owner()');
  for (const [a, role] of who) for (const setter of setters) {
    const word = (a) => pad(low(a)).slice(2);
    const sel = setter === SWAP ? '' : toFunctionSelector(setter);
    const calls = setter === SWAP ? sources.flatMap((s) => SWAP.split(', ').map((f) => `${toFunctionSelector(f)}${word(s)}`)) : setter.endsWith('(address)') ? sources.map((s) => `${sel}${word(s)}`) : setter.includes('(address,uint256)') ? sources.flatMap((s) => nums.map((n) => `${sel}${word(s)}${n.slice(2)}`)) : nums.map((n) => `${sel}${n.slice(2)}`);
    if (!calls.length) continue;
    for (const sender of [false, true]) {
      const got = await play(a, calls, sender).catch(() => null);
      if (!got) continue;
      if (got.some((r, i) => i % 2 && r.success)) accepted.add(setter);
      const i = changed(got);
      if (i >= 0) return BURNED.has(a) ? { burned: a, setter } : { who: a, role, setter, from: got[2 * i], to: got[2 * i + 2] };
    }
  }
  return { tried: who.size, accepted: [...accepted], price: true };
}
