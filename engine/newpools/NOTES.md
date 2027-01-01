# Handoff notes of the new pool study

Branch `feat/new-pool-study`, started from master at `0a2b534`. Nothing was pushed. The task is in `~/Downloads/prompt-a-new-pools.md`, the amendments are
in STUDY.md. The verdict is in STUDY.md under Results, preliminary until both chains are finished.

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

## Decision on the bound, the last one (2027-01-02, not built yet)

The user decided this after the preliminary result (INCONCLUSIVE, $40.79) and after the first tighter bound were known. It comes on top of the tighter bound:

- A round trip that sells in the older pools can never bring more than the quote money that those pools hold.
- A round trip that sells in the new pool can never bring more than the quote money that the new pool holds.
- Where a hook can pay from its own balance, what the hook holds is added.
- When one of these amounts cannot be read, the first bound stays. Nothing is guessed.
- **After this no bound and no rule changes any more, whatever the verdict is.**
- The study says that this was added after the preliminary result, and shows all verdicts next to each other: with the first bound, with the tighter one (an
  endless older pool), and with the limit on what the pools hold. The gate does not change.

To think about when building it: the bound covers up to three round trips, so the proof has to say how the limits add up over them. Money of an older pool against a
third token has to be valued like in tight.js. The test on the pools that pay stays: never below their simulated profit before gas.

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

- First result of the tighter bound: none of the 122 pools that pay alone has a bound under its profit, and the smallest is 1.001 times the profit. But only 22 could
  be tested, because an older pool of the other 100 has a price that cannot be read, mostly because its hook may change the amounts of a swap. Of the 13
  UNKNOWN pools 6 have a tighter bound, still up to 8e19 dollars, because an older pool with $0.50 counts as endless. That is the reason for the decision above.
- `results-robinhood.json.gz`, `bounds-robinhood.json`, `verdict.json` and Results in STUDY.md are from before the second look and the hook check.

## Still open, in this order

1. Build the decision on the bound in tight.js and bounds.js, with its proof in STUDY.md, its tests and a third verdict in report.js.
2. When `more-refused-pools` is finished: `results.js robinhood`, `bounds.js robinhood`, `report.js`. Then the numbers for reverted $5 swaps (emptied, hook, other) from
   hooks-robinhood.json go into the study, and `~/Downloads/newpools-report.md` is written again. Its first version is from before the tighter bound.
3. When robinhood-0 and robinhood-2L are finished: `results.js robinhood 0` and `results.js robinhood 2L`.
4. Base, when both lists are finished and the comparison shows 20 of 20: `links.js base`, `reconcile.js base`, a trial of 200 pools (`run.js base L 7800000 200 1`, then
   `trial.js base 200 1`), the compute units that are left against the expected ones, then `run.js base L` for all in the background, then `0` and `2L`.
   After that `refused.js base` (three times), `results.js base`, `bounds.js base`. results.js checks that the older pool of every pool that pays had code at
   block F - 1. Parts that differ in the comparison are deleted and read again.
5. For Base: the limit for the gas of one transaction. Amendment 11 uses it, and it was only read on Robinhood Chain (32,000,000).
6. First traders and payments to builders are not in the report yet.
7. The final verdict, and the final checks of the prompt with `FINAL=1 node engine/newpools/meter.js`, with both scripts stopped.

## Limits to write into the report

- The state is the one at the end of a block. Our trade would come later and behind others.
- Older pools against a token that no pool in links.json changes into the quote asset are not used (60 tokens have one).
- The first swap of a pool is searched until 990 newer pools came.
- Base: older pools come from nine factories and ten tokens on the other side, and from all V4 pools.
- The search tries six routes and up to three trades. It comes close to the best split but does not prove it.
