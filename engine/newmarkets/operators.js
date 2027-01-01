// Who stands behind a liquidator address: the grouping of the published studies, group() in scanner/liq/newcomers.js, run again on its saved answers.
// A sender joins two liquidators only when it called both itself. Nothing here asks a node: an answer that was not saved stops the run.
//
//   node --max-old-space-size=8000 engine/newmarkets/operators.js      # writes engine/newmarkets/operators.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SAVED = { ethereum: ['liq-eth', 'results-ethereum.json', 186], base: ['liq', 'results-base.json', 396], robinhood: ['liq', 'results-robinhood.json', 41] };
const DATA = new URL('../../scanner/data/', import.meta.url);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chain = process.argv[2];
  const out = new URL('operators.json', import.meta.url);
  if (!chain) {
    // One process per chain, because the modules of the study read their folder once.
    const { execFile } = await import('node:child_process');
    const parts = await Promise.all(Object.keys(SAVED).map((c) => new Promise((done, fail) => execFile(process.execPath, ['--max-old-space-size=8000', fileURLToPath(import.meta.url), c], { maxBuffer: 1 << 28 }, (e, text, err) => (e ? fail(new Error(err.slice(0, 500))) : done(JSON.parse(text)))))));
    writeFileSync(out, `${JSON.stringify(Object.fromEntries(parts.map((p) => [p.chain, p])))}\n`);
    for (const p of parts) console.log(`${p.chain}: ${p.addresses} addresses, ${p.groups.length} operators, the published study has ${p.published}`);
  } else {
    const [dir, file, published] = SAVED[chain];
    process.env.LIQ_READONLY = '1';
    process.env.LIQ_DIR = fileURLToPath(new URL(dir, DATA));
    const { Rpc } = await import('../../scanner/liq/rpc.js');
    const { addTo, group } = await import('../../scanner/liq/newcomers.js');
    const rpc = new Rpc(chain);
    rpc.ask = async (method, params) => { throw new Error(`not saved: ${method} ${JSON.stringify(params).slice(0, 200)}`); };
    const res = await addTo(rpc, JSON.parse(readFileSync(new URL(`${dir}/${file}`, DATA), 'utf8')));
    const { groups, links, services } = await group(rpc, res, res.lastBlock);
    // Transactions sent by somebody else than the liquidator itself: a relay, a bundler or a shared executor.
    console.log(JSON.stringify({ chain, published, addresses: groups.flat().length, links, services, groups: groups.map((g) => g.sort()).sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1)) }));
  }
}
