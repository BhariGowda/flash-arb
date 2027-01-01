// The only way this study talks to a node: through engine/tools/rpc-meter.js, which runs as its own process with its own counter.
//
//   METER_DIR=~/.cache/flash-lab-unwind CU_LIMIT=500000 METER_PORT=8547 node engine/tools/rpc-meter.js
//
// The meter does not keep receipts, logs and transactions, so they are kept here, next to its counter and outside the repository.
// Methods whose price the meter does not know are refused, because it would count them too low.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const viem = createRequire(new URL('../../scanner/package.json', import.meta.url))('viem');
const PORT = Number(process.env.METER_PORT || 8547);
const DIR = process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-unwind');
const FILE = join(DIR, 'kept.jsonl');
const PRICED = new Set(['eth_chainId', 'eth_blockNumber', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getBalance', 'eth_getCode', 'eth_getStorageAt', 'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_call', 'eth_getLogs']);
const KEEP = new Set(['eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getLogs']);
const hide = (s) => String(s).replace(/(https?|wss?):\/\/[^ "]+/g, '<rpc>');

export const hex = (n) => `0x${BigInt(n).toString(16)}`;
export class RpcError extends Error { constructor(e) { super(hide(e?.message ?? e)); this.data = e?.data; this.code = e?.code; } }

// The plan allows 500 CU a second. Asking faster only makes the meter ask again, and it counts every try. So calls start GAP ms apart.
const GAP = Number(process.env.RPC_GAP || 62);
let next = 0;
const turn = async () => { const at = Math.max(Date.now(), next); next = at + GAP; if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now())); };

let kept;
const load = () => { if (kept) return kept; kept = new Map(); mkdirSync(DIR, { recursive: true }); if (existsSync(FILE)) for (const l of readFileSync(FILE, 'utf8').split('\n')) if (l) { const { q, v } = JSON.parse(l); kept.set(q, v); } return kept; };

/// One question. The chain is Ethereum unless another one is named.
export async function ask(method, params = [], chain = 'ethereum') {
  if (!PRICED.has(method)) throw new Error(`${method} has no known price here`);
  const q = JSON.stringify([chain, method, params]);
  if (KEEP.has(method) && load().has(q)) return kept.get(q);
  for (let n = 0; ; n++) {
    let j;
    await turn();
    try { j = await (await fetch(`http://127.0.0.2:${PORT}/${chain}`, { method: 'POST', body: JSON.stringify({ id: 1, method, params }) })).json(); } catch (e) { if (n < 3) { await new Promise((r) => setTimeout(r, 500 * 2 ** n)); continue; } throw new RpcError(e); }
    if (j.error && n < 3 && /JSON input|HTTP (429|5\d\d)|per second|timeout/i.test(j.error.message ?? '')) { await new Promise((r) => setTimeout(r, 1000 * 2 ** n)); continue; }
    if (j.error) throw new RpcError(j.error);
    if (KEEP.has(method) && j.result !== null) { kept.set(q, j.result); appendFileSync(FILE, `${JSON.stringify({ q, v: j.result })}\n`); }
    return j.result;
  }
}
export const cu = async () => (await (await fetch(`http://127.0.0.2:${PORT}/`)).json()).total;

/// Runs fn over list, a few at a time, and keeps the order.
export async function each(list, fn, width = 6) {
  const out = Array(list.length);
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => { while (at < list.length) { const i = at++; out[i] = await fn(list[i], i); } }));
  return out;
}

const abiOf = (sig) => viem.parseAbi([sig.startsWith('function') ? sig : `function ${sig}`]);
/// Calls a view function at the end of a block. null when it reverts.
export async function view(to, sig, args = [], block, from) {
  const abi = abiOf(sig);
  try {
    const data = await ask('eth_call', [{ to, data: viem.encodeFunctionData({ abi, args }), ...(from && { from }) }, hex(block)]);
    return data === '0x' ? null : viem.decodeFunctionResult({ abi, data });
  } catch (e) { if (e instanceof RpcError && (e.code === 3 || /revert/i.test(e.message))) return null; throw e; }
}
export const IMPLEMENTATION = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
export const implementation = async (a, block) => `0x${(await ask('eth_getStorageAt', [a, IMPLEMENTATION, hex(block)])).slice(26)}`;

const SPENT = new URL('cu.json', import.meta.url);
/// Runs fn and writes down the counter before and after it. Answers the meter already had cost nothing, so a rerun adds no line.
export async function spent(stage, what, fn) {
  const start = await cu();
  const out = await fn();
  const end = await cu();
  if (end > start) { const l = existsSync(SPENT) ? JSON.parse(readFileSync(SPENT, 'utf8')) : []; l.push({ stage, what, start, end }); writeFileSync(SPENT, `${JSON.stringify(l, null, 1)}\n`); }
  return out;
}
