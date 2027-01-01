// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {IERC20} from "../../src/engine/Interfaces.sol";
import {RealRoutes} from "./RealRoutes.sol";

interface ITransient {
    function exttload(bytes32) external view returns (bytes32);
}

/// The engine on the real pools of four recorded gaps, at the end of the block of the gap and of the next one.
/// Nothing on the fork is changed but the trade itself. The expected amounts come from engine/fork-records, where
/// they were worked out with BigInt from the recorded state, and from the deployed quoters.
/// forge-config: default.fs_permissions = [{ access = "read", path = "./engine/fork-records" }]
contract RealPoolsTest is RealRoutes {
    bytes32 constant COUNT_SLOT = bytes32(uint256(keccak256("NonzeroDeltaCount")) - 1);

    FlashEngine engine;

    function test_gapA_morpho() public { _case("gap-a", MORPHO_LOAN, true); }
    function test_gapA_v4() public { _case("gap-a", V4_LOAN, true); }
    function test_gapB_morpho() public { _case("gap-b", MORPHO_LOAN, true); }
    function test_gapB_v4() public { _case("gap-b", V4_LOAN, true); }
    function test_gapC_morpho() public { _case("gap-c", MORPHO_LOAN, true); }
    function test_gapC_v4() public { _case("gap-c", V4_LOAN, true); }
    function test_gapD_v4First_morpho() public { _case("gap-d", MORPHO_LOAN, true); }
    function test_gapD_v4First_v4() public { _case("gap-d", V4_LOAN, true); }

    function test_gapA_next_morpho() public { _case("gap-a-next", MORPHO_LOAN, false); }
    function test_gapA_next_v4() public { _case("gap-a-next", V4_LOAN, false); }
    function test_gapB_next_morpho() public { _case("gap-b-next", MORPHO_LOAN, false); }
    function test_gapB_next_v4() public { _case("gap-b-next", V4_LOAN, false); }
    function test_gapC_next_morpho() public { _case("gap-c-next", MORPHO_LOAN, false); }
    function test_gapC_next_v4() public { _case("gap-c-next", V4_LOAN, false); }
    function test_gapD_next_v4First_morpho() public { _case("gap-d-next", MORPHO_LOAN, false); }
    function test_gapD_next_v4First_v4() public { _case("gap-d-next", V4_LOAN, false); }

    // ------------------------------------------------------------ one trade

    function _case(string memory name, uint8 source, bool gains) internal {
        _load(name);
        _fork(_uint(".block.number"));
        _checkRecord();
        _quote(0, loan, other);
        _quote(1, other, out);

        engine = new FlashEngine(MORPHO, MANAGER);
        bytes memory legs = _bothLegs();
        uint256[8] memory s = _balances();
        uint256 had = IERC20(USDC).balanceOf(address(this));
        if (!gains) {
            assertLt(out, loan, "the record shows a loss");
            _reverts(_trade(source, 0, legs), abi.encodeWithSelector(FlashEngine.LoanNotCovered.selector, out, loan));
            _same(s, _balances());
            assertEq(IERC20(USDC).balanceOf(address(this)), had);
            _nothingLeft();
            return;
        }
        uint256 gross = out - loan;
        assertGt(gross, 0);
        _reverts(
            _trade(source, gross + 1, legs), abi.encodeWithSelector(FlashEngine.Unprofitable.selector, gross, gross + 1)
        );
        _same(s, _balances());
        _nothingLeft();

        assertEq(_execute(address(engine), _trade(source, gross, legs)), gross, "profit, to the last unit");
        assertEq(IERC20(USDC).balanceOf(address(this)) - had, gross, "the owner has it");
        _nothingLeft();
        // Each pool gave and got what the reference says, and both lenders are whole. PoolManager can be lender and
        // pool at the same time, so its expected balance is the sum of both roles.
        uint256[8] memory e = s;
        for (uint256 i; i < 4; ++i) {
            address who = _party(i);
            if (who == pools[0]) (e[i * 2], e[i * 2 + 1]) = (e[i * 2] + loan, e[i * 2 + 1] - other);
            if (who == pools[1]) (e[i * 2], e[i * 2 + 1]) = (e[i * 2] - out, e[i * 2 + 1] + other);
        }
        _same(e, _balances());
    }

    // ------------------------------------------------------------ two V4 legs next to each other

    function test_v4NextToV4_last_morpho() public { _pairLast(MORPHO_LOAN); }
    function test_v4NextToV4_last_v4() public { _pairLast(V4_LOAN); }
    function test_v4NextToV4_first_morpho() public { _pairFirst(MORPHO_LOAN); }
    function test_v4NextToV4_first_v4() public { _pairFirst(V4_LOAN); }
    function test_v4NextToV4_alone_morpho() public { _case("v4-pair", MORPHO_LOAN, false); }
    function test_v4NextToV4_alone_v4() public { _case("v4-pair", V4_LOAN, false); }

    /// The route of gap A for 50 USDC, then USDC to USDT and back in two V4 pools. Both halves have a record.
    function _pairLast(uint8 source) internal {
        bytes memory legs = _half("gap-a-50", true);
        uint256 middle = out;
        uint256 start = loan;
        legs = bytes.concat(legs, _half("v4-pair", false));
        assertEq(loan, middle, "the second record starts with what the first one gives");
        _fourLegs(source, start, out, legs);
    }

    /// The other way round. The amounts are not in a record, so here only the deployed quoters are the reference.
    function _pairFirst(uint8 source) internal {
        bytes memory legs = _half("v4-pair", true);
        uint256 got = _quoted(1, _quoted(0, 50e6));
        legs = bytes.concat(legs, _half("gap-a-50", false));
        got = _quoted(1, _quoted(0, got));
        _fourLegs(source, 50e6, got, legs);
    }

    function _half(string memory name, bool open) internal returns (bytes memory) {
        _load(name);
        if (open) _fork(_uint(".block.number"));
        _checkRecord();
        _quote(0, loan, other);
        _quote(1, other, out);
        return _bothLegs();
    }

    function _fourLegs(uint8 source, uint256 start, uint256 end, bytes memory legs) internal {
        engine = new FlashEngine(MORPHO, MANAGER);
        uint256 gross = end - start;
        assertGt(gross, 0);
        uint256[2] memory lent = [IERC20(USDC).balanceOf(MORPHO), IERC20(WETH).balanceOf(MANAGER)];
        uint256 had = IERC20(USDC).balanceOf(address(this));
        _reverts(
            _trade(source, 4, start, gross + 1, legs),
            abi.encodeWithSelector(FlashEngine.Unprofitable.selector, gross, gross + 1)
        );
        assertEq(_execute(address(engine), _trade(source, 4, start, gross, legs)), gross, "profit, to the last unit");
        assertEq(IERC20(USDC).balanceOf(address(this)) - had, gross, "the owner has it");
        assertEq(IERC20(USDC).balanceOf(MORPHO), lent[0], "Morpho is whole");
        assertEq(IERC20(WETH).balanceOf(MANAGER), lent[1], "no WETH moved in PoolManager");
        tokenB = USDT;
        _nothingLeft();
        tokenB = WETH;
        _nothingLeft();
    }

    function _reverts(bytes memory payload, bytes memory reason) internal {
        (bool ok, bytes memory ret) = address(engine).call(bytes.concat(FlashEngine.execute.selector, payload));
        assertFalse(ok, "must revert");
        assertEq(ret, reason, "revert reason");
    }

    // ------------------------------------------------------------ what is left

    function _party(uint256 i) internal view returns (address) {
        return i < 2 ? pools[i] : i == 2 ? MORPHO : MANAGER;
    }

    function _balances() internal view returns (uint256[8] memory s) {
        for (uint256 i; i < 4; ++i) {
            s[i * 2] = IERC20(USDC).balanceOf(_party(i));
            s[i * 2 + 1] = IERC20(tokenB).balanceOf(_party(i));
        }
    }

    function _same(uint256[8] memory x, uint256[8] memory y) internal pure {
        for (uint256 i; i < 8; ++i) assertEq(y[i], x[i], string.concat("balance ", vm.toString(i)));
    }

    /// The whole test is one transaction, so PoolManager's transient storage is still there to be read.
    function _nothingLeft() internal view {
        address[2] memory token = [USDC, tokenB];
        for (uint256 i; i < 2; ++i) {
            assertEq(IERC20(token[i]).balanceOf(address(engine)), 0, "a token stayed in the engine");
            for (uint256 j; j < 4; ++j) {
                assertEq(IERC20(token[i]).allowance(address(engine), _party(j)), 0, "an allowance stayed");
            }
            bytes32 slot = keccak256(abi.encode(address(engine), token[i]));
            assertEq(uint256(ITransient(MANAGER).exttload(slot)), 0, "an open delta");
        }
        assertEq(uint256(ITransient(MANAGER).exttload(COUNT_SLOT)), 0, "open deltas of anybody");
    }
}
