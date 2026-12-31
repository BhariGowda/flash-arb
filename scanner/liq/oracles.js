// Reads what each market's oracle depends on, and applies the filters.
import { decodeFunctionResult, encodeFunctionData, toFunctionSelector } from 'viem';
import { chains } from '../core.js';
import { mcAbi, MULTICALL } from './abi.js';
import { MORPHO } from './collect.js';
import { proxiesOf, simulate, SWAP } from './control.js';
import { exclusion, readCode, suspectsOf, WHY } from './filters.js';
import { hex, http, pool } from './rpc.js';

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

// Setters that a simulation of ours cannot pass, because they are limited in size and time or guarded by a role. Read on Sourcify.
export const BY_SOURCE = {
  '0x6e879d0ccc85085a709ebf5539224f53d0d396b0': { by: 'an updater sets the share price with updateSharePrice(), within a limit per time window' },
  '0x8abc952f91db6695e765744ae340bc5ea4b344c1': { by: 'an account with the role ORACLE_MANAGER sets the price with setPrice()' },
};

const ask = (chainId, q) => http('https://api.morpho.org/graphql', { query: q.replaceAll('$c', chainId) });

/// Who can move the price of the markets that a function name put under suspicion? Asked right before the last liquidation of each, where
/// price() must have worked, and again at the end of the window when nothing moved.
async function controls(chain, rpc, markets, facts, last, block) {
  const jobs = [];
  for (const m of markets) {
    const oracle = facts.get(m.oracle.address.toLowerCase());
    for (const x of suspectsOf(oracle)) if (!BY_SOURCE[x.address]) jobs.push({ m, x, oracle });
  }
  const others = [...new Set(jobs.map((j) => j.oracle.address))].sort();
  const out = new Map();
  await pool(jobs, 6, async ({ m, x, oracle }) => {
    // What a new source could be: another feed of the same oracle, another oracle, any contract.
    const feeds = oracle.reads.filter((y) => y.address !== x.address && y.feedOwnerOk !== undefined).map((y) => y.address);
    const sources = [...feeds, ...others.filter((a) => a !== oracle.address).slice(0, 12), m.collateralAsset?.address].filter(Boolean);
    const setters = [...x.setters, ...(x.feedOwnerOk === false ? [SWAP] : [])];
    const proxies = await proxiesOf(rpc, x.address, oracle.reads.map((y) => y.address), block);
    const at = async (b) => {
      let first;
      for (const contract of proxies.length ? proxies : [x.address]) {
        const got = await simulate(rpc, { oracle: oracle.address, contract, setters, block: b, sources, morpho: MORPHO[chain] });
        if (proxies.length) got.proxy = contract;
        if (got.who || got.burned) return got;
        first ??= got;
      }
      return first;
    };
    const then = await at(last(m.marketId) - 1);
    // A limit in the contract can block the change at one moment and not at another.
    const later = then.who || then.burned ? then : await at(block);
    out.set(`${m.marketId}|${x.address}`, later.who ? later : then);
  });
  return (m) => ({ get: (a) => BY_SOURCE[a] ?? out.get(`${m.marketId}|${a}`) });
}

/// { marketId: { why, detail } } for every excluded market, plus the facts used. last(marketId) is the block of its last liquidation.
export async function filterMarkets(chain, rpc, markets, block, last = () => block) {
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

  // Only markets that are out because of a setter need the question who can use it.
  const first = (m, control) => exclusion({ loan: m.loanAsset.address, genuineLoans, oracle: m.oracle ? facts.get(m.oracle.address.toLowerCase()) : null, reviewed: REVIEWED, control });
  const asked = markets.filter((m) => m.oracle && [WHY.fixed, WHY.unclear].includes(first(m)?.why) && suspectsOf(facts.get(m.oracle.address.toLowerCase())).length);
  const control = await controls(chain, rpc, asked, facts, last, block);
  const out = {};
  for (const m of markets) {
    const oracle = m.oracle ? facts.get(m.oracle.address.toLowerCase()) : null;
    const no = exclusion({ loan: m.loanAsset.address, genuineLoans, oracle, reviewed: REVIEWED, control: control(m) });
    if (no) out[m.marketId] = no;
  }
  return { excluded: out, facts, genuineLoans };
}
