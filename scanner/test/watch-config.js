// Two V2 pools on the mock node, with short timers.
import { USDC, WETH } from './mock-node.js';

const v2 = (name, factory) => ({ name, type: 'v2', factory, feePpm: 3000 });
export const chains = {
  base: {
    chainId: 8453, rpcEnv: 'MOCK_RPC_URL', native: 'WETH', stable: 'USDC', l1Fee: false, tokens: { WETH, USDC },
    venues: [v2('dex-a', '0x000000000000000000000000000000000000fa01'), v2('dex-b', '0x000000000000000000000000000000000000fb01')],
  },
};
export const settings = {
  intervalMs: 50, minPoolUsd: 1, maxTradeUsd: 100_000, minTradeUsd: 25, gasUnits: 450_000n, flashFeeBps: 0, rediscoverMs: 3_600_000, tail: {},
  watch: { chains: ['base'], maxTradeUsd: 250_000, dailyCu: Number(process.env.DAILY_CU_BUDGET || 1e9), holdMs: 15, feeRefreshMs: 3_600_000, clFeeMs: 3_600_000, fitAfterMs: 3_600_000, fitEveryMs: 3_600_000, settleMs: 30, sizers: 4, stockFirstAt: 0.8, stockOnlyAt: 0.95 },
};
