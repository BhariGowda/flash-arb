// One mutant per safety check. `test` is the test that is there for the check, `because` how it must fail.
// An edit is [from, to] or [from, to, after], see mutate.js.
const gone = (line, after) => [[line, '', after]];
const REASON = /revert reason|must revert|did not revert|must fail|must be rejected|broke the trade/;
const T = (id, what, edits, test, because = REASON, more = {}) => ({ id, what, edits, test, because, ...more });
const CLEAR = '        expected = 0;\n        expectedToken = 0;\n        expectedAmount = 0;\n';
const late = (stage) => [CLEAR, `        if (stage != ${stage}) (expected, expectedToken, expectedAmount) = (0, 0, 0);\n`];
const lateData = (stage) => ['        expectedData = 0;\n', `        if (stage != ${stage}) expectedData = 0;\n`];
const SENDER = 'if (_balance(token, address(this)) + amount != before) revert InexactTransfer(token);';
const RECEIVER = 'if (_balance(token, to) != before + amount) revert InexactTransfer(token);';
const SETTLE = ['if (IPoolManager(manager).settle() != amount) revert InexactTransfer(token);', 'IPoolManager(manager).settle();'];
const PROFIT = 'if (end < start + minProfit) revert Unprofitable(end, start + minProfit);';
const NOW = ' (expected, expectedToken, expectedAmount, expectedData) = (0, 0, 0, 0);';

const LIMITS = 'zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT';
const SWAPPED_LIMITS = 'zeroForOne ? MAX_PRICE_LIMIT : MIN_PRICE_LIMIT';
const ORDER = 'bool zeroForOne = tokenIn < tokenOut;';
const OTHER_ORDER = 'bool zeroForOne = tokenIn > tokenOut;';

/// A line that is no check but part of every trade. The test runs good trades of all kinds, which must then fail.
const good = (id, what, edits) => [T(id, what, edits, 'FlashEngineTest.test_everySourceAndLegType', /must go through|profit|the first pool got|is whole|keeps nothing/)];

/// The same check, but blind on one side: only too little, or only too much, is still noticed.
const sides = (id, what, left, right, after, test) => [
  T(`${id}-more`, `${what}: more is noticed too`, [[`${left} != ${right}`, `${left} < ${right}`, after]], test),
  T(`${id}-less`, `${what}: less is noticed too`, [[`${left} != ${right}`, `${left} > ${right}`, after]], test),
];

