// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {IERC20, IV2Pair, PoolKey} from "../../src/engine/Interfaces.sol";
import {Payloads} from "./EngineBase.sol";
import {ForkBase} from "./ForkBase.sol";

interface IPoolState {
    function slot0() external view returns (uint160 price, int24 tick); // there is more behind it
    function fee() external view returns (uint24);
    function tickSpacing() external view returns (int24);
    function liquidity() external view returns (uint128);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function tickBitmap(int16) external view returns (uint256);
    function ticks(int24) external view returns (uint128, int128); // there is more behind it
    function unstakedFee() external view returns (uint24); // Aerodrome only
}

interface IStateView {
    function getSlot0(bytes32) external view returns (uint160 price, int24 tick, uint24 protocolFee, uint24 lpFee);
    function getLiquidity(bytes32) external view returns (uint128);
    function getTickBitmap(bytes32, int16) external view returns (uint256);
    function getTickLiquidity(bytes32, int24) external view returns (uint128, int128);
}

interface IQuoterV3 {
    struct Params {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 limit;
    }

    function quoteExactInputSingle(Params memory) external returns (uint256 out, uint160, uint32, uint256);
}

interface IQuoterCl {
    struct Params {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        int24 tickSpacing;
        uint160 limit;
    }

    function quoteExactInputSingle(Params memory) external returns (uint256 out, uint160, uint32, uint256);
}

interface IQuoterV4 {
    struct Params {
        PoolKey key;
        bool zeroForOne;
        uint128 amount;
        bytes hookData;
    }

    function quoteExactInputSingle(Params memory) external returns (uint256 out, uint256);
}

interface IRouterV2 {
    function getAmountsOut(uint256, address[] memory) external view returns (uint256[] memory);
}

interface ITransient {
    function exttload(bytes32) external view returns (bytes32);
}

