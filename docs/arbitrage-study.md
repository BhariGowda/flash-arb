# Do price gaps between pools pay on Base and Robinhood Chain?

Read-only measurement of two-pool arbitrage, on the tokens that the automatic search of the scanner found, stock tokens included. Written by `npm run arb-study` from saved watch runs. No transaction was sent.

**Stock tokens: NO-GO on both chains.** The rule needs at least $14.30 still paid when quoted. The result is $0.00.

Over all three runs the watcher saw 21,666 gaps. On paper they were worth $73.95. By the time our quote was ready, the same trades still paid $0.08.

## The runs

| Run | Day | UTC | New York | Minutes | US stock market |
| --- | ---: | ---: | ---: | ---: | ---: |
| 20 minute run | 2026-12-30 | 17:18 to 17:38 | 12:18 to 12:38 | 20 | regular hours |
| run3 | 2026-12-31 | 07:54 to 10:54 | 02:54 to 05:54 | 180 | closed, pre-market from 04:00 New York time |
| run4 | 2026-12-31 | 14:38 to 17:43 | 09:38 to 12:43 | 185 | regular hours |

Both chains were watched at the same time in every run.

## Terms

- **Gap**: buying in one pool and selling in another pays after swap fees, before gas and before the trade moves the price. Routes with the same token and opening block count as one gap.
- **On paper**: profit of the best trade at the end of the block in which the gap opened, after gas.
- **Reaction**: blocks between the opening and the moment our quote was ready.
- **Reachable**: paper profit of routes that stayed open for more than one block after the reaction.
- **Still paid when quoted**: the same trade, priced again at the block in which our quote was ready. This is the number that counts. A route can stay a hair above zero after somebody took the profit, and then it looks reachable without paying.

## Results

| Run | Chain | Gaps | Closed in the same block | Profitable on paper | Paper profit | Reachable | Still paid when quoted, measured | Median reaction, blocks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 minute run | Base | 428 | 114 | 12 | $0.26 | $0.07 | $0.00 | 1 |
| 20 minute run | Robinhood Chain | 260 | 45 | 7 | $0.35 | $0.00 | $0.00 | 4 |
| run3 | Base | 4,156 | 776 | 259 | $4.25 | $0.49 | $0.04 | 2 |
| run3 | Robinhood Chain | 1,535 | 181 | 38 | $4.34 | $0.12 | $0.00 | 3 |
| run4 | Base | 9,637 | 2,267 | 440 | $19.85 | $2.58 | $0.05 | 2 |
| run4 | Robinhood Chain | 5,650 | 792 | 68 | $44.89 | $0.70 | $0.00 | 4 |
| **Total** |  | **21,666** | **4,175** | **824** | **$73.95** | **$3.95** | **$0.08** |  |

The rows of the last money column add up to $0.09 because each one is rounded. The exact sum is $0.083.

The largest gap on paper was $22.54, on Robinhood Chain in run4, block 150627457. It lived 1 block and our quote took 5. At that point the same trade lost $21.62. It alone is 30.5% of all paper profit.

"Still paid" follows the route that was best on paper. Taking the best route at the moment of the quote instead gives $0.14 for all runs, and $0.05 on Base and $0.00 on Robinhood Chain in run4.

**Second quotes.** 0 of the 824 gaps that paid on paper have no price at the reaction block. On paper those were worth $0.00. So "still paid when quoted" is measured for every one of them, and no missing quote was counted as zero.

### What is not known

| Run | Chain | Gaps counted | No price at all | of which closed in the same block | of which RPC error | RPC error on at least one route | Profitable on paper | of which no second quote | Their paper profit | Still paid when quoted, measured |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| run3 | Base | all | 786 | 776 | 10 | 24 | 259 | 0 | $0.00 | $0.04 |
| run3 | Base | stock tokens | 7 | 6 | 1 | 1 | 0 | 0 | $0.00 | $0.00 |
| run3 | Robinhood Chain | all | 196 | 181 | 15 | 27 | 38 | 0 | $0.00 | $0.00 |
| run3 | Robinhood Chain | stock tokens | 32 | 30 | 2 | 2 | 13 | 0 | $0.00 | $0.00 |
| run4 | Base | all | 2,431 | 2,267 | 164 | 309 | 440 | 0 | $0.00 | $0.05 |
| run4 | Base | stock tokens | 6 | 4 | 2 | 2 | 6 | 0 | $0.00 | $0.00 |
| run4 | Robinhood Chain | all | 931 | 792 | 139 | 244 | 68 | 0 | $0.00 | $0.00 |
| run4 | Robinhood Chain | stock tokens | 184 | 178 | 6 | 10 | 14 | 0 | $0.00 | $0.00 |

A gap without any price is not a gap worth $0. Its profit is unknown. In run4 that is 2 stock-token gaps on Base and 6 stock-token gaps on Robinhood Chain that outlived their block and hit an RPC error, and nothing in the data limits what they were worth.

### Stock tokens

