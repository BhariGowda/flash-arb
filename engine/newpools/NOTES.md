# Handoff notes of the new pool study

Branch `feat/new-pool-study`, started from master at `0a2b534`. Nothing was pushed. The task is in `~/Downloads/prompt-a-new-pools.md`.
There is no verdict yet, and STUDY.md is not written.

@@STATE@@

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
3. Robinhood Chain, pools that can be older (saves only at its end): `node engine/newpools/older.js`
4. Robinhood Chain, reasons and totals: `node --max-old-space-size=8000 engine/newpools/reconcile.js robinhood`
5. Robinhood Chain, pools for changing tokens: `node --max-old-space-size=8000 engine/newpools/links.js robinhood`
6. Robinhood Chain, round trips at F + L, largest deposits first, one line saved per pool. The last number is the counter at which it stops:
   `node --max-old-space-size=8000 engine/newpools/run.js robinhood L 300000`
7. Tests: `node --test 'test/newpools/*.test.js'` and `forge test --match-path 'test/newpools/*'`. Run `forge build` first when `out/` is empty, the
   simulator reads the throwaway contracts from there.

## What is still to be written

- Base liquidity: `pool-events.js base` works with pool IDs and takes one request per 10,000 blocks, 144,000 CU for all. That does not fit next to the
  round trips, so Base needs a sample of chunks with a fixed seed. `candidates('base')` knows only V4 pools from the window as older pools. The older V2,
  V3, Aerodrome and V4 pools of the sampled tokens have to be looked up, and the base fee of the block has to be read for the gas.
- The shared-liquidity rule: `groups` and `usedUp` in calc.js are tested, and `screen(..., { before })` runs earlier trades first. The program that runs
  the groups again is missing.
- First swap, its sender and builder payments for the pools that matter, the results at F and F + 2L, the sensitivities.
- results.js (classes with classify.js, gate with calc.js, saved as JSON), STUDY.md from the saved files, and the comparison of two runs.

## Decisions so far

- Older means created in an earlier block than the block of the first liquidity. Usable means that a swap of about a dollar goes through completely in
  one direction at least. This is measured at the evaluation block F + L, not at F, to save half of the calls. It has to be measured at F too for
  every pool that pays.
- The round trip borrows from the V4 pool manager inside `unlock`, which costs no fee. It is run by a throwaway contract inside `eth_call`.
- The contract tries every route at four sizes, searches the best six, and takes up to three trades one after another. This comes close to the best
  split over several older pools but does not prove it.
- Liquidity of pools that are out by their key (hooks, no quote asset) was not read. They are out without it.
- On Robinhood Chain a pool that got no liquidity was asked for until 990 newer pools had come. Its later liquidity was not read.
- V4 pools are checked with the key hash, so a malformed event would be marked. There was none so far.
