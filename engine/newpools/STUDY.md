# New V4 pools on Base and Robinhood Chain

## Summary

**Question.** Can a newcomer without money earn from price gaps between new Uniswap V4 pools and older pools, in one transaction?

**Scope.** 53,875 of 571,159 pools made in 60 days. Pools with their own hook are not in it.

**Result.** INCONCLUSIVE. Simulated profit in a calm month, without the largest event: $13.71. The bar is $300.

**Why not NO-GO?** 887 pools stay open. Mostly a hook of an older pool refuses us, so nobody knows what they would pay.

**What real traders earned on Robinhood Chain,** all of them together, in 60 days. Base was NOT CHECKED.

| Block | Round trips | Profit |
| --- | ---: | ---: |
| F | 135 | $3,225.23 |
| F + 1 to F + L | 1,731 | $818.23 |
| after F + L, up to F + 2L | 114 | $71.38 |

F is the block of the first liquidity. We simulate the end of block F + L, so most of this money is gone before our model starts.

## Scope

The window has 571,159 new pools. 441,734 of them have their own hook and were not studied: 81,496 on Robinhood Chain and 360,238 on Base. 75,550 more were left out for other reasons, which are in the table of all events under Results. 53,875 were studied. **The verdict is only for those.** It says nothing about new pools with a hook.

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
The numbers of the trials on Robinhood Chain in this part are from before the sender was corrected (amendment 15).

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

These two were added on 2027-01-02, after the run on Robinhood Chain. They close pools that had no answer. The counts in them are from before the sender was corrected. They cannot make a pool profitable or change the gate.

10. A search that had too little gas is repeated with each older pool alone. When that is still too much, every round trip is tried at 16 fixed sizes. What a
   round trip pays is concave in its size, so these sizes give a limit for all sizes. The pool is only closed when that limit is less than the gas that the
   smallest trade really used. Otherwise it stays UNKNOWN. Of the 30 pools with an unfinished search, 10 were finished in the first way and 20 in the second.
11. When every older pool failed and one of them had run out of gas, or the pool for changing a token did not work, the smallest round trip is tried through
   each of them with all the gas of the call and with every pool that changes the token. When all of them lose, the class is NO OLDER ROUTE. 28 pools on
   Robinhood Chain were closed like this. A transaction there may use at most 32,000,000 gas, read from the chain.

12. The tighter bound. **It was added on 2027-01-02, after the preliminary result on Robinhood Chain was known** (INCONCLUSIVE, $40.79 in total, from the zero address). The gate did
   not change. Both verdicts are shown next to each other under Results: with the first bound and with the tighter one. The reason: the first bound values every
   token in a new pool at the best older price. Many new pools hold an endless amount of a worthless token, and the best older price of such a token is often the
   price of an older pool that holds a few cents. That gave bounds far over $1 million.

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

13. The limit on what the pools hold. **It was decided on 2027-01-02, after the preliminary result on Robinhood Chain (INCONCLUSIVE, $40.79, from the zero address) and after the first
   result of the tighter bound were known.** The reason: the tighter bound still counts an older pool with $0.50 as endless, and it has no answer when a hook
   may change the amounts of a swap. The gate did not change. The verdicts with all three bounds are shown next to each other. After this no bound and no rule
   changes any more, whatever the verdict is.

14. Who can pass the hooks that refuse us. **It was decided on 2027-01-02, after the verdict with all three bounds was known (INCONCLUSIVE on Robinhood Chain).** It changes no
    rule and no bound. It only measures pools that were UNKNOWN because a hook refused our contract: one attempt for each, at most 500,000 CU, and the result stays as it is. The
    section below says what was tried and what the answers mean.
15. The sender of the simulations. **It was corrected on 2027-01-02, after the final result of Robinhood Chain was known** (INCONCLUSIVE, $42.73). It is a mistake in the
    simulation and no rule change. All runs on Base have the right sender from the start. See "The sender of the simulations".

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
that can be bought but not sold gets the class NOT SELLABLE in a test that goes from the contract to the class. The numbers are in `control.json`, and they are the same with
the zero address and with the ordinary sender.

### Can anybody pass the hooks that refuse us?

This part uses the list of hooks from before the sender was corrected. The corrected list has 3,069 pools. On Robinhood Chain 3,089 pools were open because the hook of an older pool refused our contract while real traders swapped there. There are 651 such hooks, and 390 of them are
needed to cover 90 percent of the pools. But most are copies. By their code there are only 44 kinds, and 7 kinds cover 90 percent.

