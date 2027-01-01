# Accounting

How a loan from Uniswap V4 and a loan from Morpho Blue move tokens on Base, step by step. Everything here was read in the deployed source and then measured on a fork. The engine is built on these tables and on nothing else.

Every table row is checked by [`test/engine/Accounting.t.sol`](../test/engine/Accounting.t.sol), with a small throwaway contract that reads the numbers after each step.

## Which code this is about

| | PoolManager | Morpho Blue |
| --- | --- | --- |
| Address on Base | `0x498581fF718922c3f8e6A244956aF099B2652b2b`, the one in `scanner/config.js` | `0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb` |
| Explorer match (Sourcify) | creation and runtime code match | creation and runtime code match |
| Compiled again from that source | solc 0.8.26, 24,009 bytes, the same bytes as on chain once the one immutable is filled in | solc 0.8.19, 15,623 bytes, the same once the immutable is filled in, except the 32 bytes of the metadata hash at the end |
| `extcodehash`, blocks 77727624 and 77742420 | `0x83b2af6e9f3158defc2811cbcb0db71ecf8b2ba2abea39c39e370ac5c6f43eb6` | `0xaa76348c0b91e5dfcece228ef6847b0c5081656d2def05c5617bcab659f0b819` |
| License | `PoolManager.sol`, `Pool.sol`, `Lock.sol`, `CurrencyDelta.sol`, `CurrencyReserves.sol` and `NonzeroDeltaCount.sol` are BUSL-1.1 | `Morpho.sol` is BUSL-1.1 |

Sourcify calls both a `match`, not an `exact_match`: the code is equal, the metadata hash is not. Every fork test checks both hashes first. This repository is MIT, so no line of either was copied. The interfaces in `src/engine/Interfaces.sol` were written from the ABI.

File and line numbers below are from the verified source of these two addresses. V4 paths are under `lib/v4-core/src/`.

## V4 is not a lender

PoolManager has no loan function. It holds the tokens of all pools in one contract and keeps a running balance per caller and currency, the delta. Inside `unlock` a caller may take tokens it has not paid for. The delta goes below zero, and that open debt is the loan.

- **Where the tokens come from:** `take` is a plain token transfer out of PoolManager (`PoolManager.sol:290`, `types/Currency.sol:40`). The tokens belong to the liquidity providers of all pools, to people who hold ERC-6909 claims, and to anyone who ever sent tokens there.
- **What limits the size:** the token balance of PoolManager, and `int128` (`PoolManager.sol:293`). No pool is looked at. `test_loanIsLimitedByTheTokenBalance` takes all 14,175,789.253723 USDC that PoolManager held at block 77727624, while the liquidity of the USDC/USDT pool stays at 278741302187. One unit more reverts. With nothing left, that pool still prices a swap, but its output cannot be taken. `test_tokenWithoutPoolCanBeBorrowed` borrows a token that has no pool at all.
- **Why `unlock` reverts while a delta is open:** every delta that leaves zero adds one to a counter and every delta that returns to zero takes one off (`PoolManager._accountDelta`, `PoolManager.sol:367`). After the callback `unlock` reads the counter and reverts with `CurrencyNotSettled` unless it is zero (`PoolManager.sol:112`). That counts a credit too: tokens you are owed and did not take also revert.
- **The price:** the source has no fee on `take` and `settle`. A swap pays the pool fee and the protocol fee.

## Three numbers that are not the same

| | What it is | Where it is | What changes it |
| --- | --- | --- | --- |
| Token balance | tokens PoolManager really holds, `balanceOf` | the token contract | `take`, and any transfer to PoolManager |
| Delta | what one caller owes (below zero) or is owed (above zero) in one currency | transient, slot `keccak256(caller, currency)`, `CurrencyDelta.sol:10` | `swap`, `take`, `settle`, and others the engine never calls |
| Pool liquidity | the `L` of the price curve of one pool, in no token's unit | storage, `Pool.State.liquidity`, `Pool.sol:84` | a swap that crosses a tick, adding and removing liquidity |

