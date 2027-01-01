# New V4 pools on Base and Robinhood Chain

The question: can a newcomer without money of its own earn something in one transaction from the price difference between a new Uniswap V4 pool and older
pools? The window is 2026-10-31 18:00 to 2026-12-30 18:00 UTC. The numbers and the verdict are under Results, which a program writes from the saved results.

## Method

1. Every Initialize event of the window is read and gets one reason or the word candidate. A second node is asked for random parts.
2. For each candidate the state at the end of block F + L is used. F is the block of the first liquidity, L is 3 blocks on Base and 5 on Robinhood Chain.
3. A throwaway contract that holds nothing borrows from the V4 pool manager, which lends for free inside one call, makes the round trip with real transfers,
   and repays. It is created inside a read-only call. Nothing was signed, sent or deployed.
4. It looks at both directions through every older pool, searches the best size on up to six of them, and makes up to three round trips one after another.
5. Gas is what the contract used, at the gas price of that block, with the cost of a transaction of 900 bytes.
6. Pools that share an older pool and lie at most 10 blocks apart run on the same changing state. When our own trades take more out of an older pool within
   24 hours than it held, the later ones are UNKNOWN.
7. The gate was fixed before the first result and is tested for all three outcomes and for exactly $300.

## Amendments

These rules were decided on 2027-01-01, after a trial of 28 pools and before any result. The reason is the trial: half of its pools had no usable older
pool, the old test for that was too weak, one call was spent for 40 older pools, and the budget did not reach for all candidates. The gate did not change.

1. Budget: 3,000,000 compute units in total instead of 500,000. 147,064 were used before. 200,000 are kept for the final checks.
   Second amendment, also before any result: 8,000,000 in total. The first 20 pools seemed to cost 98 compute units each, which would have been 2,500,000
   for Robinhood Chain alone. That number was wrong: the counter is shared, and the list of Base was read at the same time. The 20 pools needed 29 calls, 754
   compute units. The 200 pools of the trial needed 378 calls, 49 compute units for one pool. Prices, decimals and addresses come with the same call, so
   nothing is asked twice. What costs more than one call are the few pools with hundreds of older ones.
2. Speed: up to 5 requests at once to the configured node and never over 300 compute units in any second. Free public endpoints get one request at a time.
   Slower after a refusal.
3. One read-only call per pool where possible, at the end of block F + L. It returns the state of the new pool, the older pools, the numbers for the bound
   and the best round trip. The same for F and F + 2L only for pools with a bound of $5 or more.
4. A usable older pool: at that block a real swap of $5 through it, in the direction that the round trip needs, succeeds and returns something. When no
   older pool passes, no round trip is possible. The class is NO OLDER ROUTE. It adds $0 and is not UNKNOWN.
5. More than 40 older pools: the list is never cut silently. It is split over several calls and the best result counts. These pools are counted.
6. The pools for changing tokens (`links.json`): the cause of an impossible depth was found and removed, and a test checks every entry.
7. NOT SELLABLE: a token that can be bought but not sold in the simulation. It adds $0. These pools are counted.

8. DROPPED is only for a finite bound under $5. A simulated trade that does not cover its gas is NOT PROFITABLE. The two are kept apart, because a dropped
   pool counts with its full bound against a NO-GO.
9. Pools with a bound under $5 are simulated like all others. In the trial 131 of 200 pools had such a bound. Scaled to all candidates their bounds add up to
   $9,056 a month, which alone would prevent a NO-GO. Such a pool is only DROPPED when its simulation gives no answer. The calls are the same as before,
   because the call that reads the bound also runs the round trip.

These two were added on 2027-01-02, after the run on Robinhood Chain. They close pools that had no answer. They cannot make a pool profitable or change the gate.

10. A search that had too little gas is repeated with each older pool alone. When that is still too much, every round trip is tried at 16 fixed sizes. What a
   round trip pays is concave in its size, so these sizes give a limit for all sizes. The pool is only closed when that limit is less than the gas that the
   smallest trade really used. Otherwise it stays UNKNOWN. Of the 30 pools with an unfinished search, 10 were finished in the first way and 20 in the second.
11. When every older pool failed and one of them had run out of gas, or the pool for changing a token did not work, the smallest round trip is tried through
   each of them with all the gas of the call and with every pool that changes the token. When all of them lose, the class is NO OLDER ROUTE. 28 pools on
   Robinhood Chain were closed like this. A transaction there may use at most 32,000,000 gas, read from the chain.

