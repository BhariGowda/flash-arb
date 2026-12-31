# Could a new Morpho Blue liquidator earn $300 a month on Ethereum?

Read-only study of the liquidations between 2026-10-31 18:00 and 2026-12-30 18:00 UTC (60 days). Written by `npm run liq-study-eth`. The calm period is that window without December 3 to 5, 2026 (57 days). December 3 to 5 was cut out after the Base data had been read and showed that the crash held most of the profit there. The limits below were written down before the Ethereum results were known, with that cut already in them. One status, NOT PROVEN for winnable profit that hangs on unquoted collateral, was added after the results were known.

**Ethereum: NO-GO.** Not proven: winnable profit without the largest event and the best remaining minute is $0.25 a month (needs more than $300). The number only covers what we can quote. 269 of the 336 calm liquidations that stood open for a block or more are in collateral we cannot quote, so we do not know whether anybody could have sold it at a profit. Holds at the low end, fails at the high end: the top 3 operators hold 79.3% by our quotes, 85.8% to 91.5% of the profit kept on chain and 65.0% of the gross bonus (the highest must be under 90%). The gate uses the low end. Fails: the top 25% of all 144 independent newcomers starts at $0.00 a month, realized, after failed gas (needs at least $300).

| Final gate, calm period | Result | Status |
| --- | ---: | ---: |
| Winnable a month, without the largest event and the best minute | $0.25 | NOT PROVEN |
| Top 3 operators, highest of three measures | 85.8% to 91.5% | HOLDS at the low end, FAILS at the high end |
| Top 25% of all independent newcomers starts at, realized | $0.00 | FAILS |
| Calm gross bonus with a usable quote | 90.2% | enough |

GO needs all three. NOT PROVEN counts as a no. By the rule written down before the Ethereum results, 70% of the bonus quoted, the first condition was a plain fail. It was moved to NOT PROVEN after the results were known, because the answer hangs on collateral we cannot quote. That does not change the verdict.

### With and without the crash

| Condition | Needed | Without December 3 to 5 | With the crash |
| --- | ---: | ---: | ---: |
| Ethereum: winnable a month, without the largest event and the best minute | more than $300 | $0.25, **not proven** | $1,706, **not proven** |
| Ethereum: top 3 operators, highest measure, low end, decides | under 90% | 85.8%, holds | 57.5%, **not proven** |
| Ethereum: the same at the high end, not deciding |  | 91.5%, **fails** | 59.3%, **not proven** |
| Ethereum: top 25% of newcomers starts at, realized a month | at least $300 | $0.00, **fails** | $56.54, **fails** |
| **Ethereum, all conditions**, the first column decides |  | **NO-GO** | **NO-GO** |

With the crash only 67.6% of the bonus has a usable quote, and 70.0% is needed. That is why the first two conditions are not proven there.

Leaving the crash out does not change this verdict. Even with it included the top 25% of newcomers starts at $56.54 a month realized, and $300.00 is needed.

**90.2% quote coverage means that a quote exists, not that it is good.** Our quotes for the calm liquidations add up to -$1,068,601, while the winners kept $22,483. Quotes that show a loss where the winners made a profit are too low for large sales, so the shares and winnable amounts that rest on them are weak evidence.

### Events whose kept profit the liquidation cannot explain

In 23 calm events the winner kept more than the bonus plus $50, or lost more than $50. 22 of them were already unknown in the gate, because the profit is outside -50% to 150% of the bonus or a token has no price. Counted there as measured: 1. The whole gate again, with all 23 at what was measured and with none of them:

| Calm | Winnable, stripped |  | Top 3 by kept profit | Top 3, highest measure |  | Newcomers, top 25% from |  | Usable quotes | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **As the gate defines it** | $0.25 | NOT PROVEN | 85.8% | 85.8% | HOLDS | $0.00 | FAILS | 90.2% | NO-GO |
| With all of them | $0.25 | NOT PROVEN | 85.8% | 85.8% | HOLDS | $0.00 | FAILS | 90.2% | NO-GO |
| Without them | $0.25 | NOT PROVEN | 85.6% | 85.6% | HOLDS | $0.00 | FAILS | 91.9% | NO-GO |

All three rows count the low end of the kept profit, described below. Between them every condition and the verdict stay the same.

| Event | Market | Bonus | Paid to the builder | Kept, as measured | In the gate | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-11-21 03:31 `0x51e5832752` | FXRP/RLUSD | $301.68 | $538.13 | $75,099 | unknown | `0xd1c6aca7` |
| 2026-11-21 04:04 `0xce78edaa3b` | cbBTC/USDC | $109.77 | $4,759 | -$31,087 | unknown | `0xbc034f23` |
| 2026-11-04 21:48 `0xbb1943f1a2` | rswETH/msETH | $5,390 | $28,997 | -$23,606 | unknown | `0x33b846b7` |
| 2026-11-21 06:17 `0x7adfcf891f` | WBTC/USDT | $1,059 | $20,482 | $16,594 | unknown | `0x5ec72d01` |
| 2026-11-26 02:18 `0x4e02b3b53a` | stUSDS/USDC | $10,576 | $0.00 | $10,686 | unknown | `0x482cdc1c` |
| 2026-11-26 04:43 `0xa13fa18983` | stUSDS/USDC | $127.74 | $117.09 | $2,420 | unknown | `0xd1c6aca7` |
| 2026-11-21 04:08 `0xe673a2014b` | wstETH/USDT | $1,738 | $3,356 | -$2,360 | unknown | `0x13a628d2` |
| 2026-11-08 21:56 `0x0485e42b16` | WETH/USDC | $4.99 | $2,688 | $2,065 | unknown | `0xbc034f23` |
| 2026-11-08 21:56 `0x5ca8051604` | wstETH/EURCV | $226.63 | $1,198 | -$1,413 | unknown | `0xbc034f23` |
| 2026-11-19 20:30 `0xe8dd9e6dfc` | WBTC/USDC | $75.24 | $1,251 | -$1,174 | unknown | `0x2709b16c` |
| 2026-11-21 04:05 `0xf61aba8bd3` | cbBTC/USDT | $127.66 | $1,269 | -$1,153 | unknown | `0x00000f91` |
| 2026-11-14 15:14 `0x706d0d2188` | WBTC/USDC | $59.93 | $0.00 | $609.03 | unknown | `0x1f2f10d1` |
| 2026-11-21 03:32 `0x461f33e066` | cbBTC/USDS | $136.89 | $319.74 | $323.26 | unknown | `0xbc034f23` |
| 2026-11-20 18:47 `0x54b779cce3` | cbBTC/USDC | $1.65 | $60.50 | -$302.51 | unknown | `0x003baa01` |
| 2026-11-14 12:31 `0x6969e9b823` | ynETHx/msETH | $0.00 | $0.00 | $177.01 | unknown | `0x9deb9fa0` |
| 2026-11-20 18:47 `0xc9ec09529b` | wstETH/EURC | $182.95 | $299.51 | -$139.59 | unknown | `0x5ac9bc14` |
| 2026-11-24 01:27 `0x96a1f0fd11` | USR/USDC | $0.00 | $136.28 | -$136.54 | unknown | `0xe08d97e1` |
| 2026-11-08 14:05 `0xa8e11f0c99` | syrupUSDC/USDC | $22.67 | $0.00 | -$136.14 | unknown | `0x1f2f10d1` |
| 2026-11-21 03:31 `0x59da3b8166` | cbBTC/USDC | $60.86 | $4,164 | -$135.62 | unknown | `0x2ae6a060` |
| 2026-11-21 03:31 `0x59da3b8166` | WBTC/USDT | $53.28 | $3,646 | -$118.74 | unknown | `0x2ae6a060` |
| 2026-11-19 02:57 `0x4af4938b2c` | XAUt/USDT | $50.85 | $166.20 | -$103.97 | unknown | `0x5ac9bc14` |
| 2026-11-17 11:11 `0x608e2edc43` | RLP/AUSD | $17.86 | $0.00 | -$95.41 | unknown | `0xdb3a0666` |
| 2026-11-20 16:03 `0x42714b46e4` | cbBTC/USDC | $29.88 | $13.47 | -$63.42 | as measured | `0x17701ea4` |

### Kept profit as a range

It is a range because several liquidators pay into the same address and nobody can tell whether it is the wallet of one owner: the low end leaves the money out and the address joins nobody, the high end takes it for the wallet of one owner, counts the money and joins everybody who is credited with it. Known vaults, routers and fee contracts count in neither. The gates use the low end.

| Calm | Kept a month | Top 3 by kept profit |  | Newcomers, median | Top 25% from |  | Winnable, stripped |  | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Low end**, every shared address left out | $11,833 | 85.8% | HOLDS | $0.00 | $0.00 | FAILS | $0.25 | NOT PROVEN | NO-GO |
| High end, only known contracts left out | $12,491 | 91.5% | FAILS | $0.00 | $0.00 | FAILS | $0.25 | NOT PROVEN | NO-GO |

The verdict is NO-GO at both ends, but 1 of 3 conditions does not come out the same: the top 3 share holds at the low end, fails at the high end. The gate uses the low end.

## Ethereum, Base and Robinhood Chain

| Calm period | Ethereum | Base | Robinhood Chain |
| --- | ---: | ---: | ---: |
| Verdict | **NO-GO** | **NO-GO** | **NO-GO** |
| Liquidations | 591 | 16,375 | 128 |
| Gross bonus a month | $461,661 | $5,757,918 | $31,890 |
| Paid to builders or auctions, share of the bonus | 87.2% | 75.7% | 0.0% |
| Bonus taken in the same block it became possible | 93.8% | 98.6% | 95.5% |
| Kept by the winners a month, unsold collateral included | $11.8K to $12.5K | $836.1K to $861.9K | $18.7K to $19.4K |
| Bonus that went through pools, market makers or unidentified addresses | $114,241, 13.0% | $698,545, 6.4% | -$10,361, -17.1% |
| Kept share of the bonus, a lower limit, only events where both are known | 2.7% to 2.9% | 14.6% to 15.0% | 58.8% to 61.6% |
| Bonus of the events left out there, kept profit unknown | 5.5% | 0.3% | 0.0% to 1.3% |
| Bonus with any quote | 90.2% | 98.1% | 94.7% |
| Winnable needs a delay of at least | 1 block | 3 blocks | 5 blocks |
| Winnable a month | $1.45 (NOT PROVEN) | $7,797 | $0.00 |
| without the largest event | $0.58 (NOT PROVEN) | $3,790 | $0.00 |
| and without the best remaining minute | $0.25 (NOT PROVEN) | $448.98 | $0.00 |
| Top 3 share by our quotes | 79.3% | 67.5% | 96.2% |
| Top 3 share of kept profit | 85.8% to 91.5% | 82.3% to 84.0% | 97.0% to 99.2% |
| Top 3 share of the gross bonus | 65.0% | 78.1% | 94.3% |
| Liquidator addresses | 182 | 426 | 50 |
| Operators with a calm liquidation | 131 | 272 | 40 |
| Independent newcomers, all 60 days | 144 | 337 | 27 |
| Top 25% of newcomers starts at, realized a month | $0.00 | $9.76 to $16.70 | at most $12.69 to $21.72, failed transactions not measured |

