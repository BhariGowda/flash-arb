// Token symbols are checked on-chain at startup. A wrong address is dropped with a warning.
// To hunt long-tail pairs, add tokens here: that is where less competition is.
const uniV3 = (factory, quoter) => ({ name: 'uni-v3', type: 'v3', factory, quoter, tiers: [100, 500, 3000, 10000] });
const aeroCl = (name, factory, quoter) => ({ name, type: 'cl', factory, quoter, tiers: [1, 10, 50, 100, 200, 2000] });
const cakeV3 = {
  name: 'cake-v3', type: 'v3', tiers: [100, 500, 2500, 10000],
  factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
  quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
};

export const chains = {
  ethereum: {
    chainId: 1,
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
      uniV3('0x1F98431c8aD98523631AE4a59f267346ea31F984', '0x61fFE014bA17989E743c5F6cB21bF9697530B21e'),
      cakeV3,
      { name: 'uni-v2', type: 'v2', factory: '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f', feePpm: 3000 },
      { name: 'sushi-v2', type: 'v2', factory: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac', feePpm: 3000 },
    ],
  },
  base: {
    chainId: 8453,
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
  bsc: {
    chainId: 56,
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
  rediscoverMs: 60 * 60 * 1000,
};
