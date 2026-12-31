# Could a new Morpho Blue liquidator win anything?

Read-only study of the liquidations between 2026-10-31 18:00 and 2026-12-30 18:00 UTC (60 days). Written by `npm run liq-study`.

| Chain | Final verdict | Period that decides | Why |
| --- | ---: | ---: | ---: |
| Robinhood Chain | **NO-GO** | all 60 days | **Fails**: winnable profit without the largest event is $0.00 a month (needs more than $300). **Fails**: the top 3 liquidators take 92.3% of profit by our quotes, 93.1% to 97.7% of the profit kept on chain, unsold collateral included, and 89.9% of the gross bonus (the highest of the three must be under 90%). Holds: 22 addresses that started in the last 60 days are profitable (needs at least one) |
| Base | **NO-GO** | calm period, without December 3 to 5 | Holds: winnable profit, counted from the first profitable block, is $3,790 a month without the largest event (needs more than $300). **Fails**: the top 25% of the 337 independent newcomers starts at $18.73 kept a month, unsold collateral included (needs at least $300) |

Robinhood Chain needs all three: more than $300 a month without the largest event, a top 3 share under 90% by every measure we have, and at least one profitable address that started inside the window. Base follows a revised rule with two conditions. An earlier GO for Base is in the section "History".

## The crash was cut out after the data was read

December 3 to 5 (UTC) is left out of the calm period. That cut was made after the Base data showed that the crash held most of the profit: 92.3% of what the revised rule finds winnable on Base fell on those three days. The revised rule for Base was written at that point too. So the calm verdict is a judgement about ordinary days, not a test that was fixed in advance.

| Condition | Needed | Without December 3 to 5 | With the crash |
| --- | ---: | ---: | ---: |
| Base: winnable a month without the largest event | more than $300 | $3,790, holds | $92,173, holds |
| Base: top 25% of newcomers starts at, a month | at least $300 | $18.73, **fails** | $380.53, holds |
| Base: the same, not deciding: kept, unsold collateral included, low end |  | $14.23, **under $300** | $300.57, $300 or more |
| Base: the same, not deciding: kept, unsold collateral included, high end |  | $20.59, **under $300** | $378.38, $300 or more |
| Base: the same, not deciding: realized by the phase 2 formula, low end |  | $9.76, **under $300** | $209.08, **under $300** |
| Base: the same, not deciding: realized by the phase 2 formula, high end |  | $16.70, **under $300** | $270.45, **under $300** |
| Base: the same, not deciding: realized as the Ethereum study defines it, low end |  | $6.91, **under $300** | $147.51, **under $300** |
| Base: the same, not deciding: realized as the Ethereum study defines it, high end |  | $14.42, **under $300** | $168.35, **under $300** |
| **Base, all conditions**, the first column decides |  | **NO-GO** | **GO** |
| Robinhood Chain: winnable a month without the largest event | more than $300 | $0.00, **fails** | $0.00, **fails** |
| Robinhood Chain: top 3 share, highest measure | under 90% | 95.3%, **fails** | 93.1%, **fails** |
| Robinhood Chain: profitable newcomers | at least one | 21, holds | 22, holds |
| **Robinhood Chain, all conditions**, the second column decides |  | **NO-GO** | **NO-GO** |

**With the crash included, Base passes both conditions of the revised rule.** The NO-GO for Base therefore rests on leaving those days out. The newcomer condition holds only because of what was earned on those three days.

**The GO with the crash depends on how profit is counted.** The rule counts what newcomers kept, unsold collateral included, in the main count, and that decides: $380.53. 4 of the 6 other ways of counting are under $300: realized by the phase 2 formula, low end $209.08; realized by the phase 2 formula, high end $270.45; realized as the Ethereum study defines it, low end $147.51; realized as the Ethereum study defines it, high end $168.35. At $300 or more: kept, unsold collateral included, low end $300.57; kept, unsold collateral included, high end $378.38. The phase 2 formula takes the share of the collateral that was sold as the share of the profit that was realized. The Ethereum study counts only the cash left over once the unsold collateral is taken out.

**Kept is not the same as realized.** Where this document says winners or newcomers kept a profit, collateral they did not sell in the liquidation transaction counts at pool prices. That is what "unsold" means here. What happened to it later is not known. On Base the unsold part is $3,849,077 of $5.31M to $5.50M in 60 days and $1,315,843 of $1.59M to $1.64M in the calm period.

## Kept profit is a range

It is a range because several liquidators pay into the same address and nobody can tell whether it is the wallet of one owner: the low end leaves the money out and the address joins nobody, the high end takes it for the wallet of one owner, counts the money and joins everybody who is credited with it. Known vaults, routers and fee contracts count in neither. Both ends also cover the count that prices every token a winner received and calls the profit unknown when one has no price, so the high end can be a little above the main count. One number instead of a range means that nothing depends on it.

|  | Main count | Range |
| --- | ---: | ---: |
| Robinhood Chain, kept, 60 days | $37,800 | $35.9K to $37.8K |
| Robinhood Chain, kept, calm | $36,825 | $35.6K to $36.8K |
| Robinhood Chain, top 3 operators, share of the kept profit, 60 days | 96.3% | 96.3% to 98.7% |
| Robinhood Chain, top 3 operators, share of the kept profit, calm | 97.0% | 97.0% to 99.2% |
| Robinhood Chain, newcomers, median a month, calm | at most $1.27 | at most $0.18 to $0.86 |
| Robinhood Chain, newcomers, top 25% starts at, calm | at most $23.47 | at most $12.69 to $21.72 |
| Base, kept, 60 days | $5,486,629 | $5.31M to $5.50M |
| Base, kept, calm | $1,637,590 | $1.59M to $1.64M |
| Base, top 3 operators, share of the kept profit, 60 days | 72.6% | 72.4% to 74.7% |
| Base, top 3 operators, share of the kept profit, calm | 82.3% | 82.3% to 84.0% |
| Base, `0x9cBb` kept, 60 days | $3,194,746 | $3,194,746 |
| Base, `0x9cBb` kept, calm | $958,214 | $958,214 |
| Base, newcomers, median a month, calm | $0.00 | $0.00 |
| Base, newcomers, top 25% starts at, calm | $18.73 | $14.23 to $20.59 |

**The verdicts at both ends.** Robinhood Chain: NO-GO at both ends, and every condition comes out the same. Base: NO-GO at both ends, and every condition comes out the same.

The verdict and the tables that list single liquidators, newcomers or events use the main count. In it every address that only receives belongs to the winner, but it joins two liquidators only when both paid it themselves and it is neither a contract nor too busy for one person. So for the addresses marked "joins nobody in the main count" the main count is not consistent, while both ends of the range are. The main count can lie outside the range, because joins also change who is a newcomer.

### Joins that rest only on a shared wallet

A wallet that several liquidators pay into can join them to one operator and can also be the place where their profit went. Both follow from the same guess about who owns it, so a way of counting has to make that guess once. 13 wallets join liquidators that nothing else ties together:

| Chain | Wallet | Liquidators that paid it themselves | Operators without it | Kept profit that depends on it |
| --- | ---: | ---: | ---: | ---: |
| Robinhood Chain | `0xafc987783151bfa81a97d358145d0fce6a9a43fd` | `0x7e7e5a`, `0xfa4757`, `0x475b99` | 3 | $46.46 |
| Base | `0xf896f346caaeb19086d61fcaf21f9acbeffa69de` | `0x58f03b`, `0xaf9ad7`, `0x7f4d48`, `0xe4d797`, `0x6b97d4` | 5 | $16,056 |
| Base | `0xc6e2501239a46089b4accf2188cdfc760ab2d0ba` | `0xa30d6e`, `0xa7ed22`, `0xf9c592` | 2 | $2,129 |
| Base | `0xd9d8179e3ff0c342753ce2edf15650fba305b1f7` | `0x93d33a`, `0xdfb512`, `0xff1b9d` | 2 | $6,366 |
| Base | `0x05ec4c0436b777a15c0641916889a40ce120d053` | `0x70cbd7`, `0xdb24eb` | 2 | $33,714 |
| Base | `0x1c6e6db469419167b42cb08bf19745549bb1bb07` | `0x119302`, `0xef7e42`, `0xc306c3`, `0x4e2b56` | 2 | $1,779 |
| Base | `0xd73154dedbf378e479a6be2e5bee0b65483d760b` | `0x05fda6`, `0xa66d8e`, `0xdbf6eb` | 3 | $7,160 |
| Base | `0x8f9f42c24ad24f75435fe76c0e59c0bafa2ddaaf` | `0xcee740`, `0xbf3ab8` | 2 | $50.68 |
| Base | `0x9cb5bbbed21cdaeb9060ddbf9a641ea71be3ddca` | `0x3cf035`, `0x9e3657`, `0x317972` | 3 | $26.85 |
| Base | `0x6f9214ab5b98aaec55b584a3aac07fd43b7cde6f` | `0xecd48b`, `0xf70136`, `0x45ea1c`, `0xeb0752` | 2 | under $0.01 |
| Base | `0x338a08a11dd7bbbd9c97191f18eff79dccbafe99` | `0x35359f`, `0x2d7ec8` | 2 | $102.47 |
| Base | `0x9e5a9fe7015454bfbfc1bde2958afda8d3b206f3` | `0x6f479f`, `0xa8458a` | 2 | $34.38 |
| Base | `0x088c668bd7e3b05a01f364d5d158a8e82cdc78d7` | `0xfa3fa9`, `0x67e96a`, `0x47eb35` | 3 | $25.35 |

|  | Operators | Newcomers | Newcomers, top 25% from, calm | The same with the crash | Top 3 operators, kept, calm | The same, 60 days |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain, main count, with those joins | 41 | 27 | at most $23.47 | at most $26.09 | 97.0% | 96.3% |
| Robinhood Chain, main count without those joins, the money still counted | 43 | 29 | at most $23.19 | at most $24.71 | 97.0% | 96.3% |
| Robinhood Chain, low end: no joins, no money | 43 | 29 | at most $12.69 | at most $16.01 | 99.2% | 98.7% |
| Robinhood Chain, high end: joins and money for every unclear address | 37 | 24 | at most $21.72 | at most $25.40 | 97.0% | 96.3% |
| Base, main count, with those joins | 396 | 337 | $18.73 | $380.53 | 82.3% | 72.6% |
| Base, main count without those joins, the money still counted | 414 | 354 | $18.69 | $398.91 | 82.3% | 72.6% |
| Base, low end: no joins, no money | 414 | 354 | $14.23 | $300.57 | 84.0% | 74.7% |
| Base, high end: joins and money for every unclear address | 365 | 314 | $20.59 | $378.38 | 82.3% | 72.7% |

"At most" on Robinhood Chain, because failed transactions were not measured there and their gas is not taken off.

| Shared addresses behind the largest differences | What it is | Transactions | Liquidators | Kept profit that depends on it |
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

## Robinhood Chain: NO-GO

- **Fails**: winnable profit without the largest event is $0.00 a month (needs more than $300).
- **Fails**: the top 3 liquidators take 92.3% of profit by our quotes, 93.1% to 97.7% of the profit kept on chain, unsold collateral included, and 89.9% of the gross bonus (the highest of the three must be under 90%).
- Holds: 22 addresses that started in the last 60 days are profitable (needs at least one).

### Coverage

|  | Events |
| --- | ---: |
| `Liquidate` logs on chain | 209 |
| same events returned by the Morpho API | 209 (0 missing, 0 extra) |
| random events confirmed field by field on a second RPC | 20 of 20 |
| left after the market filters | 142 |
| self-liquidations removed | 0 |
| measured | 142 (100.0% of the repaid value) |
| profit unknown, no pool we can quote | 29 ($29,979 repaid) |

### What was paid

|  | 60 days | Median per event |
| --- | ---: | ---: |
| Repaid | $511,860 | $4.00 |
| Seized, at the oracle price | $573,726 | $4.39 |
| Bonus, at the oracle price | $61,866 | $0.30 |
| Bad debt | $0.00 | $0.00 |
| Gas, all of it | $14.20 | $0.02 |
| of which above the base fee | $9.03 | $0.00 |
| Auction bids paid by the winners | $0.00 | $0.00 |
| Net profit by our quotes, before auction bids | $41,261 | $0.43 |
| Profit kept on chain after bids, unsold collateral included, 138 events where the logs show it | $35.9K to $37.8K | $0.14 |
| of which unsold collateral at pool prices, not realized in the transaction | $27.80 |  |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.

### How long they were available

| delayBlocks | Events | Share | Repaid | Share of value | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: |
| same block (0) | 83 | 58.5% | $490,336 | 95.8% | $41,241 |
| 1 | 19 | 13.4% | $162.31 | 0.0% | $18.98 |
| 2 | 9 | 6.3% | $68.95 | 0.0% | $1.38 |
| 3 to 4 | 3 | 2.1% | $64.52 | 0.0% | $0.01 |
| 5 to 49 | 5 | 3.5% | $9.82 | 0.0% | $0.50 |
| 50 to 4,999 | 10 | 7.0% | $0.37 | 0.0% | -$0.12 |
| 5,000 and more | 13 | 9.2% | $21,218 | 4.1% | -$0.10 |

### What made them liquidatable

| Trigger | Events | Repaid | Landed in the same block | Next block | Later | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| oracle | 113 | $503,199 | 62 | 19 | 32 | $41,261 |
| user | 6 | $7,252 | 6 | 0 | 0 | $0.00 |
| interest | 17 | $1,408 | 13 | 0 | 4 | $0.53 |
| unknown | 6 | $0.00 | 2 | 0 | 4 | -$0.06 |

Of the liquidations an oracle update caused, 95.7% by value landed in the same block as the update and 0.0% in the next one. In 13 of them ($10,829) the price update was inside the liquidator's own transaction.

### Stock collateral

| NYSE session | Events | Repaid | Net profit | `oraclePaused()` true | Winnable |
| --- | ---: | ---: | ---: | ---: | ---: |
| extended | 13 | $249,371 | $19,542 | 0 | 0 |
| regular | 35 | $173,963 | $17,764 | 0 | 0 |
| closed | 7 | $48.50 | $5.73 | 0 | 0 |

### Competition

|  |  |
| --- | ---: |
| Liquidator addresses | 52 |
| of which profitable | 30 |
| Share of profit, top 1 | 47.3% |
| Share of profit, top 3 | 92.3% |
| Share of profit, top 10 | 99.7% |
| Active in the last 30 days | 13 |
| of which made their first liquidation ever in the last 60 days | 13 |
| Started in the last 60 days and profitable | 22 |
| Share of profit kept on chain, unsold collateral included, top 3 operators | 96.3% to 98.7% |
| Share of the gross bonus, top 3 | 89.9% |
| Operators, when contracts called by the same sender count as one | 46 |
| Share of profit, top 1 / 3 / 10 operators | 47.3% / 92.3% / 99.8% |
| Operators with no address older than 60 days and a profit | 18 |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.

