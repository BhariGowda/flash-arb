# New V4 pools on Base and Robinhood Chain

There is no verdict yet. This file holds the rules that were changed before the large run. The report is added when the run is finished.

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