The kept share is a lower limit. On Ethereum: Another $114,241, 13.0% of the bonus, went through pools, market makers or addresses nobody can identify. Some of those may belong to the winners, so their true share could be higher. The payments to builders are 87.2% of the bonus over all events here. "Where the bonus went" shows a smaller share, because it lists only events with a known profit.

Events whose kept profit is unknown add nothing to "kept by the winners", but their bonus is inside the gross bonus. Dividing one by the other makes the kept share too small, so the share is given over the events where both are known.

Kept profit is a range where nobody can tell whose wallet a shared address is. All figures are for the calm period and were computed again for this table with one method, so some differ from the headline numbers of the older study. The shares count operators on all three chains. The verdict for Robinhood Chain counts addresses instead. Failed transactions were never read there, so what its newcomers realized is an upper limit. Quotes on Ethereum are after the payment to the builder, on Base they are before auction bids. Realized newcomer profit uses the phase 2 formula on Base, which is kinder than the one used for Ethereum. A verdict follows the rules of its own study.

## Stage 1: pre-screen

Passed. This is not a verdict on its own, because the gross bonus is counted before payments to builders, gas and slippage.

| Gate, calm period | Result | Needed |  |
| --- | ---: | ---: | ---: |
| Gross bonus a month | $461,661 | more than $1,000 | holds |
| Top 3 share of the gross bonus, the higher of the next two | 65.0% | under 90% | holds |
| by address | 64.9% |  |  |
| by operator, links that are visible for free | 65.0% |  |  |

| Coverage | Events |
| --- | ---: |
| `Liquidate` logs on chain, whole window | 1,903 |
| same events from the Morpho API | 1,903 (0 missing, 0 extra) |
| random range 26,685,870 to 26,695,869, read again from another endpoint | 6 on chain, 6 from the API (0 missing, 0 extra) |
| random range 26,432,070 to 26,442,069, read again from another endpoint | 27 on chain, 27 from the API (0 missing, 0 extra) |
| random range 26,729,369 to 26,739,368, read again from another endpoint | 4 on chain, 4 from the API (0 missing, 0 extra) |
| random events confirmed field by field | 10 of 10 |
| in excluded markets | 69 |
| self-liquidations left out | 2 |
| left, of which calm | 1,832, 591 |

Morpho Blue at `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` has 15,623 bytes of code and answers `owner()` with `0xcba28b38103307ec8da98377fff9816c164f9afa`. Left out: 6 markets for fixed price or no outside source found, 5 markets for loan token not verified by our rule, 11 markets for an owner or role can change the price or its source. The full list is at the end. Self-liquidations: `0x1a99355838` (XAUt/USDT, $11.79 repaid), `0x410382641c` (stakedao-frxUsDOLA/frxUSD, $13.43 repaid).

## Stage 2: winnable profit, NOT PROVEN

**Winnable profit is NOT PROVEN.** 269 of the 336 calm liquidations that stood open for a block or more are in collateral we cannot quote, so we do not know whether anybody could have sold it at a profit. Every winnable amount below covers only what we can quote.

| Calm period | Events | A month | Largest event | A month without it | Best remaining minute | A month without both |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **profitableDelay of at least 1** (NOT PROVEN) | 14 | $1.45 | $1.66 | $0.58 | $0.61 (2026-11-08 21:56, 1 events) | $0.25 |
| profitableDelay of at least 2 (NOT PROVEN) | 10 | $1.23 | $1.66 | $0.35 | $0.61 (2026-11-08 21:56, 1 events) | $0.03 |

The next block is still an open auction that every bot can see, so the second row is closer to what somebody slow could take.

The same question with other assumptions. None of these decides:

| Calm, open for at least 1 block | Events | A month | without the largest | and the best minute |
| --- | ---: | ---: | ---: | ---: |
| our quote one block earlier, nothing paid to the builder | 33 | $6,104 | $2,588 | $575.04 |
| our quote one block earlier, the winner's payment | 14 | $1.45 | $0.58 | $0.25 |
| ceiling: sold at the oracle price for free, the winner's payment and gas | 156 | $21,927 | $16,361 | $11,286 |
| of which collateral without a usable quote | 147 | $21,865 | $16,299 | $11,224 |
| what the winners realized on these | 74 | $17.60 | $6.53 | $3.14 |

**Open question, not an opportunity.** The open liquidations without a usable quote are mostly stUSDS (20 events, $27,189 of bonus), ynETHx (99 events, $11,624 of bonus), ROY-ST-apyUSD (6 events, $2,721 of bonus), apyUSD (1 events, $386.55 of bonus), PT-apyUSD-5NOV2026 (2 events, $28.45 of bonus). That they stood open says nothing about a profit: the token may have had no buyer, a queue or a closed redemption, or an oracle price nobody paid. We did not check which. The bonus is a number at the oracle price, not money somebody left behind. The verdict does not depend on the answer, because the third condition fails on its own.

| profitableDelay, calm | Events | Gross bonus | Net by our quotes |
| --- | ---: | ---: | ---: |
| 0, the same block, or never profitable | 577 | $877,107 | $0.00 |
| 1 | 4 | $4.53 | $0.42 |
| 2 to 9 | 2 | $44.50 | $2.28 |
| 10 to 99 | 4 | $0.75 | $0.05 |
| 100 and more | 4 | $0.15 | $0.01 |

| Largest winnable events (NOT PROVEN) | Market | Repaid | Net by our quotes | Paid to the builder | delayBlocks | profitableDelay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-11-21 04:05 `0x632a756f59` | WBTC/EURCV | $439.24 | $1.66 | $18.05 | 2 | 2 | oracle | `0x492d2552` |
| 2026-11-08 21:56 `0xf0690e9205` | wstETH/EURCV | $575.75 | $0.61 | $36.11 | 3 | 3 | oracle | `0x463e193f` |
| 2026-11-15 01:08 `0x631f3625af` | WBTC/USDT | $14.94 | $0.18 | $0.22 | 1 | 1 | oracle | `0x003baa01` |
| 2026-11-12 13:10 `0xccb1a45210` | WETH/USDC | $62.73 | $0.13 | $2.60 | 1 | 1 | oracle | `0x255f5640` |
| 2026-11-13 00:36 `0xbfc1b555ea` | cbBTC/USDT | $15.14 | $0.12 | $0.47 | 1 | 1 | oracle | `0x875a5cf5` |
| 2026-11-12 16:52 `0xc904293de7` | cbBTC/USDC | $6.92 | $0.03 | $0.00 | 99 | 99 | oracle | `0x00acd500` |
| 2026-11-14 21:58 `0xa9a126c436` | WETH/USDC | $7.61 | $0.01 | $0.03 | 33 | 23 | oracle | `0x00acd500` |
| 2026-11-12 18:23 `0xe37648eadf` | WBTC/USDC | $1.59 | $0.01 | $0.00 | 1,193 | 1,193 | oracle | `0x00acd500` |
| 2026-11-21 01:55 `0xfd69891f5f` | WBTC/USDC | $1.02 | $0.00 | $0.00 | 37 | 37 | oracle | `0x00acd500` |
| 2026-12-06 02:34 `0xf38c5691e6` | WBTC/USDT | $0.82 | $0.00 | $0.00 | 8,337 | 8,337 | oracle | `0x00acd500` |

## Where the bonus went

|  | Calm | Share | All 60 days | Share |
| --- | ---: | ---: | ---: | ---: |
| Gross bonus at the oracle price | $877,157 | 100.0% | $4,450,725 | 100.0% |
| Paid to block builders | $691,662 | 78.9% | $2,061,636 | 46.3% |
| **Through pools, market makers or unidentified addresses, net** | $114,241 | 13.0% | $1,599,173 | 35.9% |
| of which swap fees, slippage and pools paying less than the oracle price | -$334,935 | -38.2% | -$178,199 | -4.0% |
| of which went to another address that is not clearly the winner's | $449,177 | 51.2% | $1,777,372 | 39.9% |
| Stock kept, worth less in the pools than at the oracle price | $26.44 | 0.0% | $97,436 | 2.2% |
| Gas, priority fee included | $1,067 | 0.1% | $54,433 | 1.2% |
| **Kept by the winners, unsold collateral included** | $22.5K to $23.7K | 2.6% to 2.7% | $181,971 | 4.1% |
| of which unsold collateral at pool prices, not realized in the transaction | $404.34 | 0.0% | -$26,305 | -0.6% |
| Events whose profit is unknown | $48,202 | 5.5% | $473,835 | 10.6% |
| Does not add up | -$524.94 | -0.1% | -$17,759 | -0.4% |

**The kept share is a lower limit.** Another $114,241, 13.0% of the bonus, went through pools, market makers or addresses nobody can identify. Some of those may belong to the winners, so their true share could be higher. Money that goes through market makers without an event looks like it left to another address and came back from a pool, so only the net of the two parts means something.

**Why the builders' share has two values.** The table shows 78.9%, the payments of the 489 events with a known profit. All 591 events together paid $765,229, 87.2%. The difference, $73,567, was paid in the 102 events with an unknown profit and sits inside their line. 93 payments are larger than the bonus of their liquidation, by $125,983 in total, because the same transaction may include other trades that paid for them.

Realized in cash by the winners in the liquidation transactions, calm: $19,786.

### Costs of a liquidation

|  | Calm, total | Calm, median | 60 days, total |
| --- | ---: | ---: | ---: |
| Base fee | $669.05 | $0.14 | $82,866 |
| Priority fee | $503.90 | $0.00 | $8,415 |
| Paid to the builder inside the transaction | $762,285 | $0.00 | $2,435,008 |
| Paid to the builder in another transaction of the block | $2,944 | $0.00 | $153,856 |

| Payment to the builder | Calm events | Gross bonus | 60 days, events | Gross bonus |
| --- | ---: | ---: | ---: | ---: |
| measured and above zero | 303 | $836,975 | 1,441 | $4,268,675 |
| confirmed zero | 288 | $40,182 | 391 | $182,050 |
| **unknown** | 0 | $0.00 | 0 | $0.00 |

998 of 998 transactions that were also replayed on a public node show the same ETH transfers. Of the 49 calm liquidations with a bonus of $1,000 or more, the median winner gave 92.4% of the bonus to the builder. Confirmed zero cannot rule out a payment from a different wallet of the same winner.

No event of the auction contract that carries the bids on Base appears on Ethereum. Oracle updates are auctioned here through the builder, so those bids are part of the payments above.

### Selling the collateral