| Liquidator address | Operator | Events | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Winnable part | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x6dda328e07455f833ab75acfe0f115f858a1c7da` | `0x6dda328e` | 1 | $249,298 | $19,533 | $21,107 | $27.57 | $0.00 | 2026-11-12 |
| `0x7961e142750f3b44bf8b844d433c387b8cbb316f` | `0x7961e142` | 3 | $168,472 | $17,092 | $12,787 | $0.00 | $0.00 | 2026-09-24 |
| `0x4db48c31b679a3e57c9125f88175bcdfe4783177` | `0x4db48c31` | 5 | $27,965 | $1,465 | $1,306 | $0.00 | $0.00 | 2026-11-01 |
| `0xa8c4460c3f20d201beafb6908295a4b0a29561bb` | `0x6dda328e` | 1 | $10,058 | $1,215 | $1,198 | $0.00 | $0.00 | 2026-11-21 |
| `0xf200edff719b0519eb3ced3cc05802d493a04ca8` | `0xf200edff` | 8 | $10,632 | $756.37 | $7.86 | $0.00 | $0.00 | 2026-07-10 |
| `0x1aa6af3a4a4354aacc3cbeb50e04cb27a690163c` | `0x1aa6af3a` | 2 | $6,952 | $509.90 | $510.25 | $0.00 | $0.56 | 2026-11-21 |
| `0xa7a0a4e2dbaf9f3494fefdb606d5d8ec4d80ba94` | `0x8ca03681` | 2 | $3,238 | $240.42 | $240.17 | $0.00 | $0.00 | 2026-11-14 |
| `0xd479c241d33db067bd75cc359ce910237f150532` | `0xd479c241` | 1 | $1,980 | $153.43 | $154.28 | $0.00 | $0.00 | 2026-12-05 |
| `0x8ca03681a7125e98799a3f3fb0538d484b18d6f2` | `0x8ca03681` | 3 | $1,602 | $124.76 | $124.76 | $0.00 | $0.00 | 2026-11-24 |
| `0x29262eb6d1f3abb5450c28dc149c4c1a9c396e98` | `0x29262eb6` | 2 | $293.05 | $36.97 | $36.59 | $0.00 | $0.00 | 2026-11-20 |

Best of the ones that started in the last 60 days:

| Liquidator address | Operator | Events | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Winnable part | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x6dda328e07455f833ab75acfe0f115f858a1c7da` | `0x6dda328e` | 1 | $249,298 | $19,533 | $21,107 | $27.57 | $0.00 | 2026-11-12 |
| `0x4db48c31b679a3e57c9125f88175bcdfe4783177` | `0x4db48c31` | 5 | $27,965 | $1,465 | $1,306 | $0.00 | $0.00 | 2026-11-01 |
| `0xa8c4460c3f20d201beafb6908295a4b0a29561bb` | `0x6dda328e` | 1 | $10,058 | $1,215 | $1,198 | $0.00 | $0.00 | 2026-11-21 |
| `0x1aa6af3a4a4354aacc3cbeb50e04cb27a690163c` | `0x1aa6af3a` | 2 | $6,952 | $509.90 | $510.25 | $0.00 | $0.56 | 2026-11-21 |
| `0xa7a0a4e2dbaf9f3494fefdb606d5d8ec4d80ba94` | `0x8ca03681` | 2 | $3,238 | $240.42 | $240.17 | $0.00 | $0.00 | 2026-11-14 |
| `0xd479c241d33db067bd75cc359ce910237f150532` | `0xd479c241` | 1 | $1,980 | $153.43 | $154.28 | $0.00 | $0.00 | 2026-12-05 |
| `0x8ca03681a7125e98799a3f3fb0538d484b18d6f2` | `0x8ca03681` | 3 | $1,602 | $124.76 | $124.76 | $0.00 | $0.00 | 2026-11-24 |
| `0x29262eb6d1f3abb5450c28dc149c4c1a9c396e98` | `0x29262eb6` | 2 | $293.05 | $36.97 | $36.59 | $0.00 | $0.00 | 2026-11-20 |

### By market

| Market | LLTV | Events | Repaid | Net profit | Liquidators | Top 1 | Top 3 | Top 10 | Winnable a month |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| NVDA/USDG `0x8b1689` | 0.625 | 15 | $417,464 | $36,589 | 6 | 53.4% | 100.0% | 100.0% | $0.00 |
| wsNET/USDG `0xaa586d` | 0.625 | 14 | $23,908 | $0.00 | 8 | n/a | n/a | n/a | $0.00 |
| WETH/USDG `0x127353` | 0.86 | 9 | $23,027 | $848.00 | 5 | 97.8% | 100.0% | 100.0% | $0.00 |
| WETH/USDG `0x7c820d` | 0.77 | 14 | $14,189 | $1,059 | 10 | 48.1% | 85.3% | 100.0% | $0.28 |
| PONS/USDG `0xaba3ac` | 0.385 | 6 | $10,063 | $1,216 | 5 | 99.9% | 100.0% | 100.0% | $0.00 |
| AI/USDG `0xe5a6d9` | 0.625 | 3 | $6,676 | $269.77 | 2 | 92.0% | 100.0% | 100.0% | $0.00 |
| ORBIT/SPCX `0x449450` | 0.915 | 6 | $5,947 | $0.00 | 6 | n/a | n/a | n/a | $0.00 |
| NVDA/USDG `0xf5ff7d` | 0.625 | 5 | $5,165 | $628.80 | 5 | 96.7% | 100.0% | 100.0% | $0.00 |
| PONS/USDG `0x1a31d1` | 0.625 | 8 | $3,636 | $448.91 | 4 | 100.0% | 100.0% | 100.0% | $0.00 |
| CASHCAT/USDG `0x7c1e38` | 0.625 | 9 | $517.10 | $59.90 | 6 | 99.1% | 99.9% | 100.0% | $0.00 |
| NVDA/USDG `0x66306c` | 0.625 | 8 | $337.30 | $42.54 | 6 | 86.9% | 95.4% | 100.0% | $0.00 |
| TIBBIR/USDG `0x08720f` | 0.385 | 1 | $177.72 | $19.74 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| TSLA/USDG `0x22e459` | 0.625 | 1 | $145.04 | $18.30 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| DELTA/USDG `0x8097c1` | 0.385 | 1 | $129.43 | $18.54 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| COIN/USDG `0x508b47` | 0.625 | 1 | $98.92 | $12.65 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| steakUSDG/QQQ `0xfbeb95` | 0.77 | 1 | $64.18 | $0.00 | 1 | n/a | n/a | n/a | $0.00 |
| SPCX/USDG `0x9b4b47` | 0.625 | 8 | $56.09 | $6.98 | 4 | 81.5% | 99.1% | 100.0% | $0.00 |
| bNVDA/USDG `0xf3524b` | 0.625 | 1 | $49.39 | $0.00 | 1 | n/a | n/a | n/a | $0.00 |
| AI/USDG `0xc6e16c` | 0.385 | 1 | $49.30 | $6.81 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |
| INTC/USDG `0xda5584` | 0.625 | 1 | $45.00 | $5.48 | 1 | 100.0% | 100.0% | 100.0% | $0.00 |

### Winnable profit

Winnable means a net profit above zero and a delay of at least 5 blocks.

|  |  |
| --- | ---: |
| Winnable events | 2 |
| Total in 60 days | $0.57 |
| A month | $0.28 |
| Median event | $0.28 |
| Largest event | $0.56 (99.9% of the total) |
| A month without the largest | $0.00 |

| Week starting | Winnable events | Profit | Largest |
| --- | ---: | ---: | ---: |
| 2026-11-07 | 1 | $0.00 | $0.00 |
| 2026-11-28 | 1 | $0.56 | $0.56 |

| Largest winnable events | Market | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Delay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-12-03 12:14 `0xb309df20ca` | WETH/USDG | $7.32 | $0.56 | $0.56 | $0.00 | 8 | oracle | `0x1aa6af3a` |
| 2026-11-14 02:23 `0x8f66cef9d7` | CASHCAT/USDG | $0.08 | $0.00 | $0.00 | $0.00 | 380 | oracle | `0x7a7cdd9a` |

Winnable profit came on 2 of 60 days. The best 2: 2026-12-03 (1 events, $0.56), 2026-11-14 (1 events, $0.00). Without them it is $0.00 a month.

The same question with other assumptions:

| Assumption | A month | Without the largest | Events |
| --- | ---: | ---: | ---: |
| as defined | $0.28 | $0.00 | 2 |
| profit kept on chain, unsold collateral included, instead of our quote | $15.27 | $0.56 | 5 |
| unknown quotes replaced by the profit kept on chain, unsold collateral included | $15.27 | $0.56 | 5 |
| delay of at least 1 block | $10.49 | $7.75 | 25 |
| delay of at least 2 blocks | $0.99 | $0.46 | 8 |
| delay of at least 25 blocks | $0.00 | $0.00 | 1 |
| already profitable 5 blocks before it was taken | $0.28 | $0.00 | 2 |
| everything seized in one block sold as one trade | $0.28 | $0.00 | 2 |

### Who belongs together

52 addresses form 41 operators (4 joins by bytecode, 5 by sender, 2 by wallet, 0 by first funder). A sender joins two liquidators only when it called both itself. Relays, bundlers and shared executors send for many people, so what comes through them joins nobody. A receive-only wallet joins only those that paid it themselves, because pools and routers pay their own fees to addresses that every trader then seems to share. In every table an operator is named after its address with the most liquidations in the 60 days. The verdict counts addresses. The table shows both ways, and 96.3% is the highest top 3 share by operator, against a limit of 90%.

| Top 3 share | By address | By operator |
| --- | ---: | ---: |
| of the profit by our quotes | 92.3% | 95.3% |
| of the profit kept on chain | 93.1% | 96.3% |
| of the gross bonus | 89.9% | 92.4% |

The ten operators that kept the most:

| Operator | Kept, 60 days | Share | Addresses | Transactions sent through another contract | Evidence for each join |
| --- | ---: | ---: | ---: | ---: | ---: |
| `0x6dda328e07455f833ab75acfe0f115f858a1c7da` | $22,305 | 59.0% | 2 | 0 of 2 | `0x6dda32`, `0xa8c446`: same bytecode without constants; `0x6dda32`, `0xa8c446`: first funded by `0xe29dad966a73e2462a57b9db39fb54901217c4b0` |
| `0x7961e142750f3b44bf8b844d433c387b8cbb316f` | $12,787 | 33.8% | 1 | 3 of 3 | one address, no join |
| `0x4db48c31b679a3e57c9125f88175bcdfe4783177` | $1,306 | 3.5% | 1 | 5 of 5 | one address, no join |
| `0x1aa6af3a4a4354aacc3cbeb50e04cb27a690163c` | $510.25 | 1.3% | 1 | 0 of 2 | one address, no join |
| `0x8ca03681a7125e98799a3f3fb0538d484b18d6f2` | $365.11 | 1.0% | 3 | 0 of 8 | `0xa7a0a4`, `0x8ca036`: same bytecode without constants; `0xd408ff`, `0x8ca036`, `0xa7a0a4`: sender `0x6eaf1a2ee4d64d729ad931680d196f71f766b1af` called all; `0xa7a0a4`, `0x8ca036`, `0xd408ff`: all paid into `0xbf96adc19f702d7af2acb736d871a4992d3a02a7` |
| `0xd479c241d33db067bd75cc359ce910237f150532` | $154.28 | 0.4% | 1 | 0 of 1 | one address, no join |
| `0x60d99b952a3e5e4bc847a997fb51ce386c79c19d` | $62.29 | 0.2% | 1 | 0 of 1 | one address, no join |
| `0x2f9e55fc6b7be25aaac9c65c102a1aa34564a354` | $61.03 | 0.2% | 2 | 0 of 3 | `0x095628`, `0x2f9e55`: same bytecode without constants; `0x095628`, `0x2f9e55`: both paid into `0xe25b1245fe8bf6d44423c686c1c59670edbd02d8` |
| `0x5e76996acbd304093a9c2f6f7f9b3d3de96dfd28` | $40.91 | 0.1% | 2 | 0 of 6 | `0x151969`, `0x5e7699`: sender `0xc7753bbec76adbd02cbfb89202dd6c22f3c394ca` called both |
| `0xfa47578739874bf934c493db678d41522de95fca` | $37.21 | 0.1% | 3 | 8 of 8 | `0x7e7e5a`, `0xfa4757`, `0x475b99`: all paid into `0xafc987783151bfa81a97d358145d0fce6a9a43fd` |

## Base, revised verdict: NO-GO

Calm period only: the 60 days without December 3 to 5 (UTC). This is the verdict that counts.

- Holds: winnable profit, counted from the first profitable block, is $3,790 a month without the largest event (needs more than $300).
- **Fails**: the top 25% of the 337 independent newcomers starts at $18.73 kept a month, unsold collateral included (needs at least $300).

### Winnable from the first profitable block

`profitableDelay` is the liquidation block minus the first block at whose end the liquidation would have paid after swap fees, slippage, the gas and L1 fee of the real winner, and its priority fee. Everything seized in one block with the same collateral and loan token is one sale.

|  | Events | Total | A month | Largest | A month without it | Median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All 60 days, original rule | 13,517 | $408,610 | $204,305 | $13,819 | $197,396 | $0.80 |
| All 60 days, revised rule | 10,725 | $193,140 | $96,570 | $8,795 | $92,173 | $0.34 |
| All 60 days, only positions already open share the sale | 11,114 | $197,369 | $98,685 | $8,795 | $94,287 | $0.37 |
| Calm, original rule | 1,453 | $16,223 | $8,539 | $7,614 | $4,531 | $0.17 |
| **Calm, revised rule** | 1,414 | $14,814 | $7,797 | $7,614 | $3,790 | $0.16 |
| Calm, only positions already open share the sale | 1,415 | $14,830 | $7,805 | $7,614 | $3,798 | $0.16 |

| Originally winnable events by `profitableDelay` | All 60 days | Calm |
| --- | ---: | ---: |
| never profitable before the block it was taken | 790 | 9 |
| 1 or 2 blocks | 255 | 6 |
| 3 to 9 | 3830 | 1069 |
| 10 to 99 | 5724 | 287 |
| 100 and more | 2918 | 82 |

