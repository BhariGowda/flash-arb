// Runs test/engine/Benchmark.t.sol on the pinned forks, adds the fees of each block, and writes engine/benchmarks.json.
// The meter must be running (engine/tools/rpc-meter.js).
//
//   BASE_RPC_URL=http://127.0.0.2:8546/base node engine/tools/benchmark.js           # measures and writes the file
//   BASE_RPC_URL=http://127.0.0.2:8546/base node engine/tools/benchmark.js --check   # measures, fails if the file differs
//   node engine/tools/benchmark.js --tables                                          # prints the file as Markdown, no RPC
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { variants } from './variants.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FILE = new URL('../benchmarks.json', import.meta.url);
const GAPS = ['gap-a', 'gap-b', 'gap-c', 'gap-d'];
const LOANS = ['morpho', 'v4'];
const SAFETY = Object.keys(variants).filter((n) => n.startsWith('No'));
const PLAIN = Object.keys(variants).filter((n) => n.startsWith('Plain'));
const TARGETS = { overhead: -50, total: -20, calldata: -65 }; // percent
const round = (x, n) => Number(x.toFixed(n));
const change = (now, was) => round((now / was - 1) * 100, 1);

/// The lines that the test prints: BENCH <route> [loan] <name> <before> <refund> <after> <calldata>
export function parse(lines) {
  const [direct, runs] = [{}, {}];
  for (const line of lines) {
    const p = line.trim().split(' ');
    if (p[0] !== 'BENCH') continue;
    const [before, refund, after] = p.slice(-4, -1).map(Number);
    const data = p.at(-1);
    if (p[2] === 'direct') { direct[p[1]] = { gas: before, refundOfItsTransaction: refund }; continue; }
    if (before - refund !== after) throw new Error(`does not add up: ${p.slice(0, -1).join(' ')}`);
    runs[p.slice(1, -4).join(' ')] = { beforeRefund: before, refund, afterRefund: after, calldataBytes: (data.length - 2) / 2, data };
  }
  return { direct, runs };
}

/// Overhead is (b) minus (a). After refunds both sides are taken after refunds.
export function row(run, direct) {
  const { beforeRefund, refund, afterRefund, calldataBytes } = run;
  return { direct: direct.gas, beforeRefund, refund, afterRefund, overhead: beforeRefund - direct.gas, overheadAfterRefund: afterRefund - (direct.gas - direct.refundOfItsTransaction), calldataBytes };
}

export function targets(engine, other) {
  const t = (now, was, target) => ({ change: change(now, was), target, met: now * 100 <= was * (100 + target) });
  return {
    overhead: t(engine.overhead, other.overhead, TARGETS.overhead),
    overheadAfterRefund: t(engine.overheadAfterRefund, other.overheadAfterRefund, TARGETS.overhead),
    total: t(engine.beforeRefund, other.beforeRefund, TARGETS.total),
    totalAfterRefund: t(engine.afterRefund, other.afterRefund, TARGETS.total),
    calldata: t(engine.calldataBytes, other.calldataBytes, TARGETS.calldata),
  };
}

