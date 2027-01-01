// Five events against the real transaction of the winner: seized amount, repaid amount and collateral price, to the last unit.
//   node --max-old-space-size=6000 engine/unwind/checks.js        writes checks.json
// Which five was fixed before looking: the largest event of each of the four markets, and the largest other one whose winner sold everything in the transaction.
import { readFileSync, writeFileSync } from 'node:fs';
import { events, TRANSFER } from './events.js';
import { ask, spent, viem } from './rpc.js';
import { MORPHO, multi } from './simulate.js';
import { explainRepaid } from './morpho.js';

const abi = viem.parseAbi(['function market(bytes32) view returns (uint128 totalSupplyAssets,uint128 totalSupplyShares,uint128 totalBorrowAssets,uint128 totalBorrowShares,uint128 lastUpdate,uint128 fee)', 'function idToMarketParams(bytes32) view returns (address,address,address,address,uint256)', 'function price() view returns (uint256)']);
const ACCRUE = viem.toEventSelector('AccrueInterest(bytes32,uint256,uint256,uint256)');
const low = (a) => a.toLowerCase();
const json = (k, v) => (typeof v === 'bigint' ? String(v) : v);

const list = await events();
const winners = new Map(JSON.parse(readFileSync(new URL('winners.json', import.meta.url), 'utf8')).events.map((w) => [w.id, w]));
const size = (e) => e.repaidUsd;
const largest = (l) => l.reduce((a, b) => (size(b) > size(a) ? b : a));
const four = [...Map.groupBy(list, (e) => e.market).values()].map(largest);
const sold = list.filter((e) => !four.includes(e) && winners.get(e.id).soldTo.length && !winners.get(e.id).kept.length && BigInt(winners.get(e.id).resupplied) <= 0n);
const five = [...four, largest(sold)];

const out = await spent('Stage 3', 'five events against the real transactions', () => Promise.all(five.map(async (e) => {
  const receipt = await ask('eth_getTransactionReceipt', [e.tx]);
  const [[m, p]] = [await multi([[MORPHO, [abi[0]], [e.market]], [MORPHO, [abi[1]], [e.market]]], e.block - 1)];
  const [[before], [then]] = await Promise.all([multi([[p[2], [abi[2]], []]], e.block - 1), multi([[p[2], [abi[2]], []]], e.block)]);
  const accrued = receipt.logs.find((l) => low(l.address) === low(MORPHO) && l.topics[0] === ACCRUE && l.topics[1] === e.market && Number(l.logIndex) < e.logIndex);
  const interest = accrued ? BigInt(accrued.data.slice(0, 2 + 128).replace(/^0x.{64}/, '0x')) : 0n;
  const state = { totalBorrowAssets: m[2] + interest, totalBorrowShares: m[3], lltv: p[4] };
  const tries = [['oracle at the end of the block before', before], ['oracle at the end of the block', then]].flatMap(([which, price]) => explainRepaid({ ...state, price, seized: e.seized, repaidShares: e.repaidShares }).map((x) => ({ which, price, ...x })));
  const fit = tries.find((x) => x.seized === e.seized && x.repaid === e.repaid) ?? tries.reduce((a, b) => (abs(b.repaid - e.repaid) + abs(b.seized - e.seized) < abs(a.repaid - e.repaid) + abs(a.seized - e.seized) ? b : a));
  // What the winner received for it in the loan token, when it was sold in the same transaction.
  const moves = receipt.logs.filter((l) => low(l.address) === low(p[0]) && l.topics[0] === TRANSFER).map((l) => ({ from: `0x${l.topics[1].slice(26)}`, to: `0x${l.topics[2].slice(26)}`, value: BigInt(l.data) }));
  const payer = moves.find((x) => x.to === low(MORPHO) && x.value === e.repaid)?.from;
  const w = winners.get(e.id);
  // Money that went back to the same address was a loan and not a sale.
  const loan = (x) => moves.some((y) => y.from === payer && y.to === x.from && y.value >= x.value);
  const winnerGot = w.soldTo.length && !w.kept.length && BigInt(w.resupplied) <= 0n ? moves.filter((x) => x.to === payer && x.from !== low(MORPHO) && !loan(x)).reduce((s, x) => s + x.value, 0n) : null;
  return { id: e.id, collateral: e.collateral.symbol, loan: e.loan, block: e.block, txIndex: e.txIndex, seized: e.seized, repaid: e.repaid, interestAccruedInTransaction: interest, oracleBefore: before, oracleAtTheEnd: then, explainedBy: `${fit.how}, ${fit.which}`, collateralPrice: fit.price, computedSeized: fit.seized, computedRepaid: fit.repaid, seizedDifference: fit.seized - e.seized, repaidDifference: fit.repaid - e.repaid, winnerGot };
})));
function abs(x) { return x < 0n ? -x : x; }
writeFileSync(new URL('checks.json', import.meta.url), `${JSON.stringify(out, json, 1)}\n`);
for (const c of out) console.log(c.collateral, c.loan, c.id.slice(9, 19), 'differs by', String(c.seizedDifference), 'and', String(c.repaidDifference), '|', c.explainedBy, '| winner got', String(c.winnerGot));
