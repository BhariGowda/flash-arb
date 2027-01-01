// How this study asks a node: through the meter of this study (engine/newpools/meter.js). The meter keeps the pace: up to 5 requests at once to the
// configured nodes, one at a time to the free ones.
// The meter keeps calls at a named block. Logs, receipts and transactions are kept here, next to its counter and outside the repository.
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const viem = createRequire(new URL('../../scanner/package.json', import.meta.url))('viem');
const PORT = Number(process.env.METER_PORT || 8549);
export const DIR = process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-newpools');
mkdirSync(DIR, { recursive: true });
const KEEP = new Set(['eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getLogs']);
export const RATE = /rate limit|too many requests/i;
export const RANGE = /block range exceeds|block range too large|pruned history/i;
const hide = (s) => String(s).replace(/(https?|wss?):\/\/[^ "]+/g, '<rpc>');

export const hex = (n) => `0x${BigInt(n).toString(16)}`;
export class RpcError extends Error { constructor(e) { super(hide(e?.message ?? e)); this.data = e?.data; this.code = e?.code; } }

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
    let j;
    try { j = await (await fetch(`http://127.0.0.2:${PORT}/${endpoint}`, { method: 'POST', body: JSON.stringify({ id: 1, method, params }) })).json(); } catch (e) { j = { error: { message: hide(e.message) } }; }
    if (!j.error) return j.result;
    if (n < 160 && /fetch failed|terminated|socket|JSON input/i.test(j.error.message ?? '')) { await new Promise((r) => setTimeout(r, 1500)); continue; } // the meter is being restarted
    if (n < 2 && /JSON input|HTTP (429|5\d\d)|per second/i.test(j.error.message ?? '')) { await new Promise((r) => setTimeout(r, 2000 * 2 ** n)); continue; }
    if (n < 8 && RATE.test(j.error.message ?? '')) { await new Promise((r) => setTimeout(r, Math.min(60_000, 5000 * 2 ** n))); continue; } // a free node wants a longer pause
    if (n < 6 && RANGE.test(j.error.message ?? '')) continue; // one address with many nodes behind it, and only some of them refuse this range
    throw new RpcError(j.error);
  }
}
/// One question to an endpoint, 'base' and 'robinhood' are the paid ones. Large answers that the caller saves itself are not kept here.
export function ask(method, params, endpoint, { keep = KEEP.has(method) } = {}) {
  const q = JSON.stringify([endpoint, method, params]);
  if (keep && load(method).has(q)) return Promise.resolve(load(method).get(q));
  return send(method, params, endpoint).then((v) => {
    if (keep && v != null) { load(method).set(q, v); appendFileSync(keptFile(method), `${JSON.stringify({ q, v })}\n`); }
    return v;
  });
}
/// The counter of the meter. Waits up to four minutes when the meter is being restarted, because more.sh takes over only after 80 seconds.
export async function cu() {
  for (let n = 0; ; n++) try { return (await (await fetch(`http://127.0.0.2:${PORT}/`)).json()).total; } catch (e) { if (n >= 160) throw new RpcError(e); await new Promise((r) => setTimeout(r, 1500)); }
}

const SPENT = new URL('cu.json', import.meta.url);
/// Runs fn and writes down the counter before and after it. Answers that were kept cost nothing, so a rerun adds no line.
export async function spent(stage, what, fn) {
  const open = lock(what);
  try { return await count(stage, what, fn); } finally { open(); }
}
/// One copy of each program. The file holds the process ID, so what a stopped program left behind is no lock.
export function lock(what, dir = DIR) {
  const file = join(dir, `lock-${what.replace(/[^a-z0-9]+/gi, '-')}`);
  const alive = (pid) => { try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('newpools'); } catch { return false; } };
  for (let n = 0; ; n++) {
    try { writeFileSync(file, String(process.pid), { flag: 'wx' }); break; } catch (e) {
      if (e.code !== 'EEXIST' || n > 3) throw e;
      const pid = Number(readFileSync(file, 'utf8'));
      if (pid !== process.pid && alive(pid)) throw new Error(`"${what}" is already running as process ${pid}`);
      unlinkSync(file);
    }
  }
  return () => unlinkSync(file);
}
async function count(stage, what, fn) {
  const start = await cu();
  try { return await fn(); } finally {
    const end = await cu();
    if (end > start) { const l = existsSync(SPENT) ? JSON.parse(readFileSync(SPENT, 'utf8')) : []; l.push({ stage, what, start, end }); writeFileSync(SPENT, `${JSON.stringify(l, null, 1)}\n`); }
  }
}
