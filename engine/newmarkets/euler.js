// Stage 2. Every liquidation of Euler V2 in the window on Ethereum and Base, and every vault that is new or had one.
//
//   node engine/newmarkets/euler.js ethereum|base      # needs the meter, writes engine/newmarkets/euler-<chain>.json
//
// How it could be liquidated at the end of a block is asked from the vault itself, with checkLiquidation() for the same three accounts as the
// real liquidation. The search for the first such block is the one of the published studies, startSearch(), next() and feed() in scanner/liq/math.js.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MULTICALL, mcAbi } from '../../scanner/liq/abi.js';
import { delayBlocks, feed, next, startSearch } from '../../scanner/liq/math.js';
import { CHAINS, plan } from './chains.js';
import { deployedAt, vaultList } from './census.js';
import { ask, each, hex, spent, viem } from './rpc.js';
import { scan, TOPIC } from './scan.js';

const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const low = (a) => a.toLowerCase();
const f = (sig) => viem.parseAbi([`function ${sig}`]);
const DAY = 86_400;

/// calls: [[address, 'name(...) view returns (...)', args]]. One request. null for a call that reverted.
export async function views(chain, calls, block) {
  const list = calls.map(([target, sig, args = []]) => ({ target, allowFailure: true, callData: viem.encodeFunctionData({ abi: f(sig), args }) }));
  const data = await ask('eth_call', [{ to: MULTICALL, data: viem.encodeFunctionData({ abi: mcAbi, functionName: 'aggregate3', args: [list] }) }, hex(block)], chain);
  return viem.decodeFunctionResult({ abi: mcAbi, functionName: 'aggregate3', data }).map((r, i) => {
    if (!r.success || r.returnData === '0x') return null;
    try { return viem.decodeFunctionResult({ abi: f(calls[i][1]), data: r.returnData }); } catch { return null; }
  });
}
const CHECK = 'checkLiquidation(address liquidator, address violator, address collateral) view returns (uint256 maxRepay, uint256 maxYield)';
const HEALTH = 'accountLiquidity(address account, bool liquidation) view returns (uint256 collateralValue, uint256 liabilityValue)';
const QUOTE = 'getQuote(uint256 amount, address base, address quote) view returns (uint256)';

/// All logs of Euler on a chain, from the scans of census.js. vaults come with the block and transaction that created them.
export async function eulerLogs(chain) {
  const c = CHAINS[chain];
  const deployed = { morpho: await deployedAt(chain, c.morpho), euler: await deployedAt(chain, c.euler) };
  const order = new Map((await vaultList(chain, c.last)).map((v, i) => [v, i]));
  const logs = [];
  for (const p of plan(chain, { deployed })) {
    logs.push(...(await scan(p.endpoint, { ...(p.address && { address: p.address }), topics: [p.what.map((w) => TOPIC[w])] }, p.from, p.to, p.size, { only: p.only })).logs);
  }
  const created = new Map(logs.filter((l) => l.topics[0] === TOPIC.vault && low(l.address) === c.euler).map((l) => [`0x${l.topics[1].slice(26)}`, { block: Number(l.blockNumber), hash: l.blockHash, tx: l.transactionHash, ts: Number(l.blockTimestamp) }]));
  const all = logs.filter((l) => l.topics[0] === TOPIC.eulerLiquidate && Number(l.blockNumber) >= c.first);
  const events = all.filter((l) => order.has(low(l.address))).map((l) => {
    const [collateral, repay, yielded] = viem.decodeAbiParameters(viem.parseAbiParameters('address, uint256, uint256'), l.data);
    return { id: `${c.name}:${l.transactionHash}:${Number(l.logIndex)}`, block: Number(l.blockNumber), txIndex: Number(l.transactionIndex), logIndex: Number(l.logIndex), ts: Number(l.blockTimestamp), tx: l.transactionHash, vault: low(l.address), liquidator: `0x${l.topics[1].slice(26)}`, violator: `0x${l.topics[2].slice(26)}`, collateral: low(collateral), repay, yielded };
  }).sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
  return { order, created, events, notEuler: all.filter((l) => !order.has(low(l.address))).map((l) => ({ address: low(l.address), tx: l.transactionHash })) };
}

/// What the vaults say about themselves at the end of the window.
export async function registry(chain, vaults) {
  const c = CHAINS[chain];
  const SIGS = ['asset() view returns (address)', 'unitOfAccount() view returns (address)', 'oracle() view returns (address)', 'LTVList() view returns (address[])', 'maxLiquidationDiscount() view returns (uint16)', 'liquidationCoolOffTime() view returns (uint16)', 'governorAdmin() view returns (address)', 'creator() view returns (address)', 'hookConfig() view returns (address, uint32)', 'symbol() view returns (string)'];
  const out = new Map();
  for (let i = 0; i < vaults.length; i += 25) {
    const part = vaults.slice(i, i + 25);
    const r = await views(chain, part.flatMap((v) => [...SIGS.map((s) => [v, s]), [c.euler, 'getProxyConfig(address proxy) view returns ((bool upgradeable, address implementation, bytes trailingData))', [v]]]), c.last);
    part.forEach((v, k) => {
      const [asset, unit, oracle, ltvs, maxDiscount, coolOff, governor, creator, hook, symbol, proxy] = r.slice(k * 11, k * 11 + 11);
      out.set(v, { asset: asset && low(asset), unit: unit && low(unit), oracle: oracle && low(oracle), collaterals: (ltvs ?? []).map(low), maxDiscount, coolOff, governor, creator, hook: hook && { target: hook[0], ops: hook[1] }, symbol, implementation: proxy && low(proxy.implementation), upgradeable: proxy && proxy.upgradeable });
    });
  }
  const tokens = [...new Set([...out.values()].flatMap((v) => [v.asset, v.unit]).filter(Boolean))];
  const r = await views(chain, tokens.flatMap((t) => [[t, 'symbol() view returns (string)'], [t, 'decimals() view returns (uint8)']]), c.last);
  const token = Object.fromEntries(tokens.map((t, i) => [t, { symbol: r[2 * i], decimals: r[2 * i + 1] === null ? null : Number(r[2 * i + 1]) }]));
  return { vaults: out, token };
}

