# flash-lab

[![tests](https://github.com/BhariGowda/flash-lab/actions/workflows/test.yml/badge.svg)](https://github.com/BhariGowda/flash-lab/actions/workflows/test.yml)

Research on whether a newcomer can earn money with flash loans on Base, Robinhood Chain or Ethereum, by arbitrage between two pools or by liquidations on Morpho Blue and Euler V2.

**The answer was no.** In three runs we saw 21,666 price gaps worth $73.95 on paper. When our quote was ready, the same trades still paid $0.08. The scanner only reads, and no transaction was sent.

![Bar chart. What 21,666 price gaps were worth, all three runs together: on paper $73.95, reachable $3.95, still paid when quoted $0.08.](docs/arbitrage-chart.svg)

| Strategy | Chain | Verdict | Deciding number |
| --- | --- | --- | --- |
| Arbitrage, stock tokens | Base | NO-GO | $0.00 still paid when quoted. Both chains together need $14.30 |
| Arbitrage, stock tokens | Robinhood Chain | NO-GO | $0.00, same rule |
| Liquidations | Base | NO-GO | Top 25% of newcomers starts at $18.73 a month, unsold collateral included ($6.91 to $16.70 realized), needs $300 |
| Liquidations | Robinhood Chain | NO-GO | $0.00 a month winnable without the largest event, needs more than $300 |
| Liquidations | Ethereum | NO-GO | Top 25% of newcomers starts at $0.00 a month, realized cash only, needs $300 |
| Liquidations, hard-to-sell collateral | Ethereum | NO-GO | 1 of 125 would have paid, $1.19 |
| Liquidations, new markets | Morpho on three chains, Euler V2 on two | NO-GO | Bonus of at most $0.10 a month on Morpho and none on Euler, before costs. Needs $300 |
| Arbitrage, new Uniswap V4 pools | Base and Robinhood Chain | INCONCLUSIVE | $13.71 a month measured, needs more than $300. 887 pools could not be settled |

NO-GO means the result missed our bar of $300 a month. INCONCLUSIVE means the measured profit missed the bar, but pools we could not measure might have changed the result. $14.30 is that bar for one trading session, $300 spread over 21 trading days.

Stock tokens were the only group with a pass rule for arbitrage. The liquidation numbers are for the calm period, [without the crash of December 3 to 5](#the-crash-on-base). Only the one in the row for Robinhood Chain alone covers all 60 days.

## What you can use here

- **[Open data](data/README.md)**: every one of the 21,666 gaps and 43,592 measured liquidations as CSV, with all columns explained.
- **[The watcher](scanner/README.md#watch-mode)**: follows swap logs on Base and Robinhood Chain and measures how long gaps live and what they still pay.
- **[The liquidation study code](scanner/README.md#liquidation-study)**: reads past Morpho Blue liquidations and works out when each became possible, what the winner paid and what they kept.
- **[The flash loan contract](src/FlashArb.sol)**: borrows from Morpho Blue, swaps in a cycle and repays. [Read the warning first](#the-contract).
- **[FlashEngine](engine/README.md)**: unaudited research code, never deployed. A flash loan executor for Morpho Blue and Uniswap V4 with every check left in. It uses 14.9% less gas than FlashArb on the same trade, which missed our target of 20%, and it does not change the NO-GO results.

## What we learned

1. **Price the same trade twice.** The largest gap showed $22.54 on paper. Our quote took 5 blocks, and by then the trade lost $21.62.
2. **Many gaps are gone before a quote can start.** 4,175 of the 21,666 closed in the block they opened in. In the last run our median reaction was 2 blocks on Base and 4 on Robinhood Chain.
3. **Stock tokens looked better on paper, not in practice.** In the last run they showed $13.18 on Robinhood Chain and $0.65 on Base, during regular US market hours. Both still paid $0.00 when quoted.
4. **A liquidation bonus is mostly decided within one block.** On calm days 93.8% of the bonus was taken in the same block it became possible on Ethereum, 95.5% on Robinhood Chain and 98.6% on Base.
5. **The bonus is not the profit.** On calm days, payments to block builders were 87.2% of the bonus on Ethereum, and auction bids were 75.7% on Base. Some builder payments may also cover other trades in the same transaction, so 87.2% is not a clean share of the bonus. On Base, $1,206,344 of the $1,372,963 newcomers kept before failed transactions was collateral they had not sold in the liquidation transaction.
6. **Look at what one event does to an average.** Winnable profit on Base was $7,797 a month on calm days, $3,790 without the largest event, and $448.98 without the best remaining minute too.

## How the watcher works

```mermaid
flowchart LR
    A[Swap logs] --> B[Update pool prices<br/>in memory]
    B --> C{Do two pools cross<br/>after fees?}
    C -- yes --> D{Still open when<br/>the block ends?}
    D -- no --> E[Count it,<br/>no price]
    D -- yes --> F[Quote the best size]
    F -- pays on paper --> G[Price the same trade<br/>at the newest block]
    E --> H[Save the gap]
    F -- does not pay --> H
    G --> H
```

## The crash on Base

**The Base liquidation verdict leaves out the crash of December 3 to 5, 2026.** That cut was made after seeing the data. With the crash included, Base passes, but only when collateral not sold in the liquidation transaction counts as profit: the top 25% of newcomers then starts at $380.53 a month. Counting only realized profit gives $147.51 to $270.45, which is under $300. What happened to the unsold collateral later is not known.

## Main limits

- The arbitrage runs are short: 20, 180 and 185 minutes on December 30 and 31, 2026. The last one missed the first 8 minutes after the US stock market opened.
- Gaps that closed in the same block were never priced.
- In the last run RPC errors left 2.23% of the gaps that outlived their block without a price on Base, and 2.86% on Robinhood Chain. The limit was 5%, set during that run before its report was seen. Counting an error on any route gives 5.02% on Robinhood Chain, and by that stricter count the run would be inconclusive.
- Paper profit assumes no competition and no failed transactions.
- The liquidations cover 60 days, October 31 to December 30, 2026. Markets with a price or loan token we could not trust were left out: 89 on Base, 13 on Robinhood Chain and 22 on Ethereum. The ones on Base had $2,005,530,667 repaid, at prices we did not trust and without 14 events that have no price. 86.6% of it is one borrower in 8 markets.
- On Ethereum, winnable profit is not proven either way, because much of the collateral that stood open cannot be quoted. The verdict rests on what newcomers realized.

## Reports

- [Arbitrage on Base and Robinhood Chain](docs/arbitrage-study.md)
- [Liquidations on Base and Robinhood Chain](docs/liquidation-study.md)
- [Liquidations on Ethereum](docs/eth-liquidation-study.md)
- [Selling hard-to-sell collateral](engine/unwind/STUDY.md): 125 liquidations that stood open, one would have paid, $1.19, NO-GO.
- [Liquidations in new markets](engine/newmarkets/STUDY.md)
- [Arbitrage in new Uniswap V4 pools](engine/newpools/STUDY.md): 53,875 pools without their own hook, $62.48 simulated in 60 days, INCONCLUSIVE.

## Install and test

Needs [Foundry](https://getfoundry.sh) and Node.js. Version 24 was used here. No RPC URL is needed.

```bash
git clone --recurse-submodules https://github.com/BhariGowda/flash-lab.git
cd flash-lab
forge test
cd scanner
npm ci
npm test
npm run check-data   # adds up the open data and compares it with the reports
```

The fork test of `FlashArb` is skipped unless `ETH_RPC_URL` is set. It creates its own price gap, so it does not show a real opportunity. The fork tests of FlashEngine are skipped unless `BASE_RPC_URL` is set.

## Reproduce

Put your own `ETH_RPC_URL`, `BASE_RPC_URL` and `ROBINHOOD_RPC_URL` in `.env` in the root folder. The commands run in `scanner/` and use the quota of your RPC provider.

```bash
WATCH_MINUTES=20 npm run watch -- --tail   # new arbitrage run
npm run gaps                               # its tables
npm run liq-study                          # Base and Robinhood Chain, run this first
npm run liq-study-eth                      # Ethereum
```

A new arbitrage run gives other numbers. The liquidation studies read the same 60 days again and take hours. The Ethereum one needs an Alchemy URL. The raw saved data is several GB and not in the repository, and `npm run arb-study` and `npm run open-data` need it.

## The contract

`FlashArb.sol` borrows from Morpho Blue, swaps in a cycle, repays, and reverts unless the profit is at least `minProfit`. **It is unaudited, for research only, and was never deployed with real funds.**

- It uses the old Uniswap V3 router struct with a `deadline`. Its V3 legs do not work with SwapRouter02, the router on Base and Robinhood Chain.
- A reverted transaction still costs gas. The minimum output of each swap is zero, and only the final profit is checked.
- The owner must only pass routers they trust.

## License

[MIT](LICENSE). The submodule `lib/forge-std` has its own license, MIT or Apache 2.0.