function measure() {
  const out = execFileSync('forge', ['test', '--json', '-vv', '--match-path', 'test/engine/Benchmark.t.sol'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const results = Object.values(Object.values(JSON.parse(out.split('\n').find((l) => l.startsWith('{"')))).reduce((a, s) => ({ ...a, ...s.test_results }), {}));
  if (results.some((r) => r.status !== 'Success')) throw new Error('a benchmark test failed or was skipped, run it with forge test to see why');
  return parse(results.flatMap((r) => r.decoded_logs));
}

async function fees(name, runs) {
  const { encodeFunctionData, decodeFunctionResult, parseAbi, serializeTransaction } = createRequire(new URL('../../scanner/package.json', import.meta.url))('viem');
  const rec = JSON.parse(readFileSync(new URL(`../fork-records/${name}.json`, import.meta.url), 'utf8'));
  const tag = `0x${rec.block.number.toString(16)}`;
  const rpc = async (method, params) => {
    const body = await (await fetch(process.env.BASE_RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
    if (body.error || body.result == null) throw new Error(`${method}: ${body.error?.message ?? 'no result'}`);
    return body.result;
  };
  const read = async (to, sig, args = []) => {
    const abi = parseAbi([`function ${sig}`]);
    return decodeFunctionResult({ abi, data: await rpc('eth_call', [{ to, data: encodeFunctionData({ abi, args }) }, tag]) });
  };
  const ORACLE = '0x420000000000000000000000000000000000000F'; // GasPriceOracle, a predeploy of every OP Stack chain
  const block = await rpc('eth_getBlockByNumber', [tag, false]);
  const baseFee = BigInt(block.baseFeePerGas);
  const tip = BigInt((await rpc('eth_feeHistory', ['0x1', tag, [50]])).reward[0][0]); // half of the gas of that block paid less
  const [price] = await read('0xb4CB800910B228ED3d0834cF79D697127BBB00e5', 'slot0() view returns (uint160, int24)'); // WETH and USDC, Uniswap V3
  const ethUsd = (Number(price) / 2 ** 96) ** 2 * 1e12;
  const usd = (wei) => round(Number(wei) / 1e18 * ethUsd, 6);
  const cost = async (run) => {
    const tx = serializeTransaction({ type: 'eip1559', chainId: 8453, nonce: 1, to: '0x1234567890123456789012345678901234567890', gas: BigInt(run.beforeRefund), maxFeePerGas: 2n * baseFee + tip, maxPriorityFeePerGas: tip, data: run.data });
    const l1 = await read(ORACLE, 'getL1Fee(bytes) view returns (uint256)', [tx]);
    const operator = await read(ORACLE, 'getOperatorFee(uint256) view returns (uint256)', [BigInt(run.beforeRefund)]);
    const gas = BigInt(run.afterRefund);
    return { l2Usd: usd(gas * baseFee), l1Usd: usd(l1), operatorUsd: usd(operator), totalUsd: usd(gas * baseFee + l1 + operator), withMedianTipUsd: usd(gas * (baseFee + tip) + l1 + operator) };
  };
  const next = JSON.parse(readFileSync(new URL(`../fork-records/${name}-next.json`, import.meta.url), 'utf8'));
  const engines = {};
  for (const loan of LOANS) engines[loan] = await cost(runs[`${name} ${loan} FlashEngine`]);
  return { block: rec.block.number, baseFeeWei: String(baseFee), medianTipWei: String(tip), ethUsd: round(ethUsd, 2), grossUsd: Number(rec.expected.gross) / 1e6, grossNextBlockUsd: Number(next.expected.gross) / 1e6, engine: engines, ...(name === 'gap-c' && { FlashArb: await cost(runs['one FlashArb']), AbiExecutor: await cost(runs['one AbiExecutor']) }) };
}

export function build({ direct, runs }, costs) {
  const one = Object.fromEntries(['FlashArb', 'AbiExecutor', 'FlashEngine'].map((n) => [n, row(runs[`one ${n}`], direct.one)]));
  const per = (names) => Object.fromEntries(names.map((n) => [n, { what: variants[n].what, gas: Object.fromEntries(GAPS.flatMap((g) => LOANS.map((l) => [`${g} ${l}`, { beforeRefund: runs[`${g} ${l} FlashEngine`].beforeRefund - runs[`${g} ${l} ${n}`].beforeRefund, afterRefund: runs[`${g} ${l} FlashEngine`].afterRefund - runs[`${g} ${l} ${n}`].afterRefund }]))) }]));
  const yul = per(PLAIN);
  for (const v of Object.values(yul)) for (const g of Object.values(v.gas)) for (const k of Object.keys(g)) g[k] = -g[k]; // what the Yul saves
  return {
    rerun: 'node engine/tools/benchmark.js, with the meter running and BASE_RPC_URL set to it',
    rules: 'forge 1.7.1, solc 0.8.28, evm_version cancun, state at the end of the block, every call a transaction of its own',
    direct,
    threeExecutors: { gap: 'gap-c', block: 77715380, loan: 'morpho', rows: one, againstFlashArb: targets(one.FlashEngine, one.FlashArb), againstAbiExecutor: targets(one.FlashEngine, one.AbiExecutor) },
    loanSources: Object.fromEntries(GAPS.map((g) => [g, Object.fromEntries(LOANS.map((l) => [l, row(runs[`${g} ${l} FlashEngine`], direct[g])]))])),
    safetyCost: per(SAFETY),
    yulSaves: yul,
    dollars: costs,
  };
}

const n = (x) => x.toLocaleString('en-US');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map((_, i) => (i ? '---:' : '---')).join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
export function tables(b) {
  const gas = (r) => [n(r.direct), n(r.beforeRefund), n(r.afterRefund), n(r.overhead), n(r.overheadAfterRefund), n(r.calldataBytes)];
  const cols = ['(a) swaps', '(b) total', '(b) after refund', '(c) overhead', '(c) after refund', 'calldata bytes'];
  const t = b.threeExecutors;
  const NAMES = { overhead: 'overhead, before refunds', overheadAfterRefund: 'overhead, after refunds', total: 'total, before refunds', totalAfterRefund: 'total, after refunds', calldata: 'calldata' };
  const loan = { morpho: 'Morpho', v4: 'V4' };
  const gap = (g) => `gap ${g.at(-1).toUpperCase()}`;
  const mark = (x) => `${x.change}% (${x.met ? 'met' : 'MISSED'})`;
  const range = (v) => { const [lo, hi] = [Math.min, Math.max].map((f) => f(...Object.values(v.gas).map((x) => x.beforeRefund))); return lo === hi ? n(lo) : `${n(lo)} to ${n(hi)}`; };
  const per = (o) => Object.values(o).map((v) => [v.what, n(v.gas['gap-c morpho'].beforeRefund), n(v.gas['gap-b v4'].beforeRefund), range(v)]);
  const d = (x, k = 4) => `${x < 0 ? '-' : ''}$${Math.abs(x).toFixed(k)}`;
  return [
    table(['Executor', ...cols], Object.entries(t.rows).map(([k, r]) => [k, ...gas(r)])),
    table(['Target', 'Wanted', 'against FlashArb', 'against the ABI executor'], Object.entries(t.againstFlashArb).map(([k, x]) => [NAMES[k], `${x.target}%`, mark(x), mark(t.againstAbiExecutor[k])])),
    table(['Gap, loan', ...cols], Object.entries(b.loanSources).flatMap(([g, x]) => Object.entries(x).map(([l, r]) => [`${gap(g)}, ${loan[l]}`, ...gas(r)]))),
    table(['Group of checks', 'gap C, Morpho', 'gap B, V4', 'all eight'], per(b.safetyCost)),
    table(['Yul instead of Solidity', 'gap C, Morpho', 'gap B, V4', 'all eight'], per(b.yulSaves)),
    table(['Gap', 'gross', 'L2 gas', 'L1 data', 'cost', 'cost with a median tip', 'gross minus that', 'gross one block later'], Object.entries(b.dollars).flatMap(([g, x]) => Object.entries(x.engine).map(([l, c]) => [`${gap(g)}, ${loan[l]}`, d(x.grossUsd), d(c.l2Usd), d(c.l1Usd, 6), d(c.totalUsd), d(c.withMedianTipUsd), d(x.grossUsd - c.withMedianTipUsd), d(x.grossNextBlockUsd)]))),
  ].join('\n\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const old = process.argv.includes('--check') || process.argv.includes('--tables') ? JSON.parse(readFileSync(FILE, 'utf8')) : null;
  if (process.argv.includes('--tables')) console.log(tables(old));
  else {
    if (!/^http:\/\/127\.0\.0\.2:/.test(process.env.BASE_RPC_URL ?? '')) throw new Error('start the meter and set BASE_RPC_URL to it');
    const m = measure();
    const costs = {};
    for (const g of GAPS) costs[g] = await fees(g, m.runs);
    const text = `${JSON.stringify(build(m, costs), null, 2)}\n`;
    if (!old) { writeFileSync(FILE, text); console.log(tables(JSON.parse(text))); }
    else if (text === readFileSync(FILE, 'utf8')) console.log('engine/benchmarks.json is the same, number for number');
    else { console.error('engine/benchmarks.json differs from what was measured now'); process.exitCode = 1; }
  }
}