export const mutants = [
  ...sides('morpho-assets', 'amount that Morpho reports', 'assets', 'amount', 'function onMorphoFlashLoan', 'OneWrongThingTest.test_wrongAmount'),
  ...sides('morpho-arrived', 'Morpho loan', '_balance(token, address(this))', 'startBalance + amount', 'function onMorphoFlashLoan', 'AttacksTest.test_inexactArrivals'),
  ...sides('pool-input', 'amount that a pool asks for', 'input', 'int256(amount)', 'function _payPool', 'OneWrongThingTest.test_wrongAmount'),
  ...sides('v3-arrived', 'output of a V3 pool', '_balance(tokenOut, address(this))', 'before + out', 'function _v3Leg', 'AttacksTest.test_inexactArrivals'),
  ...sides('v2-arrived', 'output of a pair', '_balance(tokenOut, address(this))', 'before + out', 'function _v2Leg', 'AttacksTest.test_inexactArrivals'),
  ...sides('v4-input', 'amount that V4 takes', 'input', '-int256(amountIn)', 'function _v4Swap', 'OneWrongThingTest.test_wrongAmount'),
  ...sides('settle-paid', 'payment that PoolManager saw', 'IPoolManager(manager).settle()', 'amount', 'function _settle', 'OneWrongThingTest.test_onlySettleCanSee'),
  ...sides('take-arrived', 'tokens from PoolManager', '_balance(token, address(this))', 'before + amount', 'function _take', 'AttacksTest.test_inexactArrivals'),
  ...sides('pay-receiver', 'tokens at the receiver', '_balance(token, to)', 'before + amount', 'function _pay(', 'OneWrongThingTest.test_onlyTheReceiverSideCanSee'),
  ...sides('pay-sender', 'tokens left in the engine', '_balance(token, address(this)) + amount', 'before', 'function _send', 'OneWrongThingTest.test_onlyTheSenderSideCanSee'),
  // ------------------------------------------------------------ constructor and entry
  T('setup-morpho', 'Morpho needs code', [['morpho_.code.length == 0 || ', '']], 'FlashEngineTest.test_setupNeedsContracts'),
  T('setup-manager', 'PoolManager needs code', [[' || manager_.code.length == 0', '']], 'FlashEngineTest.test_setupNeedsContracts'),
  T('owner', 'only the owner', gone('if (msg.sender != owner) revert NotOwner();'), 'AttacksTest.test_strangerBeforeAndAfter'),
  T('lock-check', 'no second execute inside the first', gone('if (lock != 0) revert Reentered();'), 'AttacksTest.test_ownerCannotReenter'),
  T('lock-set', 'the lock is taken', gone('        lock = 1;\n'), 'AttacksTest.test_ownerCannotReenter'),
  T('lock-clear', 'the lock is released', gone('        lock = 0;\n'), 'AtomicityTest.test_twoGoodTradesInOneTransaction', /after the first/),
  T('deadline', 'deadline', gone('if (block.timestamp > deadline) revert Expired();'), 'FlashEngineTest.test_deadline'),
  T('deadline-limit', 'the deadline itself is still in time', [['block.timestamp > deadline', 'block.timestamp >= deadline']], 'FlashEngineTest.test_deadline', /must go through: 0x203d82d8/),
  T('start-clear', 'the start balance is cleared', gone('        startBalance = 0;\n'), 'AtomicityTest.test_theWindowSeesSlotsInUse', /after the first/),
  T('profit', 'minimum profit', gone('if (end < start + minProfit) revert Unprofitable(end, start + minProfit);'), 'FlashEngineTest.test_minProfitIsExact'),
  T('profit-limit', 'exactly the minimum is enough', [['end < start + minProfit', 'end <= start + minProfit']], 'FlashEngineTest.test_minProfitIsExact', /must go through: 0x4482de3e/),
  T('profit-old-balance', 'an old balance is not a profit', [['if (end < start + minProfit)', 'if (end < minProfit)']], 'AttacksTest.test_oldBalanceCannotHideALoss'),
  T('allowance', 'no allowance stays with Morpho', gone('if (IERC20(token).allowance(address(this), morpho) != 0) revert AllowanceLeft();'), 'AttacksTest.test_allowanceThatIsNotUsedUpReverts'),
  T('called-morpho', 'the Morpho callback did come', gone('            _requireConsumed();\n', 'IMorpho(morpho).flashLoan('), 'AttacksTest.test_missingCallbackReverts'),
  T('called-v4-loan', 'the unlock callback of a loan did come', gone('            _requireConsumed();\n', '_expect(STAGE_V4_LOAN'), 'OneWrongThingTest.test_onlyTheCallbackCheckCanSee_v4Loan'),
  T('called-v3', 'the swap callback did come', gone('        _requireConsumed();\n', 'IV3Pool(pool).swap('), 'AttacksTest.test_missingCallbackReverts'),
  T('called-v4-leg', 'the unlock callback of a leg did come', gone('        _requireConsumed();\n', '_expect(STAGE_V4_LEG'), 'OneWrongThingTest.test_onlyTheCallbackCheckCanSee_v4Leg'),
  T('called-any', 'the check of all four itself', gone('if (expected != 0) revert CallbackMissing();'), 'AttacksTest.test_missingCallbackReverts'),

  // ------------------------------------------------------------ callbacks
  T('stage', 'right stage', gone('if ((e >> 160) & 0xff != stage) revert WrongStage();'), 'OneWrongThingTest.test_wrongStage'),
  T('caller', 'right caller', gone('if (address(uint160(e)) != msg.sender) revert WrongCaller();'), 'OneWrongThingTest.test_wrongCaller'),
  T('loan-data', 'the data of a loan or unlock is ours', gone('if (keccak256(data) != expectedData) revert WrongData();'), 'OneWrongThingTest.test_wrongData'),
  T('pool-data', 'a pool sends no data', gone('if (data.length != 0) revert WrongData();'), 'OneWrongThingTest.test_wrongData'),
  T('morpho-assets', 'Morpho reports the amount agreed', gone('if (assets != amount) revert WrongInput();'), 'OneWrongThingTest.test_wrongAmount'),
  T('morpho-arrived', 'the Morpho loan arrived', gone('if (_balance(token, address(this)) != startBalance + amount) revert InexactTransfer(token);'), 'AttacksTest.test_inexactArrivals'),
  T('covered-morpho', 'the output covers a Morpho loan', gone('if (out < amount) revert LoanNotCovered(out, amount);', 'function onMorphoFlashLoan'), 'AttacksTest.test_oldBalanceCannotHideALoss'),
  T('covered-v4', 'the output covers a V4 loan', gone('if (out < amount) revert LoanNotCovered(out, amount);', 'function unlockCallback'), 'AttacksTest.test_oldBalanceCannotHideALoss'),
  T('pool-input', 'a pool asks for the amount agreed', gone('if (input != int256(amount)) revert WrongInput();'), 'OneWrongThingTest.test_wrongAmount'),
  T('pool-input-token', 'a pool asks for the token agreed', [['zeroForOne ? (amount0, amount1) : (amount1, amount0)', 'amount0 > 0 ? (amount0, amount1) : (amount1, amount0)']], 'OneWrongThingTest.test_wrongToken_asked'),
  T('pool-output', 'a pool pays something, as told in the callback', gone('if (output >= 0) revert NoOutput();', 'function _payPool'), 'OneWrongThingTest.test_wrongOutputSign'),
  T('pool-output-limit', 'zero is no output, in the callback', [['output >= 0', 'output > 0', 'function _payPool']], 'OneWrongThingTest.test_wrongOutputSign'),

  // ------------------------------------------------------------ one expectation at a time
  T('clear-expected', 'the expectation is cleared', gone('        expected = 0;\n'), 'FlashEngineTest.test_everySourceAndLegType', /must go through: 0xe2481207/),
  T('clear-token', 'the expected token is cleared', gone('        expectedToken = 0;\n'), 'AtomicityTest.test_twoGoodTradesInOneTransaction', /after the first/),
  T('clear-amount', 'the expected amount is cleared', gone('        expectedAmount = 0;\n'), 'AtomicityTest.test_twoGoodTradesInOneTransaction', /after the first/),
  T('clear-data', 'the data hash is cleared', gone('        expectedData = 0;\n'), 'AtomicityTest.test_twoGoodTradesInOneTransaction', /after the first/),
  T('clear-expected-and-called-any', 'the expectation is cleared, with the check that would notice also removed', [['        expected = 0;\n', ''], ['if (expected != 0) revert CallbackMissing();', '']], 'AttacksTest.test_lateCallbacks'),
  T('order-v3', 'cleared before the payment to a V3 pool, not after', [late('STAGE_V3_PAY'), ['_pay(token, msg.sender, amount);', `_pay(token, msg.sender, amount);${NOW}`]], 'OneWrongThingTest.test_secondCallInsideTheFirst'),
  T('order-v3-late-test', 'the same change, against the test that did not notice it at first', [late('STAGE_V3_PAY'), ['_pay(token, msg.sender, amount);', `_pay(token, msg.sender, amount);${NOW}`]], 'AttacksTest.test_lateCallbacks'),
  T('order-pancake', 'cleared before the payment to a Pancake pool, not after', [late('STAGE_PANCAKE_PAY'), ['_pay(token, msg.sender, amount);', `_pay(token, msg.sender, amount);${NOW}`]], 'OneWrongThingTest.test_secondCallInsideTheFirst'),
  T('order-morpho', 'cleared before the trade of a Morpho loan, not after', [late('STAGE_MORPHO_LOAN'), lateData('STAGE_MORPHO_LOAN'), ['_callToken(token, IERC20.approve.selector, morpho, amount);', `_callToken(token, IERC20.approve.selector, morpho, amount);${NOW}`]], 'OneWrongThingTest.test_secondCallInsideTheFirst'),
  T('order-v4-loan', 'cleared before the trade of a V4 loan, not after', [late('STAGE_V4_LOAN'), lateData('STAGE_V4_LOAN'), ['else _settle(token, amount);', `else _settle(token, amount);${NOW}`]], 'OneWrongThingTest.test_secondCallInsideTheFirst'),
  T('order-v4-leg', 'cleared before the payment of a V4 leg, not after', [late('STAGE_V4_LEG'), lateData('STAGE_V4_LEG'), ['_take(tokenOut, bought);', `_take(tokenOut, bought);${NOW}`]], 'OneWrongThingTest.test_secondCallInsideTheFirst'),

  // ------------------------------------------------------------ legs
  T('v3-output', 'swap returns an output', gone('if (output >= 0) revert NoOutput();', 'function _v3Leg'), 'OneWrongThingTest.test_wrongOutputSign'),
  T('v3-output-limit', 'zero is no output, from swap', [['output >= 0', 'output > 0', 'function _v3Leg']], 'OneWrongThingTest.test_wrongOutputSign'),
  T('v3-output-size', 'the output of a V3 pool fits into int128', gone('if (output < -int256(MAX_AMOUNT)) revert AmountTooLarge();'), 'AttacksTest.test_wrongPoolOutput'),
  T('v3-output-size-limit', 'the largest int128 is still allowed', [['output < -int256(MAX_AMOUNT)', 'output <= -int256(MAX_AMOUNT)']], 'AttacksTest.test_wrongPoolOutput'),
  T('v3-arrived', 'the output of a V3 pool arrived', gone('if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);', 'function _v3Leg'), 'AttacksTest.test_inexactArrivals'),
  T('v2-output', 'a pair gives something', gone('if (out == 0) revert NoOutput();'), 'AttacksTest.test_deadV2Pair'),
  T('v2-arrived', 'the output of a pair arrived', gone('if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);', 'function _v2Leg'), 'AttacksTest.test_inexactArrivals'),
  T('v4-no-hook', 'a V4 key has no hook', [['int24(uint24(spacing)), address(0))', 'int24(uint24(spacing)), address(0xBEEF))']], 'AttacksTest.test_v4KeysThatDoNotExist'),
  T('v4-input', 'V4 takes the amount agreed', gone('if (input != -int256(amountIn)) revert WrongInput();'), 'OneWrongThingTest.test_wrongAmount'),
  T('v4-output', 'V4 gives something', gone('if (output <= 0) revert NoOutput();'), 'OneWrongThingTest.test_wrongOutputSign'),
  T('v4-output-limit', 'zero is no output, in V4', [['output <= 0', 'output < 0']], 'OneWrongThingTest.test_wrongOutputSign'),

  // ------------------------------------------------------------ tokens
  T('settle-paid', 'PoolManager saw the payment arrive', [['if (IPoolManager(manager).settle() != amount) revert InexactTransfer(token);', 'IPoolManager(manager).settle();']], 'OneWrongThingTest.test_onlySettleCanSee'),
  T('take-arrived', 'what PoolManager sent arrived', gone('if (_balance(token, address(this)) != before + amount) revert InexactTransfer(token);'), 'AttacksTest.test_inexactArrivals'),
  T('pay-receiver', 'the receiver has the payment', gone('if (_balance(token, to) != before + amount) revert InexactTransfer(token);'), 'OneWrongThingTest.test_onlyTheReceiverSideCanSee'),
  T('pay-sender', 'the engine paid no more and no less', gone('if (_balance(token, address(this)) + amount != before) revert InexactTransfer(token);'), 'OneWrongThingTest.test_onlyTheSenderSideCanSee'),
  T('balance-failed', 'a failed balance read stops the trade', gone('if (!ok) revert TokenCallFailed(token);', 'function _balance'), 'OneWrongThingTest.test_oddAnswersToBalanceOf'),
  T('balance-call', 'a balance read that reverts is no balance', [['ok := staticcall(gas(), token, 0x1c, 0x24, 0x00, 0x20)', 'pop(staticcall(gas(), token, 0x1c, 0x24, 0x00, 0x20)) ok := 1']], 'OneWrongThingTest.test_oddAnswersToBalanceOf'),
  T('balance-size', 'a balance has 32 bytes', gone('ok := and(ok, gt(returndatasize(), 0x1f))'), 'OneWrongThingTest.test_oddAnswersToBalanceOf'),
  T('token-failed', 'a failed transfer or approve stops the trade', gone('if (!ok) revert TokenCallFailed(token);', 'function _callToken'), 'AttacksTest.test_failedPayments'),
  T('token-call', 'a transfer that reverts has failed', [['ok := call(gas(), token, 0, p, 0x44, 0x00, 0x20)', 'pop(call(gas(), token, 0, p, 0x44, 0x00, 0x20)) ok := 1']], 'OneWrongThingTest.test_oddAnswersToTransferAndApprove'),
  T('token-size', 'an answer that is not empty has 32 bytes', [['and(gt(returndatasize(), 0x1f), eq(mload(0x00), 1))', 'eq(mload(0x00), 1)']], 'OneWrongThingTest.test_oddAnswersToTransferAndApprove'),
  T('token-true', 'an answer must be true', [['and(gt(returndatasize(), 0x1f), eq(mload(0x00), 1))', 'gt(returndatasize(), 0x1f)']], 'AttacksTest.test_failedPayments'),
  T('token-empty', 'no answer is fine', [['or(iszero(returndatasize()), and(gt(returndatasize(), 0x1f), eq(mload(0x00), 1)))', 'and(gt(returndatasize(), 0x1f), eq(mload(0x00), 1))']], 'FlashEngineTest.test_tokenThatReturnsNothing', /must go through: 0xfecb69b4/),

  // ------------------------------------------------------------ two checks at once, which could cover for each other
  T('pair-pay-sender-receiver', 'sender and receiver side of a payment to a pool', [[SENDER, ''], [RECEIVER, '']], 'AttacksTest.test_failedPayments'),
  T('pair-settle-sender', 'sender side and settle for a payment to PoolManager', [[SENDER, ''], SETTLE], 'OneWrongThingTest.test_onlySettleCanSee'),
  T('pair-sender-settle', 'the same two, with a fault that only the sender side shows', [[SENDER, ''], SETTLE], 'OneWrongThingTest.test_onlyTheSenderSideCanSee'),
  T('pair-called-morpho-profit', 'the Morpho callback did come, and the profit', [['            _requireConsumed();\n', '', 'IMorpho(morpho).flashLoan('], [PROFIT, '']], 'AttacksTest.test_missingCallbackReverts'),
  T('pair-called-v4-loan-profit', 'the callback of a V4 loan did come, and the profit', [['            _requireConsumed();\n', '', '_expect(STAGE_V4_LOAN'], [PROFIT, '']], 'OneWrongThingTest.test_onlyTheCallbackCheckCanSee_v4Loan'),
  T('pair-called-v3-arrived', 'the swap callback did come, and the output of a V3 pool', [['        _requireConsumed();\n', '', 'IV3Pool(pool).swap('], ['if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);', '', 'function _v3Leg']], 'AttacksTest.test_missingCallbackReverts'),
  T('pair-called-v4-leg-loan', 'the callback of a last V4 leg did come, and the same check after the loan', [['        _requireConsumed();\n', '', '_expect(STAGE_V4_LEG'], ['            _requireConsumed();\n', '', 'IMorpho(morpho).flashLoan(']], 'OneWrongThingTest.test_v4LegWithoutCallback_last'),
  T('triple-called-v4-leg-loan-profit', 'those two and the profit', [['        _requireConsumed();\n', '', '_expect(STAGE_V4_LEG'], ['            _requireConsumed();\n', '', 'IMorpho(morpho).flashLoan('], [PROFIT, '']], 'OneWrongThingTest.test_v4LegWithoutCallback_last'),

  // ------------------------------------------------------------ what a trade does, so a good trade must fail without it
  // price limits
  ...good('limit-min', 'the lowest price limit is inside the range', [['4295128739 + 1', '4295128739']]),
  ...good('limit-max', 'the highest price limit is inside the range', [['1461446703485210103287273052203988822378723970342 - 1', '1461446703485210103287273052203988822378723970342']]),
  ...good('limit-min-near', 'the lowest price limit does not stop a swap early', [['4295128739 + 1', '1 << 95']]),
  ...good('limit-max-near', 'the highest price limit does not stop a swap early', [['1461446703485210103287273052203988822378723970342 - 1', '1 << 97']]),
  ...good('limit-v3-side', 'V3: the limit is on the side of the swap', [[LIMITS, SWAPPED_LIMITS, 'IV3Pool(pool).swap(']]),
  ...good('limit-v4-side', 'V4: the limit is on the side of the swap', [[LIMITS, SWAPPED_LIMITS, 'SwapParams(zeroForOne']]),
  // direction
  ...good('direction-v3', 'V3: direction from the order of the tokens', [[ORDER, OTHER_ORDER, 'function _v3Leg']]),
  ...good('direction-v3-asked', 'V3: the pool is asked for that direction', [['address(this), zeroForOne, int256(amountIn)', 'address(this), !zeroForOne, int256(amountIn)']]),
  ...good('direction-v3-output', 'V3: the output is the other amount', [['zeroForOne ? amount1 : amount0', 'zeroForOne ? amount0 : amount1']]),
  ...good('direction-v3-callback', 'V3: the input is the amount of the input token in the callback', [['zeroForOne ? (amount0, amount1) : (amount1, amount0)', 'zeroForOne ? (amount1, amount0) : (amount0, amount1)']]),
  ...good('direction-v2', 'V2: direction from the order of the tokens', [[ORDER, OTHER_ORDER, 'function _v2Leg']]),
  ...good('direction-v2-reserves', 'V2: the reserves are not mixed up', [['zeroForOne ? (reserve0, reserve1) : (reserve1, reserve0)', 'zeroForOne ? (reserve1, reserve0) : (reserve0, reserve1)']]),
  ...good('direction-v2-output', 'V2: the pair is asked for the output token', [['zeroForOne ? 0 : out, zeroForOne ? out : 0', 'zeroForOne ? out : 0, zeroForOne ? 0 : out']]),
  ...good('direction-v4', 'V4: direction from the order of the tokens', [[ORDER, OTHER_ORDER, 'function _v4Swap']]),
  ...good('direction-v4-key', 'V4: the key has the lower token first', [['zeroForOne ? (tokenIn, tokenOut) : (tokenOut, tokenIn)', 'zeroForOne ? (tokenOut, tokenIn) : (tokenIn, tokenOut)']]),
  ...good('direction-v4-asked', 'V4: PoolManager is asked for that direction', [['SwapParams(zeroForOne', 'SwapParams(!zeroForOne']]),
  ...good('direction-v4-delta', 'V4: amount0 is in the upper half of the delta', [['zeroForOne ? (delta >> 128, int256(int128(delta))) : (int256(int128(delta)), delta >> 128)', 'zeroForOne ? (int256(int128(delta)), delta >> 128) : (delta >> 128, int256(int128(delta)))']]),
  // which expectation is set
  ...good('expect-stage-morpho', 'Morpho loan: stage', [['_expect(STAGE_MORPHO_LOAN,', '_expect(STAGE_V4_LOAN,']]),
  ...good('expect-stage-v4-loan', 'V4 loan: stage', [['_expect(STAGE_V4_LOAN,', '_expect(STAGE_MORPHO_LOAN,']]),
  ...good('expect-stage-v4-leg', 'V4 leg: stage', [['_expect(STAGE_V4_LEG,', '_expect(STAGE_V4_LOAN,']]),
  ...good('expect-stage-pools', 'V3 and Pancake legs: stage', [['kind == LEG_V3 ? STAGE_V3_PAY : STAGE_PANCAKE_PAY', 'kind == LEG_V3 ? STAGE_PANCAKE_PAY : STAGE_V3_PAY']]),
  ...good('expect-caller-morpho', 'Morpho loan: caller', [['_expect(STAGE_MORPHO_LOAN, morpho', '_expect(STAGE_MORPHO_LOAN, manager']]),
  ...good('expect-caller-v4-loan', 'V4 loan: caller', [['_expect(STAGE_V4_LOAN, manager', '_expect(STAGE_V4_LOAN, morpho']]),
  ...good('expect-caller-v4-leg', 'V4 leg: caller', [['_expect(STAGE_V4_LEG, manager', '_expect(STAGE_V4_LEG, morpho']]),
  ...good('expect-caller-pools', 'V3 and Pancake legs: caller', [['stage, pool, tokenIn, amountIn);', 'stage, manager, tokenIn, amountIn);']]),
  ...good('expect-token-morpho', 'Morpho loan: token', [['_expect(STAGE_MORPHO_LOAN, morpho, token', '_expect(STAGE_MORPHO_LOAN, morpho, morpho']]),
  ...good('expect-token-v4-loan', 'V4 loan: token', [['_expect(STAGE_V4_LOAN, manager, token', '_expect(STAGE_V4_LOAN, manager, manager']]),
  ...good('expect-token-v4-leg', 'V4 leg: token', [['_expect(STAGE_V4_LEG, manager, tokenIn', '_expect(STAGE_V4_LEG, manager, manager']]),
  ...good('expect-token-pools', 'V3 and Pancake legs: token', [['stage, pool, tokenIn, amountIn);', 'stage, pool, tokenOut, amountIn);']]),
  ...good('expect-amount-morpho', 'Morpho loan: amount', [['_expect(STAGE_MORPHO_LOAN, morpho, token, amount)', '_expect(STAGE_MORPHO_LOAN, morpho, token, amount + 1)']]),
  ...good('expect-amount-v4-loan', 'V4 loan: amount', [['_expect(STAGE_V4_LOAN, manager, token, amount)', '_expect(STAGE_V4_LOAN, manager, token, amount + 1)']]),
  ...good('expect-amount-v4-leg', 'V4 leg: amount', [['_expect(STAGE_V4_LEG, manager, tokenIn, amountIn)', '_expect(STAGE_V4_LEG, manager, tokenIn, amountIn - 1)']]),
  ...good('expect-amount-pools', 'V3 and Pancake legs: amount', [['stage, pool, tokenIn, amountIn);', 'stage, pool, tokenIn, amountIn + 1);']]),
  ...good('expect-direction-set', 'V3 and Pancake legs: direction, when the lower token goes in', [['zeroForOne ? stage | 0x100 : stage,', 'stage,']]),
  ...good('expect-direction-clear', 'V3 and Pancake legs: direction, when the higher token goes in', [['zeroForOne ? stage | 0x100 : stage,', 'stage | 0x100,']]),
  ...good('expect-data-loan', 'the hash of the data is set for a loan', [['        expectedData = keccak256(legs);\n', '']]),
  ...good('expect-data-leg', 'the hash of the data is set for a V4 leg', [['        expectedData = keccak256(leg);\n', '']]),
  // V4 credit
  ...good('credit-start', 'a V4 loan starts as a credit', [['(amount, v4Loan);', '(amount, false);']]),
  ...good('credit-take', 'a credit is taken out before a pool outside V4', [['if (credit) _take(token, amount);', '']]),
  ...good('credit-take-only', 'only a credit is taken out', [['if (credit) _take(token, amount);', '_take(token, amount);']]),
  ...good('credit-gone', 'after that it is no credit any more', [['                credit = false;\n', '']]),
  ...good('credit-settle', 'tokens in hand are paid to V4 for a V4 leg', [['if (!credit) _settle(token, amount);', '']]),
  ...good('credit-settle-only', 'a credit is not paid a second time', [['if (!credit) _settle(token, amount);', '_settle(token, amount);']]),
  ...good('credit-set', 'the output of a V4 leg is a credit', [['                credit = true;\n', '']]),
  ...good('credit-end', 'at the end a credit is taken and tokens are paid, not the other way round', [['if (credit) _take(token, out - amount);', 'if (!credit) _take(token, out - amount);']]),
  ...good('credit-end-amount', 'only what is left after the debt is taken', [['_take(token, out - amount);', '_take(token, out);']]),
  ...good('v4-leg-own-unlock', 'a V4 leg of a Morpho loan gets an unlock of its own', [['} else if (v4Loan) {', '} else if (!v4Loan) {']]),
  // from leg to leg
  ...good('next-token', 'the next leg sells what this one bought', [['            token = tokenOut;\n', '']]),
  ...good('next-amount', 'the next leg sells as much as this one bought', [['            amount = out;\n', '']]),
  ...good('approve-more', 'the allowance to Morpho is not above the loan', [['IERC20.approve.selector, morpho, amount)', 'IERC20.approve.selector, morpho, amount + 1)']]),
  ...good('approve-less', 'the allowance to Morpho is not below the loan', [['IERC20.approve.selector, morpho, amount)', 'IERC20.approve.selector, morpho, amount - 1)']]),
  T('payout-old-balance', 'an old balance of the loan token is paid out too', [['_pay(token, owner, end);', '_pay(token, owner, profit);']], 'FlashEngineTest.test_oldBalanceIsPaidOutButIsNoProfit', /!=/),

  // ------------------------------------------------------------ decoder
  T('header-size', 'the header is complete', gone('if (payload.length < HEADER) revert PayloadTooShort();'), 'DecoderTest.test_length'),
  T('header-size-limit', 'a header without legs is not too short for the header', [['payload.length < HEADER', 'payload.length <= HEADER']], 'DecoderTest.test_length'),
  T('source', 'known loan source', gone('if (source != SOURCE_MORPHO && source != SOURCE_V4) revert UnknownSource(source);'), 'DecoderTest.test_header'),
  T('loan-token', 'the loan token is not zero', gone('if (token == address(0)) revert ZeroToken();'), 'DecoderTest.test_header'),
  T('loan-zero', 'the loan is not zero', gone('if (amount == 0) revert ZeroAmount();'), 'DecoderTest.test_header'),
  T('loan-size', 'the loan fits into int128', gone('if (amount > MAX_AMOUNT) revert AmountTooLarge();'), 'DecoderTest.test_header'),
  T('loan-size-limit', 'the largest int128 is allowed', [['amount > MAX_AMOUNT', 'amount >= MAX_AMOUNT']], 'DecoderTest.test_header', /one accepts/),
  T('legs-two', 'two legs at least', gone('if (count < 2) revert TooFewLegs();'), 'DecoderTest.test_header'),
  T('legs-two-limit', 'one leg is too few', [['count < 2', 'count < 1']], 'DecoderTest.test_header'),
  T('leg-missing', 'every leg that is announced is there', gone('if (at >= legs.length) revert PayloadTooShort();'), 'DecoderTest.test_length'),
  T('leg-missing-limit', 'a leg does not start at the end', [['at >= legs.length', 'at > legs.length']], 'DecoderTest.test_length'),
  T('leg-kind-zero', 'leg type zero', [['kind == 0 || ', '']], 'DecoderTest.test_legs'),
  T('leg-kind-high', 'leg types above four', [[' || kind > LEG_V4', '']], 'DecoderTest.test_legs'),
  T('leg-size', 'every leg is complete', gone('if (next > legs.length) revert PayloadTooShort();'), 'DecoderTest.test_length'),
  T('leg-size-limit', 'the last leg may end at the end', [['next > legs.length', 'next >= legs.length']], 'DecoderTest.test_length', /one accepts/),
  T('leg-token', 'the output token is not zero', gone('if (tokenOut == address(0)) revert ZeroToken();'), 'DecoderTest.test_legs'),
  T('leg-same', 'a leg changes the token', gone('if (tokenOut == tokenIn) revert SameToken();'), 'DecoderTest.test_legs'),
  T('leg-v4-fee', 'no dynamic fee in V4', gone('if (fee > MAX_V4_FEE) revert BadFee();'), 'DecoderTest.test_fees'),
  T('leg-v4-fee-limit', 'the highest V4 fee is allowed', [['fee > MAX_V4_FEE', 'fee >= MAX_V4_FEE']], 'DecoderTest.test_fees', /one accepts/),
  T('leg-spacing-zero', 'the tick spacing is not zero', [['spacing == 0 || ', '']], 'DecoderTest.test_fees'),
  T('leg-spacing-high', 'the tick spacing is not too high', [[' || spacing > MAX_TICK_SPACING', '']], 'DecoderTest.test_fees'),
  T('leg-spacing-limit', 'the highest tick spacing is allowed', [['spacing > MAX_TICK_SPACING', 'spacing >= MAX_TICK_SPACING']], 'DecoderTest.test_fees', /one accepts/),
  T('leg-pool', 'the pool is not zero', gone('if (pool == address(0)) revert ZeroPool();'), 'DecoderTest.test_legs'),
  T('leg-v2-fee', 'the fee of a pair is below 100%', gone('if (fee >= 10_000) revert BadFee();'), 'DecoderTest.test_fees'),
  T('leg-v2-fee-limit', 'a fee of 100% is too much', [['fee >= 10_000', 'fee > 10_000']], 'DecoderTest.test_fees'),
  T('legs-end', 'nothing behind the last leg', gone('if (at != legs.length) revert PayloadTooLong();'), 'DecoderTest.test_length'),
  T('route-closed', 'the route ends in the loan token', gone('if (tokenIn != token) revert RouteNotClosed();'), 'DecoderTest.test_legs'),
];

