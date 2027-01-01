// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console} from "forge-std/console.sol";
import {FlashArb, IV2Router, IV3Router} from "../../src/FlashArb.sol";
import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {IERC20} from "../../src/engine/Interfaces.sol";
import {AbiExecutor} from "./bench/AbiExecutor.sol";
import {DirectSwaps} from "./bench/DirectSwaps.sol";
import {RealRoutes} from "./RealRoutes.sol";

/// Measures gas. engine/tools/benchmark.js runs this, reads the lines that start with BENCH and writes
/// engine/benchmarks.json. Every call that this contract makes is a transaction of its own (`isolate`), so all accounts
/// and slots are cold and the 21,000 and the calldata are in the number.
///
/// Two things on the fork are set by hand, the same way for everyone: the owner holds one USDC, so that a payout does not
/// create a new storage slot, and the direct swaps hold the loan amount, because they borrow nothing.
/// forge-config: default.isolate = true
/// forge-config: default.fs_permissions = [{ access = "read", path = "./engine/fork-records" }, { access = "read", path = "./out" }]
contract BenchmarkTest is RealRoutes {
    address constant CAKE_ROUTER = 0x1b81D678ffb9C0263b24A97847620C99d213eB14; // has the old struct with a deadline
    address constant V2_ROUTER = 0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24;

    struct Gas {
        uint256 beforeRefund;
        uint256 refund; // what was really given back, at most a fifth
        uint256 afterRefund;
    }

    // ------------------------------------------------------------ the measuring itself

    /// forge 1.7.1 gives five words: limit, used after the refund, memory (always zero), refund, remaining.
    /// `vm.lastCallGas` of this forge-std expects more, so the words are read one by one.
    function _gas() internal view returns (Gas memory g) {
        (bool ok, bytes memory r) = address(vm).staticcall(abi.encodeWithSignature("lastCallGas()"));
        assertTrue(ok);
        assertEq(r.length, 160, "another forge version, read its layout first");
        (, uint256 used,, uint256 refund,) = abi.decode(r, (uint256, uint256, uint256, uint256, uint256));
        g = Gas(used + refund, refund, used);
    }

    function _send(address to, bytes memory data) internal returns (bytes memory ret, Gas memory g) {
        bool ok;
        (ok, ret) = to.call(data);
        g = _gas();
        assertTrue(ok, string.concat("the measured call failed: ", vm.toString(ret)));
    }

    /// Against numbers worked out by hand: PUSH0 PUSH0 SSTORE STOP on a slot that holds one, with two bytes of calldata.
    function test_theMeterIsRight() public {
        address t = address(0xC0DE);
        vm.etch(t, hex"5f5f5500");
        vm.store(t, 0, bytes32(uint256(1)));
        (, Gas memory g) = _send(t, hex"0100");
        assertEq(g.beforeRefund, 21_000 + 16 + 4 + 2 + 2 + 2_100 + 2_900, "21,000, calldata, two pushes, a cold slot");
        assertEq(g.refund, 4_800, "a slot back to zero");
        assertEq(g.afterRefund, g.beforeRefund - 4_800);
        // the slot is cold again in the next call, so this is another transaction
        vm.store(t, 0, bytes32(uint256(1)));
        (, g) = _send(t, "");
        assertEq(g.beforeRefund, 21_000 + 2 + 2 + 2_100 + 2_900);
    }

    function _print(string memory what, Gas memory g, bytes memory data) internal pure {
        console.log(
            string.concat(
                "BENCH ", what, " ", vm.toString(g.beforeRefund), " ", vm.toString(g.refund), " ",
                vm.toString(g.afterRefund), " ", vm.toString(data)
            )
        );
    }

    // ------------------------------------------------------------ one route

    function _open(string memory name) internal {
        _load(name);
        _fork(_uint(".block.number"));
        _checkRecord();
        deal(USDC, address(this), 1e6);
    }

    function _direct(string memory name) internal {
        DirectSwaps.Leg[2] memory legs;
        for (uint256 i; i < 2; ++i) {
            uint256 kind = _uint(_leg(i, "kind"));
            legs[i] = DirectSwaps.Leg(
                kind, pools[i], _addr(_leg(i, "tokenIn")), _addr(_leg(i, "tokenOut")), i == 0 ? loan : other,
                i == 0 ? other : out, uint24(_uint(_leg(i, "fee"))), kind == 4 ? int24(_int(_leg(i, "tickSpacing"))) : int24(0)
            );
        }
        uint256 snap = vm.snapshotState();
        DirectSwaps d = new DirectSwaps();
        deal(USDC, address(d), loan);
        (bytes memory ret, Gas memory g) = _send(address(d), abi.encodeCall(d.run, (legs)));
        assertEq(IERC20(USDC).balanceOf(address(d)), out, "the same output as the record");
        assertEq(IERC20(tokenB).balanceOf(address(d)), 0);
        console.log(
            string.concat(
                "BENCH ", name, " direct ", vm.toString(abi.decode(ret, (uint256))), " ", vm.toString(g.refund), " 0 0x"
            )
        );
        vm.revertToState(snap);
    }

    /// Runs one executor, and checks that it made the gross profit of the record, paid to the owner.
    function _executor(string memory what, address at, bytes memory data) internal {
        uint256 had = IERC20(USDC).balanceOf(address(this));
        (bytes memory ret, Gas memory g) = _send(at, data);
        assertEq(abi.decode(ret, (uint256)), out - loan, "the same profit as the record");
        assertEq(IERC20(USDC).balanceOf(address(this)) - had, out - loan, "the owner has it");
        assertEq(IERC20(USDC).balanceOf(at) + IERC20(tokenB).balanceOf(at), 0, "nothing stays");
        _print(what, g, data);
    }

    // ------------------------------------------------------------ table 1: three executors

    function test_threeExecutors() public {
        _open("gap-c");
        _direct("one");
        uint256 gross = out - loan;
        uint256 snap = vm.snapshotState();

        FlashArb arb = new FlashArb(MORPHO);
        FlashArb.Leg[] memory l = new FlashArb.Leg[](2);
        l[0] = FlashArb.Leg(FlashArb.Dex.V3, CAKE_ROUTER, tokenB, uint24(_uint(_leg(0, "fee"))));
        l[1] = FlashArb.Leg(FlashArb.Dex.V2, V2_ROUTER, USDC, 0);
        _executor("one FlashArb", address(arb), abi.encodeCall(arb.execute, (USDC, loan, l, gross, block.timestamp)));
        vm.revertToState(snap);

        AbiExecutor abiOne = new AbiExecutor(MORPHO);
        _executor("one AbiExecutor", address(abiOne), _abiCall(abiOne, gross));
        vm.revertToState(snap);

        FlashEngine engine = new FlashEngine(MORPHO, MANAGER);
        bytes memory p = bytes.concat(FlashEngine.execute.selector, _trade(MORPHO_LOAN, gross, _bothLegs()));
        _executor("one FlashEngine", address(engine), p);
    }

    function _abiCall(AbiExecutor e, uint256 gross) internal view returns (bytes memory) {
        address[] memory path = new address[](2);
        (path[0], path[1]) = (tokenB, USDC);
        AbiExecutor.Step[] memory s = new AbiExecutor.Step[](2);
        IV3Router.ExactInputSingleParams memory p = IV3Router.ExactInputSingleParams(
            USDC, tokenB, uint24(_uint(_leg(0, "fee"))), address(e), block.timestamp, 0, 0, 0
        );
        s[0] = AbiExecutor.Step(CAKE_ROUTER, USDC, 4 + 5 * 32, abi.encodeCall(IV3Router.exactInputSingle, (p)));
        s[1] = AbiExecutor.Step(
            V2_ROUTER, tokenB, 4, abi.encodeCall(IV2Router.swapExactTokensForTokens, (0, 0, path, address(e), block.timestamp))
        );
        return abi.encodeCall(e.execute, (USDC, loan, s, gross, block.timestamp));
    }

    // ------------------------------------------------------------ tables 2 and 3, and the Yul

    function test_gapA() public { _both("gap-a"); }
    function test_gapB() public { _both("gap-b"); }
    function test_gapC() public { _both("gap-c"); }
    function test_gapD() public { _both("gap-d"); }

    /// The engine as it is, and every copy of it that engine/tools/variants.js made, with both loans.
    function _both(string memory name) internal {
        _open(name);
        _direct(name);
        string[13] memory copies = [
            "FlashEngine", "NoSenderBalance", "NoReceiverBalance", "NoArrivalBalance", "NoSettleValue", "NoAllowanceRead",
            "NoDataHash", "NoExpectations", "NoChecks", "PlainHeader", "PlainLeg", "PlainBalance", "PlainCallToken"
        ];
        for (uint8 source = 1; source <= 2; ++source) {
            bytes memory p = bytes.concat(FlashEngine.execute.selector, _trade(source, out - loan, _bothLegs()));
            for (uint256 i; i < copies.length; ++i) {
                uint256 snap = vm.snapshotState();
                address at = vm.deployCode(string.concat(copies[i], ".sol:", copies[i]), abi.encode(MORPHO, MANAGER));
                _executor(string.concat(name, source == 1 ? " morpho " : " v4 ", copies[i]), at, p);
                vm.revertToState(snap);
            }
        }
    }
}
