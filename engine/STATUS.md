# Status

FlashEngine is finished as research code. It is unaudited and was never deployed. What it is, how it works and what it costs: [README.md](README.md).

## Done

| Part | Where |
| --- | --- |
| Accounting of V4 and Morpho loans, read in the deployed source and measured on a fork | [ACCOUNTING.md](ACCOUNTING.md), `test/engine/Accounting.t.sol` |
| The engine | `src/engine/` |
| Tests with mocks: good trades, fuzzing, attacks, atomicity, invariants | `test/engine/` |
| Trades on real pools at pinned blocks: four gaps, the block after each, and two V4 legs next to each other | `test/engine/RealPools.t.sol`, `engine/fork-records/` |
| Strangers in the callbacks of the real Morpho, PoolManager and pools | `test/engine/RealCallbacks.t.sol` |
| 171 mutants with mocks and 20 on the fork, all caught. In 38 and 17 of them the trade still reverts later without the line | `engine/tools/mutate.js`, [mutants.json](mutants.json) |
| Gas of three executors, both loans, every group of checks and the Yul | `engine/tools/benchmark.js`, [benchmarks.json](benchmarks.json) |

The calldata target is met. The targets for total gas and overhead are missed.

Tests: `forge test` gives 117 passed with RPC. Without RPC 68 pass and 49 are skipped, and the skipped ones show nothing.

After a change to the engine, run `node engine/tools/variants.js`. It writes the test-only copies for the benchmark again, and a test fails if they are old.

618 of the 951 gaps on Base with a V4 pool in `data/arbitrage-gaps.csv` have a pool whose name ends in `-eth`, which means native ETH. The engine cannot trade those pools.

## Not verified

- Trades at other sizes, tokens and blocks than the records.
- Two V4 legs next to each other: one pair of pools at one block. With them first, only the deployed quoters are the reference.
- Only the mutants in the list were tried. Most ran against mocks, and the fork list is short.
- That the mocks behave like the real contracts in every respect. They were written from the source, but they are simpler.
- Gas: one size per gap, `cancun` rules in forge 1.7.1. Later rules of Base were not checked, and no transaction was sent to compare with. The dollar costs leave out failed transactions and any tip above the median.
- Aerodrome pools that are not CL. A V2 leg can name one, and the formula or the fee may not fit. Unsupported.
- Rebasing tokens. Three forms of it revert in the tests. A rebase that keeps the compared balances intact would not be seen. Unsupported.
- Nobody outside has reviewed the engine.

## RPC meter

A small local proxy for the fork tests. It keeps the RPC URL out of the output of every tool, counts Alchemy compute units (CU), stops at 200,000, and saves answers that can never change. It refuses a state read that does not name its block.

```bash
node engine/tools/rpc-meter.js                                # start, in its own shell. Ctrl+C stops it
BASE_RPC_URL=http://127.0.0.2:8546/base \
ETH_RPC_URL=http://127.0.0.2:8546/ethereum forge test         # in another shell
curl -s http://127.0.0.2:8546/                                # CU used so far
BASE_RPC_URL= ETH_RPC_URL= forge test                         # without any RPC, set to empty and not unset
```

Forge loads `.env` by itself. **With a `.env` in the folder, a plain `forge test` uses the real URLs and goes past the meter.** Always set both variables.

The meter takes the real URLs from `.env` and listens on 127.0.0.2 only. Its files are in `~/.cache/flash-lab-meter`, and it refuses a folder inside the repository. Foundry saves the state of the pinned blocks too, so a repeat costs almost nothing.