| Largest calm events, revised rule | Market | Repaid | Net | delayBlocks | profitableDelay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-11-21 04:04 `0x316e887229` | cbBTC/EURC | $298,909 | $7,614 | 6 | 6 | oracle | `0x759915f8` |
| 2026-11-21 04:04 `0x5098742642` | cbBTC/USDC | $16,350 | $486.94 | 6 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x597cddb2a3` | cbBTC/USDC | $16,248 | $398.99 | 5 | 5 | oracle | `0xf000042d` |
| 2026-11-21 04:04 `0xa5e3a143ab` | cbBTC/USDC | $9,946 | $295.79 | 6 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x9fade27527` | cbBTC/USDC | $9,866 | $293.54 | 6 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x67de9bf8cb` | cbBTC/USDC | $9,850 | $293.06 | 6 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x1f6c465c99` | cbBTC/USDC | $11,515 | $284.51 | 5 | 5 | oracle | `0xf000042d` |
| 2026-11-21 04:04 `0x7985c0f1c3` | cbBTC/USDC | $9,368 | $268.58 | 7 | 7 | oracle | `0x4ae544af` |
| 2026-11-21 04:04 `0x22a9d3f562` | cbBTC/USDC | $8,092 | $240.72 | 6 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x0a2c3b2af0` | cbBTC/USDC | $10,067 | $240.15 | 7 | 7 | oracle | `0xbd942061` |

The first condition leans on one moment. 94.2% of the calm profit ($13,961, 124 events) fell in the minute 2026-11-21 04:04 UTC. Without that minute it is $448.98 a month, or $385.10 without the largest event that is left.

### Where the bonus went

|  | All 60 days | Share | Calm | Share |
| --- | ---: | ---: | ---: | ---: |
| Gross bonus at the oracle price | $27,658,263 | 100.0% | $10,940,043 | 100.0% |
| Auction bids | $14,546,904 | 52.6% | $8,282,346 | 75.7% |
| Swap fees, slippage and pools paying less than the oracle price | $6,200,043 | 22.4% | $603,623 | 5.5% |
| Stock kept, worth less in the pools than at the oracle price | $477,725 | 1.7% | $125,096 | 1.1% |
| Gas | $515,196 | 1.9% | $168,349 | 1.5% |
| Went to another address that is not clearly the winner's | $392,227 | 1.4% | $94,922 | 0.9% |
| **Kept by the winners, unsold collateral included** | $5.31M to $5.50M | 19.2% to 19.9% | $1.59M to $1.64M | 14.5% to 15.0% |
| of which unsold collateral at pool prices, not realized in the transaction | $3,849,077 | 13.9% | $1,315,843 | 12.0% |
| Events whose logs do not show the profit | $39,810 | 0.1% | $30,955 | 0.3% |
| Does not add up | -$270.60 | -0.0% | -$2,837 | -0.0% |

| Kept the most, by address | Operator | Events | Gross bonus | Bids | Kept | of which unsold | Share of all kept | Kept, calm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x9cbb82b990ed997d440db1119d07519777c00005` | `0x9cbb82b9` | 6,353 | $13,386,918 | $9,736,505 | $3,194,746 | $3,193,459 | 58.2% | $958,214 |
| `0xd12810b19b596347a3afac206d3ca65d08594b3f` | `0xd12810b1` | 1,839 | $3,124,943 | $1,986,169 | $551,054 | $392,006 | 10.0% | $149,463 |
| `0x91d682699cf4dbfb8a5ea4e860bf29f76ede99cd` | `0x91d68269` | 1,790 | $902,608 | $603,918 | $240,855 | $240,579 | 4.4% | $240,855 |
| `0x759915f8e7b07a5c0a3a3a7ee52ee3643feea0d3` | `0x759915f8` | 550 | $661,317 | $245.85 | $84,772 | $0.56 | 1.5% | $23,357 |
| `0xf000042d2b48921c234f15d167e7874f594f303e` | `0xf000042d` | 1,313 | $577,934 | $0.00 | $83,479 | $618.47 | 1.5% | $582.20 |
| `0x23d3ae7e2b2097d7752d2c00ac469d1c2d92eb67` | `0xbd942061` | 149 | $239,040 | $0.00 | $80,442 | $0.01 | 1.5% | $0.00 |
| `0x61f1f40743df27b6c500880941aab1e4510379c8` | `0x61f1f407` | 282 | $229,835 | $0.00 | $71,913 | $0.00 | 1.3% | $2,301 |
| `0xd41418a7444a7dba453bb6bd459122926b140d2b` | `0x6e2f09e6` | 65 | $191,937 | $0.00 | $64,748 | $0.00 | 1.2% | $0.00 |

The first line is a shell. `0x51c72848c68a965f66fa7a88855f9f7784502a7f` pays its debt and its bids and takes the collateral, so the shell itself ends with about a dollar. An early draft counted the bids as its profit, a second one missed the other address. Its profit is stock, not cash: collateral valued at what the pools paid for $1,000 of it at the end of the block. Selling all of it would have brought less.

### What newcomers really kept

337 independent operators have no address older than the window. 631 liquidator addresses form 396 operators, joined by the same bytecode (44 joins), the same sender (157), the same receive-only wallet (24) or the same first funder (10). A first funder that is a contract or sent more than 2,000 transactions is taken for an exchange or a bridge and joins nobody (323 of 622).

A sender joins two liquidators only when it called both itself. Relays, bundlers and shared executors send for many people, so what comes through them joins nobody. A receive-only wallet joins only those that paid it themselves, because pools and routers pay their own fees to addresses that every trader then seems to share. In every table an operator is named after its address with the most liquidations in the 60 days.

The ten operators that kept the most in the calm period:

| Operator | Kept, calm | Share | Addresses | Transactions sent through another contract | Evidence for each join |
| --- | ---: | ---: | ---: | ---: | ---: |
| `0x9cbb82b990ed997d440db1119d07519777c00005` | $958,214 | 58.5% | 1 | 309 of 309 | one address, no join |
| `0x91d682699cf4dbfb8a5ea4e860bf29f76ede99cd` | $240,855 | 14.7% | 3 | 34 of 265 | `0x71b20e`, `0xa78a5b`: same bytecode without constants; `0x71b20e`, `0x91d682`: sender `0x12f8b13b0407fb57ff8c59e73c4c76326b216621` called both and 3 more like it |
| `0xd12810b19b596347a3afac206d3ca65d08594b3f` | $149,463 | 9.1% | 1 | 147 of 163 | one address, no join |
| `0x6e2f09e6eb9c5c685125a4d049c9bc6aadb4b869` | $28,399 | 1.7% | 3 | 0 of 9 | `0x6e2f09`, `0x51152e`: sender `0xd997e986778fbd8c640466ac97bd1e60ab55b102` called both; `0x6e2f09`, `0xd41418`, `0x51152e`: sender `0xa341d3ab5b26f01ac71e02a1a7af993eed30b8ae` called all and 3 more like it; `0x6e2f09`, `0xd41418`: sender `0xf5961bc91bbadb53641a98515f14de31223813b9` called both and 1 more like it; `0x6e2f09`, `0xd41418`, `0x51152e`: all paid into `0xc71d88d49be153654aaafe689325bde719c94d2f` |
| `0x0268e896b6b1b06f58b4828551e895856914f828` | $23,781 | 1.5% | 8 | 0 of 43 | `0x4131c1`, `0xab8202`, `0xf1116c`, `0x0268e8`, `0x69db5c`: sender `0xa182387eaf43d21affdf00fd9a69a54b8ba5091e` called all; `0x0268e8`, `0x374c27`, `0x452ce4`: sender `0x99f171a1042119c520bd09a1aff24fba3ca0af9b` called all; `0x0268e8`, `0x374c27`, `0x4ce67f`, `0x69db5c`: sender `0x00befef6df0aa38e024f964097b2bf1e7163f597` called all; `0x0268e8`, `0x374c27`: sender `0x6ff2d3bc60a5548ac1030592a7ea4e666b911e0e` called both; `0x452ce4`, `0x0268e8`: sender `0x8a98c9542dbb99ab1c584fede70fe1d2479ad775` called both; `0xf1116c`, `0x0268e8`: sender `0x905f171b861b0ec8d914641aeb45c291de315d9d` called both; `0x0268e8`, `0x452ce4`, `0x69db5c`, `0x4131c1`: sender `0xe92b1b95c378bab8c17121cb3d64d85293f2cb38` called all; `0x4131c1`, `0xab8202`, `0xf1116c`, `0x0268e8`, `0x69db5c`, `0x374c27`, `0x452ce4`, `0x4ce67f`: all paid into `0xcd47b2e415935a8c2a38d232b10ad0ab40c9bcb0` |
| `0x759915f8e7b07a5c0a3a3a7ee52ee3643feea0d3` | $23,357 | 1.4% | 1 | 6 of 32 | one address, no join |
| `0x7372825fd055d2ed613283419af846a53cdcbfb6` | $20,951 | 1.3% | 4 | 0 of 37 | `0x737282`, `0x83fb56`: sender `0xab15a90f37b5719d14ac0a88a6b7adbd37b43059` called both and 3 more like it; `0x1dc680`, `0x83fb56`: sender `0xd65e660c2580622d0f88efa2e315cbd7739e9b92` called both; `0x1dc680`, `0xb64aac`, `0x737282`: sender `0x4535fa612a57360738dc3e5a77cee116ce704211` called all |
| `0x83557c6d286553ad103bb08f0c04ec25724c0e06` | $19,035 | 1.2% | 3 | 0 of 43 | `0xe32997`, `0xf5882a`: sender `0x418f344f0df5248c158a3c2b2c4cf6c3d1c0a32d` called both; `0x83557c`, `0xf5882a`: sender `0x0f646659914da93edd34954d2da278e0e81e62b4` called both |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | $16,916 | 1.0% | 6 | 14 of 14 | `0x58f03b`, `0xaf9ad7`, `0x7f4d48`, `0xe4d797`, `0x6b97d4`: all paid into `0xf896f346caaeb19086d61fcaf21f9acbeffa69de`; `0xe4d797`, `0xc1c357`: first funded by `0xede071d107f84696bb4cb1d87d667312df3dac38` |
| `0xecd48b7dc7862f5d529121f6e5d6ed4b0774f2ca` | $16,483 | 1.0% | 4 | 0 of 13 | `0xecd48b`, `0x45ea1c`: sender `0x8c0fdd02aed2f55d1d0e5e3d90d9e20c62ae635f` called both; `0xecd48b`, `0xeb0752`: sender `0x7bc88c62637eb21d360bfc7891d334caad789781` called both; `0xecd48b`, `0xf70136`, `0x45ea1c`, `0xeb0752`: all paid into `0x6f9214ab5b98aaec55b584a3aac07fd43b7cde6f`; `0xecd48b`, `0x45ea1c`: first funded by `0x3c466815a0842df894e69366d14ac314bb85d613` |

Profit is what stayed with the operator after auction bids, gas and failed transactions, per month since its first liquidation. Nobody with less than 30 days is projected upwards.

Not all of it was realized in the liquidation transaction. Before failed transactions, $3,451,296 of the $4,659,239 newcomers kept in 60 days was unsold collateral valued at pool prices, and $1,206,344 of $1,372,963 in the calm period.

| Kept a month, unsold collateral included | Operators | Median | Top 25% starts at | Best | Lost money | At least $300 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All 60 days | 337 | $13.05 | $380.53 | $1,778,115 | 91 | 90 |
| **Calm** | 337 | $0.00 | $18.73 | $564,750 | 60 | 36 |
| Calm, only those with a calm liquidation | 218 | $3.32 | $101.70 | $564,750 | 52 | 36 |
| Calm, only those with 5 or more calm liquidations | 103 | $86.14 | $583.57 | $564,750 | 14 | 34 |
| Calm, unsold collateral not counted | 337 | $0.00 | $14.67 | $22,976 | 61 | 32 |
| Calm, every address on its own instead of grouped | 568 | $0.04 | $20.82 | $564,750 | 81 | 62 |
| Calm, failed transactions not charged | 337 | $0.02 | $20.52 | $564,750 | 41 | 37 |
| Calm, every transaction their senders sent is charged | 337 | -$0.46 | $10.11 | $564,750 | 193 | 33 |
| Calm, gas of their other calls charged too | 337 | $0.00 | $18.73 | $564,750 | 65 | 36 |

Only the bold row decides. The row with 5 or more liquidations picks operators by how well they did, so it describes those who got in, not the chance of getting in.

Failed transactions: about 3,759,868, $232,840 of gas ($8,056 in the calm period). This is scaled up from a sample of 94 slices of 15 minutes (longer in the first 5 days), because no free source lists them all. Failures come in bursts, so the sample says little about any single operator. The row that charges every transaction uses exact counts from the nonces and the average fee in the sample. 12 senders worked for more than one operator. Their transactions are divided by the liquidations they sent for each, so none is charged twice. The logs do not show the profit of 251 of 32,459 newcomer events (194 calm). Those count as zero.

### The 36 independent newcomers that kept $300 a month or more in the calm period

Unsold collateral counts here. It is $1,205,153 of the $1,364,547 they kept.

Median age at the end of the window 52 days (40 to 59). 6 won mostly in auctions, 1 sometimes, 29 never. 2 of them had fewer than 5 calm liquidations. In 7 a single liquidation made more than half of the profit. With a liquidation in the last 14 days: 1.