| Kind, by its error | pools | hooks | why it refuses, and how that was found |
| --- | ---: | ---: | --- |
| the payment of a fee fails | 675 | 40 | The hook sends a part of every sale to the wallet of the creator (verified source). That wallet has code that only takes money when the sender of the transaction is on its list. 35 wallets were asked, with an ordinary sender and with the sender of the real trade. 34 of them refuse the first and accept the second. |
| `Blacklisted()` | 555 | 290 | The hook has a fixed list of public routers in its code, and our contract is not one of them. Anybody can use these routers. |
| `error1` | 555 | 89 | The hook wants a signature of its owner. A real sale with one changed word in the signature fails, and the contract that makes these sales answers "caller is not an operator" to others. |
| `SellNotAllowed(address)` | 532 | 183 | The hook only lets its own routers sell. They answer "caller is not in whitelist" to anybody else, and work for the real sender. |
| `SliceOutOfBounds()` | 394 | 1 | The hook wants a quote that its owner signed for this sender, pool and amount (verified source). |
| a wrong type of return value | 86 | 1 | The hook of a launchpad that tries the swap itself first (verified source). It failed for the swap of $5 alone. |
| `OutOfRange(int24,int24)` | 85 | 2 | No swap may move the price out of the range of the launch (verified source). Our swap of $5 had no price limit and ran out of the range. Smaller ones mostly pass. |

A pool can be in more than one kind. The others are small, most with one hook and under 35 pools.

**What was tried.** `passing.js` makes each refused swap again at the same block, now as a part of a whole round trip, from an ordinary address without a history: straight in the
pool, through each of the two public Universal Routers with empty hook data, and with a price limit inside the range when the hook has one. The money is a flash loan from a V3
pool, with its fee, because a router needs the pool manager for itself. The sizes are $0.10 and $3, and more when one of them pays. A round trip that loses at the smallest
size loses at every size, because a larger one only gets a worse price. The contract is `test/newpools/Passing.sol`. On four of five pools that were known to pay it gave the saved profit
to within a few cents, straight and through both routers. The fifth is explained below.

**What the answers mean.** The swap passes and the round trip pays: the pool gets its net profit after gas. It passes and no round trip pays: NOT PROFITABLE. The new pool sells nothing
in this direction: the trade does not exist, and the class from the other older pools stays. Only allowed addresses can pass, or it stays unclear: UNKNOWN, with the same bound as before.

The fifth pool, `0x02147916`, pays $0.51 from the zero address and loses with an ordinary sender, at every size that was tried. That led to amendment 15.

### The sender of the simulations

**What was wrong.** A simulation names the address that sends the transaction. Ours named none, and a node then takes the zero address. A hook does not see it as the caller, but it can
read it as the origin of the transaction. Nobody can send a transaction from the zero address, so what a hook does for it is not what a trader gets.

**The sender now** is `0x843acD8BC703dDD9510ff152775d82948ced997e`, an address without a key, made from the hash of a text. On both chains it has no code and no balance at the last block
of the window and on 2027-01-02, and it has never sent a transaction, so it cannot have given an approval.

**Which hooks reacted.** The 94 round trips of the pools that changed in the check were sent from the zero address, from our sender and from a second ordinary address, with the same
size at the same block. 76 of them changed, all in older pools with one of four hooks, and every one of these pays less for an ordinary sender. The two ordinary addresses got the
same answer 94 times out of 94, so ours is not treated in a special way. The explorer gave no source for these hooks. The code of the first and the third one has the instruction
that reads the origin of a transaction. The other two do not have it themselves, and why they react was not found out.

| Hook | Round trips that changed | New pools | Loss against the zero address, middle value, share of the amount put in |
| --- | ---: | ---: | ---: |
| `0xc52fc52698479e42f0da9a8a75296ec3871454c0` | 66 of 66 | 42 | 36% |
| `0x58a6ef29ddcdb064a72b550a78d84a8e065994c0` | 7 of 7 | 7 | 18% |
| `0x958541c0ce2e1a158309f7d1b141963eda31c880` | 2 of 2 | 2 | 25% |
| `0xb85138cbcae0f7dde777138392f44fd0c995d4c0` | 1 of 1 | 1 | 6% |

**The check** (`sender.js`, seed 20270102, F + L). Each pool is looked at alone here, without the rule on shared pools.

| Group | Pools | Looked at | Other class | Profit that counts moved by more than $0.01 | Only the profit before gas did |
| --- | ---: | ---: | ---: | ---: | ---: |
| PROFITABLE | 118 | 118 | 47, all to NOT PROFITABLE | 48 | 0 |
| NOT SELLABLE | 17 | 17 | 0 | 0 | 0 |
| NOT PROFITABLE | 21,592 | 300 | 0 | 0 | 3 |
| NO OLDER ROUTE | 797 | 100 | 0 | 0 | 0 |
| A hook refuses us | 3,087 | 200 | 0 | 0 | 1 |

The PROFITABLE pools paid $42.53 together before and $29.97 after. In the four other pools the round trip stays under its gas, and it got worse each time. Because their profit before gas
moved by more than a cent, all NOT PROFITABLE pools and all pools with a hook that refuses us are looked at again.

