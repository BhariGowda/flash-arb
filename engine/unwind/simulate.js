// Runs test/unwind/Unwind.sol on the real state at the end of a block, in one eth_call.
// The call goes to Multicall3, which first lets the public CREATE2 factory deploy the throwaway Driver and then calls it. So nothing has to be
// replaced in the state: no code, no balance, no storage, no time. The block number and time are those of the replayed block.
import { readFileSync } from 'node:fs';
import { ask, hex, viem } from './rpc.js';

export const MORPHO = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const FACTORY = '0x4e59b44847b379578588920cA78FbF26c0B4956C'; // the deterministic deployment proxy
const SALT = `0x${'00'.repeat(32)}`;
const mcAbi = viem.parseAbi(['function aggregate3((address target,bool allowFailure,bytes callData)[]) payable returns ((bool success,bytes returnData)[])']);

let built;
const artifact = () => (built ??= (() => { const a = JSON.parse(readFileSync(new URL('../../out/Unwind.sol/Driver.json', import.meta.url), 'utf8')); const code = a.bytecode.object; return { abi: a.abi, code, address: viem.getContractAddress({ opcode: 'CREATE2', from: FACTORY, salt: SALT, bytecode: code }) }; })());

/// Many view calls at the end of one block for the price of one. calls: [address, abi, args]. null for one that failed.
export async function multi(calls, block) {
  const data = await ask('eth_call', [{ to: MULTICALL, data: viem.encodeFunctionData({ abi: mcAbi, args: [calls.map(([target, abi, args = []]) => ({ target, allowFailure: true, callData: viem.encodeFunctionData({ abi, args }) }))] }) }, hex(block)]);
  return viem.decodeFunctionResult({ abi: mcAbi, data }).map((r, i) => { if (!r.success || r.returnData === '0x') return null; try { return viem.decodeFunctionResult({ abi: calls[i][1], data: r.returnData }); } catch { return null; } });
}

const errors = viem.parseAbi(['error Short(uint256 got, uint256 need)', 'error NotEmpty()', 'error Error(string)', 'error Panic(uint256)']);
/// Why a job failed, in words, and what the sale brought when it was only too little.
export function explain(error) {
  if (!error || error === '0x') return { why: 'reverted without a reason' };
  try {
    const { errorName, args } = viem.decodeErrorResult({ abi: errors, data: error });
    if (errorName === 'Short') return { why: 'the sale brought less than the repayment', got: args[0], need: args[1] };
    if (errorName === 'Error') return { why: args[0] };
    return { why: `${errorName}${args ? ` ${args}` : ''}` };
  } catch { return { why: `unknown error ${error.slice(0, 10)}` }; }
}

/// One function of the Driver at the end of a block, and view calls of other contracts next to it: [answer, [their answers]].
async function drive(functionName, args, block, more = []) {
  const a = artifact();
  const calls = [{ target: FACTORY, allowFailure: false, callData: viem.concatHex([SALT, a.code]) }, { target: a.address, allowFailure: false, callData: viem.encodeFunctionData({ abi: a.abi, functionName, args }) }, ...more.map(([target, abi, args_]) => ({ target, allowFailure: true, callData: viem.encodeFunctionData({ abi, args: args_ }) }))];
  const data = await ask('eth_call', [{ to: MULTICALL, gas: hex(500_000_000), data: viem.encodeFunctionData({ abi: mcAbi, args: [calls] }) }, hex(block)]);
  const [, r, ...rest] = viem.decodeFunctionResult({ abi: mcAbi, data });
  return [viem.decodeFunctionResult({ abi: a.abi, functionName, data: r.returnData }), rest.map((x, i) => (x.success && x.returnData !== '0x' ? viem.decodeFunctionResult({ abi: more[i][1], data: x.returnData }) : null))];
}
/// What V4 pools pay for each size. keys: [currency0, currency1, fee, tickSpacing, hooks]. out[pool][size] is [taken, paid out].
export const quotes = (manager, keys, tokenIn, limits, sizes, block, more) => drive('quotes', [manager, keys.map(([currency0, currency1, fee, tickSpacing, hooks]) => ({ currency0, currency1, fee, tickSpacing, hooks })), tokenIn, limits, sizes], block, more);

/// Runs the jobs one after another at the end of a block. See Job and Result in the contract.
export async function run(jobs, block) {
  const a = artifact();
  const [results] = await drive('run', [jobs], block);
  return results.map((x, i) => ({ ...x, ...(x.ok ? {} : explain(x.error)), callGas: intrinsic(jobs[i], a.abi) }));
}

/// What a transaction costs before the first opcode: 21,000 and its data. Our data is the job itself.
function intrinsic(job, abi) {
  const d = viem.encodeFunctionData({ abi, functionName: 'once', args: [job] }).slice(2);
  let zero = 0;
  for (let i = 0; i < d.length; i += 2) if (d[i] === '0' && d[i + 1] === '0') zero++;
  return 21_000 + 4 * zero + 16 * (d.length / 2 - zero);
}

export const curve = (target, tokenIn, tokenOut, i, j, amount = 0n) => ({ kind: 0, target, tokenIn, tokenOut, amount, data: viem.encodeAbiParameters(viem.parseAbiParameters('int128,int128'), [BigInt(i), BigInt(j)]) });
export const curveShares = (...a) => ({ ...curve(...a), kind: 6 });
/// Older Curve pools number their coins with uint256.
export const curveOld = (...a) => ({ ...curve(...a), kind: 7 });
export const wrap = (weth) => ({ kind: 8, target: weth, tokenIn: viem.zeroAddress, tokenOut: weth, amount: 0n, data: '0x' });
export const v4 = (manager, key, tokenIn, tokenOut, limit, amount = 0n) => ({ kind: 1, target: manager, tokenIn, tokenOut, amount, data: viem.encodeAbiParameters(viem.parseAbiParameters('(address,address,uint24,int24,address),uint160'), [key, limit]) });
export const v3 = (target, tokenIn, tokenOut, amount = 0n) => ({ kind: 2, target, tokenIn, tokenOut, amount, data: '0x' });
export const psmBuy = (target, tokenIn, tokenOut) => ({ kind: 3, target, tokenIn, tokenOut, amount: 0n, data: '0x' });
export const psmSell = (target, tokenIn, tokenOut) => ({ kind: 4, target, tokenIn, tokenOut, amount: 0n, data: '0x' });
export const redeem = (target, tokenIn, tokenOut) => ({ kind: 5, target, tokenIn, tokenOut, amount: 0n, data: '0x' });
/// Not a sale. Path B reads the size of its flash loan from it.
export const flashSize = (amount) => ({ kind: 255, target: viem.zeroAddress, tokenIn: viem.zeroAddress, tokenOut: viem.zeroAddress, amount: 0n, data: viem.encodeAbiParameters(viem.parseAbiParameters('uint256'), [amount]) });
