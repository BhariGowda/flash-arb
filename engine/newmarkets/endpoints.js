// Public endpoints without a key. The part before the dot is the chain. They are written down in the results by these names.
export const PUBLIC = {
  'ethereum.nownodes': 'https://public-eth.nownodes.io', // logs over 1,000,000 blocks
  'ethereum.mevblocker': 'https://rpc.mevblocker.io', // logs over 10,000 blocks
  'base.tenderly': 'https://base.gateway.tenderly.co', // logs over 10,000 blocks
  'base.blockmachine': 'https://rpc-base.blockmachine.io', // serves only the newest 10,000 blocks, so it was not used for the census
  'base.pocket': 'https://base.api.pocket.network', // logs over 10,000 blocks
  'robinhood.official': 'https://rpc.mainnet.chain.robinhood.com', // logs over 10,000,000 blocks
  'robinhood.blockmachine': 'https://rpc-robinhood.blockmachine.io', // the same
  'robinhood.pocket': 'https://robinhood.api.pocket.network',
};
