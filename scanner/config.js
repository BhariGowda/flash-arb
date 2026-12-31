// Token symbols are checked on-chain at startup. A wrong address is dropped with a warning.
// To hunt long-tail pairs, add tokens here: that is where less competition is.
const uniV3 = (factory, quoter) => ({ name: 'uni-v3', type: 'v3', factory, quoter, tiers: [100, 500, 3000, 10000] });
const aeroCl = (name, factory, quoter) => ({ name, type: 'cl', factory, quoter, tiers: [1, 10, 50, 100, 200, 2000] });
// Aero, the 2026 merger of Aerodrome and Velodrome. One quoter address on every chain.
const aeroNew = (factory) => ({ name: 'aero', type: 'meta', factory, quoter: '0x1dDfeC5058180C207F55BB77D95AcDd0d8227868', tiers: [1, 10, 50, 100, 150, 200, 250] });
// Standard Uniswap V4 pools without hooks. Pools with hooks can change fees mid-swap, so they are left out.
const uniV4 = (manager, view, quoter) => ({ name: 'uni-v4', type: 'v4', manager, view, quoter, tiers: [[100, 1], [500, 10], [3000, 60], [10000, 200]] });
const cakeV3 = {
  name: 'cake-v3', type: 'v3', tiers: [100, 500, 2500, 10000],
  factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
  quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
};

