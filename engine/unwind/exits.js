// Stage 2: what the three tokens are, and what every way out of them could do at the end of the block before each event.
//   node engine/unwind/exits.js        writes exits.json
import { writeFileSync } from 'node:fs';
import { A, events } from './events.js';
import { each, implementation, spent, view, viem } from './rpc.js';
import { MORPHO, multi, quotes } from './simulate.js';
import { VENUES } from './venues.js';

const abi = Object.fromEntries(viem.parseAbi(['function price() view returns (uint256)', 'function maxWithdraw(address) view returns (uint256)', 'function maxRedeem(address) view returns (uint256)', 'function convertToAssets(uint256) view returns (uint256)', 'function balances(uint256) view returns (uint256)', 'function get_dy(int128,int128,uint256) view returns (uint256)', 'function tout() view returns (uint256)', 'function canCall(address,address,bytes4) view returns (bool,uint32)', 'function getTrancheConfig(address) view returns ((address asset,(bool enabled,uint8 yieldRecipient,uint24 depositDelaySeconds,uint24 redemptionDelaySeconds) base))']).map((f) => [f.name, [f]]));
const ONE = 10n ** 18n;
const AUTHORITY = '0x7cC6fB28eC7b5e7afC3cB3986141797ffc27253C', ENTRY = '0x63da1229be88fb4d20210147954a1a3e05f2581b', ANYBODY = '0x00000000000000000000000000000000DeaDBeef';
const REDEEM = viem.toFunctionSelector('redeem(uint256,address,address)');

/// The views per token: name -> call. Morpho holds more than any event needs, so its limits are those of the vault and not of the holder.
const READS = {
  stUSDS: () => ({ vaultRateUsds: [A.stUSDS, abi.convertToAssets, [ONE]], redeemableUsds: [A.stUSDS, abi.maxWithdraw, [MORPHO]], curveUsds: [A.stUSDSCurve, abi.balances, [0n]], curveStUsds: [A.stUSDSCurve, abi.balances, [1n]], psmFeeToUsdc: [A.PSM, abi.tout, []] }),
  ynETHx: () => ({ vaultRateWeth: [A.ynETHx, abi.convertToAssets, [ONE]], redeemableWeth: [A.ynETHx, abi.maxWithdraw, [MORPHO]], curveYnEthx: [A.ynETHxCurve, abi.balances, [0n]], curveWeth: [A.ynETHxCurve, abi.balances, [1n]], msEthFor1Weth: [A.msETHCurve, abi.get_dy, [1n, 0n, ONE]], msEthFor50Weth: [A.msETHCurve, abi.get_dy, [1n, 0n, 50n * ONE]] }),
  'ROY-ST-apyUSD': () => ({ redeemable: [A.ROY, abi.maxRedeem, [MORPHO]], anybodyMayRedeem: [AUTHORITY, abi.canCall, [ANYBODY, A.ROY, REDEEM]], entryPoint: [ENTRY, abi.getTrancheConfig, [A.ROY]] }),
};