| Collateral, calm | Events | Gross bonus | Selling cost really paid | Selling cost by our quotes | Kept, unsold included | Realized |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| sold in the transaction (under 10% kept) | 399 | $832,218 | -$408,262 | $1,177,051 | $22,089 (29 unknown) | $19,838 (29 unknown) |
| partly kept | 7 | $9,716 | $224,724 | $0.97 | -$3.82 (6 unknown) | -$3.82 (6 unknown) |
| kept (90% or more) | 141 | $35,218 | $239,406 | $18.19 | $401.54 (62 unknown) | -$44.34 (62 unknown) |
| unknown | 44 | $4.15 | -$105.42 | $0.18 | -$4.28 (5 unknown) | -$4.28 (5 unknown) |

Our quotes cost more than the winners paid, because they only know Uniswap V2 to V4 without hooks, PancakeSwap and SushiSwap. Large sales on Ethereum also go through Curve, Balancer, Pendle, market makers and redemptions.

### Quote coverage

**90.2% quote coverage means that a quote exists, not that it is good.** Our quotes for the calm liquidations add up to -$1,068,601, while the winners kept $22,483. Quotes that show a loss where the winners made a profit are too low for large sales, so the shares and winnable amounts that rest on them are weak evidence.

| Collateral, calm | Events | Gross bonus | With a usable quote | Any quote |
| --- | ---: | ---: | ---: | ---: |
| wstETH | 63 | $362,435 | 100.0% | 100.0% |
| WBTC | 59 | $361,877 | 99.8% | 99.8% |
| weETH | 7 | $40,105 | 100.0% | 100.0% |
| stUSDS | 20 | $27,189 | 0.0% | 0.0% |
| cbBTC | 40 | $15,781 | 100.0% | 100.0% |
| FXRP | 18 | $15,282 | 0.0% | 0.0% |
| rswETH | 5 | $12,110 | 0.0% | 0.0% |
| ynETHx | 99 | $11,624 | 0.0% | 0.0% |
| LBTC | 5 | $8,676 | 0.0% | 0.0% |
| apyUSD | 4 | $4,774 | 0.0% | 0.0% |
| XAUt | 16 | $4,319 | 99.9% | 100.0% |
| WETH | 46 | $2,911 | 100.0% | 100.0% |
| ROY-ST-apyUSD | 6 | $2,721 | 0.0% | 0.0% |
| MORPHO | 7 | $1,731 | 100.0% | 100.0% |
| ONDO | 16 | $1,421 | 100.0% | 100.0% |
| **All** | 591 | $877,157 | **90.2%** | 90.2% |

## What newcomers really earned

144 independent operators have no liquidation on Ethereum before the window. Profit is realized cash after builder payments, gas and failed transactions, per month since the first liquidation. Nobody with less than 30 days is projected upwards.

| A month | Operators | Median | Top 25% starts at | Best | Lost money | At least $300 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Calm, realized** | 144 | $0.00 | $0.00 | $9,264 | 61 | 3 |
| Calm, kept, unsold collateral included | 144 | $0.00 | $0.49 | $9,264 | 56 | 4 |
| Calm, realized by the phase 2 formula | 144 | $0.00 | $0.01 | $9,264 | 58 | 3 |
| Calm, upper bound: everything sold at the oracle price for free, after payments and gas | 144 | $0.00 | $1.31 | $55,674 | 63 | 15 |
| Calm, realized, only those with a calm liquidation | 103 | $0.00 | $0.40 | $9,264 | 49 | 3 |
| Calm, realized, failed transactions not charged | 144 | $0.00 | $0.05 | $9,264 | 36 | 3 |
| Calm, realized, every transaction their senders sent is charged | 144 | -$75.86 | -$4.16 | $9,164 | 133 | 1 |
| All 60 days, realized | 144 | $0.00 | $56.54 | $24,274 | 52 | 21 |
| All 60 days, kept, unsold collateral included | 144 | $0.33 | $97.52 | $24,546 | 47 | 22 |

Only the bold row decides.

118 of 144 had no liquidation in the last 14 days. 41 never won one in the calm period. The archive shows 3,980 failed transactions to their contracts, $5,320 of gas, $475.36 of it calm. By their nonces the senders sent 150,839 transactions in the calm period, of which 304 are liquidations. 7 senders worked for more than one operator. Their transactions are divided by the liquidations they sent for each, so none is charged twice. The archive has 169,584 calm transactions to their contracts, for 32 operators more than the nonces of the senders we know, so they use other senders too. The rest went elsewhere and may include attempts through contracts we do not know. The row that charges all of them is the worst case. 46 of 352 calm newcomer events have an unknown profit and count as zero, they carry $34,240 of gross bonus.

| Best newcomers, calm, realized | Addresses | Since | Events | Gross bonus | Paid to builders | Kept | Realized | A month | Failed gas | Median repaid | Markets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xf000042d2b48921c234f15d167e7874f594f303e` | 2 | 2026-11-08 | 4 | $141,136 | $90,960 | $15,081 | $15,081 | $9,264 | $0.00 | $411,696 | wstETH/USDT, weETH/RLUSD, weETH/USDT |
| `0x36d2572e326432d80b79ce3f1d404c7154d2237c` | 1 | 2026-11-14 | 5 | $105,205 | $95,101 | $3,508 | $1,259 | $876.00 | $0.00 | $20,517 | ONDO/USDC, wstETH/USDT, wstETH/USDC |
| `0xe14c836bd3b0be1d4b52ac4d4f00c163926ff069` | 3 | 2026-11-01 | 10 | $324,010 | $220,248 | $803.44 | $802.98 | $430.86 | $0.00 | $1,766 | WETH/USDC, WBTC/USDT, beraSTONE/WETH |
| `0x4900042433df62267bbbde5300084a9ae46aa14b` | 1 | 2026-11-08 | 2 | $4,720 | $3,970 | $443.84 | $443.84 | $272.65 | $0.00 | $53,828 | cbBTC/USDC, cbBTC/EURCV |
| `0x17701ea4718c8228b26912d6dd81a64341a2d2b9` | 1 | 2026-11-14 | 5 | $4,966 | $4,143 | $358.19 | $358.19 | $246.20 | $21.27 | $681.66 | cbBTC/USDC, wstETH/USDT, WBTC/USDC |
| `0xbc034f2327b1d2fc51fe9e197dbc35c17f592672` | 1 | 2026-11-07 | 23 | $99,093 | $99,362 | $357.40 (4 unknown) | $357.40 | $213.75 | $0.00 | $5,743 | wstETH/USDT, WBTC/USDT, WETH/USDC |
| `0x91545c5aae69dbebd9fe1507a676541da5b58607` | 2 | 2026-11-14 | 1 | $14,429 | $14,338 | $217.95 | $217.95 | $152.49 | $0.00 | $194,688 | FXRP/RLUSD |
| `0xd1c6aca7ea7ed44e1873dafa054c28ceb690c7eb` | 1 | 2026-11-13 | 5 | $2,906 | $2,973 | $176.27 (3 unknown) | $176.27 | $118.83 | $0.01 | $2,914 | WBTC/USDT, FXRP/RLUSD, stUSDS/USDC |
| `0x49b965c59face7c4e098cf643906a85315aed43f` | 2 | 2026-11-13 | 2 | $12,104 | $10,959 | $165.94 | $165.94 | $111.86 | $0.00 | $138,039 | wstETH/USDT |
| `0x2ae6a0609bd5eee96806e80cd13daec3ade7aa3c` | 3 | 2026-11-20 | 14 | $14,812 | $46,791 | $127.63 (2 unknown) | $127.63 | $103.26 | $0.00 | $5,985 | WBTC/USDT, cbBTC/USDC, WBTC/USDC |
| `0x429b6057c76da68c7d6e6143dad7fb1dfa992ec9` | 1 | 2026-11-11 | 4 | $63.28 | $0.00 | $49.47 | $49.47 | $32.20 | $8.79 | $0.07 | USD0++/USD0, ONDO/USDC, USD0++/USDC |
| `0xfcf1e1d99ff7a48c28431e84252aa87f3a5602db` | 1 | 2026-11-21 | 1 | $500.03 | $492.03 | $33.52 | $33.52 | $27.48 | $0.00 | $11,405 | cbBTC/USDC |

## Competition

| Top 3 operators, calm | Share |
| --- | ---: |
| of the profit by our quotes, after payments, weak evidence | 79.3% |
| of the profit kept on chain | 85.8% to 91.5% |
| of the gross bonus | 65.0% |

251 liquidator addresses form 186 operators, joined by the same bytecode (8 joins), sender (55), receive-only wallet (0) or first funder (2). A first funder that is a contract or sent more than 2,000 transactions joins nobody (116 of 241).

A sender joins two liquidators only when it called both itself. Relays, bundlers and shared executors send for many people, so what comes through them joins nobody. A receive-only wallet joins only those that paid it themselves, because pools and routers pay their own fees to addresses that every trader then seems to share. In every table an operator is named after its address with the most liquidations in the 60 days.

| Operator | Gross bonus, calm | Share | Addresses | Transactions sent through another contract | Evidence for each join |
| --- | ---: | ---: | ---: | ---: | ---: |
| `0xe14c836bd3b0be1d4b52ac4d4f00c163926ff069` | $324,010 | 36.9% | 3 | 0 of 9 | `0xe14c83`, `0x7c0b10`, `0xf28307`: sender `0xbe6bbb45c0be7cba3087d345fab9a71ac88af200` called all |
| `0xf000042d2b48921c234f15d167e7874f594f303e` | $141,136 | 16.1% | 2 | 0 of 4 | `0xf00004`, `0xa00004`: same bytecode without constants; `0xf00004`, `0xa00004`: sender `0x2059c8bc2d4e71d6e7ab7af11b34ca4e63f58a22` called both and 2 more like it |
| `0x36d2572e326432d80b79ce3f1d404c7154d2237c` | $105,205 | 12.0% | 1 | 0 of 5 | one address, no join |
| `0xbc034f2327b1d2fc51fe9e197dbc35c17f592672` | $99,093 | 11.3% | 1 | 0 of 17 | one address, no join |
| `0x22330d953ae5b6e67cb0251cb55fdaa0f6b00005` | $31,669 | 3.6% | 2 | 0 of 12 | `0xeef1b0`, `0x22330d`: sender `0x68e856ba729ba60d71c615257d002d97678aa3c9` called both and 6 more like it |
| `0xe7f38ecd651e009a99707fac6477469a30f31bdc` | $21,616 | 2.5% | 6 | 0 of 38 | `0x3f8499`, `0xe399ba`, `0xdc29c5`, `0xe7f38e`, `0xe435cd`: sender `0x925ae0d9109a32f7bc29a095ea139145c808cf25` called all; `0xe7f38e`, `0x60f69c`: sender `0x6524bc74b2868fcccdddd92df3129b442aea1c92` called both; `0xe399ba`, `0x3f8499`, `0xe7f38e`: sender `0xcd7eab34cde3cf984157427c413fbdeb7832b10c` called all; `0xe399ba`, `0x3f8499`, `0x60f69c`, `0xe7f38e`: sender `0x055c671d7b7d9357b87c98381ef9e1df96f88c26` called all; `0x3f8499`, `0xe399ba`, `0xdc29c5`, `0xe7f38e`, `0x60f69c`, `0xe435cd`: first funded by `0x82ccba35ad0c7a62230ef8ff337ac67f4cce0ea5` |
| `0x2ae6a0609bd5eee96806e80cd13daec3ade7aa3c` | $14,812 | 1.7% | 3 | 0 of 8 | `0x4ce5d1`, `0x2ae6a0`, `0xb34c6b`: sender `0x7113ac365e8f4470c477e4fec4dca2d34c9a5a33` called all; `0x4ce5d1`, `0x2ae6a0`, `0xb34c6b`: first funded by `0xdae89f69348264c5c38055cc9c084ac884a24c7e` |
| `0x91545c5aae69dbebd9fe1507a676541da5b58607` | $14,429 | 1.6% | 2 | 0 of 1 | `0x91545c`, `0xebd941`: sender `0x2df04668d43ee305935cc60118ef799ea623bc2a` called both |
| `0x49b965c59face7c4e098cf643906a85315aed43f` | $12,104 | 1.4% | 2 | 0 of 2 | `0x73e358`, `0x49b965`: same bytecode without constants; `0x73e358`, `0x49b965`: first funded by `0x5d2c4a9c9d0786833282502347b82ce4bba25554` |
| `0x482cdc1c2482bf71af756f01bb09f28258a329a5` | $10,607 | 1.2% | 2 | 0 of 3 | `0xf35f9d`, `0x482cdc`: same bytecode without constants; `0xf35f9d`, `0x482cdc`: sender `0x4cdd90a94c7f19f7efda8159dbfbd63ef5d42aa2` called both; `0xf35f9d`, `0x482cdc`: first funded by `0x854c6767d3d3c3c77d5c66ac0479428d7b58a171` |

| Largest operators, calm | Addresses | Events | Gross bonus | Paid to builders | Kept | of which unsold | Realized | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xe14c836bd3b0be1d4b52ac4d4f00c163926ff069` | 3 | 10 | $324,010 | $220,248 | $803.44 | $0.00 | $802.98 | 2026-11-01 |
| `0xf000042d2b48921c234f15d167e7874f594f303e` | 2 | 4 | $141,136 | $90,960 | $15,081 | $0.00 | $15,081 | 2026-11-08 |
| `0x36d2572e326432d80b79ce3f1d404c7154d2237c` | 1 | 5 | $105,205 | $95,101 | $3,508 | $4.66 | $1,259 | 2026-11-14 |
| `0xbc034f2327b1d2fc51fe9e197dbc35c17f592672` | 1 | 23 | $99,093 | $99,362 | $357.40 (4 unknown) | $0.00 (4 unknown) | $357.40 (4 unknown) | 2026-11-07 |
| `0x22330d953ae5b6e67cb0251cb55fdaa0f6b00005` | 2 | 13 | $31,669 | $30,305 | -$57.72 | -$35.38 | -$57.72 | 2026-10-24 |
| `0xe7f38ecd651e009a99707fac6477469a30f31bdc` | 6 | 44 | $21,616 | $21,557 | $92.22 | -$0.00 | $92.22 | 2026-10-30 |
| `0x2ae6a0609bd5eee96806e80cd13daec3ade7aa3c` | 3 | 14 | $14,812 | $46,791 | $127.63 (2 unknown) | $0.00 (2 unknown) | $127.63 (2 unknown) | 2026-11-20 |
| `0x91545c5aae69dbebd9fe1507a676541da5b58607` | 2 | 1 | $14,429 | $14,338 | $217.95 | $0.00 | $217.95 | 2026-11-14 |
| `0x49b965c59face7c4e098cf643906a85315aed43f` | 2 | 2 | $12,104 | $10,959 | $165.94 | $0.00 | $165.94 | 2026-11-13 |
| `0x482cdc1c2482bf71af756f01bb09f28258a329a5` | 2 | 3 | $10,607 | $0.00 | unknown | unknown | unknown | 2026-11-25 |
| `0x6b66d9a424268eaf3219d2873159bf55e94bc62a` | 2 | 32 | $9,781 | $0.00 | unknown | unknown | unknown | 2026-10-30 |
| `0xc9b0c67bfd8d91ebfb03a810b57b6b36d9e662c3` | 1 | 1 | $9,643 | $0.00 | unknown | unknown | unknown | 2026-11-25 |

