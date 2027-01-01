# Handoff

Module 1, a flash loan executor as research code. Branch `feat/flash-engine`, not pushed. Last updated on 2027-01-01, after the real pool tests and the mutation tests. The research conclusions stay NO-GO whatever this module shows.

The engine has run on real Base pools at eight pinned blocks, with both loan sources and all four leg types, and every safety check has a mutant. Benchmarks and `engine/README.md` are still missing.

## V4 gate: passed

Every V4 row in [ACCOUNTING.md](ACCOUNTING.md) is complete and equals what a pinned Base fork shows, with PoolManager at the address in `scanner/config.js`. Its source compiled again gives the same 24,009 bytes as on chain, and the hash of those is the `extcodehash`. Checked at blocks 77727624 and 77742420, for pools without hooks. So V4 loans and V4 legs were built.

## Byte layout

`execute()`, selector `0x61461954`, followed directly by the payload, without ABI encoding. All numbers are big endian.

| Offset in the payload | Bytes | Field |
| ---: | ---: | --- |
| 0 | 1 | loan source: 1 Morpho Blue, 2 Uniswap V4 |
| 1 | 1 | number of legs, at least 2 |
| 2 | 20 | loan token |
| 22 | 16 | loan amount, 1 to 2^127 - 1 |
| 38 | 16 | minimum profit, in units of the loan token |
| 54 | 5 | deadline, unix seconds |
| 59 | | the legs, one after the other, up to the last byte |

| Leg | Size | Fields |
| --- | ---: | --- |
| 1: Uniswap V3, Aerodrome CL | 41 | type 1, pool 20, output token 20 |
| 2: PancakeSwap V3 | 41 | type 1, pool 20, output token 20 |
| 3: Uniswap V2 style | 43 | type 1, pair 20, output token 20, fee in basis points 2 (0 to 9,999) |
| 4: Uniswap V4 | 27 | type 1, output token 20, fee 3 (at most 1,000,000), tick spacing 3 (1 to 32,767) |

The input token of a leg is the output token of the one before, and the last one must be the loan token. With the selector, two V3 legs make 145 bytes and a V3 and a V4 leg 131. This is arithmetic, not a benchmark.

## Design decisions

1. **One entry, no sweep.** The owner gets the whole balance of the loan token at the end, as with `FlashArb`. A donated token of another kind stays until a route uses it as the loan token.
2. **The whole payload is checked before the first external call.** The legs are then bound by their hash, so the callbacks read them without checking again.
3. **One expectation at a time**, in transient slots 1 to 4: stage, caller and direction in one word, then token, amount and data hash. Slot 0 is the lock, slot 5 the starting balance. `_consume` checks, clears, and only then does anything pay. After each swap or loan the engine checks that the callback did come.
4. **V4 loans settle late.** In a V4 loan the amount in hand starts as a credit in PoolManager and is taken out only when a pool outside V4 needs it. That gives the netting of tables 2 and 3.
5. **A V4 leg of a Morpho loan has its own `unlock`.** Two V4 legs next to each other then use two. That costs gas and was kept because it is simple.
6. **Every token move is checked on both sides to the last unit**, and PoolManager's own count from `settle` is checked too. This costs gas on purpose.
7. **All amounts stay within 1 and 2^127 - 1**, so the casts to `int128` and `int256` cannot overflow.
8. **V4 keys cannot name a hook.** They are built from the two route tokens, a fee and a tick spacing. A dynamic fee is refused.
9. **Native ETH is rejected.** Currency zero is refused as `ZeroToken`, the contract has no `receive`, and `execute` is not payable.
10. **The allowance to Morpho is read after the loan** and must be zero, otherwise everything reverts.
11. **Transient state variables instead of assembly.** The compiler in use is 0.8.28 without `viaIR`.

## Done

| Step | State |
| --- | --- |
| 1 Accounting | Done. 15 fork tests in `test/engine/Accounting.t.sol`, at two pinned blocks |
| 2 Engine | Written, `src/engine/FlashEngine.sol`. Not changed since it was written |
| 3 Tests | Done. Mocks, fuzzing, attacks and mutants, see below |
| 4 Historical fork tests | Done. `test/engine/RealPools.t.sol`, see the next section |
| 5 Benchmark | Not started |

## The engine on real pools

State at the END of the block, nothing on the fork changed but the trade. Amounts in units of USDC (six decimals). Each row ran with a Morpho loan and with a V4 loan, and both gave the same numbers.