| Operator | Addresses | Age in days | Calm events | Kept a month | Unsold share | Median repaid | Largest event | Auctions | Markets | Last calm event |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x9cbb82b990ed997d440db1119d07519777c00005` | 1 | 54 | 3591 | $564,750 | 100.0% | $4,082 | $35,620 | 100.0% | cbBTC/USDC, cbXRP/USDC, WETH/USDC | 2026-11-25 |
| `0x91d682699cf4dbfb8a5ea4e860bf29f76ede99cd` | 3 | 54 | 1795 | $140,477 | 99.9% | $10.61 | $22,196 | 38.1% | cbBTC/USDC, cbXRP/USDC, WETH/USDC | 2026-12-01 |
| `0x6e2f09e6eb9c5c685125a4d049c9bc6aadb4b869` | 3 | 40 | 95 | $22,976 | 0.0% | $3,956 | $8,785 | 0.0% | cbBTC/USDC, cbBTC/EURC, cbDOGE/USDC | 2026-11-21 |
| `0x0268e896b6b1b06f58b4828551e895856914f828` | 8 | 57 | 305 | $13,304 | 0.0% | $799.79 | $1,713 | 0.0% | cbBTC/USDC, cbXRP/USDC, cbETH/USDC | 2026-11-14 |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | 6 | 51 | 136 | $10,473 | 0.0% | $22,509 | $1,923 | 100.0% | cbBTC/USDC, WETH/USDC, SOL/USDC | 2026-11-21 |
| `0xf66ffad9bc8ba890ded8a525f3e317fe01d7e6d6` | 3 | 46 | 63 | $10,114 | 0.0% | $626.98 | $1,178 | 0.0% | cbXRP/USDC, cbBTC/USDC, SOL/USDC | 2026-11-21 |
| `0x11e89279bc75c37bf0fcfad5e671cd736858ba70` | 1 | 42 | 103 | $6,407 | 3.0% | $251.96 | $2,747 | 100.0% | cbZEC/USDC, WETH/USDC, cbBTC/USDC | 2026-12-16 |
| `0x5ab72cb36cdc5a17b637b55dbbf41f2f349b3fea` | 1 | 52 | 404 | $5,940 | 1.0% | $598.88 | $1,832 | 100.0% | SOL/USDC, WETH/USDC, cbBTC/USDC | 2026-11-15 |
| `0x48c3863780af84ab2d3c57e3234555ce6a216eac` | 4 | 46 | 82 | $5,777 | 0.0% | $1,380 | $2,583 | 0.0% | cbBTC/USDC, cbETH/USDC | 2026-11-21 |
| `0xa30d6eb3a2575981f34e133540c23605adb2aa65` | 3 | 48 | 35 | $4,878 | 0.1% | $7,228 | $2,405 | 0.0% | cbBTC/USDC, AERO/USDC | 2026-11-21 |
| `0xba277aa7f19b157eb1c21229ea27191cd0e9c9a5` | 1 | 52 | 62 | $3,428 | 100.0% | $480.35 | $939.44 | 0.0% | cbETH/USDC, cbXRP/USDC, AERO/USDC | 2026-12-16 |
| `0x80d79dcf42f2608e4ccc0642fbebff6f6dfbc8d0` | 2 | 52 | 49 | $3,180 | 0.0% | $1,848 | $406.87 | 0.0% | cbBTC/USDC, cbETH/USDC, cbXRP/USDC | 2026-11-21 |
| `0xed989ee258ecc93769a8478c9973667b17462dfe` | 4 | 59 | 836 | $2,672 | 0.0% | $512.82 | $162.73 | 100.0% | cbBTC/USDC, WETH/USDC, JitoSOL/USDC | 2026-11-24 |
| `0xf49dc4c7d0168b0b4359c66c8e32b46f376d432b` | 1 | 43 | 25 | $2,054 | 0.0% | $2,242 | $429.27 | 0.0% | cbBTC/USDC, cbXRP/USDC, WETH/USDC | 2026-11-21 |
| `0xbd94206161c0a6b1afd1c406b2ca55ce1200dae0` | 5 | 55 | 413 | $1,734 | 0.0% | $6.53 | $2,347 | 0.0% | cbBTC/USDC, cbETH/USDC, cbXRP/USDC | 2026-11-21 |
| `0x04dd0c45bec9364d07b55c7448927a8a11f04996` | 2 | 54 | 4 | $1,613 | 0.0% | $12,271 | $2,152 | 0.0% | cbXRP/USDC, cbBTC/USDC | 2026-12-15 |
| `0x61f1f40743df27b6c500880941aab1e4510379c8` | 3 | 48 | 107 | $1,569 | 0.7% | $7.25 | $1,151 | 0.0% | cbBTC/USDC, WETH/USDC, cbXRP/USDC | 2026-12-19 |
| `0x550dac308c410203c11a695bccf28f242456628b` | 2 | 48 | 173 | $1,429 | 0.0% | $419.73 | $347.94 | 0.0% | cbBTC/USDC, cbETH/USDC, cbXRP/USDC | 2026-11-21 |
| `0x1da8f0817311f4e4c8a9d3fd756c8757d566e5fd` | 2 | 46 | 414 | $1,372 | 0.0% | $3.11 | $237.37 | 0.0% | cbBTC/USDC, cbETH/USDC, cbXRP/USDC | 2026-11-21 |
| `0xabdad13f37fb8a586a07d06250e0fb7b53534fc8` | 1 | 52 | 6 | $1,269 | 0.0% | $3,690 | $894.68 | 0.0% | cbETH/USDC | 2026-11-10 |
| `0xdfb512c07fbcedb706d9325b50dda9c25f77df09` | 3 | 48 | 42 | $1,032 | 0.0% | $643.89 | $297.74 | 0.0% | cbBTC/USDC | 2026-11-21 |
| `0x5451c4b4ea335bfb71f75316594bb68d26d30917` | 1 | 55 | 514 | $1,015 | 0.0% | $61.12 | $35.34 | 0.0% | cbBTC/USDC, cbXRP/USDC, SOL/USDC | 2026-11-21 |
| `0x4fe15238cdd29ed4bb7e6aa0dc2f4fb3d2ae8f56` | 4 | 50 | 95 | $902.81 | 0.0% | $108.21 | $97.96 | 0.0% | cbETH/USDC | 2026-11-15 |
| `0x3412a57f95be84387f71331cb42277949d1a18bf` | 3 | 52 | 68 | $741.25 | 0.0% | $16.77 | $686.40 | 0.0% | cbETH/USDC, cbXRP/USDC, cbBTC/USDC | 2026-11-14 |
| `0xba4ac40265e012f9ceb198cd79b26f0c8a30820a` | 2 | 56 | 7 | $663.20 | 0.0% | $1,795 | $743.29 | 0.0% | cbXRP/USDC, cbZEC/USDC, cbETH/USDC | 2026-11-20 |
| `0xd4e96922b5122087cf414b400a1dc491f0f56a48` | 1 | 45 | 8 | $633.65 | 0.4% | $262.95 | $684.28 | 0.0% | AERO/USDC, WETH/USDC, cbXRP/USDC | 2026-12-01 |
| `0x8d0027ff7d4a5fe1b2c62efefbf427a9a0f7bc49` | 3 | 57 | 30 | $601.21 | 0.0% | $174.71 | $480.33 | 0.0% | cbBTC/USDC, cbXRP/USDC, cbETH/USDC | 2026-12-16 |
| `0x6833b1b322a5dd470a8ee692aa8cff5c2a494c8f` | 2 | 52 | 5 | $565.93 | 4.9% | $4,636 | $397.26 | 0.0% | cbETH/USDC | 2026-11-10 |
| `0x31e9e171abd1ef72102540cef07d9903b1191d85` | 2 | 52 | 48 | $542.38 | 0.0% | $132.19 | $78.70 | 0.0% | cbBTC/USDC, cbDOGE/USDC, cbETH/USDC | 2026-11-14 |
| `0x4f604b3be56dcfe4a41f78bc77550b08393ddb0c` | 3 | 57 | 81 | $493.56 | 21.6% | $159.61 | $180.61 | 0.0% | cbETH/USDC, cbBTC/USDC, cbXRP/USDC | 2026-12-16 |
| `0xf000042d2b48921c234f15d167e7874f594f303e` | 2 | 40 | 2 | $477.47 | 1.9% | $13,882 | $311.55 | 0.0% | cbBTC/USDC | 2026-11-21 |
| `0xef50f30d0721b04d8d309729a2dea528bf68304a` | 1 | 52 | 5 | $473.01 | 0.0% | $25.58 | $791.19 | 0.0% | cbXRP/USDC | 2026-11-09 |
| `0x9ccb2ef0932343fa1c5f62acf9d5d1ae3de645c7` | 3 | 54 | 115 | $451.20 | 0.0% | $126.10 | $278.11 | 0.0% | cbBTC/USDC, cbXRP/USDC, wstETH/EURC | 2026-11-21 |
| `0x3569c0b4dc222740035a2c6ad410edd6a9cdd6bf` | 1 | 48 | 45 | $414.82 | 0.0% | $760.94 | $144.94 | 100.0% | cbXRP/USDC, cbBTC/USDC, cbZEC/USDC | 2026-11-13 |
| `0xd92619db4726be21ef9606a814ae2d017a282351` | 2 | 57 | 75 | $399.45 | 0.0% | $75.24 | $80.01 | 0.0% | cbBTC/USDC, cbXRP/USDC, WETH/USDC | 2026-11-21 |
| `0x6502115691c3175010fa7f5c6046444b5ab22f18` | 3 | 48 | 28 | $372.82 | 100.0% | $278.46 | $67.50 | 0.0% | cbETH/USDC, cbXRP/USDC | 2026-11-20 |

### What the best calm-period newcomers do

| Calm period | Best 10 | Top quarter | The rest |
| --- | ---: | ---: | ---: |
| Operators | 10 | 55 | 163 |
| Liquidations | 6609 | 10754 | 2086 |
| Median repaid | $1,374 | $349.63 | $10.98 |
| Won in an auction | 74.4% | 54.6% | 7.2% |
| Oracle trigger | 94.9% | 96.2% | 90.0% |
| Interest trigger | 0.0% | 0.0% | 5.3% |
| User trigger | 0.0% | 0.0% | 0.3% |
| Same block as it became possible | 98.4% | 88.4% | 57.0% |
| Median gas | $0.76 | $0.70 | $0.29 |
| Markets by profit kept, unsold included (events) | cbBTC/USDC $884,950 (3848), cbXRP/USDC $352,109 (1180), WETH/USDC $24,065 (863), cbDOGE/USDC $19,781 (146), cbZEC/USDC $10,413 (91) | cbBTC/USDC $906,898 (6353), cbXRP/USDC $360,714 (1534), WETH/USDC $24,913 (1172), cbDOGE/USDC $20,061 (191), cbETH/USDC $17,898 (548) | cbXRP/USDC $1,074 (180), cbBTC/USDC $643.24 (965), cbETH/USDC $279.32 (195), cbDOGE/USDC $191.92 (86), SOL/USDC $161.16 (55) |

| Best newcomers, calm | Addresses | Since | Events | Kept | of which unsold | A month | Failed | Median repaid | Auctions | Unknown |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x9cbb82b990ed997d440db1119d07519777c00005` | 1 | 2026-11-06 | 3591 | $958,214 | $957,804 | $564,750 | $0.00 | $4,082 | 100.0% | 0 |
| `0x91d682699cf4dbfb8a5ea4e860bf29f76ede99cd` | 3 | 2026-11-06 | 1795 | $240,855 | $240,579 | $140,477 | $0.00 | $10.61 | 38.1% | 60 |
| `0x6e2f09e6eb9c5c685125a4d049c9bc6aadb4b869` | 3 | 2026-11-20 | 95 | $28,399 | $0.00 | $22,976 | $0.00 | $3,956 | 0.0% | 0 |
| `0x0268e896b6b1b06f58b4828551e895856914f828` | 8 | 2026-11-04 | 305 | $23,781 | $0.07 | $13,304 | $0.00 | $799.79 | 0.0% | 0 |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | 6 | 2026-11-09 | 136 | $16,916 | $0.00 | $10,473 | $0.00 | $22,509 | 100.0% | 0 |
| `0xf66ffad9bc8ba890ded8a525f3e317fe01d7e6d6` | 3 | 2026-11-14 | 63 | $14,456 | $0.00 | $10,114 | $0.00 | $626.98 | 0.0% | 0 |
| `0x11e89279bc75c37bf0fcfad5e671cd736858ba70` | 1 | 2026-11-18 | 103 | $8,286 | $252.02 | $6,407 | $0.00 | $251.96 | 100.0% | 0 |
| `0x5ab72cb36cdc5a17b637b55dbbf41f2f349b3fea` | 1 | 2026-11-08 | 404 | $9,670 | $101.26 | $5,940 | $0.00 | $598.88 | 100.0% | 0 |
| `0x48c3863780af84ab2d3c57e3234555ce6a216eac` | 4 | 2026-11-14 | 82 | $8,254 | $0.00 | $5,777 | $0.00 | $1,380 | 0.0% | 0 |
| `0xa30d6eb3a2575981f34e133540c23605adb2aa65` | 3 | 2026-11-13 | 35 | $7,243 | $9.02 | $4,878 | $0.00 | $7,228 | 0.0% | 0 |
| `0xba277aa7f19b157eb1c21229ea27191cd0e9c9a5` | 1 | 2026-11-08 | 62 | $5,581 | $5,581 | $3,428 | $0.00 | $480.35 | 0.0% | 0 |
| `0x80d79dcf42f2608e4ccc0642fbebff6f6dfbc8d0` | 2 | 2026-11-08 | 49 | $5,177 | $0.00 | $3,180 | $0.00 | $1,848 | 0.0% | 0 |

The tables below follow the original rule, in which a liquidation counts from the block the position became unhealthy. They describe the market and do not decide.

## Base, all 60 days

### Coverage

|  | Events |
| --- | ---: |
| `Liquidate` logs on chain | 42,028 |
| same events returned by the Morpho API | 41,849 (179 missing, 0 extra) |
| random events confirmed field by field on a second RPC | 20 of 20 |
| past state from public endpoints, identical on Alchemy | 40 of 40 |
| left after the market filters | 41,632 |
| self-liquidations removed | 14 |
| measured | 41,618 (100.0% of the repaid value) |
| profit unknown, no pool we can quote | 2,404 ($2,467,971 repaid) |

### What was paid

|  | 60 days | Median per event |
| --- | ---: | ---: |
| Repaid | $577,641,290 | $237.80 |
| Seized, at the oracle price | $605,299,554 | $256.43 |
| Bonus, at the oracle price | $27,658,263 | $16.16 |
| Bad debt | $7,751 | $0.00 |
| Gas, all of it | $571,362 | $0.50 |
| of which priority fee | $568,387 | $0.36 |
| Auction bids paid by the winners | $14,547,664 | $0.00 |
| Net profit by our quotes, before auction bids | -$11,506,846 | $1.07 |
| Profit kept on chain after bids, unsold collateral included, 41,324 events where the logs show it | $5.31M to $5.50M | $0.99 |
| of which unsold collateral at pool prices, not realized in the transaction | $3,849,077 |  |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.

Our quotes add up to -$11,506,846 although the winners kept $5,486,629. $3,849,077 of that, 70.2%, was unsold collateral at pool prices. The section "Why our quotes show a loss" explains it.

### How long they were available

| delayBlocks | Events | Share | Repaid | Share of value | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: |
| same block (0) | 20,846 | 50.1% | $482,727,258 | 83.6% | -$11,199,245 |
| 1 | 980 | 2.4% | $7,603,014 | 1.3% | $51,255 |
| 2 | 2,419 | 5.8% | $12,514,189 | 2.2% | $554.75 |
| 3 to 4 | 2,411 | 5.8% | $19,530,907 | 3.4% | -$23,103 |
| 5 to 49 | 7,232 | 17.4% | $34,573,040 | 6.0% | $17,685 |
| 50 to 4,999 | 6,960 | 16.7% | $19,784,015 | 3.4% | -$225,067 |
| 5,000 and more | 770 | 1.9% | $908,868 | 0.2% | -$128,926 |

### What made them liquidatable

| Trigger | Events | Repaid | Landed in the same block | Next block | Later | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| oracle | 40,765 | $577,633,819 | 20,103 | 978 | 19,684 | -$11,506,729 |
| interest | 142 | $4,767 | 65 | 2 | 75 | $182.04 |
| unknown | 695 | $2,411 | 662 | 0 | 33 | -$302.90 |
| user | 16 | $293.09 | 16 | 0 | 0 | $4.19 |

Of the liquidations an oracle update caused, 83.6% by value landed in the same block as the update and 1.3% in the next one. In 11,400 of them ($430,178,389) the price update was inside the liquidator's own transaction.

### Stock collateral

| NYSE session | Events | Repaid | Net profit | `oraclePaused()` true | Winnable |
| --- | ---: | ---: | ---: | ---: | ---: |
| extended | 6 | $619.45 | $62.50 | no such function | 0 |
| regular | 5 | $28.86 | $2.40 | no such function | 1 |

### Competition

|  |  |
| --- | ---: |
| Liquidator addresses | 631 |
| of which profitable | 480 |
| Share of profit, top 1 | 13.8% |
| Share of profit, top 3 | 26.2% |
| Share of profit, top 10 | 51.8% |
| Active in the last 30 days | 376 |
| of which made their first liquidation ever in the last 60 days | 348 |
| Started in the last 60 days and profitable | 432 |
| Share of profit kept on chain, unsold collateral included, top 3 operators | 72.4% to 74.7% |
| Share of the gross bonus, top 3 | 63.0% |
| Operators, when contracts called by the same sender count as one | 459 |
| Share of profit, top 1 / 3 / 10 operators | 14.4% / 27.5% / 53.7% |
| Operators with no address older than 60 days and a profit | 284 |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.