| Whole class again | Pools | Other class | Profit that counts moved by more than $0.01 | Only the profit before gas did | Fewer older pools passed | More older pools passed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| NOT PROFITABLE | 21,592 | 1, to NOT PROFITABLE | 1, from $0.59 to $0.00 | 53 | 27 | 0 |
| A hook refuses us | 3,087 | 0 | 0 | 12 | 2 | 28 |

The one pool was NOT PROFITABLE only because of the rule on shared pools. Looked at alone it had paid $0.59.

Some older pools let one sender pass and not the other. The list of hooks that refuse us was made with the zero address, so it is made again with the ordinary sender and the same rule.
There, 2,800 older pools refuse us, before it were 2,782: 19 are new and 1 is gone. 11 new pools came on the list of new pools that this leaves open, all 11 are UNKNOWN now. 31 left it, and none
of these was UNKNOWN. The one attempt to pass the hooks was made with the list from before, so the 11 were not in it, and it is not repeated.

**Before and after**, Robinhood Chain at F + L, with the rule on shared pools:

| | Zero address | Ordinary sender |
| --- | ---: | ---: |
| PROFITABLE | 118 | 71 |
| NOT PROFITABLE | 22,481 | 22,517 |
| UNKNOWN | 2,204 | 2,215 |
| NO OLDER ROUTE | 801 | 801 |
| NOT SELLABLE | 17 | 17 |
| Net profit in the whole window | $42.73 | $30.16 |
| Calm period without the largest event, a month | $13.96 | $7.34 |
| November | $16.94 | $10.18 |
| December | $9.57 | $3.77 |
| Calm pools open with a bound of $5 or more, or without one | 759 | 770 |
| Verdict | INCONCLUSIVE | INCONCLUSIVE |

The round trips at F and F + 2L on Robinhood Chain were not repeated and still have the zero address. They are information only and decide nothing in the gate. They can show too much profit. Only the 20 pools with the most
profit were simulated again there, and they are marked in their table.

**The positive control** gives the same three answers with the ordinary sender: $217.77, $0.00 and $3.91.

### The data of Base

**Holes in the lists.** The node for the logs of Base sometimes answers a request for old blocks with an empty list and no error. The comparison of 20 random parts with another node found
one such part in the first swaps. So every empty part and every empty stretch was read again, and an answer only counted when it also had the pool creations that are known in the same
blocks. In the liquidity events all 44 empty parts are really empty. In the first swaps 83 of 192 had swaps, and they are in the list now. 20 empty parts of the older V4 pools are
really empty. All this was done before the first simulation on Base.

**The comparison of the repaired lists** (`check-lists.js`, seed 20270103, 20 random parts of 10,000 blocks of each list):

| List | Parts compared in full | The same | Not checked in full |
| --- | ---: | ---: | ---: |
| older V4 pools | 20 | 20 | 0 |
| first swaps | 9 | 9 | 11 |
| liquidity | 9 | 9 | 11 |

The 11 parts are the ones before block 62,500,000. The free nodes that have these blocks refused nearly every request. The configured node has them but gives only 10 blocks in one request. So
it read one random piece of 1,000 blocks in each of the 11 parts, for both lists. All 11 pieces are the same, with 40 liquidity events and 13 first swaps. The rest of these 11 parts is NOT CHECKED
by another node.

**Hooks that refuse us.** The check is the same as on Robinhood Chain. The real swaps were read only within a day of a new pool, because the rule looks at no others. There was no attempt to
pass the hooks on Base. Amendment 14 was for the pools of Robinhood Chain. Those pools of Base stay UNKNOWN.

**F and F + 2L.** The compute units were not enough for all pools. The ones among 6,000 random candidates (seed 1) were simulated, the others are NOT CHECKED there.

**The same pool ID on two chains.** The ID is a hash of both tokens, the fee, the spacing and the hooks, without the chain. Four candidates have the same ID on both chains. They are
different pools and count as such. All of them are NOT PROFITABLE.

**Real round trips on Base were NOT CHECKED.** What real traders earned between F and F + 2L was only read on Robinhood Chain.

### Compute units and tests

Limit 8,000,000, of which 200,000 were kept for the final checks. Used: 7,770,868, counted at the price of the paid provider also for the free nodes, so this is more than what was paid. What each
program used is in `cu.json`. Programs ran next to each other, so the lines overlap.

Tests on 2027-01-02, all passed: 96 JavaScript tests of this study, 182 of the scanner, 79 of the engine and the two earlier studies, and 78 Foundry tests. 49 Foundry tests need a fork of a
chain and were skipped. They belong to earlier work and are skipped in the same way in CI.

The classes and bounds of both chains at F + L, the verdict and the part below were made a second time from the saved simulations. Every file was identical. The simulations themselves were not run a
second time.

## Results

Written by `node engine/newpools/report.js` from the saved results. No number below is typed by hand.

