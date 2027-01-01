// A local JSON-RPC proxy for the fork tests. It keeps the RPC URL out of every tool's output, counts Alchemy
// compute units (CU), refuses to go over the limit, and never asks the same pinned question twice.
//
//   node engine/tools/rpc-meter.js            # then, in another shell:
//   BASE_RPC_URL=http://127.0.0.2:8546/base forge test
//
// The address is 127.0.0.2 because Foundry does not save fork state for 127.0.0.1.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { clean, chains } from '../../scanner/core.js'; // also loads .env, without printing it

const DIR = process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-meter');
const LIMIT = Number(process.env.CU_LIMIT || 200_000);
mkdirSync(DIR, { recursive: true });
const usedFile = join(DIR, 'cu.json');
const cacheFile = join(DIR, 'answers.jsonl');

// Alchemy's published price per method. Unknown methods count as 40, which is more than any method used here but eth_getLogs.
const CU = { eth_chainId: 0, net_version: 0, eth_blockNumber: 10, eth_getBlockByNumber: 20, eth_getBlockByHash: 20, eth_gasPrice: 20, eth_getBalance: 20, eth_getCode: 20, eth_getStorageAt: 20, eth_getTransactionCount: 20, eth_getTransactionByHash: 20, eth_getTransactionReceipt: 20, eth_call: 26, eth_getProof: 21, eth_getLogs: 60, eth_getAccount: 20, eth_getAccountInfo: 40 };
const cost = (m) => CU[m] ?? 40;

const used = existsSync(usedFile) ? JSON.parse(readFileSync(usedFile, 'utf8')) : { total: 0, calls: 0, byMethod: {} };
const answers = new Map();
if (existsSync(cacheFile)) for (const l of readFileSync(cacheFile, 'utf8').split('\n')) if (l) { const { k, v } = JSON.parse(l); answers.set(k, v); }

const key = (chain, { method, params }) => createHash('sha256').update(JSON.stringify([chain, method, params ?? []])).digest('hex').slice(0, 32);
// Only answers that name a fixed block, or a hash, may be kept.
const fixed = ({ method, params }) => {
  const text = JSON.stringify(params ?? []);
  if (/"(latest|pending|safe|finalized)"/.test(text)) return false;
  return ['eth_getBalance', 'eth_getCode', 'eth_getStorageAt', 'eth_getTransactionCount', 'eth_call', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getLogs', 'eth_chainId'].includes(method);
};
const save = () => writeFileSync(usedFile, JSON.stringify(used));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(chain, url, q) {
  const k = key(chain, q);
  if (fixed(q) && answers.has(k)) return { result: answers.get(k) };
  for (let n = 0; ; n++) {
    if (used.total + cost(q.method) > LIMIT) return { error: { code: -32000, message: `rpc-meter: the limit of ${LIMIT} CU is reached` } };
    used.total += cost(q.method); used.calls++; used.byMethod[q.method] = (used.byMethod[q.method] ?? 0) + 1;
    let body, status = 0;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: q.method, params: q.params ?? [] }), signal: AbortSignal.timeout(30_000) });
      status = res.status;
      body = await res.json();
    } catch (e) { body = { error: { code: -32000, message: clean(e) } }; }
    const slow = status === 429 || status >= 500 || status === 0 || /rate limit|per second|throughput/i.test(body?.error?.message ?? '');
    if (slow && n < 6) { await wait(250 * 2 ** n); continue; }
    save();
    if (body?.error) return { error: { code: body.error.code ?? -32000, message: clean({ message: String(body.error.message) }), data: body.error.data } };
    if (fixed(q) && body?.result != null) { answers.set(k, body.result); appendFileSync(cacheFile, `${JSON.stringify({ k, v: body.result })}\n`); }
    return { result: body?.result ?? null };
  }
}

createServer((req, res) => {
  const reply = (x) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(x)); };
  if (req.method === 'GET') return reply({ ...used, limit: LIMIT });
  const chain = req.url.slice(1);
  const url = process.env[chains[chain]?.rpcEnv];
  const parts = [];
  req.on('data', (c) => parts.push(c));
  req.on('end', async () => {
    try {
      if (!url) return reply({ jsonrpc: '2.0', id: null, error: { code: -32000, message: `rpc-meter: no RPC URL for "${chain}"` } });
      const q = JSON.parse(Buffer.concat(parts).toString('utf8'));
      const one = async (x) => ({ jsonrpc: '2.0', id: x.id, ...(await ask(chain, url, x)) });
      reply(Array.isArray(q) ? await Promise.all(q.map(one)) : await one(q));
    } catch (e) { reply({ jsonrpc: '2.0', id: null, error: { code: -32000, message: clean(e) } }); }
  });
}).listen(Number(process.env.METER_PORT || 8546), '127.0.0.2', () => console.log(`rpc-meter listening, ${used.total} of ${LIMIT} CU used`));
