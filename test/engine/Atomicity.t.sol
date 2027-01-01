// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {EngineBase, Payloads} from "./EngineBase.sol";
import {ICallbacks, MockToken} from "./Mocks.sol";

/// Only for tests, never for the benchmark: the same engine with a window on its transient slots.
contract EngineHarness is FlashEngine {
    constructor(address morpho_, address manager_) FlashEngine(morpho_, manager_) {}

    function slots() external view returns (uint256[6] memory s) {
        for (uint256 i; i < 6; ++i) {
            assembly {
                mstore(add(s, mul(32, i)), tload(i))
            }
        }
    }

    function slotNumbers() external pure returns (uint256 x) {
        assembly {
            x := or(or(or(lock.slot, shl(8, expected.slot)), shl(16, expectedToken.slot)), shl(24, expectedAmount.slot))
            x := or(x, or(shl(32, expectedData.slot), shl(40, startBalance.slot)))
        }
    }
}

/// Owns the engine and does everything in one call, so in one transaction.
contract Helper {
    EngineHarness public immutable engine;

    constructor(address morpho, address manager) {
        engine = new EngineHarness(morpho, manager);
    }

    function _try(bytes calldata p) private returns (bool ok, bytes memory ret) {
        return address(engine).call(bytes.concat(FlashEngine.execute.selector, p));
    }

    function _clean(string memory when) private view {
        uint256[6] memory s = engine.slots();
        for (uint256 i; i < 6; ++i) require(s[i] == 0, when);
    }

    function badThenGood(bytes calldata bad, bytes calldata good) external returns (bytes memory reason, uint256 profit) {
        _clean("before");
        bool ok;
        (ok, reason) = _try(bad);
        require(!ok, "the first one must fail");
        _clean("after the failure");
        bytes memory ret;
        (ok, ret) = _try(good);
        require(ok, "the second one must work");
        _clean("after the good one");
        profit = abi.decode(ret, (uint256));
    }

    function twice(bytes calldata first, bytes calldata second) external returns (uint256, uint256) {
        (bool ok1, bytes memory r1) = _try(first);
        require(ok1, "first");
        _clean("after the first");
        (bool ok2, bytes memory r2) = _try(second);
        require(ok2, "second");
        _clean("after the second");
        return (abi.decode(r1, (uint256)), abi.decode(r2, (uint256)));
    }

    uint256 public busy; // how many slots were in use in the middle of a trade

    function look() external {
        uint256[6] memory s = engine.slots();
        for (uint256 i; i < 6; ++i) if (s[i] != 0) busy |= 1 << i;
    }
}

contract AtomicityTest is EngineBase {
    Helper helper;

    function _newEngine() internal override returns (FlashEngine) {
        helper = new Helper(address(morpho), address(manager));
        return helper.engine();
    }

    function test_slotNumbers() public view {
        assertEq(helper.engine().slotNumbers(), 0x050403020100);
    }

    /// Without this the zeros below would say little: the window does see the slots while they are in use.
    function test_theWindowSeesSlotsInUse() public {
        a.mint(address(engine), 1); // otherwise the start balance is zero
        v3.setCalls(attacker, attacker, address(helper), abi.encodeCall(Helper.look, ()));
        manager.setCalls(attacker, attacker, address(helper), abi.encodeCall(Helper.look, ()));
        helper.twice(_route(V4_LOAN, 1, 2), _route(V4_LOAN, 1, 2));
        assertEq(helper.busy(), 63, "all six slots");
    }

    /// Fails at six different depths, then a good trade with each loan source in the same transaction.
    function test_failureLeavesNothingBehind() public {
        bytes[6] memory bad;
        bytes[6] memory reason;
        bad[0] = _payload(1, address(a), LOAN, 0, _buy(1), _v3(address(v3), address(b))); // in the decoder
        reason[0] = _err(FlashEngine.SameToken.selector);
        bad[1] = _payload(1, address(a), 2e24, 0, _buy(1), _sell(2)); // in the lender
        reason[1] = abi.encodeWithSignature("Error(string)", "token call failed");
        bad[2] = _payload(1, address(a), LOAN, 0, _buy(1), _v4(address(a), 500, 1)); // in the unlock of the second leg
        reason[2] = abi.encodeWithSignature("PoolNotInitialized()");
        bad[3] = _payload(2, address(a), LOAN, 0, _buy(1), _v4(address(a), 500, 1)); // in the second leg of a V4 loan
        reason[3] = reason[2];
        bad[4] = _payload(2, address(a), LOAN, 0, _buy(3), _v2(address(buyPair), address(a), 30)); // at the end of the loan
        bad[5] = _payload(1, address(a), LOAN, PROFIT + 1, _buy(1), _sell(2)); // after the repayment
        reason[5] = abi.encodeWithSelector(FlashEngine.Unprofitable.selector, PROFIT, PROFIT + 1);
        for (uint8 source = 1; source <= 2; ++source) {
            for (uint256 i; i < 6; ++i) {
                uint256[36] memory s = _state();
                uint256 before = a.balanceOf(address(helper));
                (bytes memory why, uint256 profit) = helper.badThenGood(bad[i], _route(source, 1, 4));
                if (i == 4) assertEq(bytes4(why), FlashEngine.LoanNotCovered.selector);
                else assertEq(why, reason[i]);
                assertEq(profit, PROFIT);
                assertEq(a.balanceOf(address(helper)) - before, PROFIT, "only the good trade counts");
                assertEq(_state()[0] + _state()[1], s[0] + s[1], "nothing stays in the engine");
            }
        }
    }

    function test_twoGoodTradesInOneTransaction() public {
        for (uint8 x = 1; x <= 2; ++x) {
            for (uint8 y = 1; y <= 2; ++y) {
                (uint256 p1, uint256 p2) = helper.twice(_route(x, 1, 4), _route(y, 4, 2));
                assertEq(p1 + p2, 2 * PROFIT);
            }
        }
    }
}
