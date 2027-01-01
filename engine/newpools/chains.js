// Where everything is, which blocks are read and the rules of the study. The window blocks are the ones of the published studies.
export const WINDOW = { from: '2026-10-31T18:00:00Z', to: '2026-12-30T18:00:00Z', crash: ['2026-12-03', '2026-12-04', '2026-12-05'], calmDays: 57 };
export const ZERO = '0x0000000000000000000000000000000000000000';
export const DYNAMIC_FEE = 0x800000; // the flag of a V4 pool whose fee is set by its hook
export const CHAINS = {
  base: {
    name: 'Base', id: 8453, first: 53_340_127, last: 77_316_121, wait: 3, scan: { endpoint: 'base.tenderly', size: 10_000, logs: 'base.pocket', older: 'base.thirdweb' }, // logs, older: the nodes for the first swaps and for the older V4 pools, one for each list. base.tenderly refused them from 2027-01-01 18:17 UTC on
    manager: '0x498581ff718922c3f8e6a244956af099b2652b2b', view: '0xa3c0c9b65bad0b08107aa264b0f3db444b867a71',
    weth: '0x4200000000000000000000000000000000000006',
    quotes: {
      '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': { symbol: 'USDC', decimals: 6, usd: 1 },
      '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2': { symbol: 'USDT', decimals: 6, usd: 1 },
      '0x4200000000000000000000000000000000000006': { symbol: 'WETH', decimals: 18 },
      [ZERO]: { symbol: 'ETH', decimals: 18 },
    },
  },
  robinhood: {
    name: 'Robinhood Chain', id: 4663, first: 102_744_124, last: 149_950_498, wait: 5, scan: { endpoint: 'robinhood.official', size: 100_000 },
    manager: '0x8366a39cc670b4001a1121b8f6a443a643e40951', view: '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b',
    weth: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
    quotes: {
      '0x5fc5360d0400a0fd4f2af552add042d716f1d168': { symbol: 'USDG', decimals: 6, usd: 1 },
      '0x0bd7d308f8e1639fab988df18a8011f41eacad73': { symbol: 'WETH', decimals: 18 },
      [ZERO]: { symbol: 'ETH', decimals: 18 },
    },
  },
};
