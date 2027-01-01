# Handoff notes of the new pool study

Branch `feat/new-pool-study`, started from master at `0a2b534`. Nothing was pushed. The task is in `~/Downloads/prompt-a-new-pools.md`.
There is no verdict yet, and STUDY.md is not written.

State on 2027-01-01. All scans and the meter are stopped.

| | Base | Robinhood Chain |
| --- | --- | --- |
| Window, first to last block | 53,340,127 to 77,316,121 | 102,744,124 to 149,950,498 |
| `Initialize` events, last block read | 63,400,126 (1,006 of 2,398 chunks, no hole) | 149,950,498, complete (473 of 473 chunks) |
| Liquidity changes of the new pools, last block read | not started | 149,950,498, complete |
| Pools that can be older | not started | complete from block 1 on |
| Round trips at F + L | not started | 28 of 25,583 candidates |

Compute units: 147,064 of 500,000 used, 352,936 left. `cu.json` has gaps, because a program that was stopped hard wrote no line. The counter of
the meter is right. The plan for the rest: 83,520 for the list of Base, about 166,000 for the 6,400 or so Robinhood candidates whose first deposit
was worth $5 or more at their own price, about 103,000 for a Base sample and everything after it.

## Done

- Robinhood Chain: 156,028 events, 156,028 pool IDs, none twice, none malformed. Every event has one reason in `events-robinhood.csv.gz`:
  81,496 have hooks, 4,130 have no quote asset, 145 got no liquidity that we saw, 44,101 have no older pool, 573 have older pools without a way back to
  the quote asset, 25,583 are candidates. 23,829 of the candidates got their first liquidity in the transaction that created them.
- A second node gave the same 648 of 648 events in 20 random parts of the Robinhood window (`check.json`).
- The Base scan was stopped hard twice and went on without a hole or an overlap, and the earlier files did not change.
- 23 Node tests and 6 Foundry tests pass. They run without a network.
- The round trip works on real state. First 28 candidates, by first deposit: 7 not profitable, 6 dropped, 14 without a usable older pool, 1 unknown.
  This is a trial of the program, not a result.

## Not verified

- Half of the first 28 candidates had no usable older pool. Whether the one dollar test in `Looker.states` is right for all of them was not checked by hand.
- Tokens with many older pools: 4,606 candidates have more than 40, up to 27,300. Only 40 go into a call, picked by kind and fee. A pool that does not
  pay and had some left out is UNKNOWN. Reading the state of all of them once per token would lower that number. Decide this before step 6.
- `links.json`: the depth of a pool can be faked by its owner. The V4 pool of ETH and 0x4fc59c... shows an impossible depth. Look at it before step 6.
- Most bounds are absurd for pools with one token at an invented price, up to $1.44 trillion so far. They follow the fixed rule and are never called profit.
- The sum of our trades against one older pool within 24 hours is checked only for V2 pairs. For V3 and V4 pools what they held is not read yet.
- Nobody compared a simulated round trip with a real arbitrage transaction yet.

## How to continue

Every command runs in the repository. One meter must run, and only one: it hands over one request at a time and holds the counter.

```bash
node engine/newpools/meter.js                 # in its own shell. 127.0.0.2:8549, its counter is ~/.cache/flash-lab-newpools/cu.json
curl -s http://127.0.0.2:8549/                # the counter, costs nothing
F='s#(https?|wss?)://[^ "]+#<rpc>#g'          # every output goes through this filter
```

1. Base, list of new pools. Saves one file per chunk of 10,000 blocks and goes on after the last one:
   `node engine/newpools/census.js base 2>&1 | sed -u -E "$F" > /tmp/base.log &`
2. Base against a second node, when the list is complete: `node engine/newpools/check.js base 20`
3. Robinhood Chain, pools that can be older, done: `node engine/newpools/older.js`. It saves only at its end.
4. Robinhood Chain, pools for changing tokens, done: `node --max-old-space-size=9000 engine/newpools/links.js robinhood`
5. Robinhood Chain, reasons and totals, done. Again after a change of step 4: `node --max-old-space-size=9000 engine/newpools/reconcile.js robinhood`
6. Robinhood Chain, round trips at F + L, largest deposits first, one line saved per pool. The last number is the counter at which it stops:
   `node --max-old-space-size=9000 engine/newpools/run.js robinhood L 320000 2>&1 | sed -u -E "$F" > /tmp/robinhood.log &`
   It needs about a minute and 5 GB of memory to start. Then `node --max-old-space-size=9000 engine/newpools/results.js robinhood` (not run yet).
7. Tests: `node --test 'test/newpools/*.test.js'` and `forge test --match-path 'test/newpools/*'`. Run `forge build` first when `out/` is empty, the
   simulator reads the throwaway contracts from there.

## What is still to be written

- Base liquidity: `pool-events.js base` works with pool IDs and takes one request per 10,000 blocks, 144,000 CU for all. That does not fit next to the
  round trips, so Base needs a sample of chunks with a fixed seed. `candidates('base')` knows only V4 pools from the window as older pools. The older V2,
  V3, Aerodrome and V4 pools of the sampled tokens have to be looked up, and the base fee of the block has to be read for the gas.
- The shared-liquidity rule: `groups` and `usedUp` in calc.js are tested, and `screen(..., { before })` runs earlier trades first. The program that runs
  the groups again is missing.
- First swap, its sender and builder payments for the pools that matter, the results at F and F + 2L, the sensitivities.
- verdict.json from the files of results.js with `gate` and `earlyStop` of calc.js, STUDY.md from the saved files, and the comparison of two runs.

## Decisions so far

- Older means created in an earlier block than the block of the first liquidity. Usable means that a swap of about a dollar goes through completely in
  one direction at least. This is measured at the evaluation block F + L, not at F, to save half of the calls. It has to be measured at F too for
  every pool that pays.
- The round trip borrows from the V4 pool manager inside `unlock`, which costs no fee. It is run by a throwaway contract inside `eth_call`.
- The contract tries every route at four sizes, searches the best six, and takes up to three trades one after another. This comes close to the best
  split over several older pools but does not prove it.
- Liquidity of pools that are out by their key (hooks, no quote asset) was not read. They are out without it.
- On Robinhood Chain a pool that got no liquidity was asked for until 990 newer pools had come. Its later liquidity was not read.
- V4 pools are checked with the key hash, so a malformed event would be marked. There was none on Robinhood Chain.