**Verdict: INCONCLUSIVE.** In the calm period, without the largest event: $13.71 a month, $13.07 in November, $12.99 in December. The bar is $300 for each of the three.

887 calm pools are open with a bound of $5 or more, or without one (27 without). If every open and dropped pool had earned its full bound, the three numbers would be no limit, no limit and no limit. That is no profit, only what cannot be ruled out.

### The verdict with all three bounds

The second and the third bound were added after the preliminary result was known, the third one also after the result of the second. The gate, the classes and the profits are the same in all rows.

| Bound of the open pools | Verdict | open pools at $5 or more, or without a bound | a month if all open pools paid their bound | November | December |
| --- | ---: | ---: | ---: | ---: | ---: |
| the first one | INCONCLUSIVE | 887 | no limit | no limit | no limit |
| the tighter one, an endless older pool | INCONCLUSIVE | 820 | no limit | over $1 million | no limit |
| also the limit on what the pools hold | INCONCLUSIVE | 817 | no limit | over $1 million | no limit |

A hook that changes the amounts of a swap has no limit here, because one of them pays with money from another place. To see what this choice does: if every pool with such a hook counted as zero, the verdict with the third bound would be INCONCLUSIVE, with over $1 million a month, over $1 million in November and over $1 million in December.

Robinhood Chain: 2,215 unknown pools, 1,109 of them with a tighter bound, the others keep the first one. Test on the 81 pools that pay: 0 have a tighter bound under their profit before gas, for 57 a price cannot be read, and the smallest bound is 1.001 times the profit. The limit on what the pools hold could be read for 1,138 of the unknown pools. Of the pools that pay, 0 have a limit under their profit before gas, for 40 it cannot be read, and the smallest limit is 1.201 times the profit.
Base: 206 unknown pools, 44 of them with a tighter bound, the others keep the first one. Test on the 208 pools that pay: 0 have a tighter bound under their profit before gas, for 156 a price cannot be read, and the smallest bound is 1.059 times the profit. The limit on what the pools hold could be read for 60 of the unknown pools. Of the pools that pay, 0 have a limit under their profit before gas, for 129 it cannot be read, and the smallest limit is 1.059 times the profit.

### The verdict of each chain

The same gate, for the pools of one chain alone. Only the gate over both chains decides. The others are information.

| Chain | Bound of the open pools | Verdict | a month | November | December | open pools at $5 or more, or without a bound | a month if all open pools paid their bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | the first one | INCONCLUSIVE | $7.34 | $10.18 | $3.77 | 770 | no limit |
| Robinhood Chain | the tighter one, an endless older pool | INCONCLUSIVE | $7.34 | $10.18 | $3.77 | 723 | over $1 million |
| Robinhood Chain | also the limit on what the pools hold | INCONCLUSIVE | $7.34 | $10.18 | $3.77 | 720 | over $1 million |
| Base | the first one | INCONCLUSIVE | $4.74 | $2.88 | $6.12 | 117 | no limit |
| Base | the tighter one, an endless older pool | INCONCLUSIVE | $4.74 | $2.88 | $6.12 | 97 | over $1 million |
| Base | also the limit on what the pools hold | INCONCLUSIVE | $4.74 | $2.88 | $6.12 | 97 | over $1 million |
| Both chains | the first one | INCONCLUSIVE | $13.71 | $13.07 | $12.99 | 887 | no limit |
| Both chains | the tighter one, an endless older pool | INCONCLUSIVE | $13.71 | $13.07 | $12.99 | 820 | no limit |
| Both chains | also the limit on what the pools hold | INCONCLUSIVE | $13.71 | $13.07 | $12.99 | 817 | no limit |

The simulated profits are an upper limit for a trade at the end of block F + L, because nobody bids against us there. Gaps before or after that block are not counted, and some of them were larger.

### All events of the window

| Chain | Initialize events | pool IDs | twice | holes | eligible | malformed event | the pool has hooks | the fee is dynamic | no side is a supported quote asset | no positive liquidity was ever added in the window | the liquidity events were not read | block F + 2L lies after the end of the window | the other token had no older pool at the block of the first liquidity | every older pool is against a token that no known pool changes into the quote asset |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | 156,028 | 156,028 | 0 | 0 | 25,621 | 0 | 81,496 | 0 | 4,130 | 145 | 0 | 0 | 44,101 | 535 |
| Base | 415,131 | 415,131 | 0 | 0 | 28,254 | 0 | 360,238 | 0 | 10,151 | 75 | 0 | 0 | 16,073 | 340 |

### Classes at F + L, with the rule on shared pools

| Class | Both chains | Robinhood Chain | Base |
| --- | ---: | ---: | ---: |
| PROFITABLE | 273 | 71 | 202 |
| NOT PROFITABLE | 49,776 | 22,517 | 27,259 |
| DROPPED | 6 | 0 | 6 |
| NO OLDER ROUTE | 1,377 | 801 | 576 |
| NOT SELLABLE | 22 | 17 | 5 |
| UNKNOWN | 2,421 | 2,215 | 206 |
| NOT CHECKED | 0 | 0 | 0 |
| all | 53,875 | 25,621 | 28,254 |