Table 2 shows all three apart: the V4 swap changes both deltas and the pool liquidity and no balance, the transfer changes a balance and no delta, and `settle` changes a delta and no balance.

## Sign rules

| What | Rule | Source |
| --- | --- | --- |
| `amountSpecified` in V4 | below zero means exact input | `SwapMath.computeSwapStep`, `SwapMath.sol:61`, and `Pool.swap`, `Pool.sol:376` |
| `amountSpecified` in V3, Aerodrome CL, PancakeSwap V3 | above zero means exact input, the opposite | `UniswapV3Pool.sol:627`, `CLPool.sol:709`, `PancakeV3Pool.sol:651` |
| Swap delta in V4, seen from the caller | input below zero, output above zero, `amount0` in the upper 128 bits | `Pool.swap`, `Pool.sol:450`, and `BalanceDelta.toBalanceDelta` |
| Swap amounts in V3 and its copies, seen from the pool | input above zero, output below zero | `UniswapV3Pool.sol:767`, `CLPool.sol:850`, `PancakeV3Pool.sol:798` |
| `swap` in V4 | adds both parts of the swap delta to the caller's deltas and moves no tokens | `PoolManager._accountPoolBalanceDelta`, `PoolManager.sol:380` |
| `take(currency, to, amount)` | delta minus `amount`, tokens leave | `PoolManager.sol:290` |
| `sync(currency)` | stores the currency and the present balance. No delta, no tokens. Works without `unlock`. For address zero it only clears the stored currency | `PoolManager.sol:278` |
| `settle()` | delta plus (balance now minus balance at `sync`). Returns that number and clears the stored currency | `PoolManager._settle`, `PoolManager.sol:348` |
| `settle{value: x}()` | delta of native ETH plus `x`, only when no token is stored from `sync`, otherwise `NonzeroNativeValue` | `PoolManager.sol:355` |
| A partial fill in V4 | allowed: at the price limit the swap stops and the input delta is smaller than asked | `Pool.sol:341` |
| `flashLoan(token, assets, data)` in Morpho | sends `assets`, calls `onMorphoFlashLoan`, then pulls `assets` with `transferFrom`. No fee. Zero reverts | `Morpho.sol:422` |

Two traps. A transfer to PoolManager without `sync` before it counts as nothing: `settle` returns zero and the debt stays open (`test_paymentWithoutSyncCountsNothing`). And `settle` credits what arrived, so a token that takes a fee on transfer leaves a debt.

## The sequences

Real pools and real trades, two of the gaps in `data/arbitrage-gaps.csv`. Delta is what the calling contract owes (-) or is owed (+). "PoolManager" is the change of its token balance since the start. The caller of every step is the borrowing contract, except where it says otherwise.

### 1. V4 loan, both legs outside V4

Block 77742420, 712.009 USDC, sold for WETH on Aerodrome CL and back on Uniswap V3. Pool liquidity shown to the test: the ETH/USDC pool, unchanged at 20380199232173069.

| Step | Called on | Tokens moved | USDC delta | WETH delta | PoolManager USDC |
| --- | --- | --- | ---: | ---: | ---: |
| `unlock`, then `unlockCallback` by PoolManager | PoolManager | none | 0 | 0 | 0 |
| `take` | PoolManager | 712.009 USDC to the caller | -712.009 | 0 | -712.009 |
| swap USDC for WETH | Aerodrome CL pool | USDC out, WETH in | -712.009 | 0 | -712.009 |
| swap WETH for USDC | Uniswap V3 pool | WETH out, USDC in | -712.009 | 0 | -712.009 |
| `sync` | PoolManager | none | -712.009 | 0 | -712.009 |
| `transfer` to PoolManager | USDC | 712.009 USDC | -712.009 | 0 | 0 |
| `settle` | PoolManager | none | 0 | 0 | 0 |
| callback returns, `unlock` checks the counter | PoolManager | none | 0 | 0 | 0 |

### 2. V4 loan, last leg in V4, deltas netted