| Liquidator address | Operator | Events | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Winnable part | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xed989ee258ecc93769a8478c9973667b17462dfe` | `0xed989ee2` | 728 | $10,272,674 | $453,789 | $4,462 | $0.00 | $0.00 | 2026-11-05 |
| `0x11e89279bc75c37bf0fcfad5e671cd736858ba70` | `0x11e89279` | 267 | $10,985,773 | $213,281 | $25,005 (3 unknown) | $290.49 (3 unknown) | $0.00 | 2026-11-18 |
| `0x5ab72cb36cdc5a17b637b55dbbf41f2f349b3fea` | `0x5ab72cb3` | 404 | $3,443,467 | $197,965 | $9,670 | $101.26 | $0.00 | 2026-11-08 |
| `0x7f4d480e49b5211a217e45766b5add583e2d52cf` | `0x58f03bc0` | 72 | $5,126,348 | $145,110 | $5,075 | $0.00 | $0.00 | 2026-11-13 |
| `0x71b20ed5bc401b89c77fe9c54ee6c4bb094ec387` | `0x91d68269` | 356 | $3,988,231 | $137,466 | -$535.91 | $0.00 | $3,656 | 2026-12-01 |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | `0x58f03bc0` | 124 | $13,318,443 | $136,585 | $20,871 | $0.00 | $512.63 | 2026-11-20 |
| `0x759915f8e7b07a5c0a3a3a7ee52ee3643feea0d3` | `0x759915f8` | 550 | $14,259,424 | $129,782 | $84,772 | $0.56 | $83,621 | 2026-02-28 |
| `0x04dd0c45bec9364d07b55c7448927a8a11f04996` | `0x04dd0c45` | 154 | $4,492,574 | $111,620 | $50,777 | $0.00 | $6,381 | 2026-12-03 |
| `0xf99e7e1eaba856b331fc4fe6b78f3de26bd8e2b3` | `0xf99e7e1e` | 79 | $6,502,539 | $103,617 | $49,697 | $0.00 | $8,151 | 2026-12-04 |
| `0x21bff8546b25e10ee3b93edc79a125e5ae6b7393` | `0x21bff854` | 225 | $4,655,697 | $81,587 | $41,486 | $0.00 | $24,821 | 2026-11-21 |

Best of the ones that started in the last 60 days:

| Liquidator address | Operator | Events | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Winnable part | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xed989ee258ecc93769a8478c9973667b17462dfe` | `0xed989ee2` | 728 | $10,272,674 | $453,789 | $4,462 | $0.00 | $0.00 | 2026-11-05 |
| `0x11e89279bc75c37bf0fcfad5e671cd736858ba70` | `0x11e89279` | 267 | $10,985,773 | $213,281 | $25,005 (3 unknown) | $290.49 (3 unknown) | $0.00 | 2026-11-18 |
| `0x5ab72cb36cdc5a17b637b55dbbf41f2f349b3fea` | `0x5ab72cb3` | 404 | $3,443,467 | $197,965 | $9,670 | $101.26 | $0.00 | 2026-11-08 |
| `0x7f4d480e49b5211a217e45766b5add583e2d52cf` | `0x58f03bc0` | 72 | $5,126,348 | $145,110 | $5,075 | $0.00 | $0.00 | 2026-11-13 |
| `0x71b20ed5bc401b89c77fe9c54ee6c4bb094ec387` | `0x91d68269` | 356 | $3,988,231 | $137,466 | -$535.91 | $0.00 | $3,656 | 2026-12-01 |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | `0x58f03bc0` | 124 | $13,318,443 | $136,585 | $20,871 | $0.00 | $512.63 | 2026-11-20 |
| `0x04dd0c45bec9364d07b55c7448927a8a11f04996` | `0x04dd0c45` | 154 | $4,492,574 | $111,620 | $50,777 | $0.00 | $6,381 | 2026-12-03 |
| `0xf99e7e1eaba856b331fc4fe6b78f3de26bd8e2b3` | `0xf99e7e1e` | 79 | $6,502,539 | $103,617 | $49,697 | $0.00 | $8,151 | 2026-12-04 |

### By market

| Market | LLTV | Events | Repaid | Net profit | Liquidators | Top 1 | Top 3 | Top 10 | Winnable a month |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| cbBTC/USDC `0x9103c3` | 0.86 | 23,017 | $512,872,963 | -$3,822,503 | 357 | 11.3% | 26.2% | 54.2% | $172,015 |
| WETH/USDC `0x8793cf` | 0.86 | 4,050 | $29,145,274 | $1,013,809 | 189 | 39.7% | 65.6% | 92.8% | $6,162 |
| cbXRP/USDC `0xd4a903` | 0.625 | 6,297 | $20,781,347 | -$8,103,697 | 201 | 25.2% | 51.0% | 77.7% | $14,926 |
| cbETH/USDC `0x0ca101` | 0.77 | 3,394 | $3,924,169 | -$267,925 | 199 | 32.5% | 51.5% | 76.6% | $3,606 |
| cbBTC/EURC `0x67ebd8` | 0.86 | 104 | $3,418,199 | $70,834 | 43 | 30.2% | 67.8% | 98.7% | $5,246 |
| SOL/USDC `0x7dc02f` | 0.625 | 958 | $2,040,855 | $49,737 | 92 | 23.0% | 59.0% | 92.1% | $541.94 |
| JitoSOL/USDC `0x092765` | 0.625 | 1,105 | $1,307,780 | $0.00 | 69 | n/a | n/a | n/a | $0.00 |
| cbZEC/USDC `0xe458a5` | 0.625 | 295 | $812,497 | $13,908 | 54 | 23.2% | 64.2% | 98.6% | $0.00 |
| cbDOGE/USDC `0x73527d` | 0.625 | 828 | $733,107 | $0.00 | 89 | n/a | n/a | n/a | $0.00 |
| cbXRP/USDC `0xfdfecf` | 0.77 | 12 | $410,310 | -$351,558 | 7 | 97.9% | 100.0% | 100.0% | $5.17 |
| cbADA/USDC `0xd7520a` | 0.625 | 261 | $395,199 | $0.00 | 63 | n/a | n/a | n/a | $0.00 |
| cbETH/USDC `0x1c21c5` | 0.86 | 224 | $382,594 | -$89,630 | 29 | 83.6% | 96.9% | 100.0% | $717.67 |
| cbLTC/USDC `0x9125d0` | 0.625 | 312 | $295,276 | $2,663 | 73 | 69.0% | 91.4% | 98.7% | $83.15 |
| wstETH/USDC `0x13c427` | 0.86 | 62 | $248,833 | $5,694 | 30 | 52.5% | 88.7% | 99.2% | $96.17 |
| cbXRP/USDC `0x9f52c2` | 0.86 | 45 | $209,843 | $685.67 | 11 | 40.5% | 95.8% | 100.0% | $39.56 |
| wstETH/EURC `0xf7e402` | 0.86 | 16 | $100,752 | $338.85 | 10 | 54.3% | 97.2% | 100.0% | $1.54 |
| WETH/EURC `0xa9b514` | 0.86 | 28 | $78,002 | $1,743 | 14 | 40.0% | 84.7% | 100.0% | $54.13 |
| cbHYPE/USDC `0x766290` | 0.625 | 81 | $74,532 | $7,463 | 34 | 34.8% | 78.8% | 99.5% | $0.05 |
| cbETH/VCHF `0x576db1` | 0.77 | 105 | $70,220 | -$7,286 | 3 | 100.0% | 100.0% | 100.0% | $168.52 |
| AERO/USDC `0xdaa04f` | 0.625 | 19 | $66,607 | $4,640 | 14 | 56.1% | 87.4% | 100.0% | $0.09 |

### Winnable profit

Winnable means a net profit above zero and a delay of at least 3 blocks.

|  |  |
| --- | ---: |
| Winnable events | 13,517 |
| Total in 60 days | $408,610 |
| A month | $204,305 |
| Median event | $0.80 |
| Largest event | $13,819 (3.4% of the total) |
| A month without the largest | $197,396 |

| Week starting | Winnable events | Profit | Largest |
| --- | ---: | ---: | ---: |
| 2026-10-31 | 9 | $0.70 | $0.11 |
| 2026-11-07 | 831 | $1,195 | $64.62 |
| 2026-11-14 | 608 | $15,027 | $7,614 |
| 2026-11-21 | 1 | $0.02 | $0.02 |
| 2026-11-28 | 12063 | $392,387 | $13,819 |
| 2026-12-05 | 3 | $0.53 | $0.52 |
| 2026-12-12 | 2 | $0.08 | $0.08 |

| Largest winnable events | Market | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Delay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-12-04 22:51 `0x768a1649b1` | cbBTC/USDC | $716,672 | $13,819 | $8,314 | $0.00 | 1,318 | oracle | `0xa49ef033` |
| 2026-11-21 04:04 `0x316e887229` | cbBTC/EURC | $298,909 | $7,614 | $6,899 | $0.00 | 6 | oracle | `0x759915f8` |
| 2026-12-05 01:42 `0x7524a2a411` | cbBTC/USDC | $812,282 | $4,612 | $4,723 | $0.00 | 3 | oracle | `0xf000042d` |
| 2026-12-03 09:52 `0xa070a74484` | cbBTC/USDC | $681,310 | $4,260 | $1,844 | $0.00 | 19 | oracle | `0xcee74050` |
| 2026-12-04 22:53 `0x6a2d00c15d` | cbBTC/USDC | $177,066 | $4,235 | $3,260 | $0.00 | 103 | oracle | `0x759915f8` |
| 2026-12-05 01:55 `0x47a930bc67` | cbBTC/USDC | $522,601 | $3,823 | $4,337 | $0.00 | 3 | oracle | `0xf000042d` |
| 2026-12-03 09:39 `0x7361c13130` | cbBTC/USDC | $136,678 | $3,656 | -$44.09 | $0.00 | 6 | oracle | `0x91d68269` |
| 2026-12-04 22:51 `0x6fdbcdf04c` | cbBTC/USDC | $101,602 | $3,310 | $296.72 | $0.00 | 1,318 | oracle | `0xcee74050` |
| 2026-12-03 09:39 `0x32178bb5f8` | cbBTC/USDC | $113,186 | $2,942 | $1,061 | $0.00 | 5 | oracle | `0x04dd0c45` |
| 2026-12-04 22:51 `0x2de88baa38` | cbBTC/USDC | $78,809 | $2,604 | $2,566 | $82.63 | 1,318 | oracle | `0xf000042d` |
| 2026-12-04 22:53 `0x8c6c676aec` | cbBTC/USDC | $119,203 | $2,440 | $2,436 | $0.00 | 103 | oracle | `0x759915f8` |
| 2026-12-03 09:52 `0xe6b14bf233` | cbBTC/USDC | $155,167 | $2,382 | $2,345 | $0.00 | 17 | oracle | `0xa49ef033` |

Winnable profit came on 17 of 60 days. The best 3: 2026-12-04 (7339 events, $159,597), 2026-12-03 (2780 events, $117,100), 2026-12-05 (1945 events, $115,690). Without them it is $8,112 a month.

The same question with other assumptions:

| Assumption | A month | Without the largest | Events |
| --- | ---: | ---: | ---: |
| as defined | $204,305 | $197,396 | 13,517 |
| profit kept on chain, unsold collateral included, instead of our quote | $261,905 | $256,563 | 14,372 |
| unknown quotes replaced by the profit kept on chain, unsold collateral included | $205,349 | $198,439 | 13,945 |
| delay of at least 1 block | $293,599 | $286,690 | 16,520 |
| delay of at least 2 blocks | $234,538 | $227,629 | 15,657 |
| delay of at least 25 blocks | $63,671 | $56,761 | 6,627 |
| one block is enough while blocks took 2 seconds | $204,309 | $197,400 | 13,543 |
| already profitable 3 blocks before it was taken | $153,008 | $149,201 | 12,215 |
| everything seized in one block sold as one trade | $107,773 | $103,375 | 11,284 |

## Base, calm period (without December 3 to 5)

### What was paid

|  | 57 days | Median per event |
| --- | ---: | ---: |
| Repaid | $220,329,169 | $115.77 |
| Seized, at the oracle price | $231,269,212 | $125.33 |
| Bonus, at the oracle price | $10,940,043 | $8.03 |
| Bad debt | $1,636 | $0.00 |
| Gas, all of it | $206,480 | $0.57 |
| of which priority fee | $206,418 | $0.57 |
| Auction bids paid by the winners | $8,282,357 | $0.00 |
| Net profit by our quotes, before auction bids | $1,568,529 | $2.29 |
| Profit kept on chain after bids, unsold collateral included, 16,160 events where the logs show it | $1.59M to $1.64M | $1.05 |
| of which unsold collateral at pool prices, not realized in the transaction | $1,315,843 |  |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.

### How long they were available

| delayBlocks | Events | Share | Repaid | Share of value | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: |
| same block (0) | 13,064 | 79.8% | $217,131,182 | 98.5% | $1,609,002 |
| 1 | 265 | 1.6% | $194,209 | 0.1% | -$38,604 |
| 2 | 1,177 | 7.2% | $2,278,271 | 1.0% | $10,828 |
| 3 to 4 | 1,022 | 6.2% | $136,067 | 0.1% | -$20,537 |
| 5 to 49 | 441 | 2.7% | $516,856 | 0.2% | $12,723 |
| 50 to 4,999 | 241 | 1.5% | $71,987 | 0.0% | -$4,846 |
| 5,000 and more | 165 | 1.0% | $597.01 | 0.0% | -$36.56 |

### What made them liquidatable

| Trigger | Events | Repaid | Landed in the same block | Next block | Later | Net profit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| oracle | 15,686 | $220,324,866 | 12,480 | 264 | 2,942 | $1,568,781 |
| interest | 135 | $2,088 | 63 | 1 | 71 | $15.83 |
| unknown | 541 | $2,059 | 508 | 0 | 33 | -$269.72 |
| user | 13 | $155.41 | 13 | 0 | 0 | $2.37 |

Of the liquidations an oracle update caused, 98.5% by value landed in the same block as the update and 0.1% in the next one. In 7,210 of them ($207,181,397) the price update was inside the liquidator's own transaction.

### Stock collateral

| NYSE session | Events | Repaid | Net profit | `oraclePaused()` true | Winnable |
| --- | ---: | ---: | ---: | ---: | ---: |
| extended | 4 | $569.52 | $58.70 | no such function | 0 |
| regular | 4 | $27.06 | $2.22 | no such function | 1 |

### Competition

|  |  |
| --- | ---: |
| Liquidator addresses | 426 |
| of which profitable | 325 |
| Share of profit, top 1 | 32.1% |
| Share of profit, top 3 | 59.7% |
| Share of profit, top 10 | 84.4% |
| Active in the last 30 days | 94 |
| of which made their first liquidation ever in the last 57 days | 87 |
| Started in the last 57 days and profitable | 282 |
| Share of profit kept on chain, unsold collateral included, top 3 operators | 82.3% to 84.0% |
| Share of the gross bonus, top 3 | 78.1% |
| Operators, when contracts called by the same sender count as one | 322 |
| Share of profit, top 1 / 3 / 10 operators | 32.1% / 59.7% / 84.8% |
| Operators with no address older than 57 days and a profit | 188 |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly.