## Ethereum, calm period (without December 3 to 5)

### What was paid

|  | 57 days | Median per event |
| --- | ---: | ---: |
| Repaid | $20,460,911 | $48.73 |
| Seized, at the oracle price | $21,338,068 | $53.85 |
| Bonus, at the oracle price | $877,157 | $1.60 |
| Bad debt | $23,545 | $0.00 |
| Gas, all of it | $1,173 | $0.22 |
| of which above the base fee | $503.90 | $0.00 |
| Paid to builders by the winners | $765,229 | $0.00 |
| Net profit by our quotes, after payments | -$1,068,601 | -$0.09 |
| Profit kept on chain after payments, unsold collateral included, 489 events where the logs show it | $22,483 | $0.01 |
| of which unsold collateral at pool prices, not realized in the transaction | $404.34 |  |

"Net by our quotes" and "Kept on chain" are both after the payment to the builder and gas.

Our quotes add up to -$1,068,601 although the winners kept $22,483. $404.34 of that, 1.8%, was unsold collateral at pool prices. Our quotes do not know the pools and market makers that take large sales here, see "Selling the collateral".

### How long they were available

| delayBlocks | Events | Share | Repaid | Share of value | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: |
| same block (0) | 255 | 43.1% | $18,995,479 | 92.8% | -$1,065,269 |
| 1 | 33 | 5.6% | $284,990 | 1.4% | -$3,176 |
| 2 | 7 | 1.2% | $509.69 | 0.0% | $1.62 |
| 3 to 4 | 3 | 0.5% | $575.80 | 0.0% | $0.61 |
| 5 to 49 | 13 | 2.2% | $699.36 | 0.0% | -$2.55 |
| 50 to 4,999 | 55 | 9.3% | $380,174 | 1.9% | -$11.02 |
| 5,000 and more | 225 | 38.1% | $798,483 | 3.9% | -$145.59 |

### What made them liquidatable

| Trigger | Events | Repaid | Landed in the same block | Next block | Later | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| oracle | 334 | $18,524,375 | 201 | 32 | 101 | -$1,068,442 |
| interest | 237 | $1,592,860 | 36 | 1 | 200 | -$139.48 |
| user | 13 | $343,444 | 13 | 0 | 0 | -$0.33 |
| oracle came back | 2 | $173.61 | 1 | 0 | 1 | $0.00 |
| unknown | 4 | $58.23 | 4 | 0 | 0 | -$19.57 |
| mixed | 1 | $0.04 | 0 | 0 | 1 | $0.00 |

Of the liquidations an oracle update caused, 98.4% by value landed in the same block as the update and 1.5% in the next one. In 22 of them ($90,355) the price update was inside the liquidator's own transaction.

### Competition

|  |  |
| --- | ---: |
| Liquidator addresses | 182 |
| of which profitable | 30 |
| Share of profit, top 1 | 37.8% |
| Share of profit, top 3 | 71.0% |
| Share of profit, top 10 | 93.8% |
| Active in the last 30 days | 68 |
| of which made their first liquidation ever in the last 57 days | 61 |
| Started in the last 57 days and profitable | 22 |
| Share of profit kept on chain, unsold collateral included, top 3 addresses | 85.2% |
| Share of the gross bonus, top 3 | 64.9% |
| Operators, when contracts called by the same sender count as one | 137 |
| Share of profit, top 1 / 3 / 10 operators | 38.3% / 72.0% / 94.7% |
| Operators with no address older than 57 days and a profit | 18 |

"Net by our quotes" and "Kept on chain" are both after the payment to the builder and gas.

| Liquidator address | Operator | Events | Repaid | Net by our quotes, after payments | Kept on chain, after payments | of which unsold | Winnable part (NOT PROVEN) | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xf4cd9ae58c6f57e7f75fc54b5037c874731cd2ae` | `0x41e8e31e` | 2 | $58,386 | $2,448 | $19.95 | $0.00 | $0.00 | 2026-06-05 |
| `0x41e8e31ee3f52c3b9f5a971c0c7be27950b9732e` | `0x41e8e31e` | 9 | $19,449 | $1,727 | $12.55 | $0.00 | $0.00 | 2026-05-22 |
| `0x17701ea4718c8228b26912d6dd81a64341a2d2b9` | `0x17701ea4` | 5 | $113,225 | $429.40 | $379.46 | $0.00 | $0.00 | 2026-11-14 |
| `0xd1c6aca7ea7ed44e1873dafa054c28ceb690c7eb` | `0xd1c6aca7` | 5 | $63,469 | $423.14 | $176.28 (3 unknown) | $0.00 (3 unknown) | $0.00 | 2026-11-13 |
| `0x73b7bd185015f9485ba3640450e293add52fb038` | `0x73b7bd18` | 2 | $6,660 | $273.09 | $170.23 | $0.00 | $0.00 | 2026-10-28 |
| `0x37df210183484a7434d87ef611c682e419146dea` | `0x049bb2ac` | 1 | $16,088 | $227.41 | $0.67 | $0.00 | $0.00 | 2026-11-08 |
| `0xfe6e8f41f37e5ae914e830637260d4f222cb91b4` | `0xfe6e8f41` | 1 | $21,795 | $179.93 | $0.13 | $0.00 | $0.00 | 2026-11-21 |
| `0x4a00d2e63732932d00f3005c006141fe85000000` | `0x4a00d2e6` | 3 | $89,320 | $132.42 | $39.84 | $0.00 | $0.00 | 2026-11-08 |
| `0x9255618da6fd043944dab11b7c64d70ba6e259cf` | `0x9255618d` | 3 | $32,832 | $118.50 | $10.15 | -$0.00 | $0.00 | 2026-11-14 |
| `0xa8b7643a8331fe18fb35642646aea7e993a747fc` | `0xa8b7643a` | 2 | $2,306 | $117.13 | $115.25 | $0.00 | $0.00 | 2026-06-19 |

Best of the ones that started in the last 57 days:

| Liquidator address | Operator | Events | Repaid | Net by our quotes, after payments | Kept on chain, after payments | of which unsold | Winnable part (NOT PROVEN) | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x17701ea4718c8228b26912d6dd81a64341a2d2b9` | `0x17701ea4` | 5 | $113,225 | $429.40 | $379.46 | $0.00 | $0.00 | 2026-11-14 |
| `0xd1c6aca7ea7ed44e1873dafa054c28ceb690c7eb` | `0xd1c6aca7` | 5 | $63,469 | $423.14 | $176.28 (3 unknown) | $0.00 (3 unknown) | $0.00 | 2026-11-13 |
| `0x37df210183484a7434d87ef611c682e419146dea` | `0x049bb2ac` | 1 | $16,088 | $227.41 | $0.67 | $0.00 | $0.00 | 2026-11-08 |
| `0xfe6e8f41f37e5ae914e830637260d4f222cb91b4` | `0xfe6e8f41` | 1 | $21,795 | $179.93 | $0.13 | $0.00 | $0.00 | 2026-11-21 |
| `0x4a00d2e63732932d00f3005c006141fe85000000` | `0x4a00d2e6` | 3 | $89,320 | $132.42 | $39.84 | $0.00 | $0.00 | 2026-11-08 |
| `0x9255618da6fd043944dab11b7c64d70ba6e259cf` | `0x9255618d` | 3 | $32,832 | $118.50 | $10.15 | -$0.00 | $0.00 | 2026-11-14 |
| `0x429b6057c76da68c7d6e6143dad7fb1dfa992ec9` | `0x429b6057` | 4 | $499.34 | $61.50 | $58.26 | $0.00 | $0.00 | 2026-11-11 |
| `0x910b47bec380a9b85121afd374863a45eb889194` | `0x910b47be` | 3 | $5,356 | $38.29 | $45.24 | $0.00 | $0.00 | 2026-11-08 |

