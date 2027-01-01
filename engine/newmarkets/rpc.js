// How this study asks a node: with the client of the unwind study, through the meter of this study (engine/newmarkets/meter.js).
// The answers that the meter does not keep are kept next to its counter, outside the repository.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

process.env.METER_PORT ||= '8548';
process.env.METER_DIR ||= join(homedir(), '.cache', 'flash-lab-newmarkets');
export const { ask, cu, each, hex, RpcError, viem } = await import('../unwind/rpc.js');
export const DIR = process.env.METER_DIR;

const SPENT = new URL('cu.json', import.meta.url);
/// Runs fn and writes down the counter before and after it. Answers that were kept cost nothing, so a rerun adds no line.
export async function spent(stage, what, fn) {
  const start = await cu();
  try { return await fn(); } finally {
    const end = await cu();
    if (end > start) { const l = existsSync(SPENT) ? JSON.parse(readFileSync(SPENT, 'utf8')) : []; l.push({ stage, what, start, end }); writeFileSync(SPENT, `${JSON.stringify(l, null, 1)}\n`); }
  }
}

const LISTS = join(DIR, 'access-lists.jsonl');
let lists;
/// Every contract a call touches at a block. The meter counts this method at 60 CU, more than the provider takes, so it is never counted too low.
export async function accessList(chain, call, block) {
  lists ??= new Map(existsSync(LISTS) ? readFileSync(LISTS, 'utf8').split('\n').filter(Boolean).map((l) => { const { q, v } = JSON.parse(l); return [q, v]; }) : []);
  const q = JSON.stringify([chain, call, hex(block)]);
  if (!lists.has(q)) {
    const j = await (await fetch(`http://127.0.0.2:${process.env.METER_PORT}/${chain}`, { method: 'POST', body: JSON.stringify({ id: 1, method: 'eth_createAccessList', params: [call, hex(block)] }) })).json();
    if (!j.result?.accessList) throw new RpcError(j.error ?? 'no access list');
    lists.set(q, j.result.accessList.map((x) => x.address.toLowerCase()));
    appendFileSync(LISTS, `${JSON.stringify({ q, v: lists.get(q) })}\n`);
  }
  return lists.get(q);
}
