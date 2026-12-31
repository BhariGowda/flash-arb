// Reads what each market's oracle depends on, and applies the filters.
import { decodeFunctionResult, encodeFunctionData, parseAbi, toFunctionSelector } from 'viem';
import { chains } from '../core.js';
import { MORPHO } from './collect.js';
import { exclusion, readCode } from './filters.js';
import { hex, http, pool } from './rpc.js';

export const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
export const mcAbi = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[])',
]);
/// Raw multicall: [[target, data], ...] at a block. Each answer is the returned bytes, or null when that call failed.
export async function multicall(rpc, calls, block, opts) {
  const data = encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [calls.map(([target, callData]) => ({ target, allowFailure: true, callData }))] });
  const res = await rpc.request('eth_call', [{ to: MULTICALL, data }, hex(block)], opts);
  return decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data: res }).map((r) => (r.success && r.returnData !== '0x' ? r.returnData : null));
}

// Chainlink's own multisig on each chain, the owner of its price feed proxies.
const CHAINLINK_OWNER = { ethereum: '0x21f73d', base: '0xf0db73', robinhood: '0xee27d5' };
const PROBES = ['symbol()', 'typeAndVersion()', 'owner()', 'aggregator()', 'slot0()', 'getReserves()'].map((s) => toFunctionSelector(s));
const STOCK_BEACON = '0xe10b6f6b'; // every genuine Robinhood stock token gets its code from this contract

// Contracts the rules cannot judge from bytecode. Each was read by hand on Sourcify.
export const REVIEWED = {
  '0xcde9599059f8ae6d6b9f33a0af7877827ec75f16': { keep: true, why: '', detail: 'wsNET: time-weighted price, the pool state is only a sanity check that makes it revert' },
};

const ask = (chainId, q) => http('https://api.morpho.org/graphql', { query: q.replaceAll('$c', chainId) });

/// { marketId: { why, detail } } for every excluded market, plus the facts used.
export async function filterMarkets(chain, rpc, markets, block) {
  const listed = await ask(chains[chain].chainId, '{ markets(first: 1000, where: { chainId_in: [$c], listed: true }) { items { loanAsset { address } } } }');
  if (listed.errors) throw new Error('the Morpho API did not return the listed markets');
  const genuineLoans = new Set([...Object.values(chains[chain].tokens), ...listed.data.markets.items.map((x) => x.loanAsset.address)].map((a) => a.toLowerCase()));

  const code = new Map();
  const codeOf = async (a) => { if (!code.has(a)) code.set(a, await rpc.request('eth_getCode', [a, hex(block)])); return code.get(a); };
  if (chain === 'robinhood') for (const loan of new Set(markets.map((m) => m.loanAsset.address.toLowerCase()))) {
    if ((await codeOf(loan)).includes(STOCK_BEACON.slice(2)) && (await codeOf(loan)).length < 700) genuineLoans.add(loan);
  }

  // Mainnet has many small markets in real tokens that Morpho does not list. A loan token counts as genuine there when
  // Morpho does not mark it as unrecognized and a second source knows a price for exactly this address.
  if (chain === 'ethereum') {
    const rest = [...new Set(markets.filter((m) => !m.warnings.some((w) => w.type === 'unrecognized_loan_asset')).map((m) => m.loanAsset.address.toLowerCase()))].filter((a) => !genuineLoans.has(a)).sort();
    const known = rest.length ? (await http(`https://coins.llama.fi/prices/current/${rest.map((a) => `ethereum:${a}`).join(',')}`)).coins : {};
    for (const [k, v] of Object.entries(known)) if (v.confidence >= 0.9) genuineLoans.add(k.split(':')[1].toLowerCase());
  }

  const facts = new Map();
  const oracles = [...new Set(markets.map((m) => m.oracle?.address?.toLowerCase()).filter(Boolean))];
  await pool(oracles, 10, async (address) => {
    const got = await rpc.request('eth_createAccessList', [{ to: address, data: '0xa035b1fe' }, hex(block)], { via: chain === 'ethereum' ? 'free' : 'main' });
    const reads = got.accessList.map((x) => x.address.toLowerCase()).filter((a) => a !== MORPHO[chain].toLowerCase());
    const probes = reads.length ? await multicall(rpc, reads.flatMap((a) => PROBES.map((d) => [a, d])), block) : [];
    facts.set(address, {
      address,
      self: { address, ...readCode(await codeOf(address)) },
      reads: await Promise.all(reads.map(async (a, i) => {
        const [symbol, version, owner, aggregator, slot0, reserves] = probes.slice(i * PROBES.length, (i + 1) * PROBES.length);
        const facts = readCode(await codeOf(a));
        const chainlink = version || (aggregator && facts.size === 9571);
        return { address: a, ...facts, isToken: !!symbol && !version, isPool: !!(slot0 || reserves) || (facts.spot.includes('extsload') && facts.size > 20_000),
          feedOwnerOk: chainlink ? !!owner && owner.slice(26).startsWith(CHAINLINK_OWNER[chain].slice(2)) : undefined };
      })),
    });
  });

  const out = {};
  for (const m of markets) {
    const oracle = m.oracle ? facts.get(m.oracle.address.toLowerCase()) : null;
    const no = exclusion({ loan: m.loanAsset.address, genuineLoans, oracle, reviewed: REVIEWED });
    if (no) out[m.marketId] = no;
  }
  return { excluded: out, facts, genuineLoans };
}
