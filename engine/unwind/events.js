// The events that Stage 1 left open, with the exact amounts from the chain, and the venues each token can be sold at.
import { readFileSync } from 'node:fs';
import { eventId, idOf, loadMain, loadRaw } from './inputs.js';
import { ask, viem } from './rpc.js';

export const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const LIQUIDATE = viem.parseAbi(['event Liquidate(bytes32 indexed id, address indexed caller, address indexed borrower, uint256 repaidAssets, uint256 repaidShares, uint256 seizedAssets, uint256 badDebtAssets, uint256 badDebtShares)']);

/// Lower case, because that is how the logs show them.
export const A = Object.fromEntries(Object.entries({
  USDC: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7', USDS: '0xdC035D45d973E3EC169d2276DDab16f1e407384F', WETH: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', wstETH: '0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0',
  stUSDS: '0x99CD4Ec3f88A45940936F469E4bB72A2A701EEB9', ynETHx: '0x657d9ABA1DBb59e53f9F3eCAA878447dCfC96dCb', ROY: '0xBd373c9D3D8976a4FECC504a93c768BBE8C3227C', msETH: '0x64351fC9810aDAd17A690E4e1717Df5e7e085160', YND: '0x7159cc276D7d17Ab4b3bEb19959E1F39368a45Ba', ynETH: '0x09db87A538BD693E9d08544577d5cCfAA6373A48',
  V4: '0x000000000004444c5dc75cB358380D2e3dE08A90', PSM: '0xA188EEC8F81263234dA3622A406892F3D630f98c', stUSDSCurve: '0x2C7C98A3b1582D83c43987202aEFf638312478aE',
  ynETHxCurve: '0xD65ed4BcE447195187f37cE7D82f56AdF1826F8F', msETHCurve: '0xa4c567c662349BeC3D0fB94C4e7f85bA95E208e4', msETHAero: '0xf4eCde659EA8A84f10955d26E2910ABDfF484e81', ynETHxYND: '0x8e6f84d924CB70b67A3872f9CA4f99C851dc7D48', ynETHynETHx: '0xd04E38dae7203F6Ab49238Ede14dF7a5Ba7da63e',
  stUSDSV3: '0xbea2B678960Ba37e69E20a0bC8D2F158Df790364', stUSDSV3SKY: '0x7903D24f22c8B4BF48c11948ca1c393bE67aB9Dd', stUSDSV3High: '0x34cFC4F67bE9C6b95567c80b94C2eC9477496443',
  ynETHwstETH: '0x19B8524665aBAC613D82eCE5D8347BA44C714bDd', wstETHWETH: '0x109830a1AAaD605BbF02a9dFA7B0B92EC2FB7dAa',
}).map(([k, v]) => [k, v.toLowerCase()]));
const set = (...a) => new Set(a.map((x) => x.toLowerCase()));
/// Accounts that traded stUSDS with a winner through an order they had signed off chain. Nobody else can count on such an order.
export const ORDERS = { '0x79d6bdf29a0cefc62fc40f29e3156e373261db09': 'sold stUSDS for USDT', '0x584708bf806e2772a801683150d73fa9fa199c3f': 'bought stUSDS for USDS' };
const ZERO = '0x0000000000000000000000000000000000000000';
/// venues are the addresses that hold a token after it was sold or redeemed there. They are not keepers.
export const TOKENS = {
  stUSDS: { address: A.stUSDS, venues: set(A.stUSDSCurve, A.V4, A.stUSDSV3, A.stUSDSV3SKY, A.stUSDSV3High, ...Object.keys(ORDERS), ZERO) },
  ynETHx: { address: A.ynETHx, venues: set(A.ynETHxCurve, A.ynETHxYND, A.ynETHynETHx, A.V4, ZERO) },
  'ROY-ST-apyUSD': { address: A.ROY, venues: set(A.V4, ZERO) },
};
const LOAN = { [A.USDC.toLowerCase()]: 'USDC', [A.USDS.toLowerCase()]: 'USDS', [A.msETH.toLowerCase()]: 'msETH' };

let all;
/// Calm events that Stage 1 left open, oldest first. withCrash adds the events of the same tokens from December 3 to 5.
export async function events({ withCrash = false } = {}) {
  all ??= (async () => {
    const open = new Set(JSON.parse(readFileSync(new URL('ceiling.json', import.meta.url), 'utf8')).openEvents);
    const raw = new Map(loadRaw('scanner/data/liq-eth/results-ethereum.json').events.map((x) => [eventId('Ethereum', x.tx, x.logIndex), x]));
    const out = [];
    for (const r of loadMain()) {
      const id = idOf(r);
      const calm = open.has(id);
      if (!calm && !(r.chain === 'Ethereum' && r.calm === 'no' && Object.values(TOKENS).some((t) => t.address.toLowerCase() === r.collateral_address.toLowerCase()))) continue;
      const receipt = await ask('eth_getTransactionReceipt', [r.tx]);
      const log = receipt.logs.find((l) => Number(l.logIndex) === Number(r.log_index));
      const d = viem.decodeEventLog({ abi: LIQUIDATE, data: log.data, topics: log.topics }).args;
      const x = raw.get(id);
      if (d.id !== r.market_id || d.borrower.toLowerCase() !== x.borrower.toLowerCase()) throw new Error(`${id} does not match the receipt`);
      out.push({ id, calm, chain: r.chain, time: r.time_utc, block: Number(r.block), tx: r.tx, logIndex: Number(r.log_index), txIndex: Number(receipt.transactionIndex), market: r.market_id, collateral: { symbol: r.collateral, address: r.collateral_address }, loan: r.loan, borrower: d.borrower, caller: d.caller,
        seized: d.seizedAssets, repaid: d.repaidAssets, repaidShares: d.repaidShares, badDebt: d.badDebtAssets, delay: Number(r.delay_blocks), delayIsMinimum: r.delay_is_minimum === 'yes', bonusUsd: Number(r.bonus_usd), repaidUsd: Number(r.repaid_usd), paymentUsd: r.payment_usd === '' ? null : Number(r.payment_usd), gasUsd: Number(r.gas_usd) });
    }
    return out.sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
  })();
  return (await all).filter((e) => withCrash || e.calm);
}
export const loanName = (a) => LOAN[a.toLowerCase()];
