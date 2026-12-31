# scanner

Read-only arbitrage scanner for Ethereum, Base, Robinhood Chain and BSC. It uses no private key and sends no transactions.

```bash
npm ci
npm test
npm run scan            # all chains
npm run scan -- base    # one chain
npm run tail -- base    # small tokens, found automatically
npm run report          # summary of what was logged
npm run sizes           # best route right now at each size, $25 to $250,000
npm run watch           # Base and Robinhood Chain, driven by logs instead of polling
npm run gaps            # how long the watched gaps lived, and which ones we could have reached
npm run arb-study       # writes ../docs/arbitrage-study.md from saved runs
npm run check-data      # compares the totals of ../data with the reports, no RPC URL needed
npm run open-data       # writes ../data from saved runs and studies
npm run chart           # draws ../docs/arbitrage-chart.svg from ../data
npm run liq-study       # what past Morpho Blue liquidations left for a newcomer
npm run liq-study-eth   # the same for Ethereum
```

It reads `ETH_RPC_URL`, `BASE_RPC_URL`, `ROBINHOOD_RPC_URL` and `BSC_RPC_URL` from `../.env`.

## How it works

1. On startup it checks every token symbol and quoter on-chain, and drops anything that does not match.
2. Each round it reads all pools in one block snapshot and compares prices after swap fees.
3. If two pools cross, it finds the best trade size with each DEX's own quoter.
4. It subtracts gas and logs the gap to `data/` if anything is left.

Covers Uniswap V2/V3, Uniswap V4 pools without hooks, PancakeSwap V2/V3, SushiSwap V2 and Aerodrome/Aero concentrated pools. Settings and token lists are in `config.js`.

## Long-tail mode

`npm run tail` asks DexPaprika's free API for active but smaller pools, then keeps tokens that have two or more pools here. Each token is transferred out of and back into every pool in a simulated call (`contracts/Probe.sol`). Tokens that lose value or revert are dropped. The simulation cannot catch every trap, such as trading limits or an owner who changes the rules later.

## Watch mode

`npm run watch` finds pools the same way, takes one snapshot, then follows swap and sync logs over a websocket. Prices are updated in memory, so a log costs no RPC call. Add `-- base` for one chain, `-- --tail` for the small-token list, and `WATCH_MINUTES=10` to stop by itself.

The websocket URL is `BASE_WSS_URL` or `ROBINHOOD_WSS_URL` when set, otherwise the RPC URL with `wss`. Files go to `data/watch/`, apart from the poller's.

- **Lifetime** is the closing block minus the opening block, both from logs. Prices are compared between transactions, so half of somebody's arbitrage never looks like a gap. 0 means it closed in the block it opened in.
- **Reaction** is the newest block when our quote was ready minus the opening block.
- **Reachable** counts a gap only if its lifetime is above reaction + 1.
- **Still paid when quoted** prices the same trade again at the block where our quote was ready. A route can stay a hair above zero after somebody took the profit, which makes its lifetime look long, so trust this number over reachable when they disagree. A gap without that second price is counted apart with its paper profit, never as $0.
- The list of the largest gaps shows the best route of each gap. `reachable` is about that route, `reachable $, any route` is the best reachable route of the same gap.
- Gaps that were open before the snapshot, or during a lost connection, are not measured. About one block in twenty has a log that arrives late, and gaps of that pair are thrown away too. Gaps still open at the end are not counted either. The report compares the ones thrown away with the ones kept.
- Every gap that outlives its opening block is sized. One that closes inside it cannot be, because the quoter only sees the end of a block. The report counts the gaps without a quote by reason. (`scan` and `tail` still size at most three routes per pair and skip recent losers for a minute.)

### Compute units

Alchemy bills 0.04 CU per byte of logs, about 40 CU per log, and 26 CU per `eth_call`. `DAILY_CU_BUDGET` (default 900000, shared by all chains, UTC day) warns at 80 percent and stops at 100. From 80 percent on, stock tokens are sized first, and from 95 percent on only they are. Only this program is counted, not a poller running next to it.

Every pool is watched, and the watcher stops as soon as the budget is used. Both tail lists together cost about 60 million CU a day at a normal pace, so the default budget lasts roughly 20 minutes. Use short runs at different hours: `WATCH_MINUTES=20 npm run watch -- --tail`. The count is kept in `data/watch/cu.json`, so a second run on the same day only gets what is left.

`-- --fit` runs all day instead. It drops the busiest pools until each chain fits in its share of the budget, and prints which ones. Quiet pools cost almost nothing, so dropping those would not help. The catch is that the pools left over rarely move, so it sees very few gaps.

### Known gaps in the measurement

Aerodrome CL fees move by several bps within minutes, often without a log. They are read every 10 seconds (every five minutes with `--fit`), so a crossing near zero on such a pool can still be off by a fraction of a bp and its lifetime is not exact. Gaps on other pools are not affected. The sizing always uses the real quoter. Stock tokens are recognised by `oraclePaused()`, or by `uiMultiplier()` on Base unless the symbol starts with `cb`. The NYSE holiday list ends in 2028.

## Liquidation study

`npm run liq-study` reads the last 60 days of Morpho Blue liquidations on Base and Robinhood Chain and writes `../docs/liquidation-study.md`. Add `-- base` for one chain and `-- --minutes=30` to stop early. Largest events go first, and every answer is cached in `data/liq/`, so a second run costs nothing. `-- --report` only writes the document again from saved results. Most Base calls use public endpoints. `DAILY_CU_BUDGET` caps the Alchemy part (default 200000 here). Run one chain at a time, the counter is shared.

## Limits

Profit is a paper number. It assumes nobody else takes the trade, no builder tip and no failed transactions. Gas is an estimate, the stablecoin is treated as $1, and tokens with transfer taxes will look better than they are. Two-pool routes only.
