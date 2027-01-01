// Stage 4: what is left of the markets and of the ways out, at one recent block. The block is written down the first time and used again after that.
//   node engine/unwind/now.js        writes now.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { A, events } from './events.js';
import { ask, hex, spent, viem } from './rpc.js';
import { MORPHO, multi, quotes } from './simulate.js';
import { health, incentive } from './morpho.js';
import { bookStUsds, greedy, VENUES } from './venues.js';

const FILE = new URL('now.json', import.meta.url);
const abi = Object.fromEntries(viem.parseAbi(['function market(bytes32) view returns (uint128,uint128,uint128,uint128,uint128,uint128)', 'function idToMarketParams(bytes32) view returns (address,address,address,address,uint256)', 'function position(bytes32,address) view returns (uint256,uint128,uint128)', 'function price() view returns (uint256)', 'function maxWithdraw(address) view returns (uint256)', 'function balances(uint256) view returns (uint256)', 'function get_dy(int128,int128,uint256) view returns (uint256)']).map((f) => [f.name, [f]]));
const ONE = 10n ** 18n;
const units = { USDC: 6, USDS: 18, msETH: 18 };
const num = (v, d = 18) => Number(viem.formatUnits(v, d));

/// Who has debt in a market. The list is from the API of Morpho, every amount is read from the chain.
async function borrowers(id) {
  const out = [];
  for (let skip = 0; ; skip += 500) {
    const query = `{marketPositions(first:500,skip:${skip},where:{marketUniqueKey_in:["${id}"],chainId_in:[1],borrowShares_gte:1}){items{user{address}}}}`;
    const j = await (await fetch('https://api.morpho.org/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(20_000) })).json();
    if (!j.data?.marketPositions) throw new Error(JSON.stringify(j.errors).slice(0, 300));
    const l = j.data.marketPositions.items.map((x) => x.user.address);
    out.push(...l);
    if (l.length < 500) return [...new Set(out)].sort();
  }
}

const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null;
const result = await spent('Stage 4', 'markets and exits now, all three collaterals', async () => {
  const block = old?.block ?? Number(await ask('eth_blockNumber')) - 5;
  const head = await ask('eth_getBlockByNumber', [hex(block), false]);
  const list = await events();
  const markets = [];
  for (const id of new Set(list.map((e) => e.market))) {
    const e = list.find((x) => x.market === id);
    const who = old?.markets.find((m) => m.id === id)?.borrowers ?? await borrowers(id);
    const [m, p] = await multi([[MORPHO, abi.market, [id]], [MORPHO, abi.idToMarketParams, [id]]], block);
    const [price, ...pos] = await multi([[p[2], abi.price, []], ...who.map((w) => [MORPHO, abi.position, [id, w]])], block);
    const d = units[e.loan];
    const positions = pos.map((x, i) => ({ who: who[i], collateral: x[2], ...health({ collateral: x[2], borrowShares: x[1], totalBorrowAssets: m[2], totalBorrowShares: m[3], price, lltv: p[4] }) })).filter((x) => x.debt > 0n);
    const group = (f) => { const l = positions.filter(f); return { positions: l.length, collateral: l.reduce((s, x) => s + num(x.collateral), 0), debt: l.reduce((s, x) => s + num(x.debt, d), 0) }; };
    markets.push({ id, collateral: e.collateral.symbol, loan: e.loan, supply: num(m[0], d), borrow: num(m[2], d), free: num(m[0] - m[2], d), oraclePrice: num(price, 36 + d - 18), repayForOne: (num(price, 36 + d - 18) * 1e18) / Number(incentive(p[4])), secondsSinceLastInterest: Number(BigInt(head.timestamp) - m[4]), liquidatable: group((x) => x.used > 1), within1Percent: group((x) => x.used <= 1 && x.used > 0.99), within5Percent: group((x) => x.used <= 1 && x.used > 0.95), largestLiquidatable: positions.filter((x) => x.used > 1).sort((a, b) => num(b.debt, d) - num(a.debt, d)).slice(0, 3).map((x) => ({ who: x.who, collateral: num(x.collateral), debt: num(x.debt, d), used: x.used })), borrowers: who });
  }
  const sizes = [1_000n, 10_000n, 100_000n];
  const books = await Promise.all(sizes.map((s) => bookStUsds(s * ONE, block)));
  const [redeemSt, usds, st, redeemYn, yn, weth, ...yps] = await multi([[A.stUSDS, abi.maxWithdraw, [MORPHO]], [A.stUSDSCurve, abi.balances, [0n]], [A.stUSDSCurve, abi.balances, [1n]], [A.ynETHx, abi.maxWithdraw, [MORPHO]], [A.ynETHxCurve, abi.balances, [0n]], [A.ynETHxCurve, abi.balances, [1n]],
    ...[1n, 5n, 50n].map((s) => [A.ynETHxCurve, abi.get_dy, [0n, 1n, s * ONE]])], block);
  const ms = await multi(yps.map((y) => [A.msETHCurve, abi.get_dy, [1n, 0n, y]]), block);
  const [[pool]] = await quotes(A.V4, VENUES['ROY-ST-apyUSD'].v4.map((p) => p.key), A.ROY, [1461446703485210103287273052203988822378723970341n], [ONE, 1_000n * ONE, 10_000n * ONE], block);
  return {
    block, hash: head.hash, time: new Date(Number(head.timestamp) * 1000).toISOString(), markets,
    exits: {
      stUSDS: { redeemableUsds: num(redeemSt), curveUsds: num(usds), curveStUsds: num(st), sale: books.map((b, i) => { const split = greedy(b.places).at(-1) ?? []; const paid = split.reduce((t, n, k) => t + (n ? b.places[k].out[n - 1] : 0n), 0n); return { tokens: Number(sizes[i]), paysForOne: num(paid) / Number(sizes[i]) }; }) },
      ynETHx: { redeemableWeth: num(redeemYn), curveYnEthx: num(yn), curveWeth: num(weth), sale: [1, 5, 50].map((s, i) => ({ tokens: s, paysForOne: num(ms[i]) / s })) },
      'ROY-ST-apyUSD': { sale: [1, 1000, 10000].map((s, i) => ({ tokens: s, paysForOne: num(pool[i][1], 6) / s })) },
    },
  };
});
writeFileSync(FILE, `${JSON.stringify(result, null, 1)}\n`);
console.log('block', result.block, result.time);
for (const m of result.markets) console.log(m.collateral, m.loan, 'supply', m.supply.toFixed(2), 'borrow', m.borrow.toFixed(2), 'liquidatable', JSON.stringify(m.liquidatable), 'within 1%', JSON.stringify(m.within1Percent), 'within 5%', JSON.stringify(m.within5Percent), 'repay for one', m.repayForOne.toFixed(5), 'largest', JSON.stringify(m.largestLiquidatable));
console.log(JSON.stringify(result.exits, null, 1));
