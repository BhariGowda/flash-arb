// The RPC meter of this study: engine/tools/rpc-meter.js with its own counter, its own port and the public endpoints next to the paid ones.
//
//   node engine/newmarkets/meter.js            # in its own shell. Ctrl+C stops it
//
// The free plan answers eth_getLogs for 10 blocks at most, so the long scans go to public nodes. Every request counts against the same limit
// at the price the paid provider has for it, also the ones that cost nothing. So the counter is an upper limit of what was paid.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chains } from '../../scanner/core.js'; // also loads .env, without printing it
import { createMeter, HOST } from '../tools/rpc-meter.js';
import { PUBLIC } from './endpoints.js';

const paid = Object.fromEntries(['ethereum', 'base', 'robinhood'].map((c) => [c, process.env[chains[c].rpcEnv]]).filter(([, u]) => u));
const limit = 500_000;
const server = createMeter({ urls: { ...PUBLIC, ...paid }, limit, dir: process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-newmarkets') });
server.listen(Number(process.env.METER_PORT || 8548), HOST, () => console.log(`rpc-meter listens on ${HOST}:${server.address().port}, limit ${limit} CU, paid endpoints for ${Object.keys(paid).join(', ')}`));