Block 77727624, 202.7827 USDC, sold for USDT on Uniswap V3 and back in the V4 pool `0x841c...92af`.

| Step | Called on | Tokens moved | USDC delta | USDT delta | PoolManager USDC | PoolManager USDT | Pool liquidity |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `take` | PoolManager | 202.7827 USDC to the caller | -202.782700 | 0 | -202.782700 | 0 | 278741302187 |
| swap USDC for USDT | Uniswap V3 pool | USDC out, USDT in | -202.782700 | 0 | -202.782700 | 0 | 278741302187 |
| `swap` USDT for USDC | PoolManager | none | +0.121183 | -203.108995 | -202.782700 | 0 | 221005868531 |
| `sync` USDT | PoolManager | none | +0.121183 | -203.108995 | -202.782700 | 0 | 221005868531 |
| `transfer` to PoolManager | USDT | 203.108995 USDT | +0.121183 | -203.108995 | -202.782700 | +203.108995 | 221005868531 |
| `settle` | PoolManager | none | +0.121183 | 0 | -202.782700 | +203.108995 | 221005868531 |
| `take` the difference | PoolManager | 0.121183 USDC to the caller | 0 | 0 | -202.903883 | +203.108995 | 221005868531 |

The output of 202.903883 USDC pays the debt inside PoolManager. Only the difference is ever sent.

### 3. V4 loan, first leg in V4, deltas netted

Same block and pools, the other way round. This direction loses money there, so the test gives the contract 10 USDC of its own to finish with.

| Step | Called on | Tokens moved | USDC delta | USDT delta | PoolManager USDC | PoolManager USDT |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `swap` USDC for USDT | PoolManager | none | -202.782700 | +202.485272 | 0 | 0 |
| `take` the output | PoolManager | 202.485272 USDT to the caller | -202.782700 | 0 | 0 | -202.485272 |
| swap USDT for USDC | Uniswap V3 pool | USDT out, USDC in | -202.782700 | 0 | 0 | -202.485272 |
| `sync` USDC | PoolManager | none | -202.782700 | 0 | 0 | -202.485272 |
| `transfer` to PoolManager | USDC | 202.7827 USDC | -202.782700 | 0 | +202.782700 | -202.485272 |
| `settle` | PoolManager | none | 0 | 0 | +202.782700 | -202.485272 |

Here the loan is never sent at all. The swap itself is the debt.

### 4. Morpho loan, both legs outside V4

Same trade as table 1. PoolManager has no part in it: all deltas stay 0 in every row.

| Step | Caller | Tokens moved | Morpho USDC | Allowance to Morpho | Caller's USDC |
| --- | --- | --- | ---: | ---: | --- |
| `flashLoan` | the contract | 712.009 USDC from Morpho | -712.009 | 0 | the loan |
| swap USDC for WETH | the contract | USDC out, WETH in | -712.009 | 0 | 0 |
| swap WETH for USDC | the contract | WETH out, USDC in | -712.009 | 0 | the output |
| `approve(Morpho, loan)` | the contract | none | -712.009 | 712.009 | the output |
| callback returns, then `transferFrom` | **Morpho** | 712.009 USDC back to Morpho | 0 | 0 | output minus loan |

The last row runs after the callback. At the end of the callback the contract still holds the whole output, so profit checked there would be wrong. Approving one unit less, or sending the tokens instead of approving, reverts with `transferFrom reverted` (`test_morphoPullsTheRepayment`). An exact approval is used up.

### 5. Morpho loan, last leg in V4

Same trade as table 2. The V4 leg has its own `unlock`, and both of its deltas must be closed before that returns.

