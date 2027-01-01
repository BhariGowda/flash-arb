// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {EngineBase} from "./EngineBase.sol";
import {MockToken} from "./Mocks.sol";

/// What the engine does when everyone behaves.
contract FlashEngineTest is EngineBase {
    function _v2Out(uint256 x, uint256 rIn, uint256 rOut) internal pure returns (uint256) {
        return x * 997 * rOut / (rIn * 1000 + x * 997);
    }

    /// Both loan sources, every pair of leg types, both token orders: 64 trades, each to the last unit.
    function test_everySourceAndLegType() public {
        for (uint256 order; order < 2; ++order) {
            for (uint8 source = 1; source <= 2; ++source) {
                for (uint256 buy = 1; buy <= 4; ++buy) {
                    for (uint256 sell = 1; sell <= 4; ++sell) {
                        _deploy(order == 0);
                        uint256 out = buy == 3 ? _v2Out(LOAN, 1e27, 2e27) : LOAN * 2;
                        out = sell == 3 ? _v2Out(out, 2e27, 1.02e27) : out * 51 / 100;
                        uint256[36] memory s = _state();
                        uint256 profit = _works(_route(source, buy, sell));
                        assertEq(profit, out - LOAN, "profit");
                        uint256[36] memory e = _state();
                        assertEq(e[0] + e[1], 0, "the engine keeps nothing");
                        assertEq(e[4] - s[4], profit, "the owner gets the profit");
                        if (source == MORPHO_LOAN) assertEq(e[28], s[28], "Morpho is whole");
                        // Parties 3, 4 and 5 are the first pools. Where the second one is another, this is the loan.
                        if (buy != 4 && (buy != sell || buy == 3)) {
                            assertEq(e[(buy + 2) * 4] - s[(buy + 2) * 4], LOAN, "the first pool got the whole loan");
                        }
                        for (uint256 i = 2; i < 36; i += 4) assertEq(e[i] + e[i + 1], 0, "no allowance");
                        assertEq(manager.open(), 0, "no open delta");
                        if (buy == 4 || sell == 4) assertEq(manager.key().hooks, address(0), "no hooks");
                    }
                }
            }
        }
    }

    /// Four legs, through the loan token in the middle. V4 legs next to each other, apart, first and last.
    function test_fourLegs() public {
        uint256 snap = vm.snapshotState();
        uint256[3] memory kinds = [uint256(1), 2, 4];
        for (uint256 i; i < 162; ++i) {
            bytes memory legs = bytes.concat(
                _buy(kinds[i % 3]), _sell(kinds[i / 3 % 3]), _buy(kinds[i / 9 % 3]), _sell(kinds[i / 27 % 3])
            );
            uint8 source = i < 81 ? MORPHO_LOAN : V4_LOAN;
            bytes memory p = abi.encodePacked(
                source, uint8(4), address(a), uint128(LOAN), uint128(1), uint40(block.timestamp), legs
            );
            assertEq(_works(p), LOAN * 102 / 100 * 102 / 100 - LOAN);
            assertEq(a.balanceOf(address(engine)) + b.balanceOf(address(engine)) + manager.open(), 0);
            vm.revertToState(snap);
        }
    }

    function test_oldBalanceIsPaidOutButIsNoProfit() public {
        a.mint(address(engine), 7e18);
        assertEq(_run(_route(MORPHO_LOAN, 1, 2)), PROFIT);
        assertEq(a.balanceOf(address(this)), PROFIT + 7e18);
    }

    function test_minProfitIsExact() public {
        for (uint8 source = 1; source <= 2; ++source) {
            bytes memory p = _payload(source, address(a), LOAN, PROFIT + 1, _buy(1), _sell(2));
            _fails(p, abi.encodeWithSelector(FlashEngine.Unprofitable.selector, PROFIT, PROFIT + 1));
            assertEq(_works(_payload(source, address(a), LOAN, PROFIT, _buy(1), _sell(2))), PROFIT);
        }
    }

    function test_deadline() public {
        vm.warp(1_798_738_859);
        bytes memory p = _route(MORPHO_LOAN, 1, 2);
        vm.warp(block.timestamp + 1);
        _fails(p, _err(FlashEngine.Expired.selector));
        vm.warp(block.timestamp - 1);
        assertEq(_works(p), PROFIT);
    }

    function test_setupNeedsContracts() public {
        vm.expectRevert(FlashEngine.BadSetup.selector);
        new FlashEngine(address(0xdead), address(manager));
        vm.expectRevert(FlashEngine.BadSetup.selector);
        new FlashEngine(address(morpho), address(0xdead));
        assertEq(engine.owner(), address(this));
        assertEq(engine.morpho(), address(morpho));
        assertEq(engine.manager(), address(manager));
    }

    function test_tokenThatReturnsNothing() public {
        a.setMode(MockToken.Mode.NoReturn, address(0), address(0));
        b.setMode(MockToken.Mode.NoReturn, address(0), address(0));
        a.setApprove(MockToken.Mode.NoReturn, false);
        for (uint8 source = 1; source <= 2; ++source) {
            for (uint256 kind = 1; kind <= 4; ++kind) assertGt(_works(_route(source, kind, kind)), 0);
        }
    }

    function test_takesNoEther() public {
        vm.deal(address(this), 2 ether);
        (bool ok,) = address(engine).call{value: 1 ether}("");
        assertFalse(ok);
        (ok,) = address(engine).call{value: 1}(
            bytes.concat(FlashEngine.execute.selector, _route(MORPHO_LOAN, 1, 2))
        );
        assertFalse(ok);
    }
}

