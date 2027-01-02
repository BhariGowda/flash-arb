# Handoff notes of the new pool study

Branch `feat/new-pool-study`, started from master at `0a2b534`. Nothing was pushed. The task is in `~/Downloads/prompt-a-new-pools.md`, the amendments are
in STUDY.md. The verdict is in STUDY.md under Results. Both chains are finished.

## The long runs

They run on their own and outlive the terminal and the session. One meter serves all of them, so 5 requests at once and 300 compute units a second count
for everything together. Free endpoints get one request at a time. The logs hold no address of an endpoint.

```bash
engine/newpools/all.sh status     # progress, costs nothing
engine/newpools/all.sh start      # starts, or goes on after a stop or a restart of the computer. A second start does nothing
engine/newpools/all.sh stop       # stops only what this script started
```

- Logs and data are in `~/.cache/flash-lab-newpools`: `logs/steps.log` for the steps, `logs/<step>.log` for each one, `scout/` for the saved pools.
- A step that is finished leaves `logs/<step>.done`. Delete that file to let a step run again. Saved pools and parts are not asked again.
- The computer does not go to sleep while it runs, also not with a closed lid. After a shutdown `start` goes on.
- The meter stops at 7,800,000 compute units. The last 200,000 are for the final checks: `FINAL=1 node engine/newpools/meter.js`, with all.sh stopped.
- The meter puts its kept answers into `old-answers/` at 300 MB and restarts. The programs wait for it. This and a full stop and start were tested.
- Do not change `test/newpools/NewPools.sol` while the runs are not finished. Saved lines are only valid for the contract that made them (`code`).

Steps, in two rows at the same time: Robinhood Chain at F + L, then at F and at F + 2L (only bounds of $5 or more). Next to it the liquidity of the new
pools on Base, the older V4 pools on Base, the first swaps on Robinhood Chain and on Base.

### The runs of more.sh

Since 2027-01-02 a second script holds the runs that came later. It is as independent as all.sh, runs next to it and uses the same meter. When all.sh is finished
its meter goes away, and more.sh then starts the same one after about 80 seconds or more. Do not change either script while it runs.

```bash
engine/newpools/more.sh status     # progress of each run, costs nothing
engine/newpools/more.sh start      # starts, or goes on from what is saved, also after a restart of the computer
engine/newpools/more.sh stop       # stops only what this script started
```

Its steps are in `logs/more.log`, each run has `logs/<step>.log`, and a finished one leaves `logs/<step>.done`. A failed step is tried 40 times, two minutes apart.

| Step | What it does | Where it saves | Finished when |
| --- | --- | --- | --- |
| `more-robinhood-L` | second look at about 1,590 pools with a skipped older pool | `scout/robinhood-L.jsonl`, a line for each pool, every 100 pools | the log says complete |
| `more-refused` | finds the hooks that refuse us, 81,291 looks, all saved already | `scout/robinhood-refused.jsonl` | the log lists the errors |
| `more-refused-swaps` | real swaps of the 2,782 older pools whose hook refuses us | `refused-swaps/robinhood/` | 473 parts |
| `more-refused-pools` | which new pools this leaves open. Starts after the three above | `hooks-robinhood.json` in this folder, only at the end | the file is there |
| `base-v4` | older V4 pools on Base, from the first part on, base.thirdweb | `older/base-v4/` | 2,800 parts |
| `base-swaps` | first swaps on Base, base.pocket. It belongs to all.sh, more.sh takes it over when all.sh gives up | `swaps/base/` | 2,398 parts |
| `base-v4-back` | helps base-v4 from the last part on with base.pocket, after base-swaps | `older/base-v4/` | 2,800 parts |
| `check-older`, `check-swaps` | compares 20 random parts of each list with the other node, after both lists | `check-lists.json` in this folder | `same` has to be 20 for both |

`robinhood-0` and `robinhood-2L`, the states F and F + 2L, still belong to all.sh. To continue one step by hand, stop the script and run the command that the script
names for it. Every program goes on from what is saved.

## Rules that are closed

- The limit on what the pools hold is built: `holds.js`, `tight.js`, `bounds.js`, `test/newpools/Holds.sol`, its proof in STUDY.md, amendment 13. A hook that changes the amounts of a
  swap counts as not readable, so the bound from before stays. The user confirmed this stricter reading on 2027-01-02.
- **No rule and no bound changes any more, whatever the verdict is.**
- The pools that a hook left open on Robinhood Chain were measured once (amendment 14, `passing.js`, `passing-robinhood.json`). That was the one attempt. What is UNKNOWN stays UNKNOWN.

## Done

