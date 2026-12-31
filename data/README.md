# Open data

Two tables, exported from the saved data of the studies by `scanner/open-data.js`.

| File | Rows | One row is |
| --- | ---: | --- |
| `arbitrage-gaps.csv` | 21,666 | one price gap between two pools, from the three watch runs on Base and Robinhood Chain |
| `liquidations.csv.gz` | 43,592 | one measured Morpho Blue liquidation: 41,618 on Base, 142 on Robinhood Chain, 1,832 on Ethereum |

Unpack the second one with `gunzip -k liquidations.csv.gz`, or read it directly, for example with `pandas.read_csv`.

**An empty cell means unknown or not measured. It never means 0.** A 0 was measured. Turn empty cells into missing values, not into zeros, before you add anything up.

Both files are UTF-8 with a header row. Times are UTC. Dollar amounts have at most six decimals, so less than half a millionth of a dollar shows as 0. Token names are what the token contract says, so two different tokens can share a name. Use the address.

To compare the totals with the reports, without an RPC URL:

```bash
cd scanner
npm ci
npm run check-data            # add "-- --all" to see every total
```

## arbitrage-gaps.csv

Routes with the same token and opening block count as one gap. The row shows the route with the most paper profit, or the one that lived longest when none has a price.

| Column | Unit | Meaning |
| --- | --- | --- |
| `run` | | `20 minute run`, `run3` or `run4`, as in the [report](../docs/arbitrage-study.md) |
| `chain` | | Base or Robinhood Chain |
| `time_utc` | UTC | when the watcher saved the gap. That is after it had closed and its quotes were done, so it is later than the opening |
| `open_block` | block | block in which the gap opened. Use this for the exact moment |
| `loan` | | token the trade starts and ends with |
| `token` | | token bought and sold. The part after the dot is the start of its address |
| `token_address` | | its contract |
| `buy_dex`, `sell_dex` | | short name of the exchange and fee level of the two pools |
| `buy_pool`, `sell_pool` | | the two pools. An address, or a 32 byte pool id for Uniswap V4 |
| `routes` | count | pool pairs that opened together for this token |
| `stock_token` | yes, no | the token is a tokenized stock |
| `market_session` | | US stock market: `regular` hours, `extended` (before or after them), or `closed`. For stock tokens at the opening of the gap, for other tokens at `time_utc` |
| `lifetime_blocks` | blocks | closing block minus opening block. 0 means it closed in the block it opened in |
| `reaction_blocks` | blocks | from the opening until our first quote was ready |
| `size_usd` | US dollars | best trade size found |
| `paper_profit_usd` | US dollars | profit of that trade at the end of the opening block, after gas. Negative when even the best size lost money |
| `reachable_profit_usd` | US dollars | best paper profit among the routes of the gap that stayed open for more than one block after the reaction. 0 when there was none |
| `profit_when_quoted_usd` | US dollars | the same trade, priced again at the block in which our quote was ready. Only asked when the paper profit was above zero. The reports count a loss here as 0, because nobody has to send the trade |
| `no_price_reason` | | why there is no price: `closed in the same block`, `rpc error`, or `same as a recent loser` (only in the 20 minute run, which skipped pairs that had just lost money) |
| `routes_with_rpc_error` | count | routes of this gap that lost their quote to an RPC error. The gap can still have a price from another route |

## liquidations.csv.gz

| Column | Unit | Meaning |
| --- | --- | --- |
| `chain` | | Base, Robinhood Chain or Ethereum |
| `time_utc` | UTC | time of the block |
| `block`, `tx`, `log_index` | | where the `Liquidate` event is |
| `market_id` | | Morpho Blue market |
| `collateral`, `loan` | | names of the two tokens |
| `collateral_address` | | contract of the collateral |
| `stock_collateral` | yes, no | the collateral is a tokenized stock |
| `liquidator` | | address in the event. One operator can use several |
| `repaid_usd` | US dollars | debt repaid |
| `bonus_usd` | US dollars | full bonus at the oracle price, before any cost |
| `delay_blocks` | blocks | liquidation block minus the first block at whose end the position could be liquidated. 0 means it was still healthy one block earlier |
| `delay_is_minimum` | yes, no | `yes` when the search went back as far as it could, so the real delay is longer |
| `trigger` | | what made it possible: `oracle`, `interest`, `user`, `mixed`, or `oracle came back` |
| `payment_type` | | `auction bid` on Base and Robinhood Chain, `builder` on Ethereum |
| `payment_usd` | US dollars | what the winner paid of that type. 0 means we looked and found none |
| `gas_usd` | US dollars | gas of the transaction, shared between its liquidations by repaid value |
| `kept_usd` | US dollars | profit kept after payment and gas, unsold collateral included at pool prices. This is the main count of the reports |
| `kept_unsold_usd` | US dollars | the part of it that was still collateral after the transaction, so not realized |
| `quote_profit_usd` | US dollars | profit by our own quotes one block earlier, after gas. On Base before the auction bid, on Ethereum after the builder payment |
| `profitable_delay_blocks` | blocks | liquidation block minus the first block at whose end it would have paid. 0 means it never paid before it was taken. Only measured where `quote_profit_usd` is above zero and the delay reaches the limit of the study: 1 block on Ethereum, 3 on Base, 5 on Robinhood Chain |
| `profitable_delay_profit_usd` | US dollars | profit by our quotes one block before the liquidation, when everything seized in that block with the same tokens is one sale. Measured for the same rows |
| `calm` | yes, no | `no` for December 3 to 5, 2026, the crash that the calm period leaves out |

## Limits

- **The arbitrage runs are short**: 20, 180 and 185 minutes on two days. Gaps that closed in the same block were never priced. Paper profit assumes no competition and no failed transactions.
- **Gaps that were thrown away are not in the file**, 1,535 routes whose lifetime is not known exactly. The totals that need every single route cannot be made from it either, because it holds one row per gap.
- **Kept is not realized.** What happened to unsold collateral later is not known. The reports give kept profit as a range, because nobody can tell who owns some shared addresses. The file holds the main count only.
- **Kept profit is empty** when the transaction does not show it, or when it does not fit the liquidation, or when the loan token has no price: 294 events on Base, 4 on Robinhood Chain and 254 on Ethereum.
- **Our quotes are too low for large sales**, because we only know some of the pools.
- **Not in the file:** markets whose price or loan token we could not trust, 16 self-liquidations, failed transactions, and which addresses belong to one operator. So the newcomer figures that decide the verdicts on Base and Ethereum cannot be computed from it. They are in the reports.
- Dollar values use hourly prices from DefiLlama. The main stablecoin of each chain counts as one dollar.
- An address is listed for what it did on chain. The data says nothing about who is behind it.

More in the reports: [arbitrage](../docs/arbitrage-study.md), [liquidations on Base and Robinhood Chain](../docs/liquidation-study.md), [liquidations on Ethereum](../docs/eth-liquidation-study.md).