/// Mutants that also run on the cached fork: real Morpho, PoolManager and pools. At least one for each callback, and
/// for what the mocks only imitate: price limits, directions and the count of open deltas. [id, test, how it must fail]
const gapA = (source) => `RealPoolsTest.test_gapA_${source}`;
export const onFork = [
  ['caller', 'RealCallbacksTest.test_uniswapV3Callback', REASON],
  ['caller', 'RealCallbacksTest.test_pancakeV3Callback', REASON],
  ['caller', 'RealCallbacksTest.test_morphoCallback', REASON],
  ['stage', 'RealCallbacksTest.test_unlockCallback_loan', REASON],
  ['stage', 'RealCallbacksTest.test_unlockCallback_leg', REASON],
  ['settle-paid', 'RealCallbacksTest.test_shortPaymentToPoolManager', REASON],
  ['covered-morpho', 'RealPoolsTest.test_gapA_next_morpho', REASON],
  ['covered-v4', 'RealPoolsTest.test_gapA_next_v4', REASON],
  ['profit', gapA('morpho'), REASON],
  ['limit-min', 'RealPoolsTest.test_gapB_v4', REASON],
  ['limit-max', gapA('morpho'), REASON],
  ['limit-v3-side', gapA('morpho'), REASON],
  ['limit-v4-side', 'RealPoolsTest.test_gapB_v4', REASON],
  ['direction-v3', gapA('morpho'), REASON],
  ['direction-v2', 'RealPoolsTest.test_gapC_morpho', REASON],
  ['direction-v4', 'RealPoolsTest.test_gapD_v4First_v4', REASON],
  ['direction-v4-delta', 'RealPoolsTest.test_gapD_v4First_morpho', REASON],
  ['credit-take', gapA('v4'), REASON],
  ['credit-settle', 'RealPoolsTest.test_gapB_v4', REASON],
  ['credit-end-amount', 'RealPoolsTest.test_gapB_v4', REASON],
];