- Lists of both chains: 156,028 events on Robinhood Chain and 415,131 on Base, each pool ID once, none malformed. A second node gave the same events in 20
  random parts of each (648 and 5,162).
- On Base 44,742 pools pass the rules on hooks, fee and quote asset. The factories have 5,461 older pools for their 38,112 tokens.
- Trial of 200 random Robinhood pools, seed 1: `trial-robinhood.json`. About 1,160,000 compute units are expected for all 25,621 candidates at F + L.
- `links.json` is measured with real swaps and checked by a test.

## Checks of the simulation (control.json)

1. NOT SELLABLE. A Foundry test makes a token that can be bought and then refuses to move. The bytes that the contract answers go through a Node test up to
   the class, which is NOT SELLABLE, also when no older pool passes or the bound is small. In the trial no token behaved like that.
   54 of the 189 NOT PROFITABLE pools of the trial had at least one swap of $5 in an older pool that reverted. Number of pools by cause: 42 the hook of
   an older pool refused, 32 an emptied older pool with its price at the end, 5 out of gas, 2 a wrong answer of a hook, 1 our own stop (a refused transfer
   or a wrong direction). Where the $5 swap worked, no small round trip reverted.
2. Positive control: real round trips between a new pool and an older one, and our result at the end of the block before. All three are from one new pool,
   COIN and USDG (`0xc43e88fb`), the only one of 30 looked at with such trades after its first block. So this confirms one kind of route, not all.

   | Transaction | Block | Real profit | Ours | |
   | --- | --- | ---: | ---: | --- |
   | `0x4615bf28` | F + 1 | $120.64 | $217.77 | our first trade has the same route and size ($19,121) and wins $153. Two others had traded before it in the block |
   | `0x7c9e1044` | F + 12 | $3.90 | $3.91 | the same route, $2,558 against our $2,554 |
   | `0xa787ce44` | F + 10 | $7.58 | $0 | the gap did not exist before the block: `0x252f248b` sold 35.49 COIN in the older pool earlier in the same block |

   The third one shows a limit: gaps that open and close inside one block are not seen at the end of a block. No mistake was found, so the run goes on.

## Since 2027-01-02

- 25,624 saved pools for 25,621 candidates: three pools had two lines, because their search had failed and they were asked again after a restart. The later line
  counts (`latest` in run.js). None was missing and none was too many. The gate refuses a pool that is there twice.
- All 30 unfinished searches and the 28 pools without an answer on Robinhood Chain are closed, see amendments 10 and 11 in STUDY.md.
- `robinhood-L` was run again for about 1,590 pools where the pool that changes a token did not work at that block. Other ones for the same token are tried now.
- Hooks: `refused.js robinhood`, then `refused.js robinhood swaps`, then `refused.js robinhood pools` writes hooks-robinhood.json. results.js reads it.
- The tighter bound: `bounds.js robinhood` after results.js. The proof and when it was added are in STUDY.md.
- Order for a chain: run.js, refused.js (three times), results.js, bounds.js, report.js. report.js needs no network.
- The free node for the lists of Base refused them from 2027-01-01 18:17 UTC on, and all.sh gave up the older V4 pools at part 1,432 of 2,800. They are read from
  base.thirdweb now, 1,000 blocks in one request, outside of all.sh: `node engine/newpools/base-older.js v4`. The first swaps use base.pocket. The
  configured node takes only 10 blocks in one request for logs. Some nodes behind base.pocket have no old blocks, so 20 random parts have to be compared.

- First result of the tighter bound, from before the sender was corrected: none of the 122 pools that pay alone has a bound under its profit, and the smallest is 1.001 times the profit. But only 22 could
  be tested, because an older pool of the other 100 has a price that cannot be read, mostly because its hook may change the amounts of a swap. Of the 13
  UNKNOWN pools 6 have a tighter bound, still far over $1 million, because an older pool with $0.50 counts as endless. That is the reason for the decision above.
- Robinhood Chain at F + L is final: second look, hook check, the tries of `passing.js`, classes, bounds and all verdicts. `results.js` reads `hooks-robinhood.json` and
  `passing-robinhood.json`, and gives the same classes without the second one except that all 3,089 pools stay open.
- `best20.js` simulates the 20 best pools again at F and F + 2L from the ordinary sender. `who.js` looks for links between real traders and pool makers, and groups the traders. Both
  are information only. The meter has to run for `best20.js` and `who.js launch`.
- `winners.js` reads who traded first, `real.js` the real round trips between F and F + 2L. Both are information only.
  The real traders earned $4,114.84, most of it inside block F behind the launch, which the state at the end of a block does not show.
