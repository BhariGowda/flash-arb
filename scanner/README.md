# scanner

Read-only arbitrage scanner for Ethereum, Base and BSC. It uses no private key and sends no transactions.

```bash
npm ci
npm test
npm run scan            # all chains
npm run scan -- base    # one chain
npm run report          # summary of what was logged
npm run sizes           # best route right now at each size, $25 to $250,000
```

It reads `ETH_RPC_URL`, `BASE_RPC_URL` and `BSC_RPC_URL` from `../.env`.

## How it works

1. On startup it checks every token symbol and quoter on-chain, and drops anything that does not match.
2. Each round it reads all pools in one block snapshot and compares prices after swap fees.
3. If two pools cross, it finds the best trade size with each DEX's own quoter.
4. It subtracts gas and logs the gap to `data/` if anything is left.

Covers Uniswap V2/V3, PancakeSwap V2/V3, SushiSwap V2 and Aerodrome. Settings and token lists are in `config.js`.

## Limits

Profit is a paper number. It assumes nobody else takes the trade, no builder tip and no failed transactions. Gas is an estimate, the stablecoin is treated as $1, and tokens with transfer taxes will look better than they are. Two-pool routes only, no Uniswap V4.
