// Runs test/newpools/NewPools.sol on the real state at the end of a block, in one eth_call.
// The call goes to Multicall3, which first lets the public CREATE2 factory create the throwaway contracts and then calls them. So nothing has to be
// replaced in the state: no code, no balance, no storage, no time. Nothing is signed or sent.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ask, DIR, hex, viem } from './rpc.js';

const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const FACTORY = '0x4e59b44847b379578588920cA78FbF26c0B4956C'; // the deterministic deployment proxy
const SALT = `0x${'00'.repeat(32)}`;
const mcAbi = viem.parseAbi(['function aggregate3((address target,bool allowFailure,bytes callData)[]) payable returns ((bool success,bytes returnData)[])']);
/// The sender of every simulated transaction: an address without a key, code, balance or approvals. It has never sent a transaction on either chain. Until
/// 2027-01-02 the sender was the zero address, which a node takes when none is given, and some hooks treat that one in another way (amendment 15).
export const SENDER = viem.getAddress(`0x${viem.keccak256(viem.toHex('new pool study, an address without a key')).slice(26)}`);
export const LOWEST = -(2n ** 255n);

export const codeHashes = (c) => Object.fromEntries(['Maker', 'Scout', 'Looker'].map((n) => [n, artifact(n, c).hash]));
const built = new Map();
/// A contract with its constructor arguments, and where the factory puts it.
function artifact(name, c) {
  const k = `${name}|${c.id}`;
  if (!built.has(k)) {
    const a = JSON.parse(readFileSync(new URL(`../../out/${['Finder', 'Reverts', 'Refused', 'Holds', 'Passing'].includes(name) ? name : 'NewPools'}.sol/${name}.json`, import.meta.url), 'utf8'));
    const code = viem.encodeDeployData({ abi: a.abi, bytecode: a.bytecode.object, args: ['Maker', 'Finder', 'Holds'].includes(name) ? [] : [c.manager, c.weth, artifact('Maker', c).address] });
    const hash = viem.keccak256(code).slice(2), file = join(DIR, 'code', hash);
    if (!existsSync(file)) { mkdirSync(join(DIR, 'code'), { recursive: true }); writeFileSync(file, code.slice(2)); }
    built.set(k, { abi: a.abi, code, hash, address: viem.getContractAddress({ opcode: 'CREATE2', from: FACTORY, salt: SALT, bytecode: code }) });
  }
  return built.get(k);
}
/// Functions of the throwaway contracts and of any other contract, at the end of one block, in one call.
/// calls: { on: 'Scout' | 'Looker', fn, args } or { to, abi, args }. null for one that failed.
/// from: the address that sends the transaction. Hooks can read it.
export async function at(c, endpoint, block, calls, gas = 500_000_000, from = SENDER) {
  const names = ['Maker', ...new Set(calls.map((x) => x.on).filter(Boolean))];
  const list = [
    ...names.map((n) => ({ target: FACTORY, allowFailure: false, callData: viem.concatHex([SALT, artifact(n, c).code]) })),
    ...calls.map((x) => (x.on ? { target: artifact(x.on, c).address, allowFailure: true, callData: viem.encodeFunctionData({ abi: artifact(x.on, c).abi, functionName: x.fn, args: x.args }) } : { target: x.to, allowFailure: true, callData: viem.encodeFunctionData({ abi: x.abi, args: x.args ?? [] }) })),
  ];
  let call = viem.encodeFunctionData({ abi: mcAbi, args: [list] });
  for (const n of names) { const a = artifact(n, c); call = call.replace(a.code.slice(2), `@${a.hash}@`); } // the meter puts the code in
  const data = await ask('eth_call', [{ from, to: MULTICALL, gas: hex(gas), data: call }, hex(block)], endpoint);
  return viem.decodeFunctionResult({ abi: mcAbi, data }).slice(names.length).map((r, i) => {
    if (!r.success || r.returnData === '0x') return null;
    return viem.decodeFunctionResult(calls[i].on ? { abi: artifact(calls[i].on, c).abi, functionName: calls[i].fn, data: r.returnData } : { abi: calls[i].abi, data: r.returnData });
  });
}

/// The same round trips as in the search, but one by one and with their gas. Each of them undoes itself and tells its answer through an error.
/// tries: { legs, amountIn }. Gives { in_, profit, gas } for each, and { error } for one that failed. gas is 0 for a loss. Nothing
/// limits the gas of a single try here, so a try that runs out of gas needs more than any transaction may use.
export async function attempts(c, endpoint, block, tries, gas = 500_000_000, from = SENDER) {
  const maker = artifact('Maker', c), runner = viem.getContractAddress({ from: maker.address, nonce: 1n });
  if (!built.has('Runner')) built.set('Runner', { abi: JSON.parse(readFileSync(new URL('../../out/NewPools.sol/Runner.json', import.meta.url), 'utf8')).abi });
  const { abi } = built.get('Runner');
  const list = [
    { target: FACTORY, allowFailure: false, callData: viem.concatHex([SALT, maker.code]) },
    { target: maker.address, allowFailure: false, callData: viem.encodeFunctionData({ abi: maker.abi, functionName: 'make', args: [c.manager, c.weth] }) },
    ...tries.map((t) => ({ target: runner, allowFailure: true, callData: viem.encodeFunctionData({ abi, functionName: 'attempt', args: [t.legs, t.amountIn] }) })),
  ];
  const call = viem.encodeFunctionData({ abi: mcAbi, args: [list] }).replace(maker.code.slice(2), `@${maker.hash}@`);
  const data = await ask('eth_call', [{ from, to: MULTICALL, gas: hex(gas), data: call }, hex(block)], endpoint);
  return viem.decodeFunctionResult({ abi: mcAbi, data }).slice(2).map((r) => {
    let e;
    try { e = viem.decodeErrorResult({ abi, data: r.returnData }); } catch { return { error: r.returnData === '0x' ? '0xffffffff' : r.returnData.slice(0, 10) }; }
    return e.errorName === 'Answer' ? { in_: e.args[0], profit: e.args[1], gas: Number(e.args[2]) } : { error: r.returnData.slice(0, 10) };
  });
}

const low = (x) => x.toLowerCase();
/// A swap in a pool { kind, pool, c0, c1, fee, spacing, hooks } that gives tokenIn.
export function leg(p, tokenIn) {
  if (low(tokenIn) !== p.c0 && low(tokenIn) !== p.c1) throw new Error(`${p.pool}: ${tokenIn} is not in this pool`);
  return { kind: p.kind, target: p.kind === 0 ? viem.zeroAddress : p.pool, key: { currency0: p.c0, currency1: p.c1, fee: p.fee ?? 0, tickSpacing: p.spacing ?? 0, hooks: p.hooks ?? viem.zeroAddress }, zeroForOne: low(tokenIn) === p.c0 };
}
export const outOf = (l) => (l.zeroForOne ? l.key.currency1 : l.key.currency0);
