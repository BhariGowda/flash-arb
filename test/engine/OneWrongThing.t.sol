// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {EngineBase} from "./EngineBase.sol";
import {Caller, ICallbacks, MockToken, MockV3Pool} from "./Mocks.sol";

/// Attacks in which everything is right but one thing, for each of the five ways into a callback. If two things were
/// wrong, an earlier check would catch the attack and hide that a later one is missing.
///
/// way 0: the V3 callback, 1: the Pancake callback, 2: a Morpho loan, 3: a V4 loan, 4: a V4 leg of a Morpho loan
contract OneWrongThingTest is EngineBase {
    Caller none;

    function _wayRoute(uint256 way) internal view returns (bytes memory) {
        if (way == 0) return _route(MORPHO_LOAN, 1, 2);
        if (way == 1) return _route(MORPHO_LOAN, 2, 1);
        if (way == 2) return _route(MORPHO_LOAN, 1, 2);
        if (way == 3) return _route(V4_LOAN, 1, 2);
        return _route(MORPHO_LOAN, 4, 1);
    }

    function _legsOf(uint256 way) internal view returns (bytes memory) {
        if (way == 4) return _buy(4);
        return way == 1 ? bytes.concat(_buy(2), _sell(1)) : bytes.concat(_buy(1), _sell(2));
    }

    function _rightCaller(uint256 way) internal view returns (address) {
        return [address(v3), address(cake), address(morpho), address(manager), address(manager)][way];
    }

    /// The call that the engine waits for in this way, right in everything.
    function _rightCall(uint256 way, uint256 callback) internal view returns (bytes memory) {
        int256 x = int256(LOAN);
        (int256 d0, int256 d1) = address(a) < address(b) ? (x, -2 * x) : (-2 * x, x);
        if (callback == 0) return abi.encodeCall(ICallbacks.uniswapV3SwapCallback, (d0, d1, ""));
        if (callback == 1) return abi.encodeCall(ICallbacks.pancakeV3SwapCallback, (d0, d1, ""));
        if (callback == 2) return abi.encodeCall(ICallbacks.onMorphoFlashLoan, (LOAN, _legsOf(way)));
        return abi.encodeCall(ICallbacks.unlockCallback, (_legsOf(way)));
    }

    /// `target.data` runs from a stranger at the moment when the engine waits for the callback of this way.
    function _inject(uint256 way, address target, bytes memory data) internal {
        if (way < 2) MockV3Pool(_rightCaller(way)).setCalls(attacker, none, target, data);
        else if (way == 2) a.setHook(attacker, target, data, address(morpho), address(engine));
        else manager.setCalls(attacker, none, target, data);
    }

    /// The attack inside the trade fails with `reason`, and the trade ends as it does without the attack.
    function _injected(uint256 way, address target, bytes memory data, bytes4 reason) internal {
        uint256 snap = vm.snapshotState();
        _run(_wayRoute(way));
        uint256[36] memory clean = _state();
        vm.revertToState(snap);
        _inject(way, target, data);
        _survives(_wayRoute(way));
        assertEq(attacker.calls(), 1, "the attack did not run once");
        assertFalse(attacker.ok(), "the attack must fail");
        assertEq(attacker.ret(), abi.encodeWithSelector(reason), "attack revert reason");
        _assertState(clean);
        vm.revertToState(snap);
    }

    function _relayed(address, bytes memory data) internal view returns (bytes memory) {
        return abi.encodeCall(MockV3Pool.relay, (address(engine), data)); // the lenders have the same function
    }

    /// The owner is a wrong caller too.
    function relay(address to, bytes calldata data) external {
        (bool ok, bytes memory ret) = to.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    /// The trade fails with `reason` and nobody has more or less than before. Then everybody behaves again, so the
    /// fault of this case cannot be what stops the next one.
    function _wrong(uint256 way, bytes memory reason) internal {
        uint256[36] memory s = _state();
        _fails(_wayRoute(way), reason);
        _assertState(s);
        v3.behave();
        cake.behave();
        morpho.behave();
        manager.behave();
    }

    // ------------------------------------------------------------ right stage, right content, wrong caller

    function test_wrongCaller() public {
        for (uint256 way; way < 5; ++way) {
            bytes memory data = _rightCall(way, way == 4 ? 3 : way);
            _injected(way, address(engine), data, FlashEngine.WrongCaller.selector);
            address[5] memory via = [address(v3), address(cake), address(morpho), address(manager), address(this)];
            for (uint256 i; i < 5; ++i) {
                if (via[i] == _rightCaller(way)) continue;
                _injected(way, via[i], _relayed(via[i], data), FlashEngine.WrongCaller.selector);
            }
        }
    }

    // ------------------------------------------------------------ right caller, right content, wrong callback

    function test_wrongStage() public {
        for (uint256 way; way < 5; ++way) {
            address caller = _rightCaller(way);
            for (uint256 callback; callback < 4; ++callback) {
                if (callback == (way == 4 ? 3 : way)) continue;
                _injected(way, caller, _relayed(caller, _rightCall(way, callback)), FlashEngine.WrongStage.selector);
            }
        }
    }

    /// The right call from the right caller a second time, from inside the first payment of the callback.
    /// The first leg is a V2 pair, so no other expectation is set in between.
    function test_secondCallInsideTheFirst() public {
        uint256 snap = vm.snapshotState();
        bytes memory legs = bytes.concat(_buy(3), _sell(2));
        for (uint8 source = 1; source <= 2; ++source) {
            address lender = source == 1 ? address(morpho) : address(manager);
            bytes memory again = source == 1
                ? abi.encodeCall(ICallbacks.onMorphoFlashLoan, (LOAN, legs))
                : abi.encodeCall(ICallbacks.unlockCallback, (legs));
            _run(_route(source, 3, 2));
            uint256[36] memory clean = _state();
            vm.revertToState(snap);
            a.setHook(attacker, lender, _relayed(lender, again), address(engine), address(buyPair));
            _survives(_route(source, 3, 2));
            assertEq(attacker.calls(), 1, "the attack did not run once");
            assertEq(attacker.ret(), _err(FlashEngine.WrongStage.selector), "attack revert reason");
            _assertState(clean);
            vm.revertToState(snap);
        }
        // and for the payments to a V3 pool, a Pancake pool and to PoolManager for a V4 leg
        for (uint256 way; way < 5; way += way == 1 ? 3 : 1) {
            address caller = _rightCaller(way);
            _run(_wayRoute(way));
            uint256[36] memory clean = _state();
            vm.revertToState(snap);
            a.setHook(attacker, caller, _relayed(caller, _rightCall(way, way == 4 ? 3 : way)), address(engine), caller);
            _survives(_wayRoute(way));
            assertEq(attacker.calls(), 1, "the attack did not run once");
            assertEq(attacker.ret(), _err(FlashEngine.WrongStage.selector), "attack revert reason");
            _assertState(clean);
            vm.revertToState(snap);
        }
    }

    // ------------------------------------------------------------ right caller, wrong token

    /// The pool asks for the token that it should pay, and the other way round. The numbers are right.
    function test_wrongToken_asked() public {
        int256 x = int256(LOAN);
        for (uint256 order; order < 2; ++order) {
            _deploy(order == 0);
            v3.setChecks(false);
            cake.setChecks(false);
            for (uint256 way; way < 2; ++way) {
                MockV3Pool(_rightCaller(way)).setAmounts(-2 * x, x, -2 * x);
                _wrong(way, _err(FlashEngine.WrongInput.selector));
            }
            manager.setAmounts(2 * x, -x);
            _wrong(4, _err(FlashEngine.WrongInput.selector));
        }
    }

    /// The right number of the wrong token arrives.
    function test_wrongToken_received() public {
        for (uint256 order; order < 2; ++order) {
            _deploy(order == 0);
            bytes memory noA = _err(FlashEngine.InexactTransfer.selector, address(a));
            bytes memory noB = _err(FlashEngine.InexactTransfer.selector, address(b));
            morpho.setToken(address(b));
            _wrong(2, noA);
            manager.setToken(address(b));
            _wrong(3, noA);
            manager.setToken(address(a));
            _wrong(4, noB);
            v3.setChecks(false);
            cake.setChecks(false);
            v3.setOutToken(address(a));
            _wrong(0, noB);
            cake.setOutToken(address(a));
            _wrong(1, noB);
        }
    }

    // ------------------------------------------------------------ right token, wrong amount or sign

    function test_wrongAmount() public {
        int256 x = int256(LOAN);
        int256[5] memory input = [x - 1, x + 1, -x, int256(0), int256(1)];
        for (uint256 order; order < 2; ++order) {
            _deploy(order == 0);
            v3.setChecks(false);
            cake.setChecks(false);
            for (uint256 i; i < 5; ++i) {
                for (uint256 way; way < 2; ++way) {
                    MockV3Pool(_rightCaller(way)).setAmounts(input[i], -2 * x, -2 * x);
                    _wrong(way, _err(FlashEngine.WrongInput.selector));
                }
                manager.setAmounts(-input[i], 2 * x);
                _wrong(4, _err(FlashEngine.WrongInput.selector));
                if (input[i] > 0) {
                    morpho.set(1, uint256(input[i]), "", false, false);
                    _wrong(2, _err(FlashEngine.WrongInput.selector));
                }
            }
        }
    }

    /// The input is right, and the output is zero or something else to pay.
    function test_wrongOutputSign() public {
        int256 x = int256(LOAN);
        for (uint256 order; order < 2; ++order) {
            _deploy(order == 0);
            v3.setChecks(false);
            cake.setChecks(false);
            for (int256 wrong; wrong < 2; ++wrong) {
                for (uint256 way; way < 2; ++way) {
                    MockV3Pool(_rightCaller(way)).setAmounts(x, wrong, -2 * x); // in the callback
                    _wrong(way, _err(FlashEngine.NoOutput.selector));
                    MockV3Pool(_rightCaller(way)).setAmounts(x, -2 * x, wrong); // from swap
                    _wrong(way, _err(FlashEngine.NoOutput.selector));
                }
                manager.setAmounts(-x, -wrong);
                _wrong(4, _err(FlashEngine.NoOutput.selector));
            }
        }
    }

    // ------------------------------------------------------------ right amount, wrong data

    /// One bit, in every byte of the data, with the length unchanged. Then one byte less and one more.
    function test_wrongData() public {
        for (uint256 way = 2; way < 5; ++way) {
            bytes memory legs = _legsOf(way);
            for (uint256 i; i < legs.length + 2; ++i) {
                bytes memory sent = bytes.concat(legs);
                if (i < legs.length) sent[i] ^= 0x01;
                else if (i == legs.length) sent = bytes.concat(legs, hex"00");
                else assembly { mstore(sent, sub(mload(sent), 1)) }
                if (way == 2) morpho.set(1, 0, sent, false, false);
                else manager.setUnlock(1, sent);
                _wrong(way, _err(FlashEngine.WrongData.selector));
            }
        }
        v3.setData(hex"00");
        _wrong(0, _err(FlashEngine.WrongData.selector));
        cake.setData(hex"00");
        _wrong(1, _err(FlashEngine.WrongData.selector));
    }

    // ------------------------------------------------------------ token calls that answer almost right

    /// The engine has one unit from before, so the word that a short answer leaves in memory ends in a one.
    function test_oddAnswersToTransferAndApprove() public {
        a.mint(address(engine), 1);
        uint256[36] memory s = _state();
        bytes memory reason = _err(FlashEngine.TokenCallFailed.selector, address(a));
        MockToken.Mode[3] memory odd = [MockToken.Mode.ShortReturn, MockToken.Mode.RevertsEmpty, MockToken.Mode.RevertsWithOne];
        v3.setChecks(false);
        for (uint256 i; i < 3; ++i) {
            a.setMode(odd[i], address(engine), address(v3));
            _fails(_wayRoute(0), reason);
            a.setMode(MockToken.Mode.Good, address(0), address(0));
            a.setApprove(odd[i], false);
            _fails(_wayRoute(0), reason);
            a.setApprove(MockToken.Mode.Good, false);
            _assertState(s);
        }
    }

    function test_oddAnswersToBalanceOf() public {
        uint256[36] memory s = _state();
        for (uint256 i = 1; i < 3; ++i) {
            a.setRead(MockToken.Read(i));
            _fails(_wayRoute(0), _err(FlashEngine.TokenCallFailed.selector, address(a)));
            _fails(_wayRoute(3), _err(FlashEngine.TokenCallFailed.selector, address(a)));
            _assertState(s);
        }
    }

    // ------------------------------------------------------------ checks that could cover for each other

    struct Paid {
        bytes route;
        MockToken token;
        address to;
    }

    function _paid() internal view returns (Paid[6] memory p) {
        p[0] = Paid(_route(MORPHO_LOAN, 1, 2), a, address(v3));
        p[1] = Paid(_route(MORPHO_LOAN, 2, 1), a, address(cake));
        p[2] = Paid(_route(MORPHO_LOAN, 3, 1), a, address(buyPair));
        p[3] = Paid(_route(MORPHO_LOAN, 1, 4), b, address(manager));
        p[4] = Paid(_route(V4_LOAN, 1, 2), a, address(manager));
        p[5] = Paid(_route(V4_LOAN, 1, 4), b, address(manager));
    }

    /// Nobody but the engine looks at the payment, and it has a unit more than the trade needs.
    function _onlyTheEngineLooks() internal {
        v3.setChecks(false);
        cake.setChecks(false);
        buyPair.setChecks(false);
        manager.setLenient();
        a.mint(address(engine), 10);
        b.mint(address(engine), 10);
    }

    /// What one transfer from the engine does to both sides in this mode: too much (1), too little (-1) or exact (0).
    function _sides(Paid memory p, MockToken.Mode m) internal returns (int256 sender, int256 receiver) {
        uint256 snap = vm.snapshotState();
        p.token.mint(address(engine), 100);
        p.token.setMode(m, address(engine), p.to);
        uint256 s = p.token.balanceOf(address(engine));
        uint256 r = p.token.balanceOf(p.to);
        vm.prank(address(engine));
        p.token.transfer(p.to, 100);
        sender = int256(s) - int256(p.token.balanceOf(address(engine))) - 100;
        receiver = int256(p.token.balanceOf(p.to)) - int256(r) - 100;
        vm.revertToState(snap);
    }

    function _onlyOneSide(Paid memory p, MockToken.Mode m, int256 sender, int256 receiver) internal {
        (int256 x, int256 y) = _sides(p, m);
        assertEq(x, sender, "what the sender paid");
        assertEq(y, receiver, "what the receiver got");
        p.token.setMode(m, address(engine), p.to);
        _fails(p.route, _err(FlashEngine.InexactTransfer.selector, address(p.token)));
        p.token.setMode(MockToken.Mode.Good, address(0), address(0));
    }

    /// The receiver has exactly the amount, so neither its balance nor settle can show the fault.
    function test_onlyTheSenderSideCanSee() public {
        _onlyTheEngineLooks();
        for (uint256 i; i < 6; ++i) {
            _onlyOneSide(_paid()[i], MockToken.Mode.ExtraFromSender, 1, 0);
            _onlyOneSide(_paid()[i], MockToken.Mode.GrowsSender, -1, 0);
        }
    }

    /// The engine paid exactly the amount, so its own balance cannot show the fault. Pools only.
    function test_onlyTheReceiverSideCanSee() public {
        _onlyTheEngineLooks();
        for (uint256 i; i < 3; ++i) {
            _onlyOneSide(_paid()[i], MockToken.Mode.ShortForReceiver, 0, -1);
            _onlyOneSide(_paid()[i], MockToken.Mode.GrowsReceiver, 0, 1);
        }
    }

    /// The same for payments to PoolManager. Its balance is read by settle, and this one lets open deltas pass.
    function test_onlySettleCanSee() public {
        _onlyTheEngineLooks();
        for (uint256 i = 3; i < 6; ++i) {
            _onlyOneSide(_paid()[i], MockToken.Mode.ShortForReceiver, 0, -1);
            _onlyOneSide(_paid()[i], MockToken.Mode.GrowsReceiver, 0, 1);
        }
    }

    /// No unlock callback for the loan, and a minimum profit of zero. Nothing moved, so every balance is right.
    function test_onlyTheCallbackCheckCanSee_v4Loan() public {
        manager.setUnlock(0, "");
        uint256[36] memory s = _state();
        _fails(_payload(V4_LOAN, address(a), LOAN, 0, _buy(1), _sell(2)), _err(FlashEngine.CallbackMissing.selector));
        _assertState(s);
    }

    /// A first leg in V4 claims an output without a callback, and the engine has that much of the token from before.
    /// The next leg sets its own expectation, so the check after the loan finds nothing. Only the one after the leg can.
    function test_onlyTheCallbackCheckCanSee_v4Leg() public {
        manager.setUnlock(0, "");
        manager.setUnlockResult(2 * LOAN);
        b.mint(address(engine), 2 * LOAN);
        uint256[36] memory s = _state();
        _fails(_route(MORPHO_LOAN, 4, 1), _err(FlashEngine.CallbackMissing.selector));
        _assertState(s);
    }

    /// The same in the last leg. Here three checks can see it: the one after the leg, the one after the loan, because
    /// the expectation is still there, and the minimum profit, because nothing of the output arrived.
    function test_v4LegWithoutCallback_last() public {
        manager.setUnlock(0, "");
        manager.setUnlockResult(LOAN + 7);
        a.mint(address(engine), 5 * LOAN); // enough to pay Morpho back from old money
        uint256[36] memory s = _state();
        _fails(_payload(MORPHO_LOAN, address(a), LOAN, 0, _buy(1), _sell(4)), _err(FlashEngine.CallbackMissing.selector));
        _assertState(s);
    }
}
