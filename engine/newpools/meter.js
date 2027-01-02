// The RPC meter of this study: engine/tools/rpc-meter.js with its own counter, its own port and the public endpoints next to the paid ones.
//
//   node engine/newpools/meter.js            # in its own shell. Ctrl+C stops it
//   FINAL=1 node engine/newpools/meter.js    # only for the last checks: also opens the part that is kept for them
//
// Every request counts against the same limit at the price the paid provider has for it, also the ones that cost nothing.
// So the counter is an upper limit of what was paid.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chains } from '../../scanner/core.js'; // also loads .env, without printing it
import { createMeter, HOST } from '../tools/rpc-meter.js';
import { PUBLIC } from './endpoints.js';
import { Pace, REFUSED } from './pace.js';

export const LIMIT = 8_000_000; // the whole study
export const FOR_THE_END = 200_000; // kept for the final checks
const limit = process.env.FINAL ? LIMIT : LIMIT - FOR_THE_END;
const dir = process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-newpools');
const paid = Object.fromEntries(['base', 'robinhood'].map((c) => [c, process.env[chains[c].rpcEnv]]).filter(([, u]) => u));
const isPaid = new Set(Object.values(paid));
const PRICE = { eth_call: 26, eth_getLogs: 60, eth_blockNumber: 10, eth_chainId: 0 };

// The pace is kept where a request really leaves, so the repeats of the meter count too. The configured nodes: up to 5 at once and never over 300 CU in
// any second. The free endpoints: one at a time for each node. What goes to them also counts against the 300 of the configured nodes.
const fast = new Pace({ width: 5, perSecond: 300 }), slow = new Map();
const lane = (url) => { if (!slow.has(url)) slow.set(url, new Pace({ width: 1, perSecond: 60 })); return slow.get(url); };
const codes = new Map();
/// The code of the throwaway contracts is the same in every call. A request names it by its hash, and it is put in here, so that the kept answers stay small.
const withCode = (body) => body.replace(/@([0-9a-f]{64})@/g, (_, h) => { if (!codes.has(h)) codes.set(h, readFileSync(join(dir, 'code', h), 'utf8')); return codes.get(h); });
const leave = globalThis.fetch;
globalThis.fetch = (url, o) => {
  const { method } = JSON.parse(o.body), pace = isPaid.has(url) ? fast : lane(url), cost = PRICE[method] ?? (isPaid.has(url) ? 60 : 20);
  return pace.run(cost, async () => {
    if (pace !== fast) fast.sent.push({ t: Date.now(), cost });
    const res = await leave(url, { ...o, body: withCode(o.body), signal: AbortSignal.timeout(60_000) }); // the time starts when the request leaves, not when it waits
    const text = await res.text();
    return { refused: res.status === 429 || REFUSED.test(text.slice(0, 500)), value: new Response(text, { status: res.status === 204 ? 200 : res.status }) };
  });
};
const server = createMeter({ urls: { ...PUBLIC, ...paid }, limit, dir });
server.listen(Number(process.env.METER_PORT || 8549), HOST, () => console.log(`rpc-meter listens on ${HOST}:${server.address().port}, limit ${limit} CU, paid endpoints for ${Object.keys(paid).join(', ')}`));