### By market

| Market | LLTV | Events | Repaid | Net profit | Liquidators | Top 1 | Top 3 | Top 10 | Winnable a month (NOT PROVEN) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| WBTC/USDT `0xa921ef` | 0.86 | 18 | $7,599,528 | -$224,603 | 14 | 87.8% | 100.0% | 100.0% | $0.09 |
| wstETH/USDT `0xe7e969` | 0.86 | 28 | $6,863,541 | -$511,404 | 18 | 89.0% | 97.4% | 100.0% | $0.00 |
| wstETH/USDC `0xb32349` | 0.86 | 11 | $1,052,279 | -$101,648 | 9 | 50.0% | 100.0% | 100.0% | $0.00 |
| rswETH/msETH `0x0d55c3` | 0.945 | 5 | $721,831 | $0.00 | 4 | n/a | n/a | n/a | $0.00 |
| stUSDS/USDC `0xd570c1` | 0.86 | 18 | $597,540 | $0.00 | 11 | n/a | n/a | n/a | $0.00 |
| WBTC/USDC `0x3a85e6` | 0.86 | 27 | $529,860 | -$9,146 | 20 | 52.6% | 92.3% | 100.0% | $0.01 |
| ynETHx/msETH `0xd2630c` | 0.915 | 99 | $444,211 | $0.00 | 28 | n/a | n/a | n/a | $0.00 |
| weETH/USDT `0xc2c53d` | 0.86 | 1 | $428,668 | $6,955 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| weETH/RLUSD `0xea4bfb` | 0.86 | 3 | $395,336 | $3,919 | 3 | 100.0% | 100.0% | 100.0% | $0.00 |
| cbBTC/USDC `0x64d65c` | 0.86 | 26 | $254,392 | -$24,049 | 20 | 53.1% | 98.5% | 100.0% | $0.02 |
| FXRP/RLUSD `0x4fa31e` | 0.77 | 18 | $206,203 | $0.00 | 12 | n/a | n/a | n/a | $0.00 |
| LBTC/USDC `0xbf02d6` | 0.86 | 2 | $196,221 | $0.00 | 2 | n/a | n/a | n/a | $0.00 |
| wstETH/USDS `0xb37452` | 0.86 | 3 | $189,856 | -$185,518 | 3 | n/a | n/a | n/a | $0.00 |
| apyUSD/USDC `0x9c28c8` | 0.86 | 4 | $108,899 | $0.00 | 4 | n/a | n/a | n/a | $0.00 |
| ROY-ST-apyUSD/USDC `0x41b12b` | 0.915 | 6 | $103,969 | $0.00 | 3 | n/a | n/a | n/a | $0.00 |
| weETH/USDC `0x617656` | 0.86 | 2 | $85,315 | $214.43 | 2 | 56.1% | 100.0% | 100.0% | $0.00 |
| WBTC/USDT `0x3c5a24` | 0.86 | 4 | $77,997 | -$18,826 | 4 | 100.0% | 100.0% | 100.0% | $0.00 |
| cbBTC/USDC `0xbc99de` | 0.86 | 1 | $64,586 | -$202.96 | 1 | n/a | n/a | n/a | $0.00 |
| wstETH/USDC `0x6d2fba` | 0.86 | 2 | $58,386 | $2,448 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| XAUt/USDT `0xb7843f` | 0.77 | 13 | $58,270 | -$2,655 | 10 | n/a | n/a | n/a | $0.00 |

### Winnable profit, NOT PROVEN

269 of the 336 calm liquidations that stood open for a block or more are in collateral we cannot quote, so we do not know whether anybody could have sold it at a profit. The amounts cover only what we can quote.

Winnable means a net profit above zero and a delay of at least 1 blocks.

|  |  |
| --- | ---: |
| Winnable events (NOT PROVEN) | 14 |
| Total in 57 days | $2.76 |
| A month | $1.45 |
| Median event | $0.01 |
| Largest event | $1.66 (60.3% of the total) |
| A month without the largest | $0.58 |

| Week starting | Winnable events (NOT PROVEN) | Profit | Largest |
| --- | ---: | ---: | ---: |
| 2026-10-31 | 1 | $0.00 | $0.00 |
| 2026-11-07 | 6 | $0.90 | $0.61 |
| 2026-11-14 | 5 | $1.86 | $1.66 |
| 2026-12-05 | 2 | $0.00 | $0.00 |

| Largest winnable events (NOT PROVEN) | Market | Repaid | Net by our quotes, after payments | Kept on chain, after payments | of which unsold | Delay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-11-21 04:05 `0x632a756f59` | WBTC/EURCV | $439.24 | $1.66 | -$0.10 | $0.00 | 2 | oracle | `0x492d2552` |
| 2026-11-08 21:56 `0xf0690e9205` | wstETH/EURCV | $575.75 | $0.61 | $0.39 | $0.00 | 3 | oracle | `0x463e193f` |
| 2026-11-15 01:08 `0x631f3625af` | WBTC/USDT | $14.94 | $0.18 | $0.18 | $0.00 | 1 | oracle | `0x003baa01` |
| 2026-11-12 13:10 `0xccb1a45210` | WETH/USDC | $62.73 | $0.13 | $0.12 | $0.00 | 1 | oracle | `0x255f5640` |
| 2026-11-13 00:36 `0xbfc1b555ea` | cbBTC/USDT | $15.14 | $0.12 | $0.10 | $0.00 | 1 | oracle | `0x875a5cf5` |
| 2026-11-12 16:52 `0xc904293de7` | cbBTC/USDC | $6.92 | $0.03 | $0.03 | $0.00 | 99 | oracle | `0x00acd500` |
| 2026-11-14 21:58 `0xa9a126c436` | WETH/USDC | $7.61 | $0.01 | $0.00 | $0.00 | 33 | oracle | `0x00acd500` |
| 2026-11-12 18:23 `0xe37648eadf` | WBTC/USDC | $1.59 | $0.01 | $0.01 | $0.00 | 1,193 | oracle | `0x00acd500` |
| 2026-11-21 01:55 `0xfd69891f5f` | WBTC/USDC | $1.02 | $0.00 | $0.00 | $0.00 | 37 | oracle | `0x00acd500` |
| 2026-12-06 02:34 `0xf38c5691e6` | WBTC/USDT | $0.82 | $0.00 | $0.00 | $0.00 | 8,337 | oracle | `0x00acd500` |
| 2026-12-09 06:04 `0x97100c47f7` | cbBTC/USDT | $0.40 | $0.00 | $0.00 | $0.00 | 2,716 | oracle | `0x00acd500` |
| 2026-11-03 00:22 `0xb471783d1e` | pufETH/USDC | $0.43 | $0.00 | $0.00 | $0.00 | 2,077 | oracle | `0x00acd500` |

Winnable profit (NOT PROVEN) came on 9 of 57 days. The best 3: 2026-11-21 (3 events, $1.67), 2026-11-08 (1 events, $0.61), 2026-11-15 (1 events, $0.18). Without them it is $0.16 a month.

The same question with other assumptions:

| Assumption | A month | Without the largest | Events |
| --- | ---: | ---: | ---: |
| as defined | $1.45 | $0.58 | 14 |
| profit kept on chain, unsold collateral included, instead of our quote | $252.36 | $118.85 | 117 |
| unknown quotes replaced by the profit kept on chain, unsold collateral included | $252.06 | $118.55 | 94 |
| delay of at least 1 block | $1.45 | $0.58 | 14 |
| delay of at least 2 blocks | $1.23 | $0.35 | 10 |
| delay of at least 25 blocks | $0.03 | $0.01 | 8 |
| already profitable 1 blocks before it was taken | $1.45 | $0.58 | 14 |
| everything seized in one block sold as one trade | $1.45 | $0.58 | 14 |


## Ethereum, all 60 days

### Coverage

|  | Events |
| --- | ---: |
| `Liquidate` logs on chain | 1,903 |
| same events returned by the Morpho API | 1,903 (0 missing, 0 extra) |
| random events confirmed field by field on a second RPC | 20 of 20 |
| past state from public endpoints, identical on Alchemy | 40 of 40 |
| left after the market filters | 1,834 |
| self-liquidations removed | 2 |
| measured | 1,832 (100.0% of the repaid value) |
| profit unknown, no pool we can quote | 989 ($14,854,063 repaid) |

### What was paid

|  | 60 days | Median per event |
| --- | ---: | ---: |
| Repaid | $83,210,227 | $6,052 |
| Seized, at the oracle price | $87,660,952 | $6,563 |
| Bonus, at the oracle price | $4,450,725 | $398.65 |
| Bad debt | $23,545 | $0.00 |
| Gas, all of it | $91,282 | $10.19 |
| of which above the base fee | $8,415 | $0.00 |
| Paid to builders by the winners | $2,588,864 | $36.49 |
| Net profit by our quotes, after payments | -$11,965,200 | -$8.35 |
| Profit kept on chain after payments, unsold collateral included, 1,578 events where the logs show it | $181,971 | $3.25 |
| of which unsold collateral at pool prices, not realized in the transaction | -$26,305 |  |

"Net by our quotes" and "Kept on chain" are both after the payment to the builder and gas.

Our quotes add up to -$11,965,200 although the winners kept $181,971. Unsold collateral at pool prices does not explain it, its part of that adds up to -$26,305. Our quotes do not know the pools and market makers that take large sales here, see "Selling the collateral".