const lif = (lltv) => Math.min(1.15, 1 / (1 - 0.3 * (1 - lltv)));
/// Everything that was read by hand from verified source is here, with the contract it is from.
const ABOUT = {
  stUSDS: {
    what: 'Staked USDS of Sky, an ERC-4626 vault on USDS. Its money is lent against SKY. Who wants out is paid from the part that is not lent.',
    contracts: { token: A.stUSDS },
    price: 'The markets use the vault rate of the token. The USDC market multiplies it with a feed pair. No market price of stUSDS is in it, so a discount on the market does not show.',
    exits: [
      { way: 'ERC-4626 withdraw and redeem', counts: true, note: 'open to everybody, no delay, but only up to the money that is not lent' },
      { way: 'Curve USDS/stUSDS 0x2C7C98A3b1582D83c43987202aEFf638312478aE', counts: true, note: 'the main market. Adding stUSDS alone and taking USDS out alone pays a little more than a swap' },
      { way: `Uniswap V4, ${VENUES.stUSDS.v4.length} pools against USDC, USDT or USDS`, counts: true, note: 'most are empty or hold a single order' },
      { way: 'Uniswap V3 stUSDS/USDS 0.05% and 1%', counts: true, note: 'almost empty' },
      { way: 'Curve sUSDS/stUSDS 0xB0CEfaC820228827A3F40dEedBcA88D5De44bCa9', counts: false, note: 'holds about 6 dollars' },
      { way: 'orders signed off chain, through the 1inch router and CoW', counts: false, note: 'needs a signature of somebody else. Winners and later sellers used them' },
      { way: 'lend it again on Morpho', counts: false, note: 'pays at most 86% of the oracle price, the repayment is 95.8% of it' },
    ],
    onward: 'USDS to USDC is 1 to 1 through the PSM wrapper 0xA188EEC8F81263234dA3622A406892F3D630f98c without a fee, USDT to USDC through the 0.01% Uniswap V3 pool',
  },
  ynETHx: {
    what: 'YieldNest ETH MAX vault, an ERC-4626 vault on WETH. It holds staked and restaked ETH. Who wants out at once is paid from a buffer, a MetaMorpho WETH vault.',
    contracts: { token: A.ynETHx },
    price: 'The market uses the vault rate and counts 1 msETH as 1 ETH. Neither the market price of ynETHx nor the one of msETH is in it.',
    exits: [
      { way: 'ERC-4626 withdraw and redeem', counts: true, note: 'open to everybody, but only up to what the buffer can pay' },
      { way: 'withdrawAsset', counts: false, note: 'only for accounts with a role' },
      { way: 'Curve ynETHx/WETH 0xD65ed4BcE447195187f37cE7D82f56AdF1826F8F', counts: true, note: 'the main market' },
      { way: 'Curve ynETHx/YND, then Uniswap V4 YND/ETH', counts: true, note: 'small, a winner used it' },
      { way: 'Curve ynETH/ynETHx, then ynETH/wstETH and wstETH/WETH', counts: true, note: 'small, a winner used it' },
      { way: 'Curve xETH/ynETHx 0x0589AAa58d55D1A91745a8364Ac1Bb3303a235E7', counts: false, note: 'xETH of Stream has no market left' },
      { way: 'empty pools against OETH, scbdETH and ynETH, two Uniswap V4 pools with 88% and 90% fee', counts: false, note: 'nothing in them, or the fee takes nearly everything' },
      { way: 'lend it again on Morpho', counts: false, note: 'pays at most 91.5% of the oracle price (94.5% in a market without money), the repayment is 97.5% of it' },
    ],
    onward: 'WETH to msETH through Curve 0xa4c567c662349BeC3D0fB94C4e7f85bA95E208e4, which is deep, or the concentrated pool 0xf4eCde659EA8A84f10955d26E2910ABDfF484e81',
  },
  'ROY-ST-apyUSD': {
    what: 'Senior tranche of Royco on apyUSD. Redeeming it gives apyUSD.',
    contracts: { token: A.ROY, entryPoint: ENTRY, accessManager: AUTHORITY },
    price: 'The USDC market uses one feed for the value of the tranche.',
    exits: [
      { way: 'redeem on the token', counts: false, note: 'restricted to accounts with a role, an allow list' },
      { way: 'requestRedemption on the Royco entry point', counts: false, note: 'open to everybody, but it can be executed only after a delay' },
      { way: 'Uniswap V4 ROY/USDC with a 99% fee', counts: true, note: 'the only pool found. It takes the token, but pays almost nothing' },
      { way: 'lend it again on Morpho', counts: false, note: 'pays at most 91.5% of the oracle price, the repayment is 97.5% of it. Winners did this with their own capital' },
    ],
    onward: 'not needed, the pool pays USDC',
  },
};
const SCOPE = {
  looked: ['the verified source of each token, its vault and its access rules, on Sourcify', 'the pool lists of GeckoTerminal and DexScreener, read on 2027-01-01', 'the pool list of Curve itself, read on 2027-01-01', 'the token balances of the vaults of Balancer V2 and V3, Fluid and Euler, and the active markets of Pendle', 'every contract that moved one of the tokens inside the 125 winning transactions', 'the token balances of the Uniswap V4 manager, traced back to their pools'],
  limits: ['The pool lists are of today. A pool that was emptied and removed from them before 2027-01-01 would be missed unless a winner used it', 'A Uniswap V4 pool that held none of the token and is in no list cannot be found', 'Private market makers and signed orders are not visible', 'A route over more than the steps listed here was not searched'],
  meaning: 'A way out that is not listed here was not found. That does not prove that there is none.',
};

