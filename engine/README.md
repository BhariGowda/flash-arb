# FlashEngine

A flash loan executor for Base: it borrows from Morpho Blue or Uniswap V4, trades in a circle on pools directly, without routers, repays, and reverts unless the profit is at least `minProfit`. **This is research code. It is unaudited, was never deployed, and is not for real funds.** It was written to see how little gas such a contract needs when every check stays in.

**It does not change the NO-GO results of this repository.** Gas was not what stopped the trades. In all four recorded gaps below the same trade lost money one block later, before any gas. A cheaper transaction does not arrive earlier.

| Gap | gross | L2 gas | L1 data | cost | cost with a median tip | gross minus that | gross one block later |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gap A, Morpho | $0.5053 | $0.0030 | $0.000005 | $0.0030 | $0.0038 | $0.5015 | -$0.3010 |
| gap A, V4 | $0.5053 | $0.0030 | $0.000005 | $0.0030 | $0.0038 | $0.5015 | -$0.3010 |
| gap B, Morpho | $0.1212 | $0.0037 | $0.000020 | $0.0037 | $0.0046 | $0.1166 | -$0.3351 |
| gap B, V4 | $0.1212 | $0.0035 | $0.000020 | $0.0035 | $0.0043 | $0.1168 | -$0.3351 |
| gap C, Morpho | $0.0116 | $0.0029 | $0.000017 | $0.0029 | $0.0072 | $0.0044 | -$0.0150 |
| gap C, V4 | $0.0116 | $0.0027 | $0.000017 | $0.0028 | $0.0068 | $0.0048 | -$0.0150 |
| gap D, Morpho | $0.0114 | $0.0022 | $0.000009 | $0.0022 | $0.0035 | $0.0079 | -$0.0110 |
| gap D, V4 | $0.0114 | $0.0018 | $0.000009 | $0.0018 | $0.0028 | $0.0086 | -$0.0110 |

Amounts in dollars, USDC counted as $1. "gross" is the trade at the end of the block in which the gap was seen. A trade could be in the next block at the earliest, and there the last column applies. Cost is the gas after refunds at the base fee of that block, plus the L1 data fee and the operator fee (zero) from the chain's own price oracle, at the ETH price of a WETH/USDC pool in that block. Half of the gas in the block paid less than the median tip. To win against others can cost much more, and a transaction that reverts costs gas too.

## Byte layout

`execute()`, selector `0x61461954`, followed directly by the payload. No ABI encoding, all numbers big endian.

| Offset | Bytes | Field |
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

A leg sells what the one before bought. The last one must end in the loan token.

## How a trade runs

1. The engine checks owner, lock, the whole payload and the deadline, and notes its balance of the loan token.
2. It writes down the one callback it expects (stage, caller, token, amount, direction, hash of the data) in transient storage. A callback must match, and the note is cleared before anything is paid.
3. **Morpho loan:** Morpho sends the tokens and calls back. The legs run, and a V4 leg gets an `unlock` of its own. The engine approves exactly the loan, and Morpho pulls it after the callback. The allowance must then be zero.
4. **V4 loan:** everything runs inside one `unlock`. The loan starts as a credit in PoolManager. It is taken out only when a pool outside V4 needs it, V4 legs only change the count, and at the end only the difference moves.
5. The balance is read again after the repayment and compared with the start plus `minProfit`. The owner gets the whole balance of the loan token.

Every step with its token moves and deltas is in [ACCOUNTING.md](ACCOUNTING.md).

## Trust

- **The owner picks the pools, and the engine does not check that they are real.** It calls any address the payload names. `minProfit` limits what a bad pool can do to the loan token.
- Morpho and PoolManager are fixed in the constructor, which checks only that they have code.
- Nothing should stay in the engine between trades. Old loan tokens are paid to the owner with the next trade.

## Evidence

TESTED: a test in this repository shows it, within its limits. SOURCE CHECKED: read in the verified source of the deployed contract. ASSUMED: neither. No label means that it holds in every case.