### How long they were available

| delayBlocks | Events | Share | Repaid | Share of value | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: |
| same block (0) | 533 | 29.1% | $56,906,345 | 68.4% | -$9,800,780 |
| 1 | 88 | 4.8% | $4,743,778 | 5.7% | -$878,130 |
| 2 | 32 | 1.7% | $911,416 | 1.1% | -$14,344 |
| 3 to 4 | 30 | 1.6% | $1,148,026 | 1.4% | -$162,372 |
| 5 to 49 | 291 | 15.9% | $9,796,759 | 11.8% | -$829,617 |
| 50 to 4,999 | 618 | 33.7% | $8,754,418 | 10.5% | -$279,812 |
| 5,000 and more | 240 | 13.1% | $949,486 | 1.1% | -$145.73 |

### What made them liquidatable

| Trigger | Events | Repaid | Landed in the same block | Next block | Later | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| oracle | 1,557 | $81,098,147 | 474 | 87 | 996 | -$11,965,040 |
| interest | 254 | $1,767,864 | 40 | 1 | 213 | -$139.48 |
| user | 13 | $343,444 | 13 | 0 | 0 | -$0.33 |
| oracle came back | 3 | $714.01 | 2 | 0 | 1 | $0.00 |
| unknown | 4 | $58.23 | 4 | 0 | 0 | -$19.57 |
| mixed | 1 | $0.04 | 0 | 0 | 1 | $0.00 |

Of the liquidations an oracle update caused, 69.2% by value landed in the same block as the update and 5.8% in the next one. In 29 of them ($352,052) the price update was inside the liquidator's own transaction.

### Competition

|  |  |
| --- | ---: |
| Liquidator addresses | 251 |
| of which profitable | 41 |
| Share of profit, top 1 | 22.4% |
| Share of profit, top 3 | 51.0% |
| Share of profit, top 10 | 90.8% |
| Active in the last 30 days | 163 |
| of which made their first liquidation ever in the last 60 days | 131 |
| Started in the last 60 days and profitable | 34 |
| Share of profit kept on chain, unsold collateral included, top 3 addresses | 40.7% |
| Share of the gross bonus, top 3 | 33.4% |
| Operators, when contracts called by the same sender count as one | 193 |
| Share of profit, top 1 / 3 / 10 operators | 22.5% / 51.2% / 91.3% |
| Operators with no address older than 60 days and a profit | 28 |

"Net by our quotes" and "Kept on chain" are both after the payment to the builder and gas.

| Liquidator address | Operator | Events | Repaid | Net by our quotes, after payments | Kept on chain, after payments | of which unsold | Winnable part (NOT PROVEN) | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x05208eb95846a6c32f4e9e89a137ee5317f3e52c` | `0x05208eb9` | 1 | $538,981 | $4,826 | $65.24 | $0.00 | $0.00 | 2026-12-04 |
| `0x0becad2c658bb1b078576bdccdeae7c39579de31` | `0x0becad2c` | 1 | $658,929 | $3,308 | $10.52 | $0.00 | $0.00 | 2026-12-05 |
| `0xfa653acca123c3d4af1f5f24daf8cf57de963beb` | `0xfa653acc` | 7 | $1,973,934 | $2,849 | $1,299 | $0.00 | $0.00 | 2026-12-03 |
| `0xf4cd9ae58c6f57e7f75fc54b5037c874731cd2ae` | `0x41e8e31e` | 2 | $58,386 | $2,448 | $19.95 | $0.00 | $0.00 | 2026-06-05 |
| `0x3bf88fcc6ef008df2b2d2bafee3a529652bf5e68` | `0x3bf88fcc` | 5 | $261,500 | $1,887 | $356.17 | $0.00 | $0.00 | 2026-12-01 |
| `0x41e8e31ee3f52c3b9f5a971c0c7be27950b9732e` | `0x41e8e31e` | 14 | $21,859 | $1,724 | $7.15 | $0.00 | $0.00 | 2026-05-22 |
| `0x7cc79ab7b0b7f45ecf8b52a22a8b50e53d5b3311` | `0x7cc79ab7` | 4 | $83,430 | $1,324 | $104.07 | -$60.61 | $1,385 | 2026-12-04 |
| `0xbd32122bad41a09f2405bb374a83877d8245079c` | `0xbd32122b` | 2 | $13,973 | $465.40 | $198.10 | $0.00 | $517.60 | 2025-04-12 |
| `0x17701ea4718c8228b26912d6dd81a64341a2d2b9` | `0x17701ea4` | 5 | $113,225 | $429.40 | $379.46 | $0.00 | $0.00 | 2026-11-14 |
| `0xa8b7643a8331fe18fb35642646aea7e993a747fc` | `0xa8b7643a` | 3 | $23,569 | $313.40 | $138.60 | $0.00 | $0.00 | 2026-06-19 |

Best of the ones that started in the last 60 days:

| Liquidator address | Operator | Events | Repaid | Net by our quotes, after payments | Kept on chain, after payments | of which unsold | Winnable part (NOT PROVEN) | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x05208eb95846a6c32f4e9e89a137ee5317f3e52c` | `0x05208eb9` | 1 | $538,981 | $4,826 | $65.24 | $0.00 | $0.00 | 2026-12-04 |
| `0x0becad2c658bb1b078576bdccdeae7c39579de31` | `0x0becad2c` | 1 | $658,929 | $3,308 | $10.52 | $0.00 | $0.00 | 2026-12-05 |
| `0xfa653acca123c3d4af1f5f24daf8cf57de963beb` | `0xfa653acc` | 7 | $1,973,934 | $2,849 | $1,299 | $0.00 | $0.00 | 2026-12-03 |
| `0x3bf88fcc6ef008df2b2d2bafee3a529652bf5e68` | `0x3bf88fcc` | 5 | $261,500 | $1,887 | $356.17 | $0.00 | $0.00 | 2026-12-01 |
| `0x7cc79ab7b0b7f45ecf8b52a22a8b50e53d5b3311` | `0x7cc79ab7` | 4 | $83,430 | $1,324 | $104.07 | -$60.61 | $1,385 | 2026-12-04 |
| `0x17701ea4718c8228b26912d6dd81a64341a2d2b9` | `0x17701ea4` | 5 | $113,225 | $429.40 | $379.46 | $0.00 | $0.00 | 2026-11-14 |
| `0xe7b0855437d36a29d8ff806d29be78338a35645b` | `0xe7b08554` | 3 | $48,332 | $252.52 | $8.71 | $0.00 | $0.00 | 2026-12-04 |
| `0x37df210183484a7434d87ef611c682e419146dea` | `0x049bb2ac` | 1 | $16,088 | $227.41 | $0.67 | $0.00 | $0.00 | 2026-11-08 |

### By market

| Market | LLTV | Events | Repaid | Net profit | Liquidators | Top 1 | Top 3 | Top 10 | Winnable a month (NOT PROVEN) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| WBTC/USDC `0x3a85e6` | 0.86 | 152 | $21,963,009 | -$461,986 | 45 | 25.1% | 64.2% | 98.1% | $407.73 |
| WBTC/USDT `0xa921ef` | 0.86 | 104 | $16,358,095 | -$431,530 | 39 | 78.9% | 96.1% | 100.0% | $57.25 |
| cbBTC/USDC `0x64d65c` | 0.86 | 118 | $11,432,108 | -$7,191,761 | 40 | 87.4% | 99.4% | 100.0% | $368.45 |
| dCOMP/USDC `0x24852d` | 0.625 | 618 | $9,827,406 | $0.00 | 25 | n/a | n/a | n/a | $0.00 |
| wstETH/USDT `0xe7e969` | 0.86 | 49 | $7,865,421 | -$1,032,032 | 30 | 47.0% | 94.2% | 100.0% | $20.50 |
| wstETH/USDC `0xb32349` | 0.86 | 39 | $2,567,769 | -$1,227,064 | 22 | 90.1% | 100.0% | 100.0% | $1.73 |
| WBTC/EURCV `0xb7a75c` | 0.86 | 25 | $1,510,374 | $2,514 | 15 | 69.1% | 98.6% | 100.0% | $161.09 |
| LBTC/USDC `0xbf02d6` | 0.86 | 11 | $843,237 | $0.00 | 10 | n/a | n/a | n/a | $0.00 |
| kBTC/RLUSD `0x15bb2a` | 0.86 | 8 | $795,913 | $0.00 | 5 | n/a | n/a | n/a | $0.00 |
| WBTC/RLUSD `0xa128dd` | 0.86 | 11 | $785,142 | $5,949 | 9 | 83.9% | 100.0% | 100.0% | $394.82 |
| rswETH/msETH `0x0d55c3` | 0.945 | 5 | $721,831 | $0.00 | 4 | n/a | n/a | n/a | $0.00 |
| cbBTC/EURCV `0x82053f` | 0.86 | 11 | $609,605 | -$201,022 | 10 | 81.0% | 100.0% | 100.0% | $6.60 |
| ynETHx/msETH `0xd2630c` | 0.915 | 108 | $598,457 | $0.00 | 31 | n/a | n/a | n/a | $0.00 |
| stUSDS/USDC `0xd570c1` | 0.86 | 18 | $597,540 | $0.00 | 11 | n/a | n/a | n/a | $0.00 |
| wstETH/EURCV `0x0b352b` | 0.86 | 6 | $472,455 | -$394,364 | 6 | 95.5% | 100.0% | 100.0% | $6.79 |
| WETH/USDC `0x94b823` | 0.86 | 56 | $432,381 | -$10,566 | 32 | 65.5% | 96.2% | 100.0% | $20.00 |
| WBTC/EURCV `0x80c97d` | 0.86 | 4 | $431,169 | -$23,838 | 4 | 84.4% | 100.0% | 100.0% | $23.13 |
| weETH/USDT `0xc2c53d` | 0.86 | 1 | $428,668 | $6,955 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| WBTC/USDT `0x3c5a24` | 0.86 | 8 | $403,041 | -$20,726 | 6 | 100.0% | 100.0% | 100.0% | $0.00 |
| weETH/RLUSD `0xea4bfb` | 0.86 | 3 | $395,336 | $3,919 | 3 | 100.0% | 100.0% | 100.0% | $0.00 |

### Winnable profit, NOT PROVEN

269 of the 336 calm liquidations that stood open for a block or more are in collateral we cannot quote, so we do not know whether anybody could have sold it at a profit. The amounts cover only what we can quote.

Winnable means a net profit above zero and a delay of at least 1 blocks.

|  |  |
| --- | ---: |
| Winnable events (NOT PROVEN) | 71 |
| Total in 60 days | $6,281 |
| A month | $3,140 |
| Median event | $7.78 |
| Largest event | $1,385 (22.0% of the total) |
| A month without the largest | $2,448 |