12. The tighter bound. **It was added on 2027-01-02, after the preliminary result on Robinhood Chain was known** (INCONCLUSIVE, $40.79 in total). The gate did
   not change. Both verdicts are shown next to each other under Results: with the first bound and with the tighter one. The reason: the first bound values every
   token in a new pool at the best older price. Many new pools hold an endless amount of a worthless token, and the best older price of such a token is often the
   price of an older pool that holds a few cents. That gave bounds of up to 10 to the power of 19 dollars.

### The tighter bound and its proof

Take the new pool alone, with its real liquidity at the block and its own fee. Trade it against an endless pool that always takes the other token at the price
`high` and always gives it at the price `low`, without a fee and without gas. `high` is the highest price of the older pools that can take the token, `low` the
lowest price of those that can give it. When our own earlier trades changed an older pool, its price is read twice, in the real state and after those trades,
and the better one for us counts in each direction. The bound is the most that up to three such trades can win, one after another. Three is the number of
round trips that the study allows in one transaction. When `high` is not over `low`, only one direction can win, and the bound is the win of one trade.

Claim: up to three real round trips between the new pool and the older pools never pay more than this, before or after gas.

1. One swap in an older pool moves its price against us, and its fee is never negative. So selling n tokens there brings at most n times its price before the
   swap, and buying n tokens costs at least n times that price. The endless pool is at least as good.
2. This also holds after our own swaps in the same transaction. The price of a pool depends only on the tokens that went in and out of it. Selling tokens into
   an older pool and buying them back there goes over the same prices twice and pays two fees, so it never wins. What is left are the tokens that went in or
   came out in total, and for those step 1 holds with the price at the start.
3. Leaving out tokens that were sold to an older pool and bought back means that the new pool moves less far up and less far down. It pays its fee for each
   direction, so leaving out such a piece never makes the result worse. What remains is again a row of at most three trades that change direction.
4. In the new pool every step of the price wins something against the endless pool as long as its price with its fee is better than the endless price, and
   loses afterwards. So a trade that stops exactly there is the best one in its direction, and a row of trades that goes each time to that point is the best row.
   The program tries the two rows, the one that starts with buying and the one that starts with selling.
5. When the older pool is against a third token, that token is valued for a sale at what it costs to buy $5 of it, and for a purchase at what $5 of it bring. The
   real price lies between the two, so both choices are in our favor. The pools that change this token are pools like in step 1.

Limits of the proof. It needs pools whose price depends only on their own swaps. An older pool counts in a direction only when a real swap of $5 went through
there, or when a hook refused it only for us. It covers the older pools and the ways of the study, not ways that the study does not know. A hook that may
change the amounts of a swap can pay any price. For such a pool, for pairs that quote themselves, and whenever a price could not be read, the first bound stays.
Nothing is guessed. The bound is also calculated for every pool that pays, and must not be below its simulated profit before gas.

13. The limit on what the pools hold. **It was decided on 2027-01-02, after the preliminary result on Robinhood Chain (INCONCLUSIVE, $40.79) and after the first
   result of the tighter bound were known.** The reason: the tighter bound still counts an older pool with $0.50 as endless, and it has no answer when a hook
   may change the amounts of a swap. The gate did not change. The verdicts with all three bounds are shown next to each other. After this no bound and no rule
   changes any more, whatever the verdict is.

### The limit on what the pools hold, and its proof

`N` is the quote money in the new pool at the block. `H` is the sum of what the older pools hold that take its token: for a V4 pool the tokens in its positions,
added up exactly from its ticks, for every other pool its whole balance. An older pool against a third token counts with that token, valued at what it costs to
buy $5 of it. When a V4 pool has a hook that is called in a swap but does not change its amounts, everything that the hook has of this token is added, in its own
balance and as a credit at the pool manager, and a real swap to the end of the price must not pay more than this sum. What our own earlier trades paid into an older pool within 24 hours is added too. The fees that nobody collected yet are not in the positions, and
a swap cannot pay them.

Claim: up to three round trips in one transaction win at most `N + H` together, before or after gas. When no older pool takes the token for a higher price than
another one gives it for, they win at most the larger of `N` and `H`.

1. We start with nothing and end with quote money. So the win is the sum of what each pool paid out more than it took in, over all trips together. Money that
   we paid into a pool and got back later cancels out. This is why the limits are not counted once for each trip.
2. No pool can pay out more than it took in plus what it held. This gives `N` for the new pool and, together, `H` for the older ones. An older pool that only
   gives the token for money takes money in, so it adds nothing to the win and is not in `H`.
3. The pools that change a third token into the quote asset win nothing for us when each token is valued at their own price before the trade, because
   their price moves against us and their fee is not negative. So the third token that an older pool paid is worth at most that price, and the cost of buying
   $5 is never under it. Steps 1 to 3 give `N + H`. They need no price of the older pools.