export const chains = {
  ethereum: {
    chainId: 1,
    paprika: 'ethereum', // network name on DexPaprika
    rpcEnv: 'ETH_RPC_URL',
    native: 'WETH',
    stable: 'USDC',
    l1Fee: false,
    blockMs: 12_000, // no point polling faster than blocks arrive
    tokens: {
      WETH: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      USDC: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      WBTC: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
      cbBTC: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
      wstETH: '0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0',
      LINK: '0x514910771AF9Ca656af840dff83E8264EcF986CA',
      UNI: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984',
      AAVE: '0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9',
      PEPE: '0x6982508145454Ce325dDbE47a25d4ec3d2311933',
      SHIB: '0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE',
      LDO: '0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32',
      CRV: '0xD533a949740bb3306d119CC777fa900bA034cd52',
      ENA: '0x57e114B691Db790C35207b2e685D4A43181e6061',
      ONDO: '0xfAbA6f8e4a5E8Ab82F62fe7C39859FA577269BE3',
    },
    venues: [
      uniV4('0x000000000004444c5dc75cB358380D2e3dE08A90', '0x7fFE42C4a5DEeA5b0feC41C94C136Cf115597227', '0x99bd42B2B22e531f283b7F8a86dFf631EB16A9D1'),
      uniV3('0x1F98431c8aD98523631AE4a59f267346ea31F984', '0x61fFE014bA17989E743c5F6cB21bF9697530B21e'),
      cakeV3,
      { name: 'uni-v2', type: 'v2', factory: '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f', feePpm: 3000 },
      { name: 'sushi-v2', type: 'v2', factory: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac', feePpm: 3000 },
    ],
  },
  base: {
    chainId: 8453,
    paprika: 'base', // network name on DexPaprika
    rpcEnv: 'BASE_RPC_URL',
    native: 'WETH',
    stable: 'USDC',
    l1Fee: true, // OP-stack chains also charge an L1 data fee
    tokens: {
      WETH: '0x4200000000000000000000000000000000000006',
      USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      cbBTC: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
      cbETH: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22',
      wstETH: '0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452',
      AERO: '0x940181a94A35A4569E4529A3CDfB74e38FD98631',
      VIRTUAL: '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b',
      DEGEN: '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed',
      BRETT: '0x532f27101965dd16442E59d40670FaF5eBB142E4',
      TOSHI: '0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4',
      MORPHO: '0xBAa5CC21fd487B8Fcc2F632f3F4E8D37262a0842',
    },
    venues: [
      uniV4('0x498581fF718922c3f8e6A244956aF099B2652b2b', '0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71', '0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47'),
      aeroNew('0x9CB220581b91b0C83223012FE69688b92aD07a76'),
      uniV3('0x33128a8fC17869897dcE68Ed026d694621f6FDfD', '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a'),
      cakeV3,
      { name: 'uni-v2', type: 'v2', factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6', feePpm: 3000 },
      { name: 'aero', type: 'aero', factory: '0x420DD381b31aEf6683db6B902084cB0FFECe40Da' },
      // Aerodrome has three concentrated-liquidity deployments, newest last.
      aeroCl('aero-cl1', '0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A', '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0'),
      aeroCl('aero-cl2', '0xaDe65c38CD4849aDBA595a4323a8C7DdfE89716a', '0x3d4C22254F86f64B7eC90ab8F7aeC1FBFD271c6C'),
      aeroCl('aero-cl3', '0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef', '0x514c8B5f54112481E28028F1166Bd78501089259'),
    ],
  },
  robinhood: {
    chainId: 4663,
    paprika: 'robinhood', // network name on DexPaprika
    rpcEnv: 'ROBINHOOD_RPC_URL',
    publicRpc: 'https://rpc.mainnet.chain.robinhood.com', // rate limited, used only if the variable is missing
    native: 'WETH',
    stable: 'USDG',
    l1Fee: false,
    arbitrum: true, // block.number inside a contract is Ethereum's block here, so ask the RPC instead
    tokens: {
      WETH: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
      USDG: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    },
    venues: [
      uniV4('0x8366a39CC670B4001A1121B8F6A443A643e40951', '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b', '0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94'),
      uniV3('0x1f7d7550B1b028f7571E69A784071F0205FD2EfA', '0x33e885eD0Ec9bF04EcfB19341582aADCb4c8A9E7'),
      { name: 'uni-v2', type: 'v2', factory: '0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f', feePpm: 3000 },
      aeroNew('0xc63d7338c178e805c544B8f897066bD3BBcBE136'),
    ],
  },
  bsc: {
    chainId: 56,
    paprika: 'bsc', // network name on DexPaprika
    rpcEnv: 'BSC_RPC_URL',
    native: 'WBNB',
    stable: 'USDT',
    l1Fee: false,
    tokens: {
      WBNB: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
      USDT: '0x55d398326f99059fF775485246999027B3197955',
      USDC: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
      BTCB: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c',
      ETH: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
      Cake: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
      XRP: '0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE',
      DOGE: '0xbA2aE424d960c26247Dd6c32edC70B295c744C43',
      ADA: '0x3EE2200Efb3400fAbB9AacF31297cBdD1d435D47',
      LINK: '0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD',
    },
    venues: [
      uniV4('0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF', '0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4', '0x95C086d7fE28AdD842ee220fef225a777474d781'),
      uniV3('0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7', '0x78D78E420Da98ad378D7799bE8f4AF69033EB077'),
      cakeV3,
      { name: 'cake-v2', type: 'v2', factory: '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73', feePpm: 2500 },
      { name: 'uni-v2', type: 'v2', factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6', feePpm: 3000 },
    ],
  },
};

export const settings = {
  intervalMs: Number(process.env.INTERVAL_MS || 5000),
  minPoolUsd: Number(process.env.MIN_POOL_USD || 2000), // loan-side balance a pool needs to be watched
  maxTradeUsd: 100_000,
  minTradeUsd: 25,
  gasUnits: 450_000n, // flash loan plus two swaps, rough
  flashFeeBps: 0, // Morpho on Base is free. Change this if your lender charges.
  tail: { minLiquidityUsd: 10_000, minVolumeUsd: 5_000, maxVolumeUsd: 3_000_000, maxTokens: 150 }, // what --tail looks for
  rediscoverMs: 60 * 60 * 1000,
  watch: { // npm run watch only
    chains: ['base', 'robinhood'],
    maxTradeUsd: 250_000,
    dailyCu: Number(process.env.DAILY_CU_BUDGET || 900_000), // Alchemy's free tier is 30M a month
    holdMs: 40, // wait this long after a block's last log. Most blocks arrive within 1 ms
    feeRefreshMs: 5 * 60 * 1000, // all dynamic fees, and a check that no log was missed
    clFeeMs: 10_000, // Aerodrome CL fees, not with --fit
    fitAfterMs: 60_000, // with --fit: first look at how much each pool costs
    fitEveryMs: 2 * 60 * 1000,
    settleMs: 3000, // a closed gap is written after this pause, in case its block is removed
    sizers: 4, // gaps sized at the same time per chain
    stockFirstAt: 0.8, // from this part of the daily budget on, stock tokens are sized first
    stockOnlyAt: 0.95, // and from here on nothing else is
  },
};
