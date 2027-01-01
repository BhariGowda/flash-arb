// A local JSON-RPC proxy for the fork tests. It keeps the RPC URL out of every tool's output, counts Alchemy
// compute units (CU), refuses to go over the limit, and never asks the same pinned question twice.
//
//   node engine/tools/rpc-meter.js            # then, in another shell:
//   BASE_RPC_URL=http://127.0.0.2:8546/base forge test
//
// The address is 127.0.0.2 because Foundry does not save fork state for 127.0.0.1.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { clean, chains } from '../../scanner/core.js'; // also loads .env, without printing it

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Alchemy's price per method. Anything unknown counts as 60, the most expensive method here.
const CU = { eth_chainId: 0, net_version: 0, eth_blockNumber: 10, eth_getBlockByNumber: 20, eth_getBlockByHash: 20, eth_gasPrice: 20, eth_getBalance: 20, eth_getCode: 20, eth_getStorageAt: 20, eth_getTransactionCount: 20, eth_getTransactionByHash: 20, eth_getTransactionReceipt: 20, eth_call: 26, eth_getProof: 21, eth_getLogs: 60, eth_getAccountInfo: 40 };
const cost = (m) => CU[m] ?? 60;

// Where each state read names its block. A node takes a missing one as "latest", so such a request is refused.
const BLOCK_AT = { eth_getBalance: 1, eth_getCode: 1, eth_getTransactionCount: 1, eth_call: 1, eth_getAccount: 1, eth_getAccountInfo: 1, eth_getStorageAt: 2, eth_getProof: 2 };
const isPinned = (b) => (typeof b === 'string' && /^0x[0-9a-f]+$/i.test(b)) || (b !== null && typeof b === 'object' && ('blockNumber' in b || 'blockHash' in b));

/// A reason to refuse the request, or nothing.
export function refuse({ method, params }) {
  const at = BLOCK_AT[method];
  if (at !== undefined && params?.[at] == null) return `rpc-meter: ${method} without a block parameter means "latest". Name the block.`;
}
/// Only answers that can never change are kept: state at a named block, or a block by its number or hash.
export function cacheable({ method, params }) {
  if (method in BLOCK_AT) return isPinned(params?.[BLOCK_AT[method]]);
  return (method === 'eth_getBlockByNumber' || method === 'eth_getBlockByHash') && isPinned(params?.[0]);
}

export function createMeter({ urls, dir, limit = 200_000, pause = 250 }) {
  if (!relative(REPO, resolve(dir)).startsWith('..')) throw new Error('rpc-meter: its files must stay outside the repository, so they can never be committed');
  mkdirSync(dir, { recursive: true });
  const [usedFile, cacheFile] = [join(dir, 'cu.json'), join(dir, 'answers.jsonl')];
  const used = existsSync(usedFile) ? JSON.parse(readFileSync(usedFile, 'utf8')) : { total: 0, calls: 0, byMethod: {} };
  const key = (chain, q) => JSON.stringify([chain, q.method, q.params ?? []]);
  // Each line holds the request itself, so the file can be checked. A line that breaks today's rules is not used.
  const answers = new Map();
  if (existsSync(cacheFile)) for (const line of readFileSync(cacheFile, 'utf8').split('\n')) {
    if (!line) continue;
    const { q, v } = JSON.parse(line);
    const [, method, params] = JSON.parse(q);
    if (v != null && !refuse({ method, params }) && cacheable({ method, params })) answers.set(q, v);
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fail = (message, code = -32000, data) => ({ error: { code, message: clean({ message: String(message) }), ...(/^0x[0-9a-f]*$/i.test(data ?? '') && { data }) } });

  async function ask(chain, q) {
    const no = refuse(q);
    if (no) return fail(no, -32602);
    const k = key(chain, q);
    if (answers.has(k)) return { result: answers.get(k) };
    for (let n = 0; ; n++) {
      if (used.total + cost(q.method) > limit) return fail(`rpc-meter: the limit of ${limit} CU is reached`);
      used.total += cost(q.method); used.calls++; used.byMethod[q.method] = (used.byMethod[q.method] ?? 0) + 1;
      writeFileSync(usedFile, JSON.stringify(used));
      let body, status = 0;
      try {
        const res = await fetch(urls[chain], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: q.method, params: q.params ?? [] }), signal: AbortSignal.timeout(30_000) });
        status = res.status;
        body = await res.json();
      } catch (e) { body = { error: { message: clean(e) } }; if (status === 200) status = 0; } // cut short, so ask again
      const slow = status === 429 || status >= 500 || status === 0 || /rate limit|per second|throughput/i.test(body?.error?.message ?? '');
      if (slow && n < 6) { await wait(pause * 2 ** n); continue; }
      if (body?.error) return fail(body.error.message, body.error.code, body.error.data);
      if (status !== 200 || body?.result === undefined) return fail(`rpc-meter: no answer, HTTP ${status}`);
      if (body.result !== null && cacheable(q)) { answers.set(k, body.result); appendFileSync(cacheFile, `${JSON.stringify({ q: k, v: body.result })}\n`); }
      return { result: body.result };
    }
  }

  return createServer((req, res) => {
    const reply = (x) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(x)); };
    if (req.method === 'GET') return reply({ ...used, limit, cached: answers.size });
    const chain = req.url.slice(1);
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', async () => {
      try {
        if (!urls[chain]) return reply({ jsonrpc: '2.0', id: null, ...fail(`rpc-meter: no RPC URL for "${chain}"`) });
        const q = JSON.parse(Buffer.concat(parts).toString('utf8'));
        const one = async (x) => ({ jsonrpc: '2.0', id: x.id, ...(await ask(chain, x)) });
        reply(Array.isArray(q) ? await Promise.all(q.map(one)) : await one(q));
      } catch (e) { reply({ jsonrpc: '2.0', id: null, ...fail(clean(e)) }); }
    });
  });
}

export const HOST = '127.0.0.2'; // loopback, so nothing outside this computer can use it
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const urls = Object.fromEntries(Object.entries(chains).map(([name, c]) => [name, process.env[c.rpcEnv]]).filter(([, u]) => u));
  const limit = Number(process.env.CU_LIMIT || 200_000);
  const server = createMeter({ urls, limit, dir: process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-meter') });
  server.listen(Number(process.env.METER_PORT || 8546), HOST, () => console.log(`rpc-meter listens on ${HOST}:${server.address().port}, limit ${limit} CU. Stop it with Ctrl+C.`));
}