4. Now let no older pool take the token for more than another one gives it for. All tokens that we sell were bought before. When the new pool gave out as many
   tokens as it took, or more, it was not paid to do so: its price only moves with its own swaps, so it took at least as much money as it paid. Then the win is
   at most `H`. Otherwise the new pool took more tokens than it gave. The older pools together gave at least that many, and what they paid for tokens is not more
   than what the others took for the same number. So the older pools together paid nothing, and the win is at most `N`.
5. When no older pool takes the token, or none gives it, only one kind of trip exists, and only its limit counts.

A hook that changes the amounts. The first version also counted such a hook with what it has itself. The test on the pools that pay showed that this is wrong:
for `0x83c59f2c` the limit was $2.57 and the simulation won $4.02 before gas. Its older pool `0x8adceeee` holds $0.05 of ETH and its hook holds none, but a real
swap gets 0.387 ETH ($659) out of it, so the hook pays with money from another place. That amount cannot be read. So for every older pool with such a hook
the limit is not known, and the bound from before stays, as it was decided for amounts that cannot be read.

Limits of the proof. Any other hook could add liquidity with money from another place during a swap of some other size than the one that is checked. Step 4 needs the same as the tighter bound, pools whose price depends only on their own swaps, and is only used when all prices
are known. When an amount cannot be read, the bound from before stays. The limit is also calculated for every pool that pays, and must not be below its
simulated profit before gas.

### The 14 pools of the trial without a usable older pool

All 14 were looked at one by one. In 13 of them every older pool was an empty V4 pool: all liquidity had been taken out before, and a swap of any size in
either direction paid 0. The last one (`0xc27e5104`) has one older V3 pool that held 34 and 40 raw units of its two tokens. The swap ran out of gas while it
searched for liquidity. So the answer of the old test was right for all 14.

The old test was still wrong in general. It accepted a pool that could only be used in the direction that the round trip does not need, it used one dollar,
and it did not move the tokens. The new one makes the swap with real transfers, as the round trip does.

### The impossible depth

The V4 pool of ETH and `0x4fc59c42` was listed with a depth of $1,495,708,737,723,371. The depth was calculated from the liquidity of the pool. The price of
this pool sits at the edge of a narrow range that is filled with a token that costs nothing, so its liquidity is huge. It really pays $0.80 of ETH when the
price moves by one percent. The same formula gave $2,874,050 for another pool that pays $28,475. The depth is now measured with real swaps: what has to go in
and what comes out when the price moves by one percent, and the smaller one counts.

### Checks of the simulation before the large run counts

Three real round trips between a new V4 pool and an older pool were run again on the state at the end of the block before. For a profit of $120.64 the
simulation finds $217.77, and its first trade has the same route and size. For $3.90 it finds $3.91. For the third one, $7.58, it finds nothing, because
the gap was opened by another transaction earlier in the same block. All three are from one new pool, so they do not prove other kinds of routes. A token
that can be bought but not sold gets the class NOT SELLABLE in a test that goes from the contract to the class. The numbers are in `control.json`.

## Results

Written by `node engine/newpools/report.js` from the saved results. No number below is typed by hand.

**Verdict: INCONCLUSIVE, preliminary: only Robinhood Chain.** In the calm period, without the largest event: $13.85 a month, $16.75 in November, $9.57 in December. The bar is $300 for each of the three.

1018 calm pools are open with a bound of $5 or more, or without one (20 without). If every open and dropped pool had earned its full bound, the three numbers would be no limit, no limit and no limit. That is no profit, only what cannot be ruled out.

### The verdict with all three bounds

The second and the third bound were added after the preliminary result was known, the third one also after the result of the second. The gate, the classes and the profits are the same in all rows.

| Bound of the open pools | Verdict | open pools at $5 or more, or without a bound | a month if all open pools paid their bound | November | December |
| --- | ---: | ---: | ---: | ---: | ---: |
| the first one | INCONCLUSIVE, preliminary: only Robinhood Chain | 1,018 | no limit | no limit | no limit |
| the tighter one, an endless older pool | INCONCLUSIVE, preliminary: only Robinhood Chain | 963 | no limit | no limit | no limit |
| also the limit on what the pools hold | INCONCLUSIVE, preliminary: only Robinhood Chain | 960 | no limit | no limit | no limit |

A hook that changes the amounts of a swap has no limit here, because one of them pays with money from another place. To see what this choice does: if every pool with such a hook counted as zero, the verdict with the third bound would be INCONCLUSIVE, with $735,106.84 a month, $1,328,178.74 in November and $68,524.25 in December.