| Liquidator address | Operator | Events | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Winnable part | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x9cbb82b990ed997d440db1119d07519777c00005` | `0x9cbb82b9` | 3,591 | $141,327,448 | $757,349 | $958,214 | $957,804 | $0.00 | 2026-11-06 |
| `0xed989ee258ecc93769a8478c9973667b17462dfe` | `0xed989ee2` | 728 | $10,272,674 | $453,789 | $4,462 | $0.00 | $0.00 | 2026-11-05 |
| `0x5ab72cb36cdc5a17b637b55dbbf41f2f349b3fea` | `0x5ab72cb3` | 404 | $3,443,467 | $197,965 | $9,670 | $101.26 | $0.00 | 2026-11-08 |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | `0x58f03bc0` | 49 | $9,846,395 | $146,399 | $9,290 | $0.00 | $0.00 | 2026-11-20 |
| `0x7f4d480e49b5211a217e45766b5add583e2d52cf` | `0x58f03bc0` | 72 | $5,126,348 | $145,110 | $5,075 | $0.00 | $0.00 | 2026-11-13 |
| `0xe4d797c8a24d531c8ee3e21d6cfa9605eae54e4b` | `0x58f03bc0` | 14 | $2,426,706 | $80,061 | $2,518 | $0.00 | $0.00 | 2026-11-10 |
| `0x6109bc698ffd20de8114ec4c9291052a6ceff9f7` | `0x6109bc69` | 46 | $1,783,678 | $72,493 | $1,218 | $0.86 | $0.00 | 2026-10-08 |
| `0x7372825fd055d2ed613283419af846a53cdcbfb6` | `0x7372825f` | 25 | $1,533,541 | $67,742 | $20,444 | $0.11 | $0.00 | 2026-06-24 |
| `0x51152e4b3a3811eb89c3a899dad750f67b4b507c` | `0x6e2f09e6` | 95 | $1,203,097 | $36,964 | $28,399 | $0.00 | $0.00 | 2026-11-20 |
| `0x5d79b56c70c5b30134cc84d5bc999e2e7fe31848` | `0x5d79b56c` | 6 | $441,929 | $32,191 | $181.05 (1 unknown) | $16.12 (1 unknown) | $1.03 | 2026-11-08 |

Best of the ones that started in the last 57 days:

| Liquidator address | Operator | Events | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Winnable part | First ever |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x9cbb82b990ed997d440db1119d07519777c00005` | `0x9cbb82b9` | 3,591 | $141,327,448 | $757,349 | $958,214 | $957,804 | $0.00 | 2026-11-06 |
| `0xed989ee258ecc93769a8478c9973667b17462dfe` | `0xed989ee2` | 728 | $10,272,674 | $453,789 | $4,462 | $0.00 | $0.00 | 2026-11-05 |
| `0x5ab72cb36cdc5a17b637b55dbbf41f2f349b3fea` | `0x5ab72cb3` | 404 | $3,443,467 | $197,965 | $9,670 | $101.26 | $0.00 | 2026-11-08 |
| `0x58f03bc01adb79d0085392f05579bfd4d4c268d1` | `0x58f03bc0` | 49 | $9,846,395 | $146,399 | $9,290 | $0.00 | $0.00 | 2026-11-20 |
| `0x7f4d480e49b5211a217e45766b5add583e2d52cf` | `0x58f03bc0` | 72 | $5,126,348 | $145,110 | $5,075 | $0.00 | $0.00 | 2026-11-13 |
| `0xe4d797c8a24d531c8ee3e21d6cfa9605eae54e4b` | `0x58f03bc0` | 14 | $2,426,706 | $80,061 | $2,518 | $0.00 | $0.00 | 2026-11-10 |
| `0x51152e4b3a3811eb89c3a899dad750f67b4b507c` | `0x6e2f09e6` | 95 | $1,203,097 | $36,964 | $28,399 | $0.00 | $0.00 | 2026-11-20 |
| `0x5d79b56c70c5b30134cc84d5bc999e2e7fe31848` | `0x5d79b56c` | 6 | $441,929 | $32,191 | $181.05 (1 unknown) | $16.12 (1 unknown) | $1.03 | 2026-11-08 |

### By market

| Market | LLTV | Events | Repaid | Net profit | Liquidators | Top 1 | Top 3 | Top 10 | Winnable a month |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| cbBTC/USDC `0x9103c3` | 0.86 | 8,537 | $187,283,370 | $5,495,483 | 185 | 68.1% | 81.6% | 96.4% | $3,952 |
| WETH/USDC `0x8793cf` | 0.86 | 1,734 | $14,874,535 | $663,041 | 114 | 44.0% | 75.2% | 98.5% | $50.11 |
| cbXRP/USDC `0xd4a903` | 0.625 | 2,509 | $11,198,162 | -$4,814,900 | 132 | 34.8% | 70.0% | 86.4% | $437.26 |
| cbETH/USDC `0x0ca101` | 0.77 | 1,108 | $1,691,389 | $48,409 | 124 | 36.1% | 57.2% | 82.6% | $7.75 |
| cbBTC/EURC `0x67ebd8` | 0.86 | 24 | $1,320,395 | $38,507 | 15 | 51.7% | 96.8% | 100.0% | $4,007 |
| SOL/USDC `0x7dc02f` | 0.625 | 498 | $938,209 | $103,948 | 47 | 33.6% | 73.1% | 97.6% | $0.14 |
| JitoSOL/USDC `0x092765` | 0.625 | 593 | $928,291 | $0.00 | 39 | n/a | n/a | n/a | $0.00 |
| cbZEC/USDC `0xe458a5` | 0.625 | 279 | $751,624 | $7,330 | 49 | 25.1% | 70.6% | 99.4% | $0.00 |
| cbDOGE/USDC `0x73527d` | 0.625 | 420 | $456,023 | $0.00 | 55 | n/a | n/a | n/a | $0.00 |
| cbADA/USDC `0xd7520a` | 0.625 | 134 | $206,965 | $0.00 | 33 | n/a | n/a | n/a | $0.00 |
| cbLTC/USDC `0x9125d0` | 0.625 | 172 | $192,664 | $1,586 | 44 | 75.8% | 94.8% | 99.6% | $0.00 |
| wstETH/USDC `0x13c427` | 0.86 | 14 | $155,789 | $5,627 | 10 | 58.0% | 98.2% | 100.0% | $0.29 |
| cbETH/USDC `0x1c21c5` | 0.86 | 15 | $71,897 | $2,614 | 10 | 91.1% | 99.7% | 100.0% | $0.46 |
| cbHYPE/USDC `0x766290` | 0.625 | 68 | $67,818 | $6,816 | 28 | 38.1% | 82.5% | 99.7% | $0.00 |
| AERO/USDC `0xdaa04f` | 0.625 | 12 | $60,302 | $4,338 | 8 | 60.0% | 93.4% | 100.0% | $0.00 |
| wstETH/EURC `0xf7e402` | 0.86 | 6 | $41,537 | $1,559 | 4 | 67.5% | 99.5% | 100.0% | $0.00 |
| cbZEC/USDC `0x3b82e2` | 0.77 | 6 | $26,822 | $1,433 | 5 | 62.1% | 99.1% | 100.0% | $0.00 |
| WETH/EURC `0xa9b514` | 0.86 | 3 | $20,053 | $1,104 | 3 | 52.6% | 100.0% | 100.0% | $0.00 |
| cbXRP/USDC `0xfdfecf` | 0.77 | 4 | $8,621 | $474.93 | 4 | 99.7% | 100.0% | 100.0% | $0.69 |
| weETH/USDC `0x6a331b` | 0.77 | 3 | $7,713 | $422.57 | 3 | 89.2% | 100.0% | 100.0% | $0.00 |

### Winnable profit

Winnable means a net profit above zero and a delay of at least 3 blocks.

|  |  |
| --- | ---: |
| Winnable events | 1,453 |
| Total in 57 days | $16,223 |
| A month | $8,539 |
| Median event | $0.17 |
| Largest event | $7,614 (46.9% of the total) |
| A month without the largest | $4,531 |

| Week starting | Winnable events | Profit | Largest |
| --- | ---: | ---: | ---: |
| 2026-10-31 | 9 | $0.70 | $0.11 |
| 2026-11-07 | 831 | $1,195 | $64.62 |
| 2026-11-14 | 608 | $15,027 | $7,614 |
| 2026-11-21 | 1 | $0.02 | $0.02 |
| 2026-12-05 | 2 | $0.52 | $0.52 |
| 2026-12-12 | 2 | $0.08 | $0.08 |

| Largest winnable events | Market | Repaid | Net by our quotes, before bids | Kept on chain, after bids | of which unsold | Delay | Trigger | Operator |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2026-11-21 04:04 `0x316e887229` | cbBTC/EURC | $298,909 | $7,614 | $6,899 | $0.00 | 6 | oracle | `0x759915f8` |
| 2026-11-21 04:04 `0x5098742642` | cbBTC/USDC | $16,350 | $506.90 | $462.54 | $0.00 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x597cddb2a3` | cbBTC/USDC | $16,248 | $409.09 | $270.64 | $4.54 | 5 | oracle | `0xf000042d` |
| 2026-11-21 04:04 `0x4bf78a93c6` | cbBTC/USDC | $15,470 | $328.35 | $126.50 | $0.00 | 3 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0xa5e3a143ab` | cbBTC/USDC | $9,946 | $317.47 | $220.63 | $0.00 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x9fade27527` | cbBTC/USDC | $9,866 | $315.17 | $155.24 | $0.00 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x67de9bf8cb` | cbBTC/USDC | $9,850 | $314.68 | $85.41 | $0.00 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x1f6c465c99` | cbBTC/USDC | $11,515 | $297.17 | $311.55 | $6.29 | 5 | oracle | `0xf000042d` |
| 2026-11-21 04:04 `0x7985c0f1c3` | cbBTC/USDC | $9,368 | $279.18 | $59.20 | $0.00 | 7 | oracle | `0x4ae544af` |
| 2026-11-21 04:04 `0xb5da50d2ae` | cbBTC/USDC | $12,065 | $269.87 | $32.95 | $0.00 | 3 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x22a9d3f562` | cbBTC/USDC | $8,092 | $262.80 | $20.90 | $0.00 | 6 | oracle | `0xcee74050` |
| 2026-11-21 04:04 `0x0a2c3b2af0` | cbBTC/USDC | $10,067 | $250.17 | $242.85 | $0.00 | 7 | oracle | `0xbd942061` |

Winnable profit came on 14 of 57 days. The best 3: 2026-11-21 (389 events, $14,859), 2026-11-08 (417 events, $1,065), 2026-11-20 (173 events, $155.67). Without them it is $75.72 a month.

The same question with other assumptions:

| Assumption | A month | Without the largest | Events |
| --- | ---: | ---: | ---: |
| as defined | $8,539 | $4,531 | 1,453 |
| profit kept on chain, unsold collateral included, instead of our quote | $9,475 | $5,844 | 1,529 |
| unknown quotes replaced by the profit kept on chain, unsold collateral included | $8,685 | $4,678 | 1,528 |
| delay of at least 1 block | $23,147 | $16,873 | 2,787 |
| delay of at least 2 blocks | $20,903 | $14,629 | 2,555 |
| delay of at least 25 blocks | $408.75 | $374.74 | 233 |
| one block is enough while blocks took 2 seconds | $8,543 | $4,536 | 1,479 |
| already profitable 3 blocks before it was taken | $8,179 | $4,172 | 1,387 |
| everything seized in one block sold as one trade | $7,859 | $3,852 | 1,433 |

## Why our quotes show a loss while the winners kept millions

On Base our quotes add up to -$11.51M in 60 days, while the logs show $5.49M kept. Of that, $3.85M was collateral not sold in the liquidation transaction, valued at pool prices. The quotes ask what a seller would have got by selling everything at once, one block earlier, in the pools we know. Most of the value was not sold that way in the liquidation transaction.

| Sales on Base | Number | Value | Net by our quotes, before bids | Selling cost, our quotes | Selling cost, really paid | Kept on chain, after bids | of which unsold | Net by our quotes, before bids, calm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Collateral kept (90% or more) | 1,357 | $326.22M | -$14.46M | $29.39M | $0.06M | $3.65M | $3.64M | -$0.24M |
| of these, worth $100,000 or more | 266 | $319.36M | -$14.51M | $29.01M | $0.06M | $3.56M | $3.55M | -$0.30M |
| Collateral partly kept | 25 | $27.95M | -$0.30M | $1.48M | $0.16M | $0.22M | $0.13M | $0.00M |
| Collateral sold (under 10% kept) | 14,106 | $248.34M | $3.26M | $7.43M | $5.95M | $1.53M | $0.00M | $1.80M |
| of these, only through pools we quote | 7,549 | $205.96M | $3.32M | $5.13M | $4.90M | $1.31M | $0.00M | $1.63M |
| of these, through at least one pool we do not quote | 6,415 | $36.00M | -$0.09M | $2.01M | $1.14M | $0.19M | $0.00M | $0.28M |
| All sales with a quote | 16,854 | $602.52M | -$11.51M | $38.29M | $6.16M | $5.41M | $3.78M | $1.57M |

"Net by our quotes" subtracts the debt repaid and the gas, but not the auction bids. "Kept on chain" does subtract them, so the two profit columns cannot be compared directly. The bids on these sales were $14.36M.

A sale is what one transaction seized of one collateral. Selling cost is what is lost against the oracle price in fees, slippage and pools that pay less. Collateral moved into the winner's own Morpho position counts as kept. Sales without a quote are left out, so the last row keeps slightly less than the total above.

1. **Collateral kept instead of sold.** This is the main cause. Sales where the winner held on to the collateral account for -$14.46M. Everything else adds up to $2.95M. The quotes charge those sales $29.39M of selling cost, the winners paid $0.06M in the same transaction. Their profit there is a valuation. What they lost later, when they sold, is not in the logs of the liquidation.
2. **Large sales.** Size turns that into a loss. 266 kept sales of $100,000 or more make up -$14.51M. By our quotes the known pools cannot take millions of dollars of cbBTC in one block. cbXRP is worse, because the few pools we know for it are thin: -$8.11M on $17.52M of kept cbXRP.
3. **Pools we do not cover.** This is real but small. Where the winners did sell, our quotes put the cost at $7.43M and they paid $5.95M, so the quotes are $1.48M too pessimistic. $0.87M of that comes from the 6,415 sales that used at least one pool outside our list. We take the best six pools per pair, routes of at most three hops, no V4 pools with hooks, and not every fee tier. The rest is probably routing and prices that moved within the block, which we did not separate.

**What rests on what**

| Result | Our quotes | On-chain profit |
| --- | ---: | ---: |
| Winnable profit, original and revised rule | yes | no |
| `profitableDelay` | yes | no |
| Top 3 share | one of three measures | one of three measures, the third is the gross bonus |
| Profitable newcomers, original rule | yes | no |
| What newcomers kept, the second condition of the revised verdict | only the price of kept collateral, from a $1,000 sale | yes |
| Where the bonus went, `0x9cBb` | only the price of kept collateral | yes |

**Could better quotes change a verdict?**

- **Base, revised: no.** More pools and routes can only raise winnable profit, and that condition already holds. The condition that fails uses on-chain profit. With unsold collateral at the full oracle price the top 25% of newcomers would start at $18.73 a month, and if every newcomer had sold everything at the oracle price for free, at $26.49. Both are far below $300.
- **Base, original (superseded): no.** It is a GO already, and the share of the top 3 operators is 72.4% to 74.7% by its highest measure, which does not come from the quotes.
- **Robinhood Chain: no.** The top 3 operators kept 96.3% to 98.7% of the on-chain profit ($27.80 of all of it was unsold collateral), over the 90% limit, and more pools would not change that. The winnable amount could look better: the gross bonus of all 28 liquidations that stood open for 5 blocks or more is $1,345 a month, or $6.92 without the largest. That is a ceiling before any selling cost, and the second figure is the one the rule tests against $300.

## History: the first verdict for Base was GO and is superseded

This was the first verdict for Base. It does not count any more and is kept for the record. It was replaced for three reasons:

- It started the clock when a position became unhealthy. Bots act when it becomes profitable, so an event could look open for a long time while nobody could earn anything.
- It quoted liquidations in the same block one by one, though they all sell into the same pools.
- Most of its profit came from the crash of December 3 to 5.

The profit kept on chain was also wrong in the first draft: auction bids are paid in ETH, which leaves no Transfer log, so they were counted as profit. All numbers here are corrected.

What the original rule said, over all 60 days:

- Holds: winnable profit without the largest event is $197,396 a month (needs more than $300).
- Holds: the top 3 liquidators take 26.2% of profit by our quotes, 72.4% to 74.7% of the profit kept on chain by operator, unsold collateral included, and 63.0% of the gross bonus (the highest of the three must be under 90%).
- Holds: 432 addresses that started in the last 60 days are profitable (needs at least one).

## Excluded markets

### Robinhood Chain

