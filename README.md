# flash-arb

Atomic two-DEX arbitrage funded by a Morpho Blue flash loan. The transaction reverts unless profit is at least `minProfit`.

## Run

```bash
git init
forge install foundry-rs/forge-std
forge test -vv
ETH_RPC_URL=<your rpc> forge test --match-test test_forkArb -vv
```

The unit tests use mock pools. The fork test uses real mainnet contracts, but it creates the price gap itself.

## Limits

Unaudited. Reverted transactions still cost gas in the public mempool. Per-leg minimums are zero, so set `minProfit` above gas and submit privately. The owner must only pass routers they trust.
