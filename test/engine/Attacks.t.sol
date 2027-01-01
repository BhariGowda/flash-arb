// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {PoolKey} from "../../src/engine/Interfaces.sol";
import {EngineBase} from "./EngineBase.sol";
import {Caller, ICallbacks, MockManager, MockToken, MockV3Pool} from "./Mocks.sol";

/// Every test either reverts as a whole, and then all balances and allowances are compared before and after, or the
/// trade goes through, and then they are compared with the same trade without the attack.
contract AttacksTest is EngineBase {
    Caller none;

    function _callback(uint256 i) internal view returns (bytes memory) {
        int256 x = int256(LOAN);
        bool up = address(a) < address(b);
        (int256 d0, int256 d1) = up ? (x, -2 * x) : (-2 * x, x);
        bytes memory legs = bytes.concat(_buy(1), _sell(2));
        if (i == 0) return abi.encodeCall(ICallbacks.uniswapV3SwapCallback, (d0, d1, ""));
        if (i == 1) return abi.encodeCall(ICallbacks.pancakeV3SwapCallback, (d0, d1, ""));
        if (i == 2) return abi.encodeCall(ICallbacks.unlockCallback, (legs));
        return abi.encodeCall(ICallbacks.onMorphoFlashLoan, (LOAN, legs));
    }

    function _attackerGot(bytes4 reason) internal view {
        assertGt(attacker.calls(), 0, "the attack did not run");
        assertFalse(attacker.ok(), "the attack must fail");
        assertEq(attacker.ret(), abi.encodeWithSelector(reason), "attack revert reason");
    }

    /// Every attack starts from the same state. Otherwise an earlier attack that is still set up would run again and
    /// write its result over the one that this is about.
    function _attack(bytes memory payload, function() internal setUpAttack, bytes4 reason) internal {
        uint256 snap = vm.snapshotState();
        _sameAsCleanRun(payload, setUpAttack);
        _attackerGot(reason);
        vm.revertToState(snap);
    }

    // ------------------------------------------------------------ strangers

    function test_strangerBeforeAndAfter() public {
        a.mint(address(engine), 5e18);
        b.mint(address(engine), 5e18);
        uint256[36] memory s = _state();
        for (uint256 round; round < 2; ++round) {
            for (uint256 i; i < 4; ++i) {
                attacker.go(address(engine), _callback(i));
                _attackerGot(FlashEngine.WrongStage.selector);
            }
            attacker.go(address(engine), bytes.concat(FlashEngine.execute.selector, _route(MORPHO_LOAN, 1, 2)));
            _attackerGot(FlashEngine.NotOwner.selector);
            _assertState(s);
            if (round == 0) _run(_route(MORPHO_LOAN, 1, 2));
            s = _state();
        }
    }

    function test_strangerWhileAPoolCallbackIsExpected() public {
        for (uint256 i; i < 4; ++i) {
            _attack(
                _route(MORPHO_LOAN, 1, 2),
                i == 0 ? _hit0 : i == 1 ? _hit1 : i == 2 ? _hit2 : _hit3,
                i == 0 ? FlashEngine.WrongCaller.selector : FlashEngine.WrongStage.selector
            );
        }
    }

    function _hit0() internal { v3.setCalls(attacker, none, address(engine), _callback(0)); }
    function _hit1() internal { v3.setCalls(attacker, none, address(engine), _callback(1)); }
    function _hit2() internal { v3.setCalls(attacker, none, address(engine), _callback(2)); }
    function _hit3() internal { v3.setCalls(attacker, none, address(engine), _callback(3)); }

    function test_strangerWhilePancakeCallbackIsExpected() public {
        _attack(_route(V4_LOAN, 2, 1), _hitCake, FlashEngine.WrongCaller.selector);
    }

    function _hitCake() internal { cake.setCalls(attacker, none, address(engine), _callback(1)); }

    function test_strangerWhileTheLoanIsOnItsWay() public {
        _attack(_route(MORPHO_LOAN, 1, 2), _hitMorpho, FlashEngine.WrongCaller.selector);
        _attack(_route(V4_LOAN, 1, 2), _hitUnlock, FlashEngine.WrongCaller.selector);
        _attack(_route(MORPHO_LOAN, 1, 4), _hitUnlockLeg, FlashEngine.WrongCaller.selector);
    }

    function _hitMorpho() internal { a.setHook(attacker, address(engine), _callback(3), address(morpho), address(engine)); }
    function _hitUnlock() internal { manager.setCalls(attacker, none, address(engine), _callback(2)); }
    function _hitUnlockLeg() internal {
        manager.setCalls(attacker, none, address(engine), abi.encodeCall(ICallbacks.unlockCallback, (_sell(4))));
    }

    /// After a callback is used up, the same call finds nothing, also from the right contract.
    function test_lateCallbacks() public {
        _attack(_route(MORPHO_LOAN, 1, 2), _late1, FlashEngine.WrongStage.selector);
        _attack(_route(MORPHO_LOAN, 1, 2), _late2, FlashEngine.WrongStage.selector);
        _attack(_route(V4_LOAN, 1, 2), _late3, FlashEngine.WrongStage.selector);
        _attack(_route(MORPHO_LOAN, 1, 2), _nested, FlashEngine.WrongStage.selector);
    }

    function _relay(uint256 i) private view returns (bytes memory) {
        return abi.encodeCall(MockV3Pool.relay, (address(engine), _callback(i)));
    }
    /// pool one again, inside the swap of pool two, which waits for its own callback
    function _late1() internal { cake.setCalls(attacker, none, address(v3), _relay(0)); }
    /// pool one again, right after its callback
    function _late2() internal { v3.setCalls(none, attacker, address(v3), _relay(0)); }
    function _late3() internal { manager.setCalls(none, attacker, address(engine), _callback(2)); }
    /// pool one again, from inside the payment that the callback makes
    function _nested() internal { a.setHook(attacker, address(v3), _relay(0), address(engine), address(v3)); }

    function test_repeatedCallbackReverts() public {
        uint256[36] memory s = _state();
        uint256 snap = vm.snapshotState();
        v3.setCallbacks(2);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongStage.selector));
        vm.revertToState(snap);
        morpho.set(2, 0, "", false, false);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongStage.selector));
        manager.setUnlock(2, "");
        _fails(_route(V4_LOAN, 1, 2), _err(FlashEngine.WrongStage.selector));
        _assertState(s);
    }

    function test_missingCallbackReverts() public nothingMoves {
        v3.setChecks(false);
        v3.setCallbacks(0);
        _fails(_route(V4_LOAN, 1, 2), _err(FlashEngine.CallbackMissing.selector));
        morpho.set(0, 0, "", false, true);
        _fails(_route(MORPHO_LOAN, 2, 2), _err(FlashEngine.CallbackMissing.selector));
        manager.setUnlock(0, "");
        _fails(_route(V4_LOAN, 2, 2), _err(FlashEngine.CallbackMissing.selector));
        morpho.set(1, 0, "", false, false);
        _fails(_route(MORPHO_LOAN, 2, 4), _err(FlashEngine.CallbackMissing.selector));
    }

    // ------------------------------------------------------------ callbacks with the wrong content

    function test_wrongCallbackName() public nothingMoves {
        v3.setSelector(ICallbacks.pancakeV3SwapCallback.selector);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongStage.selector));
        cake.setSelector(ICallbacks.uniswapV3SwapCallback.selector);
        _fails(_route(MORPHO_LOAN, 2, 2), _err(FlashEngine.WrongStage.selector));
    }

    function test_forgedData() public nothingMoves {
        v3.setData(hex"01");
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongData.selector));
        // the same route with the second pool replaced
        bytes memory other = bytes.concat(_buy(2), _v3(address(attacker), address(a)));
        morpho.set(1, 0, other, false, false);
        _fails(_route(MORPHO_LOAN, 2, 2), _err(FlashEngine.WrongData.selector));
        manager.setUnlock(1, other);
        _fails(_route(V4_LOAN, 2, 2), _err(FlashEngine.WrongData.selector));
        morpho.set(1, 0, "", false, false);
        manager.setUnlock(1, _v4(address(a), 500, 1));
        _fails(_route(MORPHO_LOAN, 2, 4), _err(FlashEngine.WrongData.selector));
    }

    function test_wrongPoolInput() public nothingMoves {
        v3.setChecks(false);
        int256 x = int256(LOAN);
        int256[6] memory bad = [x - 1, x + 1, -x, int256(0), type(int256).max, type(int256).min];
        for (uint256 i; i < 6; ++i) {
            v3.setAmounts(bad[i], -2 * x, -2 * x);
            _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongInput.selector));
        }
    }

    function test_wrongPoolOutput() public nothingMoves {
        int256 x = int256(LOAN);
        v3.setAmounts(x, 0, -2 * x);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.NoOutput.selector));
        v3.setAmounts(x, 2 * x, -2 * x);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.NoOutput.selector));
        v3.setAmounts(x, -2 * x, 0);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.NoOutput.selector));
        v3.setAmounts(x, -2 * x, 2 * x);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.NoOutput.selector));
        v3.setAmounts(x, -2 * x, -2 * x - 1); // reports more than it sent
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.InexactTransfer.selector, address(b)));
        v3.setAmounts(x, -2 * x, -int256(2 ** 127));
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.AmountTooLarge.selector));
        v3.setAmounts(x, -2 * x, -int256(2 ** 127 - 1)); // the largest that is allowed, so the next check finds it
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.InexactTransfer.selector, address(b)));
        v3.setAmounts(x, -2 * x, type(int256).min);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.AmountTooLarge.selector));
    }

    function test_wrongV4Amounts() public nothingMoves {
        int256 x = int256(LOAN);
        for (uint8 source = 1; source <= 2; ++source) {
            int256[5] memory input = [-x + 1, -x - 1, x, int256(0), int256(type(int128).min)];
            for (uint256 i; i < 5; ++i) {
                manager.setAmounts(input[i], 2 * x);
                _fails(_route(source, 4, 1), _err(FlashEngine.WrongInput.selector));
            }
            int256[3] memory output = [int256(0), -2 * x, int256(type(int128).min)];
            for (uint256 i; i < 3; ++i) {
                manager.setAmounts(-x, output[i]);
                _fails(_route(source, 4, 1), _err(FlashEngine.NoOutput.selector));
            }
        }
    }

    function test_wrongMorphoAmount() public nothingMoves {
        morpho.set(1, LOAN + 1, "", false, false);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongInput.selector));
        morpho.set(1, LOAN - 1, "", false, false);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.WrongInput.selector));
    }

    function test_deadV2Pair() public nothingMoves {
        // one unit in gives nothing out
        bytes memory p = _payload(MORPHO_LOAN, address(a), 1, 0, _v2(address(buyPair), address(b), 9_999), _sell(1));
        _fails(p, _err(FlashEngine.NoOutput.selector));
    }

    // ------------------------------------------------------------ V4 keys

    /// A payload names two tokens, a fee and a spacing. A pool with a hook or a dynamic fee has another key.
    function test_v4KeysThatDoNotExist() public nothingMoves {
        PoolKey memory k = _key();
        (k.fee, k.hooks) = (500, address(0xBEEF));
        manager.addPool(k);
        (k.fee, k.hooks) = (0x800000, address(0));
        manager.addPool(k);
        bytes memory missing = _err(MockManager.PoolNotInitialized.selector);
        _fails(_payload(V4_LOAN, address(a), LOAN, 1, _v4(address(b), 500, 1), _sell(1)), missing);
        _fails(_payload(V4_LOAN, address(a), LOAN, 1, _v4(address(b), 100, 2), _sell(1)), missing);
        _fails(_payload(V4_LOAN, address(a), LOAN, 1, _v4(address(b), 0x800000, 1), _sell(1)), _err(FlashEngine.BadFee.selector));
        bytes memory hooked = abi.encodePacked(_v4(address(b), 500, 1), address(0xBEEF));
        _fails(_payload(V4_LOAN, address(a), LOAN, 1, hooked, _sell(1)), abi.encodeWithSelector(FlashEngine.UnknownLeg.selector, 0));
    }

    // ------------------------------------------------------------ reentrancy

    function reenter() external {
        _run(_route(V4_LOAN, 1, 2));
    }

    function test_ownerCannotReenter() public {
        _attack(_route(MORPHO_LOAN, 1, 2), _reenterFromToken, FlashEngine.Reentered.selector);
        _attack(_route(V4_LOAN, 1, 2), _reenterFromPool, FlashEngine.Reentered.selector);
        _attack(_route(V4_LOAN, 1, 2), _reenterFromPayout, FlashEngine.Reentered.selector);
    }

    function _reenterFromToken() internal { a.setHook(attacker, address(this), abi.encodeCall(this.reenter, ()), address(0), address(v3)); }
    function _reenterFromPool() internal { v3.setCalls(attacker, none, address(this), abi.encodeCall(this.reenter, ())); }
    function _reenterFromPayout() internal { a.setHook(attacker, address(this), abi.encodeCall(this.reenter, ()), address(engine), address(this)); }

    // ------------------------------------------------------------ losses and allowances

    function test_oldBalanceCannotHideALoss() public {
        a.mint(address(engine), 1e24);
        b.mint(address(engine), 1e24);
        uint256[36] memory s = _state();
        for (uint8 source = 1; source <= 2; ++source) {
            // bought where it is expensive, sold where it is cheap
            bytes memory p = _payload(source, address(a), LOAN, 0, _v2(address(sellPair), address(b), 30), _v2(address(buyPair), address(a), 30));
            uint256 mid = LOAN * 997 * 2e27 / (1.02e27 * 1000 + LOAN * 997);
            uint256 out = mid * 997 * 1e27 / (2e27 * 1000 + mid * 997);
            _fails(p, abi.encodeWithSelector(FlashEngine.LoanNotCovered.selector, out, LOAN));
            p = _payload(source, address(a), LOAN, PROFIT + 1, _buy(1), _sell(2));
            _fails(p, abi.encodeWithSelector(FlashEngine.Unprofitable.selector, 1e24 + PROFIT, 1e24 + PROFIT + 1));
        }
        _assertState(s);
    }

    function test_approvalLeftFromBefore() public {
        a.forceAllowance(address(engine), address(morpho), 5);
        assertEq(_run(_route(MORPHO_LOAN, 1, 2)), PROFIT);
        assertEq(a.allowance(address(engine), address(morpho)), 0);
    }

    function test_allowanceThatIsNotUsedUpReverts() public nothingMoves {
        a.setApprove(MockToken.Mode.Good, true);
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.AllowanceLeft.selector));
    }

    // ------------------------------------------------------------ every payment, every way to fail

    struct Payment {
        uint8 source;
        uint256 buy;
        uint256 sell;
        MockToken token;
        address to;
    }

    function _payments() internal view returns (Payment[9] memory p) {
        p[0] = Payment(1, 1, 2, a, address(v3)); // uniswapV3SwapCallback
        p[1] = Payment(1, 2, 1, a, address(cake)); // pancakeV3SwapCallback
        p[2] = Payment(1, 3, 1, a, address(buyPair)); // V2 pair
        p[3] = Payment(1, 1, 4, b, address(manager)); // unlockCallback for a V4 leg
        p[4] = Payment(2, 1, 2, a, address(manager)); // unlockCallback repays a V4 loan
        p[5] = Payment(2, 1, 4, b, address(manager)); // unlockCallback pays a V4 leg in a V4 loan
        p[6] = Payment(2, 4, 1, b, address(v3)); // the second pool, after a V4 leg
        p[7] = Payment(1, 1, 2, a, address(this)); // the owner
        p[8] = Payment(2, 4, 4, a, address(this));
    }

    /// The mock pools do not check their payment here, so it is the engine that finds the problem.
    function test_failedPayments() public {
        v3.setChecks(false);
        cake.setChecks(false);
        buyPair.setChecks(false);
        // so that a token can take a unit more than the trade moves
        a.mint(address(engine), 10);
        b.mint(address(engine), 10);
        uint256[36] memory s = _state();
        Payment[9] memory all = _payments();
        for (uint256 i; i < 9; ++i) {
            Payment memory p = all[i];
            for (uint256 m = 2; m <= 9; ++m) {
                if (m == uint256(MockToken.Mode.ExtraFromSender) && p.to == address(this)) continue; // it sends everything, so there is no unit more
                p.token.setMode(MockToken.Mode(m), address(engine), p.to);
                bytes4 why = m <= 4 ? FlashEngine.TokenCallFailed.selector : FlashEngine.InexactTransfer.selector;
                _fails(_route(p.source, p.buy, p.sell), _err(why, address(p.token)));
                _assertState(s);
            }
            p.token.setMode(MockToken.Mode.Good, address(0), address(0));
            assertGt(this.tryRun(_route(p.source, p.buy, p.sell)), 0); // the same trade works with a good token
        }
    }

    /// Runs and undoes, so that the next case starts from the same state.
    function tryRun(bytes calldata p) external returns (uint256 profit) {
        uint256 snap = vm.snapshotState();
        profit = _run(p);
        vm.revertToState(snap);
    }

    /// The token loses its code in the middle of the trade, just before the payment. Each case starts from a snapshot,
    /// because vm.etch is not undone by a revert.
    function test_tokenWithoutCode() public {
        _vanish(address(v3), a, _route(MORPHO_LOAN, 1, 2), _err(FlashEngine.TokenCallFailed.selector, address(a)));
        _vanish(address(cake), a, _route(MORPHO_LOAN, 2, 1), _err(FlashEngine.TokenCallFailed.selector, address(a)));
        // PoolManager reads the balance first, in sync, and its own call fails without a reason
        _vanish(address(manager), b, _route(MORPHO_LOAN, 1, 4), "");
        _vanish(address(manager), b, _route(V4_LOAN, 1, 4), "");
        _vanish(address(manager), a, _route(V4_LOAN, 4, 1), _err(FlashEngine.TokenCallFailed.selector, address(a)));
        bytes memory p = _payload(V4_LOAN, address(0xdead), LOAN, 1, _buy(1), _v3(address(v3), address(0xdead)));
        _fails(p, _err(FlashEngine.TokenCallFailed.selector, address(0xdead))); // never had any
    }

    function _vanish(address pool, MockToken token, bytes memory p, bytes memory why) internal {
        uint256 snap = vm.snapshotState();
        uint256[36] memory s = _state();
        MockV3Pool(pool).setEtch(address(token)); // PoolManager's mock has the same function
        assertGt(address(token).code.length, 0, "there is code at the start");
        _fails(p, why);
        assertEq(address(token).code.length, 0, "the code went away during the trade");
        _assertState(s);
        vm.revertToState(snap);
    }

    function test_failedRepaymentToMorpho() public nothingMoves {
        bytes memory p = _route(MORPHO_LOAN, 1, 2);
        a.setApprove(MockToken.Mode.Reverts, false);
        _fails(p, _err(FlashEngine.TokenCallFailed.selector, address(a)));
        a.setApprove(MockToken.Mode.ReturnsFalse, false);
        _fails(p, _err(FlashEngine.TokenCallFailed.selector, address(a)));
        a.setApprove(MockToken.Mode.ReturnsGarbage, false);
        _fails(p, _err(FlashEngine.TokenCallFailed.selector, address(a)));
        a.setApprove(MockToken.Mode.MovesNothing, false); // says yes and sets nothing, so Morpho cannot pull
        _fails(p, abi.encodeWithSignature("Error(string)", "token call failed"));
    }

    /// Tokens on their way in: the loan, and the output of every kind of pool.
    function test_inexactArrivals() public {
        uint256[36] memory s = _state();
        address[4] memory from = [address(morpho), address(manager), address(v3), address(sellPair)];
        for (uint256 i; i < 4; ++i) {
            MockToken t = i == 2 ? b : a;
            bytes memory p = _payload(i == 1 ? V4_LOAN : MORPHO_LOAN, address(a), LOAN, 1, _buy(1), _sell(i == 3 ? 3 : 2));
            MockToken.Mode[3] memory m = [MockToken.Mode.ShortForReceiver, MockToken.Mode.GrowsReceiver, MockToken.Mode.MovesNothing];
            for (uint256 j; j < 3; ++j) {
                t.setMode(m[j], from[i], address(engine));
                _fails(p, _err(FlashEngine.InexactTransfer.selector, address(t)));
            }
            t.setMode(MockToken.Mode.Good, address(0), address(0));
        }
        v3.setShortOutput();
        _fails(_route(MORPHO_LOAN, 1, 2), _err(FlashEngine.InexactTransfer.selector, address(b)));
        morpho.set(1, 0, "", true, false);
        _fails(_route(MORPHO_LOAN, 2, 2), _err(FlashEngine.InexactTransfer.selector, address(a)));
        _assertState(s);
    }
}