| Run | Chain | US stock market | Gaps | Closed in the same block | Profitable on paper | Paper profit | Reachable | Still paid when quoted, measured |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 minute run | Base | regular hours | 2 | 0 | 0 | $0.00 | $0.00 | $0.00 |
| 20 minute run | Robinhood Chain | regular hours | 12 | 8 | 1 | $0.02 | $0.00 | $0.00 |
| run3 | Base | market closed | 8 | 3 | 0 | $0.00 | $0.00 | $0.00 |
| run3 | Base | pre-market | 19 | 3 | 0 | $0.00 | $0.00 | $0.00 |
| run3 | Robinhood Chain | market closed | 35 | 6 | 6 | $1.32 | $0.01 | $0.00 |
| run3 | Robinhood Chain | pre-market | 75 | 24 | 7 | $0.32 | $0.00 | $0.00 |
| run4 | Base | regular hours | 61 | 4 | 6 | $0.65 | $0.15 | $0.00 |
| run4 | Robinhood Chain | regular hours | 531 | 178 | 14 | $13.18 | $0.09 | $0.00 |

## The rule and the verdict

**Set before run4.** Stock tokens on both chains need at least $14.30 still paid when quoted, without the largest gap. That is $300 a month over 21 trading days.

**Set during run4, before its report was seen.** A fail is inconclusive if more than 5% of the "gaps that outlived their opening block and have NO PRICE because of rpc error", or if the median reaction is above 5 blocks on Base or 10 on Robinhood Chain. These two limits were added while the run was going, so they are weaker evidence than a rule fixed in advance.

| run4 | Stock tokens, still paid | Without the largest gap | Gaps that outlived their block and got no price because of an RPC error | Median reaction, blocks | Is the fail conclusive? |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base | $0.00 | $0.00 | 2.2% (164 of 7,370) | 2, limit 5 | yes |
| Robinhood Chain | $0.00 | $0.00 | 2.9% (139 of 4,858) | 4, limit 10 | yes |

**A stricter way of counting gives another answer.** The rule counts gaps without any price. A gap can also lose some of its routes to an error and still get a price from the others. Both ways, against the same 5% limit:

| run4, share of the gaps that outlived their block | Base | Robinhood Chain |
| --- | ---: | ---: |
| No price because of an RPC error, the rule | 2.23% (164 of 7,370) | 2.86% (139 of 4,858) |
| RPC error on at least one route, stricter | 4.19% (309 of 7,370) | 5.02% (244 of 4,858) |

**By the stricter count run4 would be inconclusive**, because Robinhood Chain is over the limit. The rule as it was set decides, and the limit was not changed.

**Missing second quotes cannot change the result.** If every stock-token gap without a second quote had still paid its full paper profit, the sum without the largest gap would be $0.00, against $14.30.

**NO-GO.** $0.00 is under $14.30, and by the rule as it was set neither chain is over a limit that would make the fail inconclusive. run4 is about half a trading day, but zero is also under half of the limit.

## Limits

- **run4 missed the first 8 minutes after the open** and stopped before the close. It covers 185 of the 390 minutes of regular trading, on one day. What happened at the open is not known.
- **run4 was slowed by HTTP 429 answers from the RPC provider.** The saved data says only "rpc error", without the code. On Base the heartbeats count 440 errors in 34 separate minutes between 14:50 and 16:53 UTC. The slowest quote there took 442 blocks, for a gap written at 16:32 UTC, and 24.7% of the priced gaps were quoted later than 5 blocks. On Robinhood Chain the heartbeats count 303 errors in 31 separate minutes between 14:50 and 16:53 UTC. The slowest quote there took 536 blocks, for a gap written at 16:31 UTC, and 19.7% of the priced gaps were quoted later than 10 blocks. The median over the whole run was 2 and 4 blocks.
- **Gaps that closed in the same block were never priced**: 4,175 of 21,666. The quoter only sees the end of a block. A bot that waits for the finished block, like this one, is too late for them.
- **Paper profit assumes no competition and no failed transactions.** It is not income.
- **328 gaps that outlived their block have no price because of an RPC error.** Where only some routes of a gap failed, the best of the others was used, so its profit can be too low. The 20 minute run used an older version that also skipped 173 gaps on purpose, because the same pair had just lost money, so its totals are too low.
- **1,535 routes were thrown away while still open**, because a fee changed, a log arrived late or the run ended. Their lifetime is not known exactly. They are in no total.
- Only routes over two pools, only tokens the search found, and only pools without hooks. Gas is an estimate and the stablecoins count as one dollar.
- Three runs on two days are a small sample. The result says what these runs saw, not that a gap can never pay.

## How to repeat it

One row for every gap is in [data/arbitrage-gaps.csv](../data/arbitrage-gaps.csv). `npm run check-data` in `scanner/` adds it up and compares the totals with this document. The saved runs themselves, with every single route, are not part of the repository. A new measurement works like this and will give other numbers:

```bash
cd scanner
WATCH_MINUTES=20 npm run watch -- --tail   # needs RPC URLs and uses their quota
npm run gaps                               # tables for data/watch
```

`npm run arb-study` writes this document again. It needs the saved runs in `scanner/data/watch`, `scanner/data/run3` and `scanner/data/run4`.