### Net profit at F + L

|  | events | net | largest | without the largest | November | December |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Both chains | 273 | $62.48 | $16.20 | $46.28 | $29.27 | $33.22 |
| Robinhood Chain | 71 | $30.16 | $16.20 | $13.96 | $26.38 | $3.78 |
| Base | 202 | $32.32 | $15.48 | $16.84 | $2.88 | $29.43 |
| Both chains, without the rule on shared pools | 289 | $64.65 | $16.20 | $48.45 | $31.26 | $33.39 |
| Robinhood Chain, without the rule on shared pools | 81 | $32.23 | $16.20 | $16.03 | $28.38 | $3.85 |
| Base, without the rule on shared pools | 208 | $32.42 | $15.48 | $16.94 | $2.88 | $29.53 |

The calm period, without December 3, 4 and 5. November and December are here without the largest event, and not scaled.

|  | events | net | largest | without the largest | a month | November | December |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Both chains | 249 | $42.25 | $16.20 | $26.05 | $13.71 | $13.07 | $12.99 |
| Robinhood Chain | 70 | $30.15 | $16.20 | $13.95 | $7.34 | $10.18 | $3.77 |
| Base | 179 | $12.10 | $3.09 | $9.01 | $4.74 | $2.88 | $6.12 |

### The 20 pools with the most profit

\* Simulated again on 2027-01-02 from the ordinary sender, each pool alone. $0.00 means that no round trip pays there.

`0xf1aabdc9` shows $22.03 at F + 2L because somebody bought its token in the older pool `0xb0a65b3a` in that same block, which raised the price there, and the gate does not count this because it only uses the state at the end of block F + L.