| Property | Label | Test or source | Limits |
| --- | --- | --- | --- |
| Only the owner can start a trade | TESTED | `test_strangerBeforeAndAfter`, `Invariant.t.sol` (12,800 calls) | mocks |
| A callback is taken only from the expected caller, in its stage | TESTED | `OneWrongThing.t.sol`, `Attacks.t.sol`, `RealCallbacks.t.sol` | real lenders and pools at one block, with two test tokens |
| A callback is taken once, and before any payment | TESTED | `test_secondCallInsideTheFirst`, `test_lateCallbacks` | mocks |
| Data of a loan or unlock cannot be changed on the way | TESTED | `test_wrongData`, one bit in every byte | mocks. Rests on keccak256 |
| No second `execute` inside the first | TESTED | `test_ownerCannotReenter` | mocks |
| A trade below `minProfit` reverts, and an old balance does not count | TESTED | `test_minProfitIsExact`, `test_oldBalanceCannotHideALoss`, `RealPools.t.sol` | real pools: four gaps and the block after each |
| The pool gets exactly the agreed amount, and a partial fill reverts | TESTED | `test_wrongAmount`, `test_failedPayments` | a token that lies in `balanceOf` can hide it |
| PoolManager counted the payment (`settle`) | TESTED | `test_onlySettleCanSee`, `test_shortPaymentToPoolManager` | a second line of defence, see [Mutants](#mutants) |
| No allowance stays with Morpho | TESTED | `test_allowanceThatIsNotUsedUpReverts`, `RealPools.t.sol` | |
| A failed trade leaves no token, allowance or transient slot behind | TESTED | `Atomicity.t.sol`, `RealPools.t.sol` | failures at six depths with mocks |
| The Yul decoder reads what a plain one reads | TESTED | `Decoder.t.sol`, 40,000 fuzz runs | random inputs, not all |
| The output is right to the last unit | TESTED | `RealPools.t.sol` against a BigInt calculation and the deployed quoters | ten recorded states, one size each |
| Two V4 legs next to each other | TESTED | `test_v4NextToV4_*`, real pools, last, first and alone | one pair of pools, one block. First: quoters only |
| An open delta makes `unlock` revert, and a flash loan has no fee | SOURCE CHECKED | [ACCOUNTING.md](ACCOUNTING.md), also tested on two forks | code hashes at the pinned blocks |
| Signs of amounts in V3, CL, Pancake and V4 | SOURCE CHECKED | [ACCOUNTING.md](ACCOUNTING.md), also used in `RealPools.t.sol` | |
| The price limits are accepted and do not cut a swap short | TESTED | `RealPools.t.sol`, and mutants of both limits on the fork | the swaps of the records |
| The mocks behave like the real contracts | ASSUMED | 20 mutants gave the same verdict on real contracts | everything else the mocks imitate |
| The compiler, the EVM and the gas rules of Base are as in forge 1.7.1 with `cancun` | ASSUMED | | a later fork of Base can change gas |
| Tokens are plain ERC-20s | ASSUMED | fee on transfer and three kinds of rebase revert in tests | see [Unsupported](#unsupported) |

## Mutants

Each mutant changes one thing in the engine, or two or three that could cover for each other, and the test that is there for it must fail. 171 were tried, all on one commit: 171 killed, 0 surviving, 0 equivalent, 0 not verified. That total says little alone, because "killed" only means that a test noticed. What happens without the line matters more:

| Without the line | with mocks | on the fork |
| --- | ---: | ---: |
| the bad trade, payload or call goes through | 60 | 1 |
| the attack gets through and breaks the trade | 8 | 2 |
| a good trade fails, or a transient slot is left | 65 | 0 |
| it still reverts, but a later check or contract does it, with another error | 38 | 17 |
| all | 171 | 20 |

- **Only the changes in the [list](tools/mutants-list.js) were tried.** Another mistake could still go unnoticed. The large run uses mocks. The fork column is a short list, at least one for each callback, against the real Morpho, PoolManager and pools.
- **The return value of `settle`** is caught in the mock run only with a PoolManager that lets open deltas pass. The real one does not: without the check it reverts too, with `CurrencyNotSettled` (`settle-paid` in the fork run). So the check is a second line of defence. It costs 18 gas.
- The mocks ignored price limits until the limits got mutants. They now refuse or stop early like real pools.

Details: [mutants.json](mutants.json).

## Gas

Measured on pinned forks. Every trade is a transaction of its own, with cold storage. Raw numbers: [benchmarks.json](benchmarks.json).

- **(a) swaps:** a small contract that already holds the loan amount and knows all amounts makes the same two swaps on the same pools. Counted from before the first to after the last swap: the pools' own work, paying them, the callbacks they insist on, and for V4 `unlock`, `sync`, `settle` and `take`. Not counted: 21,000, calldata, loan, repayment, payout, checks.
- **(b) total:** the complete transaction with the 21,000 and the calldata. A refund gives back at most a fifth.
- **(c) overhead:** b minus a. After refunds, a is also taken after the refund of its own transaction.
- The owner already holds USDC, so the payout does not open a new storage slot.

### Three executors

Gap C, block 77715380, 71.2009 USDC from Morpho, PancakeSwap V3 and a Uniswap V2 pair. `FlashArb` is the older contract of this repository, through the two routers that fit it. `AbiExecutor` sends ABI-encoded router calls and was written only for this table. **All three get the same output, 71.212475 USDC**: the routers use the same pools and the same formula.

| Executor | (a) swaps | (b) total | (b) after refund | (c) overhead | (c) after refund | calldata bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| FlashArb | 172,471 | 387,747 | 310,198 | 215,276 | 163,227 | 452 |
| AbiExecutor | 172,471 | 388,566 | 310,853 | 216,095 | 163,882 | 1,156 |
| FlashEngine | 172,471 | 329,813 | 263,851 | 157,342 | 116,880 | 147 |

| Target | Wanted | against FlashArb | against the ABI executor |
| --- | ---: | ---: | ---: |
| overhead, before refunds | -50% | -26.9% (MISSED) | -27.2% (MISSED) |
| overhead, after refunds | -50% | -28.4% (MISSED) | -28.7% (MISSED) |
| total, before refunds | -20% | -14.9% (MISSED) | -15.1% (MISSED) |
| total, after refunds | -20% | -14.9% (MISSED) | -15.1% (MISSED) |
| calldata | -65% | -67.5% (met) | -87.3% (met) |

**Two of the three targets are missed against both, before and after refunds: overhead and total.** Only calldata met its target, and that saves almost nothing in dollars here. Dropping checks would not have been enough for the rest: without any group of checks in the table below, the total would be 304,107 (-21.6% against `FlashArb`, just past its target) and the overhead 131,636 (-38.9%, still missed). No check was removed.

### Morpho loan against V4 loan

| Gap, loan | (a) swaps | (b) total | (b) after refund | (c) overhead | (c) after refund | calldata bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| gap A, Morpho | 299,703 | 456,581 | 374,181 | 156,878 | 94,378 | 145 |
| gap A, V4 | 299,703 | 437,792 | 375,292 | 138,089 | 95,489 | 145 |
| gap B, Morpho | 337,956 | 493,654 | 411,254 | 155,698 | 93,198 | 131 |
| gap B, V4 | 337,956 | 445,833 | 386,133 | 107,877 | 68,077 | 131 |
| gap C, Morpho | 172,471 | 329,813 | 263,851 | 157,342 | 116,880 | 147 |
| gap C, V4 | 172,471 | 311,024 | 248,820 | 138,553 | 101,849 | 147 |
| gap D, Morpho | 181,718 | 336,209 | 268,968 | 154,491 | 109,950 | 131 |
| gap D, V4 | 181,718 | 258,186 | 215,586 | 76,468 | 56,568 | 131 |

The V4 loan is cheaper before refunds in every gap, most when a leg is in V4 too. In gap A it is 1,111 gas dearer after refunds, because the Morpho loan gets more back.

### What the checks cost

Gas saved by a test-only copy of the engine without that group, before refunds. The groups share warm storage reads, so they do not add up exactly.

| Group of checks | gap C, Morpho | gap B, V4 | all eight |
| --- | ---: | ---: | ---: |
| sender balance: read around every payment of the engine | 7,561 | 7,685 | 7,561 to 10,610 |
| receiver balance, others: read around every payment to a pool or the owner | 7,549 | 6,090 | 4,700 to 7,549 |
| receiver balance, the engine: a loan, an output or a take arrived | 6,394 | 7,922 | 4,936 to 7,922 |
| return value of settle | 0 | 18 | 0 to 18 |
| allowance to Morpho read after the loan | 1,736 | 0 | 0 to 1,736 |
| hash of the callback data | 661 | 661 | 661 to 1,286 |
| transient expectations: stage, caller, clearing, callback did come | 1,740 | 1,851 | 1,740 to 2,727 |
| all of the groups above | 25,706 | 24,291 | 19,987 to 29,408 |

### What the Yul saves

| Yul instead of Solidity | gap C, Morpho | gap B, V4 | all eight |
| --- | ---: | ---: | ---: |
| decoder of the header in plain Solidity | 963 | 963 | 963 |
| decoder of a leg in plain Solidity | 4,196 | 4,208 | 3,528 to 5,430 |
| _balance in plain Solidity | 8,946 | 8,478 | 7,538 to 10,384 |
| _callToken in plain Solidity | 2,042 | 1,533 | 1,533 to 2,064 |

The bar for keeping Yul was 100 gas per execution, so all of it stays.

## Unsupported

- **Native ETH.** Currency zero is refused, and the contract takes no ETH. This shuts out many V4 pools: of 951 gaps on Base in `data/arbitrage-gaps.csv` with a V4 pool, 618 used one of native ETH.
- V4 pools with hooks or a dynamic fee. The payload cannot name them.
- Tokens that take a fee on transfer or rebase. The forms that were tested revert. A rebase that keeps all compared differences intact would not be seen.
- Aerodrome pools that are not CL. A V2 leg can name one, but formula and fee may not fit.

## Run it

```bash
# without RPC, fork tests are skipped and show nothing. Set to empty, not unset, because forge loads .env by itself
BASE_RPC_URL= ETH_RPC_URL= forge test
(cd scanner && npm ci)                       # the tools use its viem
node --test 'engine/test/*.test.js'
node engine/tools/variants.js --check        # the test-only copies fit the engine
node engine/tools/mutate.js                  # all mutants, writes mutants.json

# with RPC: an archive node for Base in BASE_RPC_URL of .env. The meter counts, caches and stops at 200,000 CU
node engine/tools/rpc-meter.js               # in its own shell
export BASE_RPC_URL=http://127.0.0.2:8546/base ETH_RPC_URL=http://127.0.0.2:8546/ethereum
forge test
node engine/tools/benchmark.js --check       # measures again and compares with benchmarks.json
node engine/tools/mutate.js --fork
```

State of the work and what is not verified: [HANDOFF.md](HANDOFF.md).