| Reason | Markets | Events | Repaid | Full bonus at the oracle price |
| --- | ---: | ---: | ---: | ---: |
| DEX spot price | 2 | 3 | $650.81 | $97.62 |
| an owner or role can change the price or its source | 6 | 49 | $103.83 | $13.16 |
| fixed price or no outside source found | 4 | 11 | $273.41 | $19.49 |
| loan token not verified by our rule | 1 | 4 | unknown | unknown |

**Can the function really change the price?** A telling name is not enough, so every such function was called in a simulation, right before the last liquidation of the market, by the owner and every other address the contract gives away. Where a call went through and price() stayed the same, it was tried again: through the proxy in front of the contract, with the price read a day later, and with the price as Morpho sees it. In 6 markets price() changed, or the published source names who may change it. 4 markets have a fixed price or no source outside the oracle. None stays unclear. In 1 market only the second look showed the change: `0x3e6f541b`. In 1 (`0x71c22374`, full bonus $0.46) no call we could simulate moved the price. It stays out for the reason in the list, not because the function was shown to change the price. The check decides the reason, not which markets are left out, so nothing was measured again.

**Leaving out markets whose price an owner or role can change is a judgement.** Many price feeds we accept can also be changed by their owners: the owner of a Chainlink feed proxy, a multisig of Chainlink, can point it to another source. We trust some owners and not others. The 6 markets left out for this reason had a full bonus of $13.16 in 60 days, before any cost. That is enough to lift no operator to $300 a month.

A loan token that is not verified by our rule is not a fake. The rule only knows tokens that a market listed by Morpho lends, and real ones such as DAI on Base fall outside it. 4 events there have no price, so their size is unknown.

<details><summary>All 13 excluded markets</summary>

| Market | Id | Events | Repaid | Reason | Detail |
| --- | ---: | ---: | ---: | ---: | ---: |
| STEERUV417/USDG | `0x9eb06167` | 2 | $526.60 | DEX spot price | 0xd5272d94f0c88d4876750588c56bce604f42fdd6 reads a pool's current state |
| NOTHING/USDG | `0x071fb8a9` | 1 | $124.21 | DEX spot price | 0x0f932e0fe68b0219820ffcb4c2b1906e29bedacc reads a pool's current state |
| WETH/WETH | `0x3113568b` | 28 | $70.54 | an owner or role can change the price or its source | 0x2408b49bfacb54e0e74d91e72952209668e88cb2 has set(int256). A simulated set(int256) from 0xc332112de56a3898a46b3ab0a3d64aa08fc1bead (owner()) changed price() |
| sbUSDG/USDG | `0x88735c42` | 7 | $0.76 | an owner or role can change the price or its source | 0xfb3b72f3477023899d2814199e7c32f89f4e6d9a has setPrice(uint256). A simulated setPrice(uint256) from 0x0eef3de94ce083e5a0cd2b614647ca028580aa6c (owner()) changed price() |
| WETH/WETH | `0x175b6477` | 6 | $15.44 | an owner or role can change the price or its source | 0x18c13c6b780bd8cb752cc71673a068283b3b0a21 has set(int256). A simulated set(int256) from 0xc332112de56a3898a46b3ab0a3d64aa08fc1bead (owner()) changed price() |
| WETH/WETH | `0x3e6f541b` | 6 | $14.54 | an owner or role can change the price or its source | 0x31c1e013addc9a7701151c1f472aa36f9f6de31e has set(int256). A simulated set(int256) from 0xc332112de56a3898a46b3ab0a3d64aa08fc1bead (owner()) changed price(), not at once but after a delay |
| WETH/USDG | `0x715035e1` | 1 | $0.00 | an owner or role can change the price or its source | 0xfb3b72f3477023899d2814199e7c32f89f4e6d9a has setPrice(uint256). A simulated setPrice(uint256) from 0x0eef3de94ce083e5a0cd2b614647ca028580aa6c (owner()) changed price() |
| WETH/WETH | `0xca2e82e7` | 1 | $2.55 | an owner or role can change the price or its source | 0xd163216ef681f27708dcbef1dfeef166fb902a1e has set(uint256). A simulated set(uint256) from 0xf1086efa6eaca70c6c540273b7c133e34ddf5771 (owner()) changed price() |
| WETH/WETH | `0x71c22374` | 8 | $3.63 | fixed price or no outside source found | feed 0x05619529fc70accbdc407005f7000bb551163817 looks like Chainlink but is not run by Chainlink. No simulated call changed price() |
| sc-Uni V3 WETH/USDG/USDG | `0xfb2801d7` | 1 | $32.03 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| sc-Aero WETH/USDG/WETH | `0xa9eaf47e` | 1 | $193.55 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| sc-Aero SPY/USDG/SPY | `0x8fab4fb0` | 1 | $44.20 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| WETH/USDG | `0x2c3b7d9d` | 4 | unknown | loan token not verified by our rule | 0x8C864e587D054CBA3fC8d79054A700DC93988796 |

</details>

### Base

| Reason | Markets | Events | Repaid | Full bonus at the oracle price |
| --- | ---: | ---: | ---: | ---: |
| DEX spot price | 8 | 37 | $1,592,089,164 | $71,256,891 |
| an owner or role can change the price or its source | 46 | 256 | $243,390 | $7,754 |
| fixed price or no outside source found | 6 | 21 | $413,168,005 | $18,113,837 |
| loan token not verified by our rule | 29 | 82 | $30,108 (14 events unknown) | $1,291 (14 events unknown) |

$1,737,654,585 of the $2,005,530,667 repaid in excluded markets, 86.6%, are positions of one borrower, `0x176f97bee02c981415621a2d58e82d7d05d92c70`, in 8 markets with fixed price or no outside source found or DEX spot price. Those markets had 4 borrowers in all and hold 97.8% of the repaid value. The bonus is a number at the price of those oracles, not money somebody could earn.

**Can the function really change the price?** A telling name is not enough, so every such function was called in a simulation, right before the last liquidation of the market, by the owner and every other address the contract gives away. Where a call went through and price() stayed the same, it was tried again: through the proxy in front of the contract, with the price read a day later, and with the price as Morpho sees it. In 46 markets price() changed, or the published source names who may change it. In 6 of them the function is setDelegate(address). There it is no voting or endpoint delegate: it swaps the contract that price() is read from. 6 markets have a fixed price or no source outside the oracle. None stays unclear. In 2 markets only the second look showed the change: `0xea5bd97a`, `0x9c9b5caf`. No market is left out for a function that did not move its price in a simulation. The check decides the reason, not which markets are left out, so nothing was measured again.

**Leaving out markets whose price an owner or role can change is a judgement.** Many price feeds we accept can also be changed by their owners: the owner of a Chainlink feed proxy, a multisig of Chainlink, can point it to another source. We trust some owners and not others. The 46 markets left out for this reason had a full bonus of $7,754 in 60 days, before any cost. That is enough to lift at most 12 operators to $300 a month.

A loan token that is not verified by our rule is not a fake. The rule only knows tokens that a market listed by Morpho lends, and real ones such as DAI on Base fall outside it. These markets were not measured. Their full bonus, before any cost, was $1,291 in 60 days, plus 14 events without a price. That is enough to lift at most 2 operators to $300 a month.

<details><summary>All 89 excluded markets</summary>