| Pool | Chain | First liquidity (UTC) | Transaction | F | F + L | F + 2L | goes in | older pool |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0xc43e88fb` | Robinhood Chain | 2026-11-07 12:29 | `0x4affbfbd` | $217.77 * | $16.20 | $0.03 * | $5,534.86 | `0x6707aeac` `0x982af6ff` |
| `0xbaa9879b` | Base | 2026-12-03 12:16 | `0x7273f0cd` | $13.23 * | $15.48 | $13.93 * | $2,226.28 | `0xd56da2b7` `0x2dbe0e26` `0xd92e0767` |
| `0x83c59f2c` | Robinhood Chain | 2026-11-23 02:56 | `0xc819a316` | $5.00 * | $3.99 | $0.00 * | $4.13 | `0x8adceeee` |
| `0x601ee159` | Base | 2026-12-21 05:50 | `0x40e90a0b` | $3.09 * | $3.09 | $3.09 * | $70.93 | `0x548debab` |
| `0xcb77939e` | Robinhood Chain | 2026-11-15 14:58 | `0xcaac0bdb` | $2.90 * | $2.90 | $2.90 * | $2.62 | `0x2fcc657c` |
| `0x3f2b99ea` | Base | 2026-12-03 14:06 | `0x72538121` | $2.10 * | $2.10 | $0.00 * | $47.86 | `0xa9b03430` |
| `0x7c8843f6` | Robinhood Chain | 2026-12-20 21:29 | `0xa7e848da` | $0.00 * | $1.73 | $0.00 * | $3.78 | `0x090b3b17` `0x75c3014d` |
| `0x00fe1f93` | Robinhood Chain | 2026-12-07 04:10 | `0x6edd9bd8` | $0.02 * | $1.55 | $0.00 * | $35.77 | `0xe2c12a73` |
| `0x4e1fdb42` | Base | 2026-12-03 20:14 | `0xd3922d26` | $6.52 * | $1.51 | $0.24 * | $12.57 | `0xa0eb27da` |
| `0x1b7a010c` | Base | 2026-12-09 12:03 | `0xc6dcff6a` | $0.66 * | $1.10 | $0.03 * | $609.06 | `0xc3cbfbaa` |
| `0x3eb338f1` | Base | 2026-11-18 17:49 | `0x8e8dcc34` | $0.52 * | $0.68 | $0.00 * | $15.99 | `0xc61407f2` `0x71d931cd` `0x2d7e531e` |
| `0x2469e734` | Robinhood Chain | 2026-11-06 02:33 | `0x6414fe2d` | $0.68 * | $0.68 | $0.71 * | $166.53 | `0xbb07552a` |
| `0xf6ab41dc` | Robinhood Chain | 2026-11-02 02:31 | `0xa9f7c74a` | $0.68 * | $0.67 | $0.68 * | $5.41 | `0x6961fee6` |
| `0xf1aabdc9` | Base | 2026-11-18 17:55 | `0x15f7fb92` | $2.29 * | $0.62 | $22.03 * | $20.01 | `0x3eb338f1` `0x2d7e531e` `0xb0a65b3a` |
| `0x805b9979` | Base | 2026-12-20 15:52 | `0x6c4a06df` | $0.00 * | $0.59 | $0.00 * | $44.80 | `0xf65d8d39` |
| `0x045985c0` | Base | 2026-12-03 20:16 | `0x56d0fee7` | $4.83 * | $0.45 | $0.03 * | $2.66 | `0x5ce3100f` |
| `0xef73c80b` | Base | 2026-12-12 21:13 | `0x60e3a3dc` | $0.40 * | $0.40 | $0.40 * | $0.02 | `0x64a27fe5` |
| `0xeeb9ad70` | Base | 2026-12-30 12:36 | `0xd05c28c2` | $0.00 * | $0.34 | $0.00 * | $236.50 | `0xeff37055` |
| `0xe0c76282` | Robinhood Chain | 2026-11-19 17:02 | `0x84d9c41c` | $0.33 * | $0.33 | $0.33 * | $0.03 | `0xdaee2416` |
| `0x18cd9fe4` | Robinhood Chain | 2026-12-29 22:25 | `0x9ea52c83` | $0.33 * | $0.33 | $0.33 * | $27.51 | `0xcd09d66a` |

### At F and at F + 2L

Only pools with a bound of $5 or more at F + L, or without one, are simulated there. Where the compute units were not enough for all of them, a random part was simulated, and the others are NOT CHECKED. The sums are only for the simulated ones. Nothing here counts in the gate.

On Robinhood Chain these runs were made before the sender was corrected. They were sent from the zero address and can show too much profit. Only the 20 pools in the table above were simulated again.

| Chain | State | sent from | simulated | not checked | events | net | largest | without the largest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | F | the zero address (old) | 8988 | 18 | 584 | $666.25 | $217.77 | $448.48 |
| Base | F | the ordinary sender | 4908 | 18253 | 102 | $190.20 | $142.21 | $47.99 |
| Robinhood Chain | F + 2L | the zero address (old) | 8988 | 18 | 88 | $20.11 | $2.90 | $17.21 |
| Base | F + 2L | the ordinary sender | 4908 | 18253 | 20 | $0.19 | $0.03 | $0.16 |

### Sensitivity, calm period without the largest event

|  | a month | November | December |
| --- | ---: | ---: | ---: |
| as measured | $13.71 | $13.07 | $12.99 |
| gas costs twice as much | $12.82 | $12.17 | $12.19 |
| gas costs ten times as much | $9.85 | $9.14 | $9.57 |
| the loan costs 0.05 percent | $12.10 | $12.45 | $10.53 |
| half of the profit goes to somebody else | $6.86 | $6.53 | $6.49 |
| 90 percent of the profit goes to somebody else | $1.37 | $1.31 | $1.30 |

### Who traded first

Information only, it changes no class. When the first swap in a new pool came, counted from its first liquidity.

| Chain | Pools | same transaction | same block | up to F + L | later | none seen |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | all candidates | 7 | 154 | 1,614 | 9,774 | 14,072 |
| Robinhood Chain | PROFITABLE | 1 | 2 | 19 | 44 | 5 |
| Base | all candidates | 25 | 198 | 8,524 | 13,326 | 6,181 |
| Base | PROFITABLE | 0 | 17 | 82 | 102 | 1 |

Robinhood Chain: of 66 pools that pay, the transaction of the first swap was read. 52 of these transactions also traded an older pool of the same token, and 5 paid more than the base fee. They come from 47 senders. In 5 of the PROFITABLE pools no swap was seen. A payment to whoever makes the block inside a transaction is not visible here, so none is claimed.
Base: of 199 pools that pay, the transaction of the first swap was read. 173 of these transactions also traded an older pool of the same token, and 198 paid more than the base fee. They come from 115 senders. In 1 of the PROFITABLE pools no swap was seen. A payment to whoever makes the block inside a transaction is not visible here, so none is claimed.

### Hooks that refuse a swap

| Chain | older pools with a hook that acts on swaps | refuse us | of them with a real swap | new pools left open | NOT PROFITABLE with a swap of $5 that failed | of them a hook | out of gas | emptied |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | 13,227 | 2,800 | 897 | 3,069 | 13,313 | 5,439 | 1,099 | 7,699 |
| Base | 24,998 | 2,191 | 123 | 166 | 5,234 | 1,568 | 608 | 3,452 |

### Can anybody pass the hooks on Robinhood Chain?

One attempt for 3,089 pools that were open because of such a hook, with the list of pools from before the sender was corrected (an ordinary address sent the swaps of this attempt) and with 82,108 CU. Every refused swap was made again as part of a whole round trip, from an ordinary address, straight and through the two public routers. What each answer means is in the amendment above.

| Answer for the pool | class now | pools |
| --- | ---: | ---: |
| only allowed addresses pass | UNKNOWN | 2,010 |
| every refused swap has an answer | NOT PROFITABLE | 889 |
| not clear who can pass | UNKNOWN | 184 |
| every refused swap has an answer | NO OLDER ROUTE | 4 |
| every refused swap has an answer | PROFITABLE | 2 |

| Answer for the swap | first error | last error or the way through | swaps | new pools | hooks |
| --- | ---: | ---: | ---: | ---: | ---: |
| only allowed addresses pass | `0x90bfb865` | an empty error of the wallet that gets a fee | 784 | 665 | 44 |
| only allowed addresses pass | `0x08c379a0` | error1 | 553 | 553 | 89 |
| passes, no round trip pays | `0x09550c77` | router 1 | 544 | 544 | 290 |
| only allowed addresses pass | `0x6570f956` | 0x6570f956 | 527 | 527 | 183 |
| the new pool sells nothing in this direction | `0x3b99b53d` | straight | 353 | 353 | 1 |
| only allowed addresses pass | `0x3b99b53d` | 0x3b99b53d | 338 | 305 | 1 |
| passes, no round trip pays | `0x08c379a0` | straight | 86 | 86 | 2 |
| passes, no round trip pays | `0xcb7c20e6` | straight | 82 | 82 | 2 |
| not clear who can pass | `0xd5686784` | 0xd5686784 | 37 | 36 | 2 |
| the new pool sells nothing in this direction | `0xd5686784` | straight | 34 | 34 | 2 |
| not clear who can pass | `0x1f770849` | 0x1f770849 | 47 | 34 | 2 |
| the new pool sells nothing in this direction | `0x90bfb865` | straight | 36 | 31 | 22 |
| passes, no round trip pays | `0xe488230d` | straight | 28 | 28 | 1 |
| the new pool sells nothing in this direction | `0x1f770849` | straight | 17 | 17 | 1 |
| not clear who can pass | `0xe0d53084` | 0xe0d53084 | 12 | 12 | 1 |
| not clear who can pass | `0x55995fce` | 0x55995fce | 18 | 11 | 1 |
| not clear who can pass | `0x6cb6fbf0` | 0x6cb6fbf0 | 27 | 11 | 6 |
| not clear who can pass | `0x90bfb865` | 0x6838b4aa | 13 | 10 | 1 |
| the new pool sells nothing in this direction | `0x08c379a0` | straight | 8 | 8 | 5 |
| the new pool sells nothing in this direction | `0x7c9c6e8f` | straight | 8 | 8 | 2 |
| not clear who can pass | `0xd887771b` | 0xd887771b | 11 | 8 | 1 |
| not clear who can pass | `0xd964f528` | 0xd964f528 | 8 | 8 | 3 |
| not clear who can pass | `0x08c379a0` | off | 11 | 7 | 1 |
| not clear who can pass | `0x5c427cd9` | 0x5c427cd9 | 7 | 7 | 1 |
| not clear who can pass | `long` | malo | 11 | 7 | 1 |
| the new pool sells nothing in this direction | `0x6cb6fbf0` | straight | 22 | 6 | 3 |
| not clear who can pass | `0x486aa307` | 0x486aa307 | 10 | 5 | 1 |
| not clear who can pass | `0x` | an empty error | 5 | 5 | 1 |

Groups of fewer than 5 pools are only in the file.

### What really happened between F and F + 2L

Information only, it changes no class. Real transactions that traded a new pool and an older pool of the same token in these blocks. A round trip bought in one and sold in the other, and paid in no currency on balance. The profit is after gas, and before what a hook or a token keeps.

| Chain | new pools with a swap | transactions | round trips | new pools with one | senders | with a profit | net profit | largest | calm, a month | calm, a month, without the largest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | 1,867 | 2,649 | 1,980 | 1,505 | 1,349 | 1,946 | $4,114.84 | $1,302.04 | $2,148.55 | $1,463.27 |

Real round trips on Base were NOT CHECKED.

| Chain | Block of the trade | round trips | net profit | the ten largest of them |
| --- | ---: | ---: | ---: | ---: |
| Robinhood Chain | F | 135 | $3,225.23 | $2,902.76 |
| Robinhood Chain | F + 1 to F + L | 1,731 | $818.23 | $324.67 |
| Robinhood Chain | after F + L, up to F + 2L | 114 | $71.38 | $60.37 |

This is what all traders together earned, not what one newcomer would get. The trades in block F came in the same block as the first liquidity, a few places behind it. The study looks at the end of a block, so it sees what these trades left over.

Robinhood Chain, all transactions by kind: round trip 1,980, one pool 536, unknown pool 81, not closed 44, same direction 8. The round trips went through 1,149 contracts.

### The ten largest real round trips in block F on Robinhood Chain

Is the trader linked to who made the pool or added its first liquidity? Looked at: the same sender, the same contract, and ETH or tokens that went directly from one side to the other in the whole history up to the end of the window. "Places behind" counts transactions after the one with the first liquidity in the same block.

| Pool | Trade | net profit | places behind | trader | contract | first liquidity from | link |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `0x957774b4` | `0x2470c94c` | $1,302.04 | 1 | `0xe2024fea` | `0x1c3841cc` | `0xd3c07ffc` | no link found |
| `0x7b45c252` | `0xbc890c67` | $488.77 | 1 | `0xa5bba604` | `0x1c3841cc` | `0x652c7044` | no link found |
| `0x581788eb` | `0x97a087b4` | $234.27 | 2 | `0x35d1dcc5` | `0x1c3841cc` | `0xe6d5df5e` | no link found |
| `0x7bb4bc77` | `0xbcfe5d44` | $191.05 | 1 | `0x0bb50348` | `0x1c3841cc` | `0xd3c07ffc` | no link found |
| `0x2e5ec07d` | `0xe422efd6` | $190.99 | 1 | `0x9a391e33` | `0x1c3841cc` | `0xd3c07ffc` | no link found |
| `0x4f2de061` | `0x8d341650` | $139.70 | 14 | `0x78b937b1` | `0xc26b9ba7` | `0xf106f74f` | no link found |
| `0x05ae61d5` | `0xb0aef8a0` | $126.73 | 1 | `0xf61c0cf6` | `0xdd6ef781` | `0x0a2d2a4f` | no link found |
| `0xcb812cda` | `0x94ecd69b` | $105.30 | 1 | `0x1ee2cefd` | `0x1c3841cc` | `0xd3c07ffc` | no link found |
| `0xf067553b` | `0xddfdaa65` | $67.50 | 1 | `0xa916e371` | `0x1c3841cc` | `0xc25ccea9` | no link found |
| `0x59c6ad8c` | `0xb925d6d5` | $56.42 | 1 | `0xb4864f7f` | `0xed1c3dea` | `0x0a2d2a4f` | no link found |

"No link found" only means that none of these three was seen. Money that went through another address or an exchange would not be seen. 7 of the ten largest trades in block F went through the same contract, `0x1c3841cc`. They made $2,579.91, 80% of the profit in that block. 26 senders used this contract in all round trips. The first liquidity of the ten pools came from 6 addresses.

### How many operators are behind the real round trips?

From saved receipts only. There are 1,349 senders and 1,149 contracts. An address is not a person, so this counts groups of addresses and not people.

| What belongs together | groups | round trips in the five largest |
| --- | ---: | ---: |
| nothing: every sender alone | 1,349 |  |
| senders with the same receiver of the profit, and a sender that is a receiver | 770 | 501, 277, 220, 33, 22 |
| also everybody who used the same contract | 626 | 501, 281, 220, 63, 33 |

The receiver shows in 945 of 1,980 round trips, and these have only 71 different receivers. One of them got the profit of 483 round trips. In the other 1,035 no single receiver of at least half of the profit shows, for example because it was paid in ETH itself, which leaves no event. So the real number of operators can be lower. It can also be higher, because a contract or a receiver can serve many people. 67 contracts had more than one sender.

Whether contracts have the same code is NOT CHECKED: the code of these contracts was not saved.

### Open and dropped pools by cause

| Chain | Class | Cause | pools | calm | bound of $5 or more | without a bound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Robinhood Chain | UNKNOWN | only allowed addresses can pass the hook of an older pool | 2,010 | 1,829 | 678 | 9 |
| Robinhood Chain | UNKNOWN | the hook of an older pool refuses us, and it is not clear who can pass | 184 | 179 | 127 | 5 |
| Base | UNKNOWN | the hook of an older pool refuses our contract, and real traders swapped there within a day | 166 | 144 | 96 | 1 |
| Base | UNKNOWN | no older pool passed, and the pool that changes its token into the quote asset did not work at this block | 18 | 18 | 6 | 12 |
| Base | UNKNOWN | the search did not finish | 16 | 15 | 16 | 0 |
| Robinhood Chain | UNKNOWN | the hook of an older pool refuses our contract, and real traders swapped there within a day | 11 | 11 | 11 | 0 |
| Robinhood Chain | UNKNOWN | our own trades used up an older pool within 24 hours | 9 | 9 | 9 | 0 |
| Base | UNKNOWN | what an older pool of two of our trades held could not be read | 6 | 6 | 6 | 0 |
| Base | DROPPED | the bound is under $5, and the search did not finish | 3 | 3 | 0 | 0 |
| Base | DROPPED | the bound is under $5, and no older pool passed, and the pool that changes its token into the quote asset did not work at this block | 3 | 3 | 0 | 0 |
| Robinhood Chain | UNKNOWN | what an older pool of two of our trades held could not be read | 1 | 1 | 1 | 0 |

Every pool with its class, bound and cause is in `results-robinhood.json.gz` and `results-base.json.gz`.
