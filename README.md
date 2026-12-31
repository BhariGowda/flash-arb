# flash-arb

Can a newcomer earn money with flash loans on Base, Robinhood Chain or Ethereum? This repository measures two ways: arbitrage between two pools, and Morpho Blue liquidations. It is research. The scanner only reads, and no transaction was sent.

## Findings

1. **Every final verdict is NO-GO.**
2. Arbitrage: 21,666 price gaps in three runs were worth $73.95 on paper. When our quote was ready, the same trades still paid $0.08.
3. Stock tokens, the only group with a pass rule for arbitrage, still paid $0.00. The rule needed $14.30 in the last run.
4. Liquidations: on ordinary days almost all of the bonus was taken in the same block it became possible, 93.8% on Ethereum, 95.5% on Robinhood Chain and 98.6% on Base.
5. Most new liquidators earned little. In the calm period, without the crash described below, the top 25% of them starts at $18.73 a month on Base, unsold collateral included, and at $0.00 on Ethereum, realized cash only. Realized, Base gives $6.91 to $16.70.

| Strategy | Chain | Verdict | Deciding number |
| --- | --- | --- | --- |
| Arbitrage, stock tokens | Base | NO-GO | $0.00 still paid when quoted. Both chains together need $14.30 |
| Arbitrage, stock tokens | Robinhood Chain | NO-GO | $0.00, same rule |
| Liquidations | Base | NO-GO | Top 25% of newcomers starts at $18.73 a month, unsold collateral included ($6.91 to $16.70 realized), needs $300 |
| Liquidations | Robinhood Chain | NO-GO | $0.00 a month winnable without the largest event, needs more than $300 |
| Liquidations | Ethereum | NO-GO | Top 25% of newcomers starts at $0.00 a month, realized cash only, needs $300 |

**The Base liquidation verdict leaves out the crash of December 3 to 5, 2026.** That cut was made after seeing the data. With the crash included, Base passes, but only when collateral not sold in the liquidation transaction counts as profit: the top 25% of newcomers then starts at $380.53 a month. Counting only realized profit gives $147.51 to $270.45, which is under $300. What happened to the unsold collateral later is not known.

## Reports

- [Arbitrage on Base and Robinhood Chain](docs/arbitrage-study.md)
- [Liquidations on Base and Robinhood Chain](docs/liquidation-study.md)
- [Liquidations on Ethereum](docs/eth-liquidation-study.md)

## What was measured

- **Arbitrage:** runs of 20, 180 and 185 minutes on December 30 and 31, 2026. The watcher follows swap logs, quotes each gap, and prices the same trade again when the quote is ready.
- **Liquidations:** all Morpho Blue liquidations in the 60 days from October 31 to December 30, 2026 were read. Markets with a price or loan token we could not trust and self-liquidations were left out. For the rest: when it became possible, who took it, what it cost and what the winner kept.

| Left out | Markets | Events in them | Self-liquidations |
| --- | ---: | ---: | ---: |
| Base | 89 | 396 of 42,028 | 14 |
| Robinhood Chain | 13 | 67 of 209 | 0 |
| Ethereum | 22 | 69 of 1,903 | 2 |

On Base the markets left out had $2,005,530,667 repaid, not counting 14 events without a price. Of that, 86.6% is one borrower in 8 markets. These amounts rest on the prices we did not trust.

## Main limits

- The arbitrage runs are short. The last one missed the first 8 minutes after the US stock market opened.
- Gaps that closed in the same block were never priced: 4,175 of 21,666.
- In the last run RPC errors left 2.23% of the gaps that outlived their block without a price on Base, and 2.86% on Robinhood Chain. The limit was 5%, set during that run before its report was seen. Counting an error on any route gives 5.02% on Robinhood Chain, and by that stricter count the run would be inconclusive.
- Paper profit assumes no competition and no failed transactions.
- On Ethereum, winnable profit is not proven either way, because much of the collateral that stood open cannot be quoted. The verdict rests on what newcomers realized.

## Layout

| Path | What it is |
| --- | --- |
| `src/FlashArb.sol` | the flash loan contract |
| `test/` | Foundry tests |
| `scanner/` | scanner, watcher and studies, see [scanner/README.md](scanner/README.md) |
| `docs/` | the three reports |

## Install and test

Needs [Foundry](https://getfoundry.sh) and Node.js. Version 24 was used here.

```bash
git clone --recurse-submodules https://github.com/BhariGowda/flash-arb.git
cd flash-arb
forge test
cd scanner
npm ci
npm test
```

No RPC URL is needed. The fork test is skipped unless `ETH_RPC_URL` is set. It creates its own price gap, so it does not show a real opportunity.

## Reproduce

Put your own `ETH_RPC_URL`, `BASE_RPC_URL` and `ROBINHOOD_RPC_URL` in `.env` in the root folder. The commands run in `scanner/` and use the quota of your RPC provider.

```bash
WATCH_MINUTES=20 npm run watch -- --tail   # new arbitrage run
npm run gaps                               # its tables
npm run liq-study                          # Base and Robinhood Chain, run this first
npm run liq-study-eth                      # Ethereum
```

The saved data is several GB and not in the repository. A new arbitrage run gives other numbers. `npm run arb-study` needs the three saved runs. The liquidation studies read the same 60 days again and take hours. The Ethereum one needs an Alchemy URL.

## The contract

`FlashArb.sol` borrows from Morpho Blue, swaps in a cycle, repays, and reverts unless the profit is at least `minProfit`. It is unaudited, for research only, and was never deployed with real funds.

- It uses the old Uniswap V3 router struct with a `deadline`. Its V3 legs do not work with SwapRouter02, the router on Base and Robinhood Chain.
- A reverted transaction still costs gas. The minimum output of each swap is zero, and only the final profit is checked.
- The owner must only pass routers they trust.