| Market | Id | Events | Repaid | Reason | Detail |
| --- | ---: | ---: | ---: | ---: | ---: |
| COPS/USDC | `0xc7acdf59` | 11 | $691,300,960 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| GUARD/USDC | `0xac26ed5f` | 8 | $360,910,345 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| REMIT/USDC | `0x691dc50d` | 8 | $360,920,348 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| sUSDX/USDC | `0x4c8e1349` | 3 | $87,108,363 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| sUSDX/USDC | `0x6bf5f3fc` | 3 | $48,148,439 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| PROOF/USDC | `0xe34f81ce` | 2 | $43,554,181 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| USDC/WETH | `0x11ef9e11` | 1 | $0.07 | DEX spot price | 0x2a74700dc4847056655310fe770cd78b0cc93e36 reads a pool's current state |
| sUSDX/EURC | `0xd3899386` | 1 | $146,527 | DEX spot price | 0xcd2a60bf300792d246357c2415778b99521658b4 reads a pool's current state |
| KTA/USDC | `0x6b526941` | 88 | $23,728 | an owner or role can change the price or its source | 0x550efc70b2d683fe8981224395b8989a452d1384 has setDelegate(address). A simulated setDelegate(address) from 0x06f6e840d718202bea0e3239cd6db3513fc09e50 (owner()) changed price() |
| yoUSD/USDC | `0x1a3e69d0` | 57 | $213,713 | an owner or role can change the price or its source | 0x6e879d0ccc85085a709ebf5539224f53d0d396b0 has updateSharePrice(address,uint256). By its published source an updater sets the share price with updateSharePrice(), within a limit per time window |
| TOSHI/USDC | `0x758ac82c` | 32 | $4,288 | an owner or role can change the price or its source | 0x830af61716777a735978e51ee7393a37cb20587a has setDelegate(address). A simulated setDelegate(address) from 0x05324573250a1ea61249ac04f0cf9208bade4950 (owner()) changed price() |
| WETH/USDC | `0x790fa4b6` | 17 | $4.76 | an owner or role can change the price or its source | 0x6d95c47e75f79c1cc029c85abee56b6d26160b4b has setPrice(uint256). A simulated setPrice(uint256) from 0xd7a05b112da0c8b1f896c808b6fb352a0e4943fc (owner()) changed price() |
| WETH/USDC | `0x2ec70547` | 7 | $3.19 | an owner or role can change the price or its source | 0xbfd4d1a405319d240289db8cb575dcab08cea054 has setPrice(uint256). A simulated setPrice(uint256) from any address changed price() |
| TOSHI/USDC | `0x9250dd85` | 6 | $0.34 | an owner or role can change the price or its source | 0x7f346db03db020d092a19aa8ece27c16c34d3da0 has setDelegate(address). A simulated setDelegate(address) from 0x0c9a76cfbe062389064aedb9d9cc9058a254d86e (owner()) changed price() |
| WETH/USDC | `0x65150415` | 4 | $144.40 | an owner or role can change the price or its source | 0xbba8880ef40fd1356ee957f3460cb31b4be06bd8 has setPrice(uint256). A simulated setPrice(uint256) from 0x12d593de9ec0ca4395699c2dda995b3028b9a638 (owner()) changed price() |
| WMTX/USDC | `0x85bafa41` | 3 | $8.65 | an owner or role can change the price or its source | 0x1c1e58d096dfff526b8ab1feca4fdf204b4d2012 has setDelegate(address). A simulated setDelegate(address) from 0x06f6e840d718202bea0e3239cd6db3513fc09e50 (owner()) changed price() |
| WETH/USDC | `0x386718a1` | 3 | $185.24 | an owner or role can change the price or its source | feed 0x7c4005aa7fa5c4ec7c46805f5c4cc9f1911bf75c looks like Chainlink but is not run by Chainlink. A simulated proposeAggregator(address), confirmAggregator(address) from 0x5334957f3b9dc80f61c6f835a4961aa60a76a5f5 (owner()) changed price() |
| WETH/USDC | `0x51f8288d` | 2 | $9.08 | an owner or role can change the price or its source | 0x5bea03e3446461f2adb0ef4c8b138e4b48607793 has setPrice(uint256). A simulated setPrice(uint256) from 0x4bcc258a27d61d9caa8bf0c2bc80c40d794466ac (constant in the bytecode) changed price() |
| doginme/USDC | `0xf4254bb9` | 2 | $211.57 | an owner or role can change the price or its source | 0x68a8f1f81f74f4d77e8e329c059171476a2e879a has setDelegate(address). A simulated setDelegate(address) from 0x06f6e840d718202bea0e3239cd6db3513fc09e50 (owner()) changed price() |
| WETH/USDC | `0x609a478c` | 1 | $3.96 | an owner or role can change the price or its source | 0x8bc4d9556a367b96ac36f805d10b71fe06663bdc has set(uint256). A simulated set(uint256) from 0xc7e06ab5abb2d7e5df64b77924292beca9350788 (owner()) changed price() |
| WETH/USDC | `0x06cae2ed` | 1 | $4.00 | an owner or role can change the price or its source | 0x4c0e9082df1c8133f40cbc7ecfa55777303ad2d8 has set(uint256). A simulated set(uint256) from 0xc7e06ab5abb2d7e5df64b77924292beca9350788 (owner()) changed price() |
| WETH/USDC | `0x0fc8f54c` | 1 | $3.96 | an owner or role can change the price or its source | 0x8398bee6eb0c050afb011328216ed10101fb3843 has set(uint256). A simulated set(uint256) from 0xc7e06ab5abb2d7e5df64b77924292beca9350788 (owner()) changed price() |
| WETH/USDC | `0xc4c66087` | 1 | $3.96 | an owner or role can change the price or its source | 0xad1b4cc28366d17926b4d226f8e319626464bb31 has set(uint256). A simulated set(uint256) from 0xc7e06ab5abb2d7e5df64b77924292beca9350788 (owner()) changed price() |
| WETH/USDC | `0xd6f12965` | 1 | $2.50 | an owner or role can change the price or its source | 0x0927a1e12e0f377610bc67c7e172a2ea369ca79a has set(uint256). A simulated set(uint256) from 0xc7e06ab5abb2d7e5df64b77924292beca9350788 (owner()) changed price() |
| WETH/USDC | `0xeae0cdee` | 1 | $2.50 | an owner or role can change the price or its source | 0x9871c51a81d2df38c9230591182628886b75db65 has set(uint256). A simulated set(uint256) from 0xc7e06ab5abb2d7e5df64b77924292beca9350788 (owner()) changed price() |
| WETH/USDC | `0x38f96e9b` | 1 | $37.96 | an owner or role can change the price or its source | 0x1bdbbe776a32e32b081cc40fc0ed44fd1a6aa0ea has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0xa7d5f162` | 1 | $37.56 | an owner or role can change the price or its source | 0x35c0ed7ffed993b2de2c443fa758723d9f2b3d72 has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0x94d0f9a6` | 1 | $78.61 | an owner or role can change the price or its source | 0xa22851b7ef9e5432e3f0b9448a9b032cad7b4123 has setBasePrice(uint256). A simulated setBasePrice(uint256) from 0x2f9e49af43f7a715c15de3ea72d67e7238aa0d61 (owner()) changed price() |
| WETH/USDC | `0x242e6819` | 1 | $37.96 | an owner or role can change the price or its source | 0xa40a44d6980585520fb3eca37d489dfc321ac79c has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0x9ae20bca` | 1 | $37.96 | an owner or role can change the price or its source | 0xe993c2d62804d0ae1ce41af38cadac2bb6606de4 has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0x8a9bd63b` | 1 | $37.96 | an owner or role can change the price or its source | 0x9bbe0d80e926139ecb28134938de9f738e34f2cb has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0x249f9056` | 1 | $3.01 | an owner or role can change the price or its source | 0xf9a647f7eafcff166db7c30219aa4456a13f9092 has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0xcc82e698` | 1 | $48.40 | an owner or role can change the price or its source | 0x935dd35eb01e6d259f2c2d8cd015a5288a031655 has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0x02796c62` | 1 | $42.71 | an owner or role can change the price or its source | 0x5ec4f85e773474b670395c79f9e25bd71cba8e65 has setPrice(uint256). A simulated setPrice(uint256) from 0x696778b83a0087cbe3a2715d07a843b7780b7cbb (owner()) changed price() |
| WETH/USDC | `0x94deaa56` | 1 | $68.86 | an owner or role can change the price or its source | 0xdf65cb8a3b67c225cc68181eaaab3afb606732b8 has setBasePrice(uint256). A simulated setBasePrice(uint256) from 0x2f9e49af43f7a715c15de3ea72d67e7238aa0d61 (owner()) changed price() |
| WETH/USDC | `0xc06d95c1` | 1 | $0.02 | an owner or role can change the price or its source | 0xc9875792b922e7a5252c6459f7291a5510133d2c has set(uint256). A simulated set(uint256) from any address changed price() |
| USDC/USDC | `0x2cd8dc29` | 1 | $0.29 | an owner or role can change the price or its source | 0xca822ee70aa6d2993ad8df834b2fdb460d0adbd9 has setPrice(uint256). A simulated setPrice(uint256) from 0xc9e2a96d0c9d5b1e0656862dfef849c95b8afa4c (owner()) changed price() |
| DEGEN/USDC | `0x8e671236` | 1 | $5.90 | an owner or role can change the price or its source | 0x55d2b52ab6d10298403cd499aea5f34ec42db39f has setDelegate(address). A simulated setDelegate(address) from 0x06f6e840d718202bea0e3239cd6db3513fc09e50 (owner()) changed price() |
| WETH/USDC | `0x3bda5ef6` | 1 | $0.79 | an owner or role can change the price or its source | 0x70d407e2a769c4f0672d0e6e404766292888f594 has setKnob(uint256). A simulated setKnob(uint256) from 0xd6a6d26341f1c2568b16fa7f3d8ed2b8207dc267 (owner()) changed price() |
| WETH/USDC | `0xea5bd97a` | 1 | $5.00 | an owner or role can change the price or its source | 0xd58e225f2fe6b1eb736bd7a3e9b1af74b49719ef has arm(uint256). A simulated arm(uint256) from 0x5a4a227bb7cdb024ba7e6f9f7b9b84279a8359ee (constant in the bytecode) changed price(), in the answer Morpho gets in a transaction from 0xa82fb5a8cfe4262d0f763bf004a02e43b892e07d |
| WETH/USDC | `0x55953738` | 1 | $46.91 | an owner or role can change the price or its source | 0x0e24e1f209276232177cc6b187446a302ee0615f has setBasePrice(uint256). A simulated setBasePrice(uint256) from 0x2f9e49af43f7a715c15de3ea72d67e7238aa0d61 (owner()) changed price() |
| WETH/USDC | `0x48aefffd` | 1 | $61.16 | an owner or role can change the price or its source | 0xafa60b6277a4d5941353f2ac8cdfda3fcd3d7d1f has setBasePrice(uint256). A simulated setBasePrice(uint256) from 0x2f9e49af43f7a715c15de3ea72d67e7238aa0d61 (owner()) changed price() |
| wstETH/WETH | `0x7f697811` | 1 | $43.48 | an owner or role can change the price or its source | 0xa97f07403fd41637fd6e59ea871b58c153700566 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0xb90fec87` | 1 | $94.09 | an owner or role can change the price or its source | 0x2da5dc9a2937d5e0ebd2ab536de4148a18de350f has lower(uint256). A simulated lower(uint256) from 0xb7d1895fce554ef7af386c3b492919c7fb306070 (owner()) changed price() |
| USDai/USDC | `0x9c9b5caf` | 1 | $0.98 | an owner or role can change the price or its source | 0x4d3d52cb5a56e3df28535cd3eb5ef130e084c8e2 has setAnswer(int256). A simulated setAnswer(int256) from 0xe670d881faf9ce1f83f5c13a3c21916b09df7099 (owner()) changed price(), called through the proxy 0xb1aa977b22f371864e2ea35dd7f55dfa89a03ee8 |
| wstETH/WETH | `0x6716fed8` | 1 | $42.06 | an owner or role can change the price or its source | 0x840affdf25848c55bb311d366799d0c9b576aa17 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0xe66e0766` | 1 | $42.40 | an owner or role can change the price or its source | 0x9f35cf735c112fac05aeb3067ae89c523bc89ae7 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0xd377aff2` | 1 | $42.46 | an owner or role can change the price or its source | 0xd7f4d53022727e8d9dea4d6af324286da79d2821 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0x47f8b228` | 1 | $43.17 | an owner or role can change the price or its source | 0xf947c60b38a3ca546ed464fd69e00e1e21c60011 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0xd1451848` | 1 | $43.02 | an owner or role can change the price or its source | 0x689099db42619c93d1aa1143d97414e99b4504f5 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0x0db7465c` | 1 | $42.10 | an owner or role can change the price or its source | 0x1dadfaef72b570f2f4152b7c949738d169d1adca has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0x3b881a4c` | 1 | $42.97 | an owner or role can change the price or its source | 0x3280a3025e906e838c6f8248b953a7a449962c09 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0x379928ab` | 1 | $42.97 | an owner or role can change the price or its source | 0xfe62767dce89cee933dbe2bc06f9cb8b03841c68 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| wstETH/WETH | `0xbc897e77` | 1 | $42.97 | an owner or role can change the price or its source | 0xaa7fbd5eaa523b6f59fa292ec6597b5503a951a3 has lower(uint256). A simulated lower(uint256) from 0x68bc037a5d2f3b844a3fb8fffd1550e9fb76ebc6 (owner()) changed price() |
| sUSDX/WETH | `0x9cc1248e` | 10 | $142,945,358 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| WETH/USDC | `0xaba5a716` | 5 | $0.28 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| USDC/USDC | `0xa5b8eadb` | 2 | $0.11 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| RSS/USDC | `0x40ac09f3` | 2 | $0.00 | fixed price or no outside source found | 0x284ec3a9674e6c62ea552bf75bdee9b799627d2e has setPrice(uint256). Only 0x000000000000000000000000000000000000dead may call it, and nobody has its key |
| WETH/USDC | `0x1807bea1` | 1 | $0.00 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| sUSDX/cbBTC | `0x7dc2510d` | 1 | $270,222,647 | fixed price or no outside source found | no outside price source found, so the price is stored, fixed or configured in the oracle itself |
| USDC/LCAP | `0x151f3d9d` | 12 | $1,638 | loan token not verified by our rule | 0x4dA9A0f397dB1397902070f93a4D6ddBC0E0E6e8 |
| cbBTC/eUSD | `0xc9658cac` | 7 | $2,218 | loan token not verified by our rule | 0xCfA3Ef56d303AE4fAabA0592388F19d7C3399FB4 |
| wstDIEM/DIEM | `0xdd6b9f10` | 7 | $1.12 | loan token not verified by our rule | 0xF4d97F2da56e8c3098f3a8D538DB630A2606a024 |
| mTBILL/verUSDC | `0xca2e6f87` | 6 | $0.00 | loan token not verified by our rule | 0x59aaF835D34b1E3dF2170e4872B785f11E2a964b |
| cbETH/jEUR | `0xad2f9c62` | 5 | $4,652 | loan token not verified by our rule | 0x4154550f4Db74Dc38d1FE98e1F3F28ed6daD627d |
| wstETH/jEUR | `0x24671820` | 5 | $1,410 | loan token not verified by our rule | 0x4154550f4Db74Dc38d1FE98e1F3F28ed6daD627d |
| stUSD/jEUR | `0x995caf62` | 4 | $1.91 | loan token not verified by our rule | 0x4154550f4Db74Dc38d1FE98e1F3F28ed6daD627d |
| WETH/wUSDM | `0x1791920d` | 4 | unknown | loan token not verified by our rule | 0x57F5E098CaD7A3D1Eed53991D4d66C45C9AF7812 |
| cbBTC/jEUR | `0x842e1344` | 4 | $19,307 | loan token not verified by our rule | 0x4154550f4Db74Dc38d1FE98e1F3F28ed6daD627d |
| bsdETH/eUSD | `0xf9ed1dba` | 4 | $641.34 | loan token not verified by our rule | 0xCfA3Ef56d303AE4fAabA0592388F19d7C3399FB4 |
| wstETH/MAI | `0x0b3bdf86` | 2 | $4.20 | loan token not verified by our rule | 0xbf1aeA8670D2528E08334083616dD9C5F3B087aE |
| COL/USD | `0x4d7b39af` | 2 | unknown | loan token not verified by our rule | 0x07E913936DC5Bdb319Eb7DE75c2E961BE4C81563 |
| COL/USD | `0xcaa5e27f` | 2 | unknown | loan token not verified by our rule | 0x2c2C9Cc11b7aEd2e21CCC8c06E992875A883790a |
| COL/USD | `0x2fdd25f9` | 2 | unknown | loan token not verified by our rule | 0xb6e715a9a748247e9bF2bb91550ad5d9f26FE327 |
| VVV/FXUSD | `0x87c7d652` | 2 | $0.00 | loan token not verified by our rule | 0x55380fe7A1910dFf29A47B622057ab4139DA42C5 |
| WETH/USDA | `0x395ec7a4` | 1 | unknown | loan token not verified by our rule | 0x0000206329b97DB379d5E1Bf586BbDB969C63274 |
| VIRTUAL/FXUSD | `0x0915250e` | 1 | $0.01 | loan token not verified by our rule | 0x55380fe7A1910dFf29A47B622057ab4139DA42C5 |
| cbETH/eUSD | `0xb5d424e4` | 1 | $0.02 | loan token not verified by our rule | 0xCfA3Ef56d303AE4fAabA0592388F19d7C3399FB4 |
| COL/USD | `0x27628c7b` | 1 | unknown | loan token not verified by our rule | 0xCaa48373e6D30f9782d8DB28af5FEA1Bdb3E38ea |
| WETH/DAI | `0x2b2dce84` | 1 | $0.01 | loan token not verified by our rule | 0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb |
| cbBTC/OUSD | `0xe3d83fef` | 1 | $1.80 | loan token not verified by our rule | 0xB2000000000000000000002fEb517dFeC7415344 |
| mwUSDC/USDA | `0x51fdf2a6` | 1 | unknown | loan token not verified by our rule | 0x0000206329b97DB379d5E1Bf586BbDB969C63274 |
| cbBTC/LCAP | `0x0eff8d33` | 1 | $0.76 | loan token not verified by our rule | 0x4dA9A0f397dB1397902070f93a4D6ddBC0E0E6e8 |
| LBTC/LCAP | `0x4d999edc` | 1 | $0.75 | loan token not verified by our rule | 0x4dA9A0f397dB1397902070f93a4D6ddBC0E0E6e8 |
| WETH/EURA | `0x738a7290` | 1 | $229.62 | loan token not verified by our rule | 0xA61BeB4A3d02decb01039e378237032B351125B4 |
| wstETH/sUSDS | `0xb003f1ed` | 1 | $1.15 | loan token not verified by our rule | 0x5875eEE11Cf8398102FdAd704C9E96607675467a |
| cbBTC/sUSDS | `0x680f4dfd` | 1 | $0.01 | loan token not verified by our rule | 0x5875eEE11Cf8398102FdAd704C9E96607675467a |
| RXX/X | `0xb2436aa5` | 1 | unknown | loan token not verified by our rule | 0xeEFab2B43dE9C88c17904201B66d79A9880c3eFB |
| BNKR/FXUSD | `0xc353d0ad` | 1 | $0.00 | loan token not verified by our rule | 0x55380fe7A1910dFf29A47B622057ab4139DA42C5 |

</details>

## Method

1. **Events.** Every `Liquidate` log of Morpho Blue in the window, read from the chain and compared with Morpho's GraphQL API. Blockscout sits behind a browser check on both chains and was not used.
2. **Bonus.** `min(1.15, 1 / (0.3 * LLTV + 0.7))`, checked against the price the oracle returned on chain.
3. **When it became liquidatable.** One call at a past block first accrues the interest, then reads the market, the position and the oracle price, and applies Morpho's own health check. Blocks B-1 to B-6 are checked one by one, then the search doubles its step and closes in on the first unhealthy block. `delayBlocks` is the liquidation block minus that block, so 0 means the position was still healthy at the end of the block before. An oracle that reverts counts as not liquidatable.
4. **Trigger.** Oracle if the price moved between the last healthy and the first unhealthy block, interest if only the debt grew, user if the borrower changed the position. For a delay of 0 the price comes from the liquidation itself.
5. **Net profit by our quotes.** The seized collateral sold at the block before, with the scanner's own quoters, straight or through one other token, split over routes from $5,000 up, minus the debt repaid and the gas the winner paid. Auction bids are not subtracted. No pool means unknown, not zero.
6. **Kept on chain.** What the winner's addresses had more of afterwards, from the Transfer logs, minus the auction bid and gas. Bids come from the event of the auction contract. ETH that was wrapped or unwrapped is followed through native balances. Collateral that was kept, as a balance or as a new Morpho position, counts at what the pools paid for $1,000 of it at the end of the block, or at the oracle price where they gave no usable quote. So kept profit is not the same as realized profit: "unsold" is the kept profit times the share of the seized collateral the winner still held after the transaction, and what it brought later is not known. It decides the newcomer condition of the revised Base verdict, not the profit in the others.
7. **Share of profit** counts only liquidators with a profit by our quotes. **First ever** is the first liquidation of that address since Morpho was deployed on that chain.
8. A month is the total times 30 divided by the days covered: 60, or 57 in the calm period. For a newcomer it is the days since its first liquidation, at least 30.

Checked by hand during the study, not repeated by the script:

- Morpho Blue has code and answers `owner()` at both addresses. USDG at `0x5fc5...d168` is Global Dollar with 6 decimals. A copy at `0x8C86...3988796` is excluded.
- The bonus formula matches the oracle price of 14 Robinhood Chain liquidations to within 2 parts in a billion.
- The delays were tested a second way, by simulating Morpho's own `liquidate()` at the blocks around the first unhealthy one: 28 of 28 on Base and 16 of 16 on Robinhood Chain agree. The sample holds the largest winnable events and the largest ones with a delay of 0.
- Several oracles read Chainlink SVR feeds, which auction the right to act on a new price before anyone else. That fits the many liquidations in the same block, often in the same transaction, as the price update. Bids are read from the event of the auction contract, and the winner is the liquidator in the `Liquidate` log, because a relay sends the transaction.

## Unknowns and limits

- **Winnable is a ceiling, not a forecast.** It says a liquidation stood open for some blocks. It does not say a newcomer would have beaten the address that took it, or the others who tried and failed.
- **The gas is the winner's.** Outbidding them costs more. Failed attempts are charged only in the newcomer tables of the revised Base verdict, from a sample.
- **Quotes are too low for big trades and too high in a crowd.** We only know the pools the scanner covers (Uniswap V2 to V4 without hooks, PancakeSwap, SushiSwap, Aerodrome concentrated), the best six per pair, listed as of the end of the window. Winners also use other venues and their own stock, so large sales look worse here than they were. The other way round, liquidations in one block are each quoted as if they were alone. The row "sold as one trade" corrects that.
- **Base changed its block time.** Blocks took 2 seconds until block 53,556,127 (2026-11-05 18:00 UTC) and 200 ms since. The 3 block rule means 6 seconds before that and 0.6 seconds after.
- **A new address is not always a new operator.** Old ones deploy new contracts, so the newcomer numbers are an upper limit. The revised Base verdict groups addresses by operator, but two contracts of one person with no link on chain still count as two, and only the busiest sender of each liquidator was traced to its first funder.
- **NYSE session** uses the regular calendar.
- **Alchemy CU** are counted from the published price of each call, not read from the bill.