| Week starting | Winnable events (NOT PROVEN) | Profit | Largest |
| --- | ---: | ---: | ---: |
| 2026-10-31 | 1 | $0.00 | $0.00 |
| 2026-11-07 | 6 | $0.90 | $0.61 |
| 2026-11-14 | 5 | $1.86 | $1.66 |
| 2026-11-28 | 56 | $6,278 | $1,385 |
| 2026-12-05 | 3 | $0.01 | $0.01 |

| Largest winnable events (NOT PROVEN) | Market | Repaid | Net by our quotes, after payments | Kept on chain, after payments | of which unsold | Delay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-12-04 22:50 `0x6eb5df3fd5` | WETH/USDT | $78,693 | $1,385 | $108.47 | $0.08 | 12 | oracle | `0x7cc79ab7` |
| 2026-12-04 23:14 `0x4a00874789` | cbBTC/RLUSD | $26,514 | $1,060 | $529.27 | $0.00 | 32 | oracle | `0xf000042d` |
| 2026-12-04 23:25 `0x82ce5b5548` | WBTC/RLUSD | $87,005 | $789.65 | $14.12 | $0.00 | 5 | oracle | `0x2f58c315` |
| 2026-12-04 22:49 `0xd34994c610` | SPX/USDC | $11,433 | $517.60 | $181.93 | $0.00 | 2 | oracle | `0xbd32122b` |
| 2026-12-05 12:50 `0x09d9761fd6` | cbBTC/USDC | $115,209 | $448.21 | $448.21 | $0.00 | 1 | oracle | `0xf000042d` |
| 2026-12-04 23:29 `0xde1dc2d484` | WBTC/USDC | $101,193 | $243.13 | $16.14 | $0.00 | 1 | oracle | `0xb82aac6a` |
| 2026-12-04 23:21 `0x033737163d` | WBTC/USDC | $128,474 | $201.77 | $36.61 | $0.00 | 75 | oracle | `0xf000042d` |
| 2026-12-03 09:55 `0x4d43838cf9` | WBTC/EURC | $24,439 | $164.36 | -$59.70 | $0.00 | 16 | oracle | `0x1fb5abe6` |
| 2026-12-04 23:23 `0xacd34ab40a` | cbBTC/USDC | $26,611 | $158.27 | $95.34 | $0.00 | 81 | oracle | `0x90b36f07` |
| 2026-12-03 09:55 `0x2b19c27136` | WBTC/EURCV | $13,156 | $155.85 | $5.56 | $0.00 | 9 | oracle | `0xfe6e8f41` |
| 2026-12-05 12:57 `0x569a3b1643` | LsETH/USDC | $18,111 | $125.58 | $199.72 | $0.00 | 5 | oracle | `0x91545c5a` |
| 2026-12-04 23:21 `0x2572f7ef18` | WBTC/USDC | $32,991 | $124.95 | $6.42 | $0.00 | 71 | oracle | `0xe51c5ac6` |

Winnable profit (NOT PROVEN) came on 12 of 60 days. The best 3: 2026-12-04 (23 events, $4,954), 2026-12-05 (25 events, $873.98), 2026-12-03 (9 events, $450.59). Without them it is $1.38 a month.

The same question with other assumptions:

| Assumption | A month | Without the largest | Events |
| --- | ---: | ---: | ---: |
| as defined | $3,140 | $2,448 | 71 |
| profit kept on chain, unsold collateral included, instead of our quote | $58,284 | $53,945 | 819 |
| unknown quotes replaced by the profit kept on chain, unsold collateral included | $47,920 | $43,581 | 709 |
| delay of at least 1 block | $3,140 | $2,448 | 71 |
| delay of at least 2 blocks | $2,708 | $2,015 | 56 |
| delay of at least 25 blocks | $931.06 | $401.21 | 30 |
| already profitable 1 blocks before it was taken | $1,924 | $1,232 | 60 |
| everything seized in one block sold as one trade | $2,962 | $2,269 | 69 |


## The two kept-profit fixes and the older study

Two mistakes were fixed for Ethereum: a token that nobody prices counted as nothing instead of making the profit unknown, and an address that several operators pay into counted as the winner's wallet. **Both only run for Ethereum.** That is why the Base and Robinhood Chain study came out identical, it does not show that the fixes have no effect there. So they were switched on in a copy. The numbers of that study were not replaced, it now gives the kept profit as the range below.

| 60 days | Fix | Events with another kept profit | Now unknown | Kept, 60 days | Kept, calm | Top 3 by kept profit, calm | Newcomers, median | Top 25% from | Best | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Base | main count of that study | 0 of 41,618 | 0 | $5,486,629 | $1,637,590 | 82.3% | $0.00 | $18.73 | $564,750 | NO-GO |
| Base | unpriced tokens | 850 of 41,618 | 53 | $5,506,569 | $1,637,883 | 82.3% | $0.00 | $18.73 | $564,750 | NO-GO |
| Base | shared addresses | 1,572 of 41,618 | 0 | $5,309,641 | $1,588,614 | 84.0% | $0.00 | $14.23 | $564,750 | NO-GO |
| Base | both | 2,130 of 41,618 | 13 | $5,328,491 | $1,588,805 | 84.0% | $0.00 | $14.23 | $564,750 | NO-GO |
| Base | only known contracts left out | 723 of 41,618 | 0 | $5,483,654 | $1,637,397 | 82.3% | $0.00 | $20.59 | $564,750 | NO-GO |
| Base | the same, and unpriced tokens | 1,280 of 41,618 | 24 | $5,502,042 | $1,637,588 | 82.3% | $0.00 | $20.59 | $564,750 | NO-GO |
| Base | main count, without joins that rest only on a wallet | 0 of 41,618 | 0 | $5,486,629 | $1,637,590 | 82.3% | $0.00 | $18.69 | $564,750 | NO-GO |
| Robinhood Chain | main count of that study | 0 of 142 | 0 | $37,800 | $36,825 | 97.0% | at most $1.27 | at most $23.47 | at most $14,814 | NO-GO |
| Robinhood Chain | unpriced tokens | 0 of 142 | 6 | $37,792 | $36,817 | 97.0% | at most $1.27 | at most $23.47 | at most $14,814 | NO-GO |
| Robinhood Chain | shared addresses | 26 of 142 | 0 | $35,917 | $35,621 | 99.2% | at most $0.18 | at most $12.69 | at most $14,814 | NO-GO |
| Robinhood Chain | both | 25 of 142 | 5 | $35,916 | $35,620 | 99.2% | at most $0.18 | at most $12.69 | at most $14,814 | NO-GO |
| Robinhood Chain | only known contracts left out | 0 of 142 | 0 | $37,800 | $36,825 | 97.0% | at most $0.86 | at most $21.72 | at most $14,814 | NO-GO |
| Robinhood Chain | the same, and unpriced tokens | 0 of 142 | 6 | $37,792 | $36,817 | 97.0% | at most $0.86 | at most $21.72 | at most $14,814 | NO-GO |
| Robinhood Chain | main count, without joins that rest only on a wallet | 0 of 142 | 0 | $37,800 | $36,825 | 97.0% | at most $1.27 | at most $23.19 | at most $14,814 | NO-GO |

"At most" on Robinhood Chain, because failed transactions were not measured there and their gas is not taken off.

No condition of the older study changes with any of them, so both verdicts stay NO-GO.

Is the shared-address fix right there? It is a range because several liquidators pay into the same address and nobody can tell whether it is the wallet of one owner: the low end leaves the money out and the address joins nobody, the high end takes it for the wallet of one owner, counts the money and joins everybody who is credited with it. Known vaults, routers and fee contracts count in neither. A contract is known when it is a token or a vault, or when its source is published and is not a wallet. Everything else stays unclear.

| Shared addresses that only receive | What it is | Transactions | Liquidators | Kept profit that depends on it |
| --- | ---: | ---: | ---: | ---: |
| Base `0xd69719a8bda1cc82b2c2fb4ce84493689759cee4` | plain wallet, unclear, joins nobody in the main count (a contract or too busy for one person) | 108 | 3 | $85,772 |
| Base `0x05ec4c0436b777a15c0641916889a40ce120d053` | plain wallet, unclear, joins 2 liquidators in the main count | 135 | 2 | $33,714 |
| Base `0xf896f346caaeb19086d61fcaf21f9acbeffa69de` | plain wallet, unclear, joins 5 liquidators in the main count | 27 | 5 | $16,056 |
| Base `0x76e8d5c2fcb95dcd8e72e86022be76eab02c2160` | plain wallet, unclear, joins nobody in the main count | 14 | 4 | $15,638 |
| Base `0xd73154dedbf378e479a6be2e5bee0b65483d760b` | plain wallet, unclear, joins 3 liquidators in the main count | 9 | 3 | $7,160 |
| Base `0xd9d8179e3ff0c342753ce2edf15650fba305b1f7` | plain wallet, unclear, joins 3 liquidators in the main count | 11 | 4 | $6,366 |
| Base `0x2d25a5edfd27e1f71652477e1a204726883ba402` | contract PoolFees, not the winner's, joins nobody | 41 | 14 | $2,211 |
| Base `0xc6e2501239a46089b4accf2188cdfc760ab2d0ba` | plain wallet, unclear, joins 3 liquidators in the main count | 28 | 3 | $2,129 |
| Base `0xe97a97f2e4b191fbf2860d8cc18e48a029fb531c` | contract PoolFees, not the winner's, joins nobody | 145 | 10 | $1,817 |
| Base `0x1c6e6db469419167b42cb08bf19745549bb1bb07` | plain wallet, unclear, joins 4 liquidators in the main count | 21 | 4 | $1,779 |
| Robinhood Chain `0x7f21763bc20d29325fbe8431a53da0b9fe391c62` | plain wallet, unclear, joins nobody in the main count (a contract or too busy for one person) | 10 | 2 | $1,310 |
| Base `0x1111110f0f73c0b2ef09ec012eae758b3e03a902` | plain wallet, unclear, joins nobody in the main count | 19 | 11 | $526.35 |
| Robinhood Chain `0xb3f8d0c709ead428cfc1fe919eabc4e72d559e9d` | plain wallet, unclear, joins nobody in the main count (a contract or too busy for one person) | 6 | 3 | $519.55 |
| Base `0x0cff5f2f4171db0b187ad99f05dcca08b0eebdd6` | contract PoolFees, not the winner's, joins nobody | 116 | 24 | $320.93 |
| Base `0xe4311839f5583aa7133f759aa4d3c5629edc1eca` | plain wallet, unclear, joins nobody in the main count | 3 | 2 | $223.79 |
| Base `0x0a8e4fb25b939667e27ab8847f97931c3a12e7a1` | contract without published source, unclear, joins nobody in the main count (a contract or too busy for one person) | 356 | 2 | $148.95 |

| Kept profit that depends on shared addresses, 60 days | Known contracts | Unclear |
| --- | ---: | ---: |
| Base | $4,877 | $170,166 |
| Robinhood Chain | $0.00 | $1,882 |

