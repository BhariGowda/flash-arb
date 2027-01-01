// The RPC meter of this study: engine/tools/rpc-meter.js with its own counter, its own port and the public endpoints next to the paid ones.
//
//   node engine/newpools/meter.js            # in its own shell. Ctrl+C stops it
//
// Every request counts against the same limit at the price the paid provider has for it, also the ones that cost nothing.
// So the counter is an upper limit of what was paid.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chains } from '../../scanner/core.js'; // also loads .env, without printing it
import { createMeter, HOST } from '../tools/rpc-meter.js';
import { PUBLIC } from './endpoints.js';

export const LIMIT = 500_000;
const paid = Object.fromEntries(['base', 'robinhood'].map((c) => [c, process.env[chains[c].rpcEnv]]).filter(([, u]) => u));
const server = createMeter({ urls: { ...PUBLIC, ...paid }, limit: LIMIT, dir: process.env.METER_DIR || join(homedir(), '.cache', 'flash-lab-newpools') });

// One request at a time for the whole study, also when two of its programs run next to each other: the next one is handed over when the last is answered.
const [answer] = server.listeners('request');
server.removeAllListeners('request');
let line = Promise.resolve();
server.on('request', (req, res) => {
  if (req.method === 'GET') return answer(req, res); // only reads the counter
  line = line.then(() => new Promise((done) => {
    if (res.closed || res.destroyed) return done(); // who asked is gone, so nothing is asked
    res.on('close', done);
    answer(req, res);
  }));
});
server.listen(Number(process.env.METER_PORT || 8549), HOST, () => console.log(`rpc-meter listens on ${HOST}:${server.address().port}, limit ${LIMIT} CU, paid endpoints for ${Object.keys(paid).join(', ')}`));