Robinhood Chain: 3,099 unknown pools, 1,700 of them with a tighter bound, the others keep the first one. Test on the 127 pools that pay: 0 have a tighter bound under their profit before gas, for 105 a price cannot be read, and the smallest bound is 1.001 times the profit. The limit on what the pools hold could be read for 1,805 of the unknown pools. Of the pools that pay, 0 have a limit under their profit before gas, for 55 it cannot be read, and the smallest limit is 1.201 times the profit.

All profits are an upper limit. They come from the state at the end of a block, without anybody who bids against us.

### All events of the window

| Chain | Initialize events | pool IDs | twice | holes | eligible | malformed event | the pool has hooks | the fee is dynamic | no side is a supported quote asset | no positive liquidity was ever added in the window | the liquidity events were not read | block F + 2L lies after the end of the window | the other token had no older pool at the block of the first liquidity | every older pool is against a token that no known pool changes into the quote asset |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | 156,028 | 156,028 | 0 | 0 | 25,621 | 0 | 81,496 | 0 | 4,130 | 145 | 0 | 0 | 44,101 | 535 |

### Classes at F + L, with the rule on shared pools

| Class | Both chains | Robinhood Chain |
| --- | ---: | ---: |
| PROFITABLE | 116 | 116 |
| NOT PROFITABLE | 21,592 | 21,592 |
| DROPPED | 0 | 0 |
| NO OLDER ROUTE | 797 | 797 |
| NOT SELLABLE | 17 | 17 |
| UNKNOWN | 3,099 | 3,099 |
| NOT CHECKED | 0 | 0 |
| all | 25,621 | 25,621 |

### Net profit at F + L

|  | events | net | largest | without the largest | November | December |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Both chains | 116 | $42.53 | $16.20 | $26.33 | $32.95 | $9.58 |
| Robinhood Chain | 116 | $42.53 | $16.20 | $26.33 | $32.95 | $9.58 |
| Both chains, without the rule on shared pools | 127 | $45.19 | $16.20 | $28.99 | $35.54 | $9.65 |
| Robinhood Chain, without the rule on shared pools | 127 | $45.19 | $16.20 | $28.99 | $35.54 | $9.65 |

The calm period, without December 3, 4 and 5. November and December are here without the largest event, and not scaled.

|  | events | net | largest | without the largest | a month | November | December |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Both chains | 115 | $42.52 | $16.20 | $26.32 | $13.85 | $16.75 | $9.57 |
| Robinhood Chain | 115 | $42.52 | $16.20 | $26.32 | $13.85 | $16.75 | $9.57 |

### The 20 pools with the most profit