| Range over all of it | Kept, 60 days | Kept, calm | Top 3 by kept profit, calm, operators | `0x9cBb` kept, 60 days | `0x9cBb` kept, calm | Newcomers, top 25% from | Verdict at both ends |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Base | $5.31M to $5.50M | $1.59M to $1.64M | 82.3% to 84.0% | $3,194,746 | $958,214 | $14.23 to $20.59 | NO-GO |
| Robinhood Chain | $35.9K to $37.8K | $35.6K to $36.8K | 97.0% to 99.2% |  |  | at most $12.69 to $21.72 | NO-GO |

## Excluded markets

| Reason | Markets | Events | Repaid | Full bonus at the oracle price |
| --- | ---: | ---: | ---: | ---: |
| an owner or role can change the price or its source | 11 | 25 | $22,676 | $979.88 |
| fixed price or no outside source found | 6 | 39 | $3,658 | $96.53 |
| loan token not verified by our rule | 5 | 5 | $87.38 (2 events unknown) | $1.53 (2 events unknown) |

**Can the function really change the price?** A telling name is not enough, so every such function was called in a simulation, right before the last liquidation of the market, by the owner and every other address the contract gives away. Where a call went through and price() stayed the same, it was tried again: through the proxy in front of the contract, with the price read a day later, and with the price as Morpho sees it. In 11 markets price() changed, or the published source names who may change it. In 5 of them the function is setDelegate(address). There it is no voting or endpoint delegate: it swaps the contract that price() is read from. 6 markets have a fixed price or no source outside the oracle. None stays unclear. No market is left out for a function that did not move its price in a simulation. The check decides the reason, not which markets are left out, so nothing was measured again.

**Leaving out markets whose price an owner or role can change is a judgement.** Many price feeds we accept can also be changed by their owners: the owner of a Chainlink feed proxy, a multisig of Chainlink, can point it to another source. We trust some owners and not others. The 11 markets left out for this reason had a full bonus of $979.88 in 60 days, before any cost. That is enough to lift at most 1 operator to $300 a month.

A loan token that is not verified by our rule is not a fake. The rule only knows tokens that a market listed by Morpho lends, and real ones such as DAI on Base fall outside it. These markets were not measured. Their full bonus, before any cost, was $1.53 in 60 days, plus 2 events without a price. That is enough to lift no operator to $300 a month.

<details><summary>All 22 excluded markets</summary>

| Market | Id | Events | Repaid | Reason | Detail |
| --- | ---: | ---: | ---: | ---: | ---: |
| WETH/USDT | `0xd318a3bd` | 8 | $808.28 | an owner or role can change the price or its source | 0x4c3724bcb7a64bf43019747cadce4ae46de7d6db has set(int256). A simulated set(int256) from 0xea80638d865ac0a1737a3fc546ce780ad266a912 (owner()) changed price() |
| liUSD-1w/USDC | `0x278ca551` | 4 | $770.98 | an owner or role can change the price or its source | 0x8abc952f91db6695e765744ae340bc5ea4b344c1 has setPrice(uint256). By its published source an account with the role ORACLE_MANAGER sets the price with setPrice() |
| wstETH/USDS | `0x3eb3899b` | 3 | $20,983 | an owner or role can change the price or its source | 0x871b119c40d512ad3839c7f15456d4717be8f12c has setDelegate(address). A simulated setDelegate(address) from 0x2625bfb6ad9840c2c0abb48f150eb9158393c466 (owner()) changed price() |
| CULT/USDS | `0x0655e0c8` | 2 | $0.99 | an owner or role can change the price or its source | 0x851d005673a4bfd00b59ede31424cd8beb679cef has setDelegate(address). A simulated setDelegate(address) from 0x2625bfb6ad9840c2c0abb48f150eb9158393c466 (owner()) changed price() |
| wstETH/USDC | `0x7433095f` | 2 | $0.78 | an owner or role can change the price or its source | 0x4dba941060e6aea542c07efb855e81cc34ffb1fc has set(uint256). A simulated set(uint256) from 0xc78025911c78ed091f4e442e3006f706fa8df850 (owner()) changed price() |
| USDS/wstETH | `0xd3620cb7` | 1 | $8.76 | an owner or role can change the price or its source | 0x77a04317ef0819a7d20f79e70cef87d088d7f995 has setDelegate(address). A simulated setDelegate(address) from 0x6b22171a3eb9cf39c0f3e56c4713f2e30e1ba262 (owner()) changed price() |
| USDS/wstETH | `0x584f1254` | 1 | $0.23 | an owner or role can change the price or its source | 0x73700aedbb8c3c4692d820d0b9bcf45c38d0f091 has setDelegate(address). A simulated setDelegate(address) from 0x6b22171a3eb9cf39c0f3e56c4713f2e30e1ba262 (owner()) changed price() |
| CULT/USDS | `0xb1115c39` | 1 | $0.00 | an owner or role can change the price or its source | 0x851d005673a4bfd00b59ede31424cd8beb679cef has setDelegate(address). A simulated setDelegate(address) from 0x2625bfb6ad9840c2c0abb48f150eb9158393c466 (owner()) changed price() |
| WETH/USDC | `0x9463cebf` | 1 | $69.08 | an owner or role can change the price or its source | 0xa22851b7ef9e5432e3f0b9448a9b032cad7b4123 has setBasePrice(uint256). A simulated setBasePrice(uint256) from 0x2f9e49af43f7a715c15de3ea72d67e7238aa0d61 (owner()) changed price() |
| wstETH/WETH | `0x5b8c72c3` | 1 | $17.02 | an owner or role can change the price or its source | 0xc91309df942b03aaab00586c1ca6406b3488628c has lower(uint256). A simulated lower(uint256) from 0xbf30a98a3d5c1cc5541e6286a7d69ccc9a2a18e0 (owner()) changed price() |
| wstETH/WETH | `0xfe8cc536` | 1 | $16.99 | an owner or role can change the price or its source | 0x0c39767044514aaccfd0c1611b71baf620d0f9bf has lower(uint256). A simulated lower(uint256) from 0xbf30a98a3d5c1cc5541e6286a7d69ccc9a2a18e0 (owner()) changed price() |
| eUSDe/USDe | `0x140fe487` | 30 | $3,609 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| USDe/DAI | `0x8e6aeb10` | 4 | $8.91 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| deUSD/USDC | `0xbd1ad3b9` | 2 | $9.58 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| savETH/WETH | `0x66c19b7c` | 1 | $15.56 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| WETH/USDC | `0x3fbd129e` | 1 | $5.00 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| WETH/USDC | `0x53e1936a` | 1 | $10.00 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| gtWETH/USDA | `0xdfd730c5` | 1 | unknown | loan token not verified by our rule | 0x0000206329b97DB379d5E1Bf586BbDB969C63274 |
| hemiBTC/VUSD | `0x55609be6` | 1 | $1.03 | loan token not verified by our rule | 0xCa83DDE9c22254f58e771bE5E157773212AcBAc3 |
| hemiBTC/VUSD | `0xc48fbb6a` | 1 | $86.09 | loan token not verified by our rule | 0x677ddbd918637E5F2c79e164D402454dE7dA8619 |
| C/L | `0x47caa762` | 1 | unknown | loan token not verified by our rule | 0x234929628d8241963EF614E4885e4fdF3794061F |
| srRoyUSDC/pmUSD | `0x72cc7943` | 1 | $0.26 | loan token not verified by our rule | 0xC0c17dD08263C16f6b64E772fB9B723Bf1344DdF |

</details>

## Method

The method of the Base and Robinhood Chain study (docs/liquidation-study.md) with these changes:

1. **Payments to the builder.** Every ETH transfer of a liquidation block, internal ones included, was read from Alchemy's transfer index. A payment is ETH, WETH or a priced token that reached the fee recipient of any studied block, inside the liquidation, as a separate transfer, or in another transaction of the same sender in that block. The payment is a cost like gas. It is zero only when all of that was read and nothing was found. If anything is missing, the payment and every profit of that event are unknown.
2. **Kept profit** follows ETH transfer by transfer instead of through balances, so two transactions in one block cannot be mixed up. Collateral that was kept and that no known pool prices makes the kept profit unknown.
3. **Realized** is the cash left right after the liquidation transaction, without collateral still held. "Unsold" means not sold in that transaction. What happened to it later is not known. If the cash is negative but the held collateral covers it, realized is zero. If the total is a loss, it is that loss. The kinder formula of phase 2 (kept profit times the share sold) is shown next to it.
4. **Usable quote.** Our quoter answered for the sale, and a sale of $1,000 at the same moment paid within 10% of the oracle price. Otherwise the pool is dead or the token trades somewhere we do not look.
5. **profitableDelay** is the liquidation block minus the first block at whose end the liquidation paid after swap costs, gas and the payment the real winner made. Everything seized in one block with the same collateral and loan token is one sale. Winnable means a profit and a delay of at least 1.
6. **Loan tokens.** Mainnet has many small markets in real tokens that Morpho does not list. A loan token is genuine when a listed market uses it, or when Morpho does not mark it as unrecognized and DefiLlama prices exactly that address with a confidence of 0.9 or more.
7. **Failed transactions** come from the whole window of SQD's archive, not from a sample. Failed attempts inside a bundle never reach a block and cost nothing.

## Unknowns and limits

- **Winnable profit is NOT PROVEN.** 269 of the 336 calm liquidations that stood open for a block or more are in collateral we cannot quote, so we do not know whether anybody could have sold it at a profit. Where we can quote, it says a liquidation was open and paid at the winner's price. It does not say a newcomer would have beaten the others who saw it.
- **Quotes.** 9.8% of the calm gross bonus has no usable quote. Those events are not valued at the oracle price anywhere in the gates. A usable quote also does not mean a good one: for large sales our quotes are far below what the winners got, so winnable profit on large liquidations may be too low. Of the 36 calm ones with a bonus of $1,000 or more and a usable quote, 34 were taken in the same block, where nothing is winnable.
- **Payments.** 0 events have an unknown payment. A payment from a wallet of the winner that did not send the liquidation cannot be seen. An address that only receives counts as the winner's own, so a payment to an unknown third party can look like profit.
- **Wallets.** Pools and other addresses cannot always be told apart, see "Where the bonus went".
- **Mixed transactions.** 23 calm events have a kept profit that the liquidation cannot explain. The section after the verdict shows the gate with and without them.
- **Collateral that was kept.** What it brought later is not known.
- **Operators.** Two contracts of one person with no link on chain count as two. A new address of an old operator with no link counts as a newcomer.
- **Failed bundles** leave no trace, so nobody can say how often the newcomers tried.
- **Public endpoints** served most past states. 40 of 40 samples are identical on Alchemy.
- **Alchemy CU**, counted from the published price of each call: 260 in stage 1 and 179,278 in stage 2.
