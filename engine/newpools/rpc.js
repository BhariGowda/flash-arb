// How this study asks a node: through the meter of this study (engine/newpools/meter.js), one request at a time.
// The meter keeps calls at a named block. Logs, receipts and transactions are kept here, next to its counter and outside the repository.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const viem = createRequire(new URL('../../scanner/package.json', import.meta.url))('viem');
const PORT = Number(process.env.METER_PORT || 8549);
export const DIR = process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-newpools');
mkdirSync(DIR, { recursive: true });
const KEEP = new Set(['eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getLogs']);
const hide = (s) => String(s).replace(/(https?|wss?):\/\/[^ "]+/g, '<rpc>');

export const hex = (n) => `0x${BigInt(n).toString(16)}`;
export class RpcError extends Error { constructor(e) { super(hide(e?.message ?? e)); this.data = e?.data; this.code = e?.code; } }

let line = Promise.resolve(); // one request at a time, also when a caller forgets to wait
let last = 0;
const GAP = Number(process.env.RPC_GAP || 60);
const files = new Map();
const keptFile = (method) => join(DIR, `kept-${method}.jsonl`);
function load(method) {
  if (!files.has(method)) {
    const m = new Map();
    if (existsSync(keptFile(method))) for (const l of readFileSync(keptFile(method), 'utf8').split('\n')) if (l) { const { q, v } = JSON.parse(l); m.set(q, v); }
    files.set(method, m);
  }
  return files.get(method);
}

async function send(method, params, endpoint) {
  for (let n = 0; ; n++) {
    const rest = last + GAP - Date.now();
    if (rest > 0) await new Promise((r) => setTimeout(r, rest));
    last = Date.now();
    let j;
    try { j = await (await fetch(`http://127.0.0.2:${PORT}/${endpoint}`, { method: 'POST', body: JSON.stringify({ id: 1, method, params }) })).json(); } catch (e) { j = { error: { message: hide(e.message) } }; }
    if (!j.error) return j.result;
    if (n < 20 && /fetch failed/i.test(j.error.message ?? '')) { await new Promise((r) => setTimeout(r, 1500)); continue; } // the meter is being restarted
    if (n < 2 && /JSON input|HTTP (429|5\d\d)|per second/i.test(j.error.message ?? '')) { await new Promise((r) => setTimeout(r, 2000 * 2 ** n)); continue; }
    throw new RpcError(j.error);
  }
}
/// One question to an endpoint, 'base' and 'robinhood' are the paid ones. Large answers that the caller saves itself are not kept here.
export function ask(method, params, endpoint, { keep = KEEP.has(method) } = {}) {
  const q = JSON.stringify([endpoint, method, params]);
  if (keep && load(method).has(q)) return Promise.resolve(load(method).get(q));
  const job = line.then(() => send(method, params, endpoint));
  line = job.catch(() => {});
  return job.then((v) => {
    if (keep && v != null) { load(method).set(q, v); appendFileSync(keptFile(method), `${JSON.stringify({ q, v })}\n`); }
    return v;
  });
}
export const cu = async () => (await (await fetch(`http://127.0.0.2:${PORT}/`)).json()).total;

const SPENT = new URL('cu.json', import.meta.url);
/// Runs fn and writes down the counter before and after it. Answers that were kept cost nothing, so a rerun adds no line.
export async function spent(stage, what, fn) {
  const start = await cu();
  try { return await fn(); } finally {
    const end = await cu();
    if (end > start) { const l = existsSync(SPENT) ? JSON.parse(readFileSync(SPENT, 'utf8')) : []; l.push({ stage, what, start, end }); writeFileSync(SPENT, `${JSON.stringify(l, null, 1)}\n`); }
  }
}