| Step | Called on | Tokens moved | USDC delta | USDT delta | PoolManager USDC | PoolManager USDT | Morpho USDC |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `flashLoan` | Morpho | 202.7827 USDC to the caller | 0 | 0 | 0 | 0 | -202.782700 |
| swap USDC for USDT | Uniswap V3 pool | USDC out, USDT in | 0 | 0 | 0 | 0 | -202.782700 |
| `unlock`, then `unlockCallback` by PoolManager | PoolManager | none | 0 | 0 | 0 | 0 | -202.782700 |
| `swap` USDT for USDC | PoolManager | none | +202.903883 | -203.108995 | 0 | 0 | -202.782700 |
| `sync` USDT | PoolManager | none | +202.903883 | -203.108995 | 0 | 0 | -202.782700 |
| `transfer` to PoolManager | USDT | 203.108995 USDT | +202.903883 | -203.108995 | 0 | +203.108995 | -202.782700 |
| `settle` | PoolManager | none | +202.903883 | 0 | 0 | +203.108995 | -202.782700 |
| `take` the output | PoolManager | 202.903883 USDC to the caller | 0 | 0 | -202.903883 | +203.108995 | -202.782700 |
| `unlock` returns, `approve(Morpho, loan)` | USDC | none | 0 | 0 | -202.903883 | +203.108995 | -202.782700 |
| callback returns, then `transferFrom` by Morpho | USDC | 202.7827 USDC to Morpho | 0 | 0 | -202.903883 | +203.108995 | 0 |

### 6. Native ETH

Native ETH is currency zero. It has no `transfer` step: the value arrives together with `settle`.

Loan of 1 ETH, block 77742420:

| Step | Tokens moved | ETH delta | PoolManager ETH |
| --- | --- | ---: | ---: |
| `take(0, caller, 1 ETH)` | 1 ETH to the caller, as a plain call | -1 | -1 |
| `sync(0)` | none | -1 | -1 |
| `settle{value: 1 ETH}` | 1 ETH to PoolManager | 0 | 0 |

WETH sold in a V4 pool of native ETH and USDC, 0.1 ETH, same block:

| Step | Tokens moved | ETH delta | USDC delta | PoolManager ETH | PoolManager USDC |
| --- | --- | ---: | ---: | ---: | ---: |
| `WETH.withdraw(0.1)`, before `unlock` | 0.1 WETH becomes 0.1 ETH | 0 | 0 | 0 | 0 |
| `swap` ETH for USDC | none | -0.1 | +158.132637 | 0 | 0 |
| `sync(0)` | none | -0.1 | +158.132637 | 0 | 0 |
| `settle{value: 0.1 ETH}` | 0.1 ETH to PoolManager | 0 | +158.132637 | +0.1 | 0 |
| `take` USDC | 158.132637 USDC to the caller | 0 | 0 | +0.1 | -158.132637 |

`sync(0)` is not needed for the sum, but without it a token stored by an earlier `sync` makes `settle` revert (`test_nativeValueWithSyncedTokenReverts`).

The engine does not use native ETH. It rejects currency zero, see [README.md](README.md).

## What must revert, and does

| Mistake | Revert | Test |
| --- | --- | --- |
| `take` and never pay | `CurrencyNotSettled` | `test_openDebtReverts` |
| pay for a swap and leave the output | `CurrencyNotSettled` | `test_openCreditReverts` |
| pay one unit too much | `CurrencyNotSettled` | `test_openCreditReverts` |
| pay without `sync` | `CurrencyNotSettled` | `test_paymentWithoutSyncCountsNothing` |
| send ETH while a token is stored | `NonzeroNativeValue` | `test_nativeValueWithSyncedTokenReverts` |
| `unlock` inside `unlock` | `AlreadyUnlocked` | `test_lockedAndNestedCallsRevert` |
| `take`, `settle` or `swap` without `unlock` | `ManagerLocked` | `test_lockedAndNestedCallsRevert` |
| borrow one unit more than PoolManager holds | `WrappedError` around the token's own error | `test_loanIsLimitedByTheTokenBalance` |
| Morpho: approve nothing, too little, or send instead | `transferFrom reverted` | `test_morphoPullsTheRepayment` |

## V4 gate

Passed. Every V4 row above is complete and equals what the fork shows, at the two pinned blocks, for USDC, USDT, WETH and native ETH, and for pools without hooks. Not covered: pools with hooks, dynamic fees, ERC-6909 claims, `settleFor`, `clear` and `donate`. The engine uses none of them.
