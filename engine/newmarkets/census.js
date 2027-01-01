// Stage 0. Every CreateMarket event of Morpho Blue on three chains, and with the same requests the vaults and liquidations of Euler V2.
//
//   node engine/newmarkets/census.js ethereum|base|robinhood [number of one scan]      # needs the meter. Logs are kept in its folder
//
// Prints what was read. markets.js and euler.js read the same logs again from the folder of the meter.
import { pathToFileURL } from 'node:url';
import { CHAINS, plan } from './chains.js';
import { ask, hex, spent, viem } from './rpc.js';
import { scan, TOPIC } from './scan.js';

const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/// First block at whose end the contract has code.
export async function deployedAt(chain, address) {
  let lo = 0, hi = CHAINS[chain].last;
  while (lo < hi) { const m = Math.floor((lo + hi) / 2); const code = await ask('eth_getCode', [address, hex(m)], chain); if (code && code !== '0x') hi = m; else lo = m + 1; }
  return lo;
}
const abi = viem.parseAbi(['function getProxyListLength() view returns (uint256)', 'function getProxyListSlice(uint256 start, uint256 end) view returns (address[])']);
/// Every vault the factory knows at a block, from its own list.
export async function vaultList(chain, block) {
  const read = async (functionName, args = []) => viem.decodeFunctionResult({ abi, functionName, data: await ask('eth_call', [{ to: CHAINS[chain].euler, data: viem.encodeFunctionData({ abi, functionName, args }) }, hex(block)], chain) });
  const n = Number(await read('getProxyListLength'));
  const out = [];
  for (let i = 0; i < n; i += 200) out.push(...await read('getProxyListSlice', [BigInt(i), BigInt(Math.min(n, i + 200))]));
  if (new Set(out).size !== n) throw new Error(`${out.length} vaults in the list, the factory says ${n}`);
  return out.map((a) => a.toLowerCase());
}

export async function read(chain, only) {
  const c = CHAINS[chain];
  const deployed = { morpho: await deployedAt(chain, c.morpho), euler: c.euler ? await deployedAt(chain, c.euler) : null };
  const vaults = c.euler ? await vaultList(chain, c.last) : [];
  const parts = [];
  const logs = [];
  const all = plan(chain, { deployed });
  await Promise.all(all.map(async (p, i) => {
    if (only !== undefined && i !== only) return;
    const got = await scan(p.endpoint, { ...(p.address && { address: p.address }), topics: [p.what.map((w) => TOPIC[w])] }, p.from, p.to, p.size, { width: 8, say, only: p.only });
    parts.push({ ...got.part, what: p.what, address: p.address });
    logs.push(...got.logs);
  }));
  return { chain, deployed, vaults, parts, logs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [chain, only] = process.argv.slice(2);
  await spent('0', `creations on ${CHAINS[chain].name}${only === undefined ? '' : `, scan ${only}`}`, async () => {
    const r = await read(chain, only === undefined ? undefined : Number(only));
    const n = {};
    for (const l of r.logs) { const k = Object.keys(TOPIC).find((t) => TOPIC[t] === l.topics[0]); n[k] = (n[k] ?? 0) + 1; }
    say(chain, JSON.stringify(r.deployed), JSON.stringify(n), JSON.stringify(r.parts));
  }).catch((e) => { console.error(String(e.message).slice(0, 300)); process.exitCode = 1; });
}