| Record | Block | Loan | Route | Output | Gross | Result |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| gap-a | 77742420 | 712009000 | Aerodrome CL, Uniswap V3 | 712514299 | +505299 | profit |
| gap-a-next | 77742421 | 712009000 | same | 711708015 | -300985 | `LoanNotCovered` |
| gap-b | 77727624 | 202782700 | Uniswap V3, V4 | 202903883 | +121183 | profit |
| gap-b-next | 77727625 | 202782700 | same | 202447551 | -335149 | `LoanNotCovered` |
| gap-c | 77715380 | 71200900 | PancakeSwap V3, Uniswap V2 pair | 71212475 | +11575 | profit |
| gap-c-next | 77715381 | 71200900 | same | 71185877 | -15023 | `LoanNotCovered` |
| gap-d | 77567393 | 37997800 | V4, PancakeSwap V3 | 38009208 | +11408 | profit |
| gap-d-next | 77567394 | 37997800 | same | 37986787 | -11013 | `LoanNotCovered` |

- Gap D was not in the plan. It is in `data/arbitrage-gaps.csv` (run3, USDC and VVV) and was added because it starts in a V4 pool and makes a profit.
- Gas is not part of these numbers. They are gross.
- Where there is a profit, one unit more as the minimum reverts with `Unprofitable(gross, gross + 1)`, and exactly the gross amount works.
- Two references. `engine/tools/reference.js` works the output out with BigInt from the recorded price, liquidity, bitmap words and crossed ticks (up to 10 ticks in gap B). The deployed quoters give the second number. Both agree with each other and with the engine to the last unit, in all 16 swaps of the eight records. The V3, CL and V4 quoters run the pool's own code, so only the BigInt number is independent of it. For the V2 pair the second number comes from the router's `getAmountsOut`.
- The records are in `engine/fork-records/`, written by `engine/tools/record-gap.js`. The fork test compares the recorded state and code hashes with the chain before it trades.
- After every trade, also the ones that revert: no token and no allowance in the engine, no open delta in PoolManager.

## Mutation tests

`node engine/tools/mutate.js` repeats the run (about 20 minutes, four clones at once, the whole suite before each mutant) and writes `engine/mutants.json`. `--merge id...` does the same for some of them and puts them into the file. `--quick` runs only the intended test and writes nothing. The list is in `engine/tools/mutants-list.js`, and the runner stops if a line with a `revert` has no mutant.

**119 mutants: 119 killed, 0 surviving, 0 equivalent, 0 not verified.** No result comes from a compile error, a timeout or another test than the intended one. The last run of each was made at one of three commits, named in the file: 91 at `c45f834`, 25 at `3d069a4`, 3 at `a642c73`. The engine is the same in all three, later commits only changed tests and the runner.

Killed means that the intended test noticed, not that the check is the only defence. The field `withoutTheCheck` says what happens in that test without the check:

| Without the check | Mutants |
| --- | ---: |
| the bad trade, payload or call goes through | 60 |
| the attack gets through and breaks the trade | 9 |
| a good trade fails, or a transient slot is left | 16 |
| it still reverts, but a later check or contract does it, with another error | 34 |

Checks that could cover for each other, each also removed together:

- **Sender and receiver side of a payment** (`_send`, `_pay`). Each has a test with a fault that only its side can show, and goes through without it.
- **The return value of `settle`.** PoolManager's `CurrencyNotSettled` hid it at first. Now a manager that lets open deltas pass is used, and the payment goes through without the check.
- **`_requireConsumed` after a V4 leg.** In the last leg the same check after the Morpho loan also finds a missing callback, and then the minimum profit does. In a first leg neither does: the next leg overwrites the expectation, and old tokens in the engine would be sold as if they were the output. So all four calls are needed.

The first rounds showed weak tests, all repaired: a late attack wrote its result over an earlier one in `test_lateCallbacks`, a fault left from one case stopped the next case in `test_wrongAmount`, some tests ended in a raw revert and not in their own assertion, and two limits had no test of their own (the largest V3 output and a payload of exactly one header).

Step 3, all with mocks and without an RPC URL:

- `FlashEngine.t.sol`: 2 loan sources x 16 pairs of leg types x 2 token orders with exact profit, 162 routes of four legs, old balances, exact `minProfit`, deadline, tokens that return nothing.
- `Decoder.t.sol`: the Yul decoder against a plain Solidity one, 40,000 fuzz runs (10,000 valid, 20,000 damaged, 10,000 random bytes), and every decoder error.
- `Attacks.t.sol`: strangers in every callback before, during and after a trade, late, nested, repeated and missing callbacks, forged data, wrong amounts and signs, V4 keys that do not exist, reentrancy, losses behind old balances, 9 payments with 8 ways to fail each (without the one that cannot happen to the owner's payout), tokens that lose their code in the middle.
- `OneWrongThing.t.sol`: for each of the five ways into a callback, attacks with one fault only: the caller, the stage, the token, the amount, the sign, the data. Also a second call from inside each payment, and token answers that are almost right.
- `Atomicity.t.sol`: failures at six depths, then a good trade in the same transaction, all slots read as zero. Also two good trades in one transaction.
- `Invariant.t.sol`: 12,800 calls by strangers, no balance or allowance of the engine changes.

Two tests were hollow when first written and were repaired: `vm.etch` is not undone by a revert, and the start balance slot was zero only because the engine was empty.

Last full run, in clean clones of `a642c73` plus the results file: `forge test` with RPC 99 passed, 0 failed, 0 skipped. Without an RPC URL 67 passed, 0 failed, 32 skipped (16 real pool tests, 15 accounting tests and the older `test_forkArb`). The skipped ones show nothing. `node --test 'engine/test/*.test.js'` 16 passed, `npm test` 182 passed, `npm run check-data` 198 of 198 totals match.

## Left

1. **Yul.** `_balance`, `_callToken` and the decoder are in assembly and were not measured against Solidity. Measure them, and drop what does not help.
2. **Step 5, the benchmark.** `/// forge-config: default.isolate = true` above a test isolates its calls. The `Gas` struct of this forge-std is newer than forge 1.7.1, so `vm.lastCallGas()` reverts: call it with `staticcall` and decode four words. `gasTotalUsed` then includes the 21,000 and the calldata, before refunds.
   - `FlashArb` needs the old router struct. On Base PancakeSwap's router `0x1b81D678ffb9C0263b24A97847620C99d213eB14` has it, with the V2 router `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`. A real gap for both is block 77715380, 71.2009 USDC to WETH in `0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38` and back in `0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C`, gross $0.0116.
3. **`engine/README.md`.** The engine and ACCOUNTING.md already link to it. It needs the layout above, the evidence table, trust assumptions, unsupported tokens, benchmarks and how to run.

## Not verified

- Gap trades at other sizes, tokens and blocks than the eight records. Pools with hooks or a dynamic fee are not supported.
- Two V4 legs next to each other on real pools. Only mocks cover that.
- The mutants are the ones in the list. Other changes to the engine were not tried, and mutants ran against mocks only, not on the fork.
- All gas targets. Nothing was measured.
- Lines without a safety check have no mutant: which expectation is set, when a V4 credit is taken out, the price limits. Only the trades themselves test them.
- That the mocks behave like the real contracts in every respect. They were written from the source that was read, but they are simpler.
- Aerodrome pools that are not CL pools. They are not a leg type, but a V2 leg can name one, and the formula or the fee may not fit. Unsupported.
- Rebasing tokens. Three forms of it revert in the tests. A rebase that keeps the checked differences intact cannot be seen. Unsupported.
- No security property has a label yet (tested, source checked, assumed). That table is part of the README that is missing.

## RPC meter

```bash
node engine/tools/rpc-meter.js                                # start, in its own shell. Ctrl+C stops it
BASE_RPC_URL=http://127.0.0.2:8546/base \
ETH_RPC_URL=http://127.0.0.2:8546/ethereum forge test         # in another shell
curl -s http://127.0.0.2:8546/                                # CU used so far
BASE_RPC_URL= ETH_RPC_URL= forge test                         # without any RPC, set to empty and not unset
```

Forge loads `.env` by itself. **A plain `forge test` in this folder, or one with the variables unset, uses the real URLs and goes past the meter.** Its files are in `~/.cache/flash-lab-meter`, outside the repository, and it refuses a folder inside. It listens on 127.0.0.2 only. Tests: `node --test 'engine/test/*.test.js'`.

**CU used: about 34,400 of 200,000.** The meter counted 33,326. One earlier run went past it, estimated at 1,100.

The provider sometimes cuts an answer short with HTTP status 200. The meter now asks again, as it does for a 5xx.

Fork state of the pinned blocks is saved by Foundry in `~/.foundry/cache/rpc/base/`, so a repeat costs almost nothing.