| Pool | Chain | First liquidity (UTC) | Transaction | F | F + L | F + 2L | goes in | older pool |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xc43e88fb` | Robinhood Chain | 2026-11-07 12:29 | `0x4affbfbd` | $217.77 | $16.20 | not simulated | $5,534.86 | `0x6707aeac` `0x982af6ff` |
| `0x83c59f2c` | Robinhood Chain | 2026-11-23 02:56 | `0xc819a316` | $5.00 | $3.99 | not simulated | $4.13 | `0x8adceeee` |
| `0xcb77939e` | Robinhood Chain | 2026-11-15 14:58 | `0xcaac0bdb` | $2.90 | $2.90 | not simulated | $2.62 | `0x2fcc657c` |
| `0x0174439c` | Robinhood Chain | 2026-11-16 07:22 | `0x3da5f2f0` | $1.80 | $1.80 | not simulated | $52.69 | `0xe3fa4c17` |
| `0x7c8843f6` | Robinhood Chain | 2026-12-20 21:29 | `0xa7e848da` | $0.00 | $1.73 | not simulated | $3.78 | `0x090b3b17` `0x75c3014d` |
| `0x00fe1f93` | Robinhood Chain | 2026-12-07 04:10 | `0x6edd9bd8` | $0.02 | $1.55 | not simulated | $35.77 | `0xe2c12a73` |
| `0x68d5199b` | Robinhood Chain | 2026-11-04 05:59 | `0xad11166b` | $0.74 | $0.75 | not simulated | $12.35 | `0xe2d4da4e` |
| `0x2469e734` | Robinhood Chain | 2026-11-06 02:33 | `0x6414fe2d` | $0.68 | $0.68 | not simulated | $166.53 | `0xbb07552a` |
| `0xf6ab41dc` | Robinhood Chain | 2026-11-02 02:31 | `0xa9f7c74a` | $0.68 | $0.67 | not simulated | $5.41 | `0x6961fee6` |
| `0x0529868d` | Robinhood Chain | 2026-11-06 01:18 | `0x5d4720c2` | $0.00 | $0.60 | not simulated | $4.95 | `0x7a14df92` |
| `0x0cbc0e96` | Robinhood Chain | 2026-11-06 01:14 | `0x20a0312e` | $0.00 | $0.59 | not simulated | $4.69 | `0x7a14df92` |
| `0x543535ae` | Robinhood Chain | 2026-12-10 00:56 | `0x8486769d` | $0.59 | $0.59 | not simulated | $2.79 | `0xcc921f20` `0x7795452a` |
| `0xafed0718` | Robinhood Chain | 2026-11-06 01:18 | `0x02935588` | $0.00 | $0.51 | not simulated | $4.32 | `0x7a14df92` |
| `0x895b0453` | Robinhood Chain | 2026-12-17 13:05 | `0x7587f602` | $0.49 | $0.49 | not simulated | $2.66 | `0xcc921f20` `0x7795452a` |
| `0x672612eb` | Robinhood Chain | 2026-12-12 03:10 | `0xde36b095` | $1.10 | $0.48 | not simulated | $1.36 | `0x25ba1b92` `0x23ffb2f6` `0x8cf7c105` |
| `0x89cb7174` | Robinhood Chain | 2026-12-12 01:56 | `0x8b4e468d` | $0.00 | $0.47 | not simulated | $1.07 | `0x25ba1b92` |
| `0x2bd0a620` | Robinhood Chain | 2026-12-24 21:00 | `0x80503dc6` | $0.46 | $0.46 | not simulated | $1.07 | `0x25ba1b92` |
| `0xe324f899` | Robinhood Chain | 2026-12-10 02:08 | `0x89845fc0` | $0.44 | $0.42 | not simulated | $2.44 | `0xcc921f20` `0x7795452a` |
| `0x02147916` | Robinhood Chain | 2026-11-23 14:54 | `0xb763b926` | $0.00 | $0.42 | not simulated | $1.78 | `0xcc921f20` |
| `0x5bc37d95` | Robinhood Chain | 2026-11-09 01:12 | `0xe55bd4f8` | $0.40 | $0.40 | not simulated | $11.14 | `0xe2d4da4e` |

### At F and at F + 2L

Only pools with a bound of $5 or more at F + L, or without one, are simulated there.

| Chain | State | simulated | events | net | largest | without the largest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | F | 8988 | 584 | $666.25 | $217.77 | $448.48 |

### Sensitivity, calm period without the largest event

|  | a month | November | December |
| --- | ---: | ---: | ---: |
| as measured | $13.85 | $16.75 | $9.57 |
| gas costs twice as much | $11.69 | $14.67 | $7.53 |
| gas costs ten times as much | $6.78 | $9.09 | $3.79 |
| the loan costs 0.05 percent | $13.71 | $16.54 | $9.52 |
| half of the profit goes to somebody else | $6.93 | $8.37 | $4.79 |
| 90 percent of the profit goes to somebody else | $1.39 | $1.67 | $0.96 |

### Who traded first

Information only, it changes no class. When the first swap in a new pool came, counted from its first liquidity.

| Chain | Pools | same transaction | same block | up to F + L | later | none seen |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | all candidates | 7 | 154 | 1,614 | 9,774 | 14,072 |
| Robinhood Chain | PROFITABLE | 1 | 6 | 23 | 72 | 14 |

Robinhood Chain: of 102 pools that pay, the transaction of the first swap was read. 85 of these transactions also traded an older pool of the same token, and 7 paid more than the base fee. They come from 72 senders. A payment to whoever makes the block inside a transaction is not visible here, so none is claimed.

### Hooks that refuse a swap

| Chain | older pools with a hook that acts on swaps | refuse us | of them with a real swap | new pools left open | NOT PROFITABLE with a swap of $5 that failed | of them a hook | out of gas | emptied |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | 13,227 | 2,782 | 896 | 3,089 | 13,265 | 5,422 | 1,060 | 7,668 |

### Open and dropped pools by cause

| Chain | Class | Cause | pools | calm | bound of $5 or more | without a bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | UNKNOWN | the hook of an older pool refuses our contract, and real traders swapped there within a day | 3,089 | 2,854 | 1,063 | 20 |
| Robinhood Chain | UNKNOWN | our own trades used up an older pool within 24 hours | 9 | 9 | 9 | 0 |
| Robinhood Chain | UNKNOWN | what an older pool of two of our trades held could not be read | 1 | 1 | 1 | 0 |

Every pool with its class, bound and cause is in `results-robinhood.json.gz`.