- **The sender was wrong.** Until 2027-01-02 every simulation except `passing.js` was sent from the zero address. The user decided on 2027-01-02 to correct that: it is a mistake
  in the simulation and no rule change. `simulate.js` has one ordinary sender now, and new lines carry it as `from`. `sender.js check`: 47 of 118 PROFITABLE pools lose their profit, no class
  changed in the samples of the other groups, but the gross profit of 3 of 300 NOT PROFITABLE pools and 1 of 200 hook pools moved by more than a cent, so both groups run
  again completely (`sender.js all 'HOOK REFUSES' 6000000`, then `'NOT PROFITABLE'`). `sender.js hooks`: 4 hooks give the zero address a better price. After that: `results.js robinhood`,
  `bounds.js robinhood`, `report.js`. The lines at F and F + 2L still have the zero address.

- **The lists of Base had holes.** The comparison of 2027-01-02 gave 20 of 20 parts for the older V4 pools and 19 of 20 for the first swaps: one part was empty where the other
  node has 30. Some nodes behind base.pocket answer with an empty list and no error when they do not have the blocks. In the first swaps 192 of 2,398 parts are empty,
  in the liquidity events 44 of 2,398 (this list had never been compared), in the older V4 pools 20 of 2,800. Some of them are really empty. No result used these lists yet.
  Robinhood Chain and the Initialize events have no empty part. `repair.js events`, then `swaps`, and `older` read every empty stretch again; the lists from
  before stay in folders that end in `-before`. Then `check-lists.js` for `older`, `swaps` and `events` with a new seed.
- Result of the repair: the liquidity events were complete, all 44 empty parts are really empty. In the first swaps 83 of the 192 empty parts had swaps, and they are in the list now.
  Each of these answers also had the first and the last pool creation of its blocks. The older V4 pools have no such proof for empty parts, so those come from base.thirdweb.

- **Done after that (2027-01-02):** both groups of Robinhood Chain again, the hook list again with the ordinary sender (19 older pools refuse it that let the zero address pass; `lists.json` in
  `refused-swaps/robinhood/` names the lists whose swaps are complete), final classes. The old hook answers are in `scout/robinhood-refused-zero-address.jsonl.bak`.
- **Base at F + L is complete:** 28,254 pools, 1,004,900 compute units. The hook check reads only the real swaps within a day of a new pool (`partsOf` in refused.js), each answer with the
  proof of repair.js. There was no attempt to pass the hooks on Base, so its 166 pools stay UNKNOWN. `passing.js` and `real.js` know only Robinhood Chain.
- Four pool IDs are on both chains, because the ID holds no chain. The gate counts them as different pools now.
- **The verdict for both chains is INCONCLUSIVE with all three bounds.**
- Base at F and F + 2L: all 23,161 pools with a bound of $5 or more would cost about 875,000 compute units for each state, more than what was left. So `run.js base 0 7700000 6000 1` and the same
  for `2L` look at the ones among 6,000 random pools. The same seed with a larger number goes on from there. The others are NOT CHECKED. This decides nothing in the gate.
- The comparison of the lists of Base with other nodes: `check-lists.js swaps base.publicnode,base.blxr,base.thirdweb,base.tenderly 20270103`, then `events`. base.publicnode has the blocks from about
  66,000,000 on and base.blxr from about 63,000,000 on. The older ones are only at base.thirdweb and base.tenderly, which refuse most of the time.

- Done: Base at F and F + 2L for 4,908 pools each, 18,253 are NOT CHECKED. Comparison of the lists of Base: 9 of 20 parts in full for first swaps and liquidity, all the same, and one piece of 1,000
  blocks in each of the other 11 with the configured node (`check-lists.js pieces`), all the same.
- Done: the final checks. All tests pass, the classes, bounds and verdict are identical when they are made again, and only new files in the two folders were added.
- The meter keeps its answers in `answers.jsonl` and cannot start when that file is too large (3.9 GB was). Then move it into `old-answers/`, as the two scripts do. The count is not in it.

## Still open

Nothing that the study needs. It is finished with INCONCLUSIVE for both chains. What stays UNKNOWN or NOT CHECKED is in STUDY.md. No rule, no bound and no further attempt.

## Limits to write into the report

- The state is the one at the end of a block. Our trade would come later and behind others.
- Older pools against a token that no pool in links.json changes into the quote asset are not used (60 tokens have one).
- The first swap of a pool is searched until 990 newer pools came.
- Base: older pools come from nine factories and ten tokens on the other side, and from all V4 pools.
- The search tries six routes and up to three trades. It comes close to the best split but does not prove it.
