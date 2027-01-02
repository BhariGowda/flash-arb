// The 20 pools with the most profit at F + L, looked at again at F and at F + 2L from the ordinary sender. Information only.
//
//   node --max-old-space-size=7000 engine/newpools/best20.js robinhood      # then base. Needs the meter. Writes into best20.json
//
// The saved lines of Robinhood Chain at F and F + 2L have the zero address, and on Base only a random part was simulated. Each pool is looked at alone here.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { candidates } from './candidates.js';
import { CHAINS } from './chains.js';
import { classify } from './classify.js';
import { best } from './report.js';
import { saved } from './results.js';
import { ask, hex, spent } from './rpc.js';
import { pointBlock } from './run.js';
import { screen } from './screen.js';
import { SENDER } from './simulate.js';

const OUT = new URL('best20.json', import.meta.url);
async function main(chain) {
  const c = CHAINS[chain], top = best([saved('robinhood'), saved('base')], {}).filter((p) => p.chain === chain), { pools, links } = candidates(chain), P = new Map(pools.map((p) => [p.id, p]));
  const todo = top.flatMap((p) => ['0', '2L'].map((point) => ({ id: p.id, point }))), got = {};
  await Promise.all(Array.from({ length: 5 }, async () => { for (let x = todo.pop(); x; x = todo.pop()) {
    const p = P.get(x.id), block = pointBlock(p, c, x.point), r = await screen(chain, c, chain, p, p.older, links, block), baseFee = chain === 'base' ? BigInt((await ask('eth_getBlockByNumber', [hex(block), false], chain)).baseFeePerGas) : undefined, k = classify(chain, r, { baseFee });
    (got[x.id] ??= {})[x.point] = { block, cls: k.cls, net: k.net, why: k.why };
  } }));
  const all = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { sender: SENDER, chains: {} };
  all.chains[chain] = Object.fromEntries(top.map((p) => [p.id, { 0: got[p.id]['0'], '2L': got[p.id]['2L'] }]));
  writeFileSync(OUT, `${JSON.stringify(all, null, 1)}\n`);
  for (const [id, x] of Object.entries(all.chains[chain])) console.log(id.slice(0, 10), x['0'].cls, x['0'].net.toFixed(2), x['2L'].cls, x['2L'].net.toFixed(2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await spent('3', `the 20 best pools at F and F + 2L on ${CHAINS[process.argv[2]].name}`, () => main(process.argv[2]));