/// The engine on the real pools of four recorded gaps, at the end of the block of the gap and of the next one.
/// Nothing on the fork is changed but the trade itself. The expected amounts come from engine/fork-records, where
/// they were worked out with BigInt from the recorded state, and from the deployed quoters.
/// forge-config: default.fs_permissions = [{ access = "read", path = "./engine/fork-records" }]
contract RealPoolsTest is ForkBase, Payloads {
    address constant VIEW = 0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71;
    bytes32 constant COUNT_SLOT = bytes32(uint256(keccak256("NonzeroDeltaCount")) - 1);

    string json;
    FlashEngine engine;
    uint256 loan;
    uint256 other; // what the first leg must give
    uint256 out; // what the second leg must give
    address tokenB;
    address[2] pools;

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
        json = vm.readFile(string.concat("engine/fork-records/", name, ".json"));
        _fork(_uint(".block.number"));
        _checkRecord();
        _quote(0, loan, other);
        _quote(1, other, out);

        engine = new FlashEngine(MORPHO, MANAGER);
        bytes memory legs = bytes.concat(_encodeLeg(0), _encodeLeg(1));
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

    function _trade(uint8 source, uint256 minProfit, bytes memory legs) internal view returns (bytes memory) {
        return abi.encodePacked(
            source, uint8(2), USDC, uint128(loan), uint128(minProfit), uint40(block.timestamp), legs
        );
    }

    function _encodeLeg(uint256 i) internal view returns (bytes memory) {
        uint256 kind = _uint(_leg(i, "kind"));
        address tokenOut = _addr(_leg(i, "tokenOut"));
        if (kind == 1) return _v3(pools[i], tokenOut);
        if (kind == 2) return _cake(pools[i], tokenOut);
        if (kind == 3) return _v2(pools[i], tokenOut, uint16(_uint(_leg(i, "fee"))));
        return _v4(tokenOut, uint24(_uint(_leg(i, "fee"))), uint24(_uint(_leg(i, "tickSpacing"))));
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

    // ------------------------------------------------------------ the record against the fork

    function _checkRecord() internal {
        assertEq(_uint(".chainId"), block.chainid, "chain id");
        assertEq(_uint(".block.timestamp"), block.timestamp, "timestamp");
        assertEq(keccak256(vm.getRawBlockHeader(block.number)), _word(".block.hash"), "block hash");
        loan = _uint(".loan");
        other = _uint(".expected.other");
        out = _uint(".expected.out");
        tokenB = _addr(".otherToken");
        assertEq(_addr(".loanToken"), USDC);
        assertEq(int256(out) - int256(loan), _int(".expected.gross"));
        assertEq(IERC20(USDC).balanceOf(MORPHO), _uint(".lenders.morpho"), "Morpho's balance");
        assertEq(IERC20(USDC).balanceOf(MANAGER), _uint(".lenders.manager"), "PoolManager's balance");
        _checkContracts();
        for (uint256 i; i < 2; ++i) {
            pools[i] = _addr(_leg(i, "pool"));
            _checkLeg(i);
        }
        assertEq(_addr(_leg(0, "tokenIn")), USDC);
        assertEq(_addr(_leg(0, "tokenOut")), tokenB);
        assertEq(_addr(_leg(1, "tokenIn")), tokenB);
        assertEq(_addr(_leg(1, "tokenOut")), USDC);
    }

    function _checkContracts() internal view {
        uint256 n;
        for (; vm.keyExistsJson(json, string.concat(".contracts[", vm.toString(n), "]")); ++n) {
            string memory c = string.concat(".contracts[", vm.toString(n), "]");
            address at = _addr(string.concat(c, ".address"));
            string memory label = vm.parseJsonString(json, string.concat(c, ".label"));
            assertEq(at.codehash, _word(string.concat(c, ".codeHash")), string.concat("code of ", label));
            address behind = _addr(string.concat(c, ".implementation"));
            bytes32 how = keccak256(bytes(vm.parseJsonString(json, string.concat(c, ".points"))));
            if (how == keccak256("slot")) {
                bytes32 slot = vm.load(at, _word(string.concat(c, ".slot")));
                assertEq(address(uint160(uint256(slot))), behind, string.concat("code behind ", label));
            } else if (how == keccak256("clone")) {
                bytes memory minimal = abi.encodePacked(hex"363d3d373d3d3d363d73", behind, hex"5af43d82803e903d91602b57fd5bf3");
                assertEq(at.codehash, keccak256(minimal), string.concat("clone ", label));
            } else {
                assertEq(behind, address(0));
            }
        }
        assertGe(n, 10, "contracts in the record");
    }

    function _checkLeg(uint256 i) internal view {
        uint256 kind = _uint(_leg(i, "kind"));
        IPoolState p = IPoolState(pools[i]);
        address t0 = _addr(_leg(i, "token0"));
        address t1 = _addr(_leg(i, "token1"));
        assertLt(uint160(t0), uint160(t1), "token order");
        assertEq(IERC20(t0).balanceOf(address(p)), _uint(_leg(i, "balance0")), "balance 0");
        assertEq(IERC20(t1).balanceOf(address(p)), _uint(_leg(i, "balance1")), "balance 1");
        if (kind != 4) {
            assertEq(p.token0(), t0);
            assertEq(p.token1(), t1);
        }
        if (kind == 3) {
            (uint112 r0, uint112 r1,) = IV2Pair(address(p)).getReserves();
            assertEq(r0, _uint(_leg(i, "reserve0")), "reserve 0");
            assertEq(r1, _uint(_leg(i, "reserve1")), "reserve 1");
            return;
        }
        if (kind == 4) _checkV4(i, t0, t1);
        else _checkV3(i, p);
        _checkTicks(i, kind == 4, p);
    }

    function _checkV4(uint256 i, address t0, address t1) internal view {
        bytes32 id = _word(_leg(i, "poolId"));
        PoolKey memory k =
            PoolKey(t0, t1, uint24(_uint(_leg(i, "fee"))), int24(_int(_leg(i, "tickSpacing"))), address(0));
        assertEq(keccak256(abi.encode(k)), id, "pool id");
        (uint160 price, int24 tick, uint24 protocolFee, uint24 lpFee) = IStateView(VIEW).getSlot0(id);
        assertEq(protocolFee, _uint(_leg(i, "protocolFee")), "protocol fee");
        assertEq(lpFee, _uint(_leg(i, "lpFee")), "LP fee");
        _checkPrice(i, price, tick, IStateView(VIEW).getLiquidity(id));
    }

    function _checkV3(uint256 i, IPoolState p) internal view {
        assertEq(p.fee(), _uint(_leg(i, "fee")), "fee");
        assertEq(p.tickSpacing(), _int(_leg(i, "tickSpacing")), "tick spacing");
        uint256 share;
        if (keccak256(bytes(vm.parseJsonString(json, _leg(i, "type")))) == keccak256("aerodrome-cl")) {
            share = p.unstakedFee();
        } else {
            (, bytes memory slot0) = address(p).staticcall(abi.encodeCall(p.slot0, ()));
            (,,,,, share,) = abi.decode(slot0, (uint256, int256, uint256, uint256, uint256, uint256, bool));
        }
        assertEq(share, _uint(_leg(i, "protocolFee")), "protocol fee");
        (uint160 price, int24 tick) = p.slot0();
        _checkPrice(i, price, tick, p.liquidity());
    }

    function _checkPrice(uint256 i, uint256 price, int256 tick, uint256 liquidity) internal view {
        assertEq(price, _uint(_leg(i, "sqrtPriceX96")), "price");
        assertEq(tick, _int(_leg(i, "tick")), "tick");
        assertEq(liquidity, _uint(_leg(i, "liquidity")), "liquidity");
    }

    /// Every bitmap word and every tick that the BigInt walk used.
    function _checkTicks(uint256 i, bool v4, IPoolState p) internal view {
        bytes32 id = _word(_leg(i, "poolId"));
        int256[] memory words = vm.parseJsonIntArray(json, _leg(i, "words"));
        bytes32[] memory bitmaps = vm.parseJsonBytes32Array(json, _leg(i, "bitmaps"));
        assertGt(words.length, 0);
        assertEq(words.length, bitmaps.length);
        for (uint256 j; j < words.length; ++j) {
            int16 w = int16(words[j]);
            assertEq(v4 ? IStateView(VIEW).getTickBitmap(id, w) : p.tickBitmap(w), uint256(bitmaps[j]), "bitmap");
        }
        int256[] memory ticks = vm.parseJsonIntArray(json, _leg(i, "ticks"));
        int256[] memory nets = vm.parseJsonIntArray(json, _leg(i, "liquidityNet"));
        assertEq(ticks.length, nets.length);
        for (uint256 j; j < ticks.length; ++j) {
            (, int128 net) = v4 ? IStateView(VIEW).getTickLiquidity(id, int24(ticks[j])) : p.ticks(int24(ticks[j]));
            assertEq(net, nets[j], "liquidity of a crossed tick");
        }
    }

    // ------------------------------------------------------------ the second reference

    /// The quoters for V3, CL and V4 run the code of the pool itself, so they agree with it by construction. The V2
    /// router has the formula in its own library. Only the BigInt numbers are independent of the deployed code.
    function _quote(uint256 i, uint256 amountIn, uint256 expected) internal {
        uint256 kind = _uint(_leg(i, "kind"));
        address q = _addr(_leg(i, "quoter"));
        address tokenIn = _addr(_leg(i, "tokenIn"));
        address tokenOut = _addr(_leg(i, "tokenOut"));
        uint24 fee = uint24(_uint(_leg(i, "fee")));
        uint256 got;
        if (kind == 3) {
            address[] memory path = new address[](2);
            (path[0], path[1]) = (tokenIn, tokenOut);
            got = IRouterV2(q).getAmountsOut(amountIn, path)[1];
        } else if (kind == 4) {
            bool down = tokenIn < tokenOut;
            PoolKey memory k = PoolKey(
                down ? tokenIn : tokenOut, down ? tokenOut : tokenIn, fee, int24(_int(_leg(i, "tickSpacing"))), address(0)
            );
            (got,) = IQuoterV4(q).quoteExactInputSingle(IQuoterV4.Params(k, down, uint128(amountIn), ""));
        } else if (keccak256(bytes(vm.parseJsonString(json, _leg(i, "type")))) == keccak256("aerodrome-cl")) {
            (got,,,) = IQuoterCl(q).quoteExactInputSingle(
                IQuoterCl.Params(tokenIn, tokenOut, amountIn, int24(_int(_leg(i, "tickSpacing"))), 0)
            );
        } else {
            (got,,,) = IQuoterV3(q).quoteExactInputSingle(IQuoterV3.Params(tokenIn, tokenOut, amountIn, fee, 0));
        }
        assertEq(got, expected, "the deployed quoter and the BigInt reference differ");
    }

    // ------------------------------------------------------------ reading the record

    function _leg(uint256 i, string memory field) internal pure returns (string memory) {
        return string.concat(".legs[", vm.toString(i), "].", field);
    }

    function _uint(string memory key) internal view returns (uint256) {
        return vm.parseJsonUint(json, key);
    }

    function _int(string memory key) internal view returns (int256) {
        return vm.parseJsonInt(json, key);
    }

    function _addr(string memory key) internal view returns (address) {
        return vm.parseJsonAddress(json, key);
    }

    function _word(string memory key) internal view returns (bytes32) {
        return vm.parseJsonBytes32(json, key);
    }
}
