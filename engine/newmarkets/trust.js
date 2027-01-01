// The price rule of the published studies for the vaults of Euler: exclusion() in scanner/liq/filters.js, with the facts read the way
// filterMarkets() in scanner/liq/oracles.js reads them. Two things are different, because an Euler vault has no price(): the access list comes from the two
// getQuote() calls that a liquidation makes, and the oracle itself is the one the vault names. No rule was added, left out or read in a new way.
//
//   node engine/newmarkets/trust.js      # needs the meter, writes engine/newmarkets/trust.json
import { readFileSync, writeFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { MULTICALL, mcAbi } from '../../scanner/liq/abi.js';
import { CHAINS } from './chains.js';
import { accessList, ask, DIR, each, hex, spent, viem } from './rpc.js';

process.env.LIQ_DIR = join(DIR, 'liq'); // the modules of the studies keep web answers here and not in their own folder
mkdirSync(process.env.LIQ_DIR, { recursive: true });
const { exclusion, readCode } = await import('../../scanner/liq/filters.js');
const { filterMarkets, REVIEWED } = await import('../../scanner/liq/oracles.js');
const { http } = await import('../../scanner/liq/rpc.js');

const low = (a) => a.toLowerCase();
const abi = viem.parseAbi(['function getQuote(uint256, address, address) view returns (uint256)']);
const PROBES = ['symbol()', 'typeAndVersion()', 'owner()', 'aggregator()', 'slot0()', 'getReserves()'].map((s) => viem.toFunctionSelector(s)); // as in oracles.js
const CHAINLINK_OWNER = { ethereum: '0x21f73d', base: '0xf0db73' }; // as in oracles.js
const multi = async (chain, calls, block) => viem.decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data: await ask('eth_call', [{ to: MULTICALL, data: viem.encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [calls.map(([target, callData]) => ({ target, allowFailure: true, callData }))] }) }, hex(block)], chain) }).map((r) => (r.success && r.returnData !== '0x' ? r.returnData : null));

const out = {};
await spent('2', 'price rule for Euler', async () => {
  for (const chain of ['ethereum', 'base']) {
    const block = CHAINS[chain].last;
    const euler = JSON.parse(readFileSync(new URL(`euler-${chain}.json`, import.meta.url), 'utf8'));
    const vaults = new Map(euler.vaults.map((v) => [v.address, v]));
    // Which loan tokens count as genuine is decided by filterMarkets() itself. It is given the debt tokens as markets without an oracle.
    const debts = [...new Set(euler.events.map((x) => vaults.get(x.vault).asset))].sort();
    const warned = (await http('https://api.morpho.org/graphql', { query: `{ markets(first: 1000, where: { chainId_in: [${CHAINS[chain].id}], loanAssetAddress_in: [${debts.map((d) => `"${viem.getAddress(d)}"`)}] }) { items { loanAsset { address } warnings { type } } } }` })).data.markets.items;
    const markets = debts.map((d) => ({ marketId: d, loanAsset: { address: d }, collateralAsset: null, oracle: null, warnings: warned.filter((m) => low(m.loanAsset.address) === d).flatMap((m) => m.warnings) }));
    const { genuineLoans } = await filterMarkets(chain, { request: () => { throw new Error('no request expected'); } }, markets, block);

    const code = new Map();
    const codeOf = async (a) => { if (!code.has(a)) code.set(a, ask('eth_getCode', [a, hex(block)], chain)); return readCode(await code.get(a)); };
    const pairs = [...new Map(euler.events.map((x) => [`${x.vault}|${x.collateral}`, x])).entries()];
    out[chain] = { genuineLoans: debts.filter((d) => genuineLoans.has(d)), pairs: {} };
    await each(pairs, async ([key, x]) => {
      const v = vaults.get(x.vault);
      const quote = (base) => ({ target: v.oracle, allowFailure: true, callData: viem.encodeFunctionData({ abi, args: [10n ** 18n, base, v.unit] }) });
      const touched = (await accessList(chain, { to: MULTICALL, data: viem.encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [[quote(v.asset), quote(x.collateral)]] }) }, block)).filter((a) => a !== low(MULTICALL));
      const probes = touched.length ? await multi(chain, touched.flatMap((a) => PROBES.map((d) => [a, d])), block) : [];
      const reads = await Promise.all(touched.map(async (a, i) => {
        const [symbol, version, owner, aggregator, slot0, reserves] = probes.slice(i * PROBES.length, (i + 1) * PROBES.length);
        const facts = await codeOf(a);
        const chainlink = version || (aggregator && facts.size === 9571);
        return { address: a, ...facts, isToken: !!symbol && !version, isPool: !!(slot0 || reserves) || (facts.spot.includes('extsload') && facts.size > 20_000), feedOwnerOk: chainlink ? !!owner && owner.slice(26).startsWith(CHAINLINK_OWNER[chain].slice(2)) : undefined };
      }));
      const no = exclusion({ loan: v.asset, genuineLoans, oracle: { address: v.oracle, self: { address: v.oracle, ...(await codeOf(v.oracle)) }, reads: reads.filter((r) => r.address !== v.oracle) }, reviewed: REVIEWED });
      out[chain].pairs[key] = { excluded: no, reads: reads.map((r) => r.address) };
    }, 4);
    out[chain].pairs = Object.fromEntries(Object.entries(out[chain].pairs).sort(([a], [b]) => (a < b ? -1 : 1)));
    const count = {};
    for (const x of euler.events) { const w = out[chain].pairs[`${x.vault}|${x.collateral}`].excluded?.why ?? 'stays in'; count[w] = (count[w] ?? 0) + 1; }
    console.log(chain, `${pairs.length} pairs of debt and collateral, events:`, JSON.stringify(count));
  }
});
writeFileSync(new URL('trust.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