const str = (v) => (Array.isArray(v) ? v.map(str) : typeof v === 'bigint' ? String(v) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, str(x)])) : v);

async function main() {
  const out = {};
  for (const symbol of Object.keys(READS)) out[symbol] = await spent('Stage 2', `exits at every event, ${symbol}`, async () => {
    const list = (await events()).filter((e) => e.collateral.symbol === symbol);
    const markets = {};
    for (const id of new Set(list.map((e) => e.market))) {
      const [loanToken, collateralToken, oracle, irm, lltv] = await view(MORPHO, 'idToMarketParams(bytes32) view returns (address,address,address,address,uint256)', [id], list[0].block);
      const l = Number(lltv) / 1e18;
      markets[id] = { loan: list.find((e) => e.market === id).loan, loanToken, collateralToken, oracle, irm, lltv: String(lltv), repaymentShareOfPrice: 1 / lif(l) };
    }
    const names = Object.keys(READS[symbol]());
    const at = [...new Set(list.map((e) => e.block - 1))];
    const reads = await each(at, async (block) => {
      const ids = Object.keys(markets);
      const v = await multi([...Object.values(READS[symbol]()), ...ids.map((id) => [markets[id].oracle, abi.price, []])], block);
      const r = { block, ...Object.fromEntries(names.map((n, i) => [n, str(v[i])])), oraclePrice: Object.fromEntries(ids.map((id, i) => [markets[id].loan, str(v[names.length + i])])) };
      if (symbol === 'ROY-ST-apyUSD') {
        const size = list.filter((e) => e.block - 1 === block).map((e) => e.seized);
        const [[pool]] = await quotes(A.V4, VENUES[symbol].v4.map((p) => p.key), A.ROY, [1461446703485210103287273052203988822378723970341n], size, block);
        r.poolTakesAndPays = str(pool);
      }
      return r;
    });
    const contracts = { ...ABOUT[symbol].contracts, implementation: await implementation(ABOUT[symbol].contracts.token, list[0].block), implementationAtTheLastEvent: await implementation(ABOUT[symbol].contracts.token, list.at(-1).block) };
    if (symbol === 'ynETHx') contracts.buffer = await view(A.ynETHx, 'buffer() view returns (address)', [], list[0].block);
    for (const m of Object.values(markets)) for (const k of ['BASE_VAULT', 'BASE_FEED_1', 'BASE_FEED_2', 'QUOTE_FEED_1', 'QUOTE_FEED_2']) { const v = await view(m.oracle, `${k}() view returns (address)`, [], list[0].block); if (v && BigInt(v)) m[k] = v; }
    return { ...ABOUT[symbol], contracts, markets, readAtTheEndOfTheBlockBefore: reads };
  });
  writeFileSync(new URL('exits.json', import.meta.url), `${JSON.stringify({ collaterals: out, scope: SCOPE }, null, 1)}\n`);
  const f = (x, d = 18) => (+viem.formatUnits(BigInt(x), d)).toPrecision(5);
  const span = (s, k, d) => { const v = out[s].readAtTheEndOfTheBlockBefore.map((r) => BigInt(r[k] ?? 0)).sort((a, b) => (a < b ? -1 : 1)); return `${k} ${f(v[0], d)} to ${f(v.at(-1), d)}`; };
  console.log('stUSDS', ['vaultRateUsds', 'redeemableUsds', 'curveUsds', 'curveStUsds', 'psmFeeToUsdc'].map((k) => span('stUSDS', k)).join(', '));
  console.log('ynETHx', ['vaultRateWeth', 'redeemableWeth', 'curveYnEthx', 'curveWeth', 'msEthFor1Weth', 'msEthFor50Weth'].map((k) => span('ynETHx', k)).join(', '));
  for (const r of out['ROY-ST-apyUSD'].readAtTheEndOfTheBlockBefore) console.log('ROY', JSON.stringify(r));
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
