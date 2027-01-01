# Handoff

Module 1, a flash loan executor as research code. Branch `feat/flash-engine`, not pushed. Written on 2027-01-01 when the session ran out of room. The research conclusions stay NO-GO whatever this module shows.

**The engine has only run against mocks. No leg type and no loan source has been run through the engine on a fork yet.** The fork tests that exist check the accounting with a throwaway contract, not with the engine.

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
| 2 Engine | Written, `src/engine/FlashEngine.sol`. Every source and leg type has a passing test with mocks, none on a fork |
| 3 Tests | Partly. See below |
| 4 Historical fork tests | Not started |
| 5 Benchmark | Not started |

Step 3, all with mocks and without an RPC URL:

- `FlashEngine.t.sol`: 2 loan sources x 16 pairs of leg types x 2 token orders with exact profit, 162 routes of four legs, old balances, exact `minProfit`, deadline, tokens that return nothing.
- `Decoder.t.sol`: the Yul decoder against a plain Solidity one, 40,000 fuzz runs (10,000 valid, 20,000 damaged, 10,000 random bytes), and every decoder error.
- `Attacks.t.sol`: strangers in every callback before, during and after a trade, late, nested, repeated and missing callbacks, forged data, wrong amounts and signs, V4 keys that do not exist, reentrancy, losses behind old balances, 9 payments with 8 ways to fail each (without the one that cannot happen to the owner's payout), tokens that lose their code in the middle.
- `Atomicity.t.sol`: failures at six depths, then a good trade in the same transaction, all slots read as zero. Also two good trades in one transaction.
- `Invariant.t.sol`: 12,800 calls by strangers, no balance or allowance of the engine changes.

Two tests were hollow when first written and were repaired: `vm.etch` is not undone by a revert, and the start balance slot was zero only because the engine was empty.

Last full run, both on this branch: `forge test` with RPC 67 passed, 0 failed, 0 skipped. Without an RPC URL 51 passed, 0 failed, 16 skipped (15 accounting tests and the older `test_forkArb`). The skipped ones show nothing. The meter has 8 tests of its own, all passed. `npm test`, `npm run check-data` and the clean clone were not run yet.

## Left

1. **Mutation tests.** One mutant per security check, in a clean copy, with the RPC-free suite passing there first. Until then no test is known to catch the removal of the check it is meant for.
2. **Yul.** `_balance`, `_callToken` and the decoder are in assembly and were not measured against Solidity. Measure them, and drop what does not help.
3. **Step 4.** Gaps A and B on both blocks, `engine/fork-records/*.json`, the BigInt reference, the quoters. What is known so far:
   - The raw watcher rows give the gross quotes: A $0.5053 at 712.009 USDC, B $0.1212 at 202.7827 USDC. The throwaway contract got +0.121183 USDC for B.
   - The sizes come from a CSV rounded to four decimals, so the exact loan of the watcher can differ below that.
   - The pool of A on Aerodrome is a clone of `0xec8e5342b19977b4ef8892e02d8daecfa1315831`, so record both code hashes. Its fee was 107 at that block. The V4 pool of B has protocol fee 102425, which is 25 pips each way.
   - `foundry.toml` is frozen, but this line above a test contract lets it read the records: `/// forge-config: default.fs_permissions = [{ access = "read", path = "./engine/fork-records" }]`
   - Quoters on Base: Uniswap V3 `0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a`, Aerodrome CL `0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0`, V4 `0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47`.
4. **Step 5.** `/// forge-config: default.isolate = true` above a test isolates its calls. The `Gas` struct of this forge-std is newer than forge 1.7.1, so `vm.lastCallGas()` reverts: call it with `staticcall` and decode four words. `gasTotalUsed` then includes the 21,000 and the calldata, before refunds.
   - `FlashArb` needs the old router struct. On Base PancakeSwap's router `0x1b81D678ffb9C0263b24A97847620C99d213eB14` has it, with the V2 router `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`. A real gap for both is block 77715380, 71.2009 USDC to WETH in `0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38` and back in `0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C`, gross $0.0116.
5. **`engine/README.md`.** The engine and ACCOUNTING.md already link to it. It needs the layout above, the evidence table, trust assumptions, unsupported tokens, benchmarks and how to run.
6. **The final checks**: full suite in a clean clone, `npm test`, `npm run check-data`.

## Not verified

- The engine with any real pool, lender or token. Until Step 4 passes, treat all four leg types and both loan sources as unproven on chain.
- All gas targets. Nothing was measured.
- That each security test fails when its check is removed.
- That the mocks behave like the real contracts in every respect. They were written from the source that was read, but they are simpler.
- PancakeSwap V3 and V2 pairs: their source was read, no fork test touches them.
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

**CU used: about 6,900 of 200,000.** 5,760 is what the meter counted. One more full run went past the meter, because unsetting the variable was not enough. The same run through the meter cost 1,100, so that is the estimate for it. Later runs start from the 5,760 in the counter file.

Fork state of the two blocks is saved by Foundry in `~/.foundry/cache/rpc/base/`, so a repeat costs almost nothing.