/// How far back the search goes, in blocks. Beyond it the delay is a minimum, which the published data marks with delay_is_minimum.
export const LIMIT = { ethereum: 1 << 25, base: 1 << 25 };
/// Delay of every event: one search per position, collateral and block, like in the published studies. Also keeps what the vault offered at each block asked.
export async function delays(chain, events, limit = Number(process.env.SEARCH_LIMIT || LIMIT[chain])) {
  const items = [...new Map(events.map((x) => [`${x.block}|${x.vault}|${x.violator}|${x.collateral}`, { ...x, search: startSearch(x.block, limit), seen: [] }])).values()];
  let open = items;
  for (let round = 1; open.length; round++) {
    const by = new Map();
    for (const x of open) { const b = next(x.search); if (!by.has(b)) by.set(b, []); by.get(b).push(x); }
    await each([...by], async ([block, list]) => {
      const r = await views(chain, list.flatMap((x) => [[x.vault, CHECK, [x.liquidator, x.violator, x.collateral]], [x.vault, HEALTH, [x.violator, true]]]), block);
      list.forEach((x, i) => {
        const [check, health] = [r[2 * i], r[2 * i + 1]];
        x.seen.push({ block, offer: check && check.map(String), health: health && (health[1] === 0n ? null : Number((health[0] * 1_000_000n) / health[1]) / 1e6) });
        feed(x.search, !!check && (check[0] > 0n || check[1] > 0n));
      });
    });
    say(chain, `round ${round}: ${open.length} searches, ${by.size} blocks`);
    open = open.filter((x) => next(x.search) !== null);
  }
  return new Map(items.map((x) => [`${x.block}|${x.vault}|${x.violator}|${x.collateral}`, { delay: delayBlocks(x.search), capped: !!x.search.capped, seen: x.seen.sort((a, b) => b.block - a.block) }]));
}

/// Value of both sides in the unit of account, by the vault's own oracle at the end of a block.
export async function values(chain, events, vaults) {
  const by = new Map();
  for (const x of events) { if (!by.has(x.block)) by.set(x.block, []); by.get(x.block).push(x); }
  const out = new Map();
  await each([...by], async ([block, list]) => {
    for (const at of [block, block - 1]) {
      const open = list.filter((x) => !out.has(x.id));
      if (!open.length) break;
      const r = await views(chain, open.flatMap((x) => { const v = vaults.get(x.vault); return [[v.oracle, QUOTE, [x.repay, v.asset, v.unit]], [v.oracle, QUOTE, [x.yielded, x.collateral, v.unit]]]; }), at);
      open.forEach((x, i) => { if (r[2 * i] !== null && r[2 * i + 1] !== null) out.set(x.id, { at, repaid: r[2 * i].toString(), seized: r[2 * i + 1].toString() }); });
    }
  });
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const chain = process.argv[2];
  const c = CHAINS[chain];
  await spent('2', `Euler on ${c.name}`, async () => {
    const { order, created, events, notEuler } = await eulerLogs(chain);
    const cutoff = Date.parse('2026-10-31T18:00:00Z') / 1000 - 30 * DAY;
    const fresh = [...created].filter(([, x]) => x.ts >= cutoff).map(([v]) => v);
    const wanted = [...new Set([...fresh, ...events.map((x) => x.vault)])].sort((a, b) => order.get(a) - order.get(b));
    say(chain, `${events.length} liquidations in ${new Set(events.map((x) => x.vault)).size} vaults, ${fresh.length} vaults created since 30 days before the window`);
    const reg = await registry(chain, wanted);
    const [delay, value] = [await delays(chain, events), await values(chain, events, reg.vaults)];
    const receipts = new Map();
    await each([...new Set(events.map((x) => x.tx))], async (tx) => { const r = await ask('eth_getTransactionReceipt', [tx], chain); receipts.set(tx, { from: low(r.from), to: r.to && low(r.to), status: r.status }); });
    const rows = events.map((x) => ({ ...x, repay: x.repay.toString(), yielded: x.yielded.toString(), ...receipts.get(x.tx), ...delay.get(`${x.block}|${x.vault}|${x.violator}|${x.collateral}`), value: value.get(x.id) ?? null }));
    // The factory adds every vault at the end of its list. So a vault whose creation was not read is older than the next one in the list that was.
    const known = [...created].map(([v, x]) => ({ index: order.get(v), block: x.block, ts: x.ts })).sort((a, b) => a.index - b.index);
    if (known.some((x, i) => i && x.block < known[i - 1].block)) throw new Error('the list of the factory is not in the order of creation');
    const before = (v) => { const x = known.find((k) => k.index > order.get(v)); return { block: x.block, ts: x.ts }; };
    const vaults = wanted.map((v) => ({ address: v, index: order.get(v), created: created.get(v) ?? null, ...(!created.has(v) && { createdBefore: before(v) }), fresh: fresh.includes(v), ...reg.vaults.get(v) }));
    writeFileSync(new URL(`euler-${chain}.json`, import.meta.url), `${JSON.stringify({ chain, factory: c.euler, vaultsInFactory: order.size, notEuler, token: reg.token, vaults, events: rows }, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 1)}\n`);
    say(chain, `delay 0: ${rows.filter((x) => x.delay === 0).length}, no value: ${rows.filter((x) => !x.value).length}`);
  });
}
