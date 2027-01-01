// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, IPair, IPoolManager, IV3Pool, IWETH, Leg, SwapParams} from "./NewPools.sol";

// A throwaway contract for the new pool study. It is only ever run inside eth_call and was never deployed.

/// One swap of a round trip. router: none to swap in the pool itself, or a public Universal Router that makes the swap for us, for V4 pools whose hook only
/// accepts known routers. limit: where the price has to stop, 0 for no limit.
struct Step { Leg leg; address router; uint160 limit; }
/// A round trip that is financed by a flash loan of a V3 pool. loanIsZero tells which of its tokens is lent. A loan of WETH also pays for ETH.
struct Trip { address lender; bool loanIsZero; address loan; Step[] steps; uint256 min; }
/// quick: the profit at min, 30 x min, 900 x min and 27,000 x min, the lowest number when it failed. failedAt: the step that failed at the smallest size, 255 for
/// none. error: why, empty when the swap paid nothing. amount, profit and gasUsed belong to the best size that was found.
struct Result { int256[4] quick; uint8 failedAt; bytes error; uint256 amount; int256 profit; uint256 gasUsed; }

interface IRouter { function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable; }
interface IFlash { function flash(address, uint256, uint256, bytes calldata) external; }

contract Passing {
    uint160 internal constant MIN_PRICE = 4295128740;
    uint160 internal constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;
    uint256 internal constant TRY_GAS = 30_000_000;

    IPoolManager internal immutable MANAGER;
    IWETH internal immutable WETH;
    address internal paying; // the V3 pool that may ask for its tokens now
    address internal payToken;
    address internal lender;

    error Answer(int256 profit, uint256 gasUsed);
    error Failed(uint8 step, bytes why);

    constructor(IPoolManager manager, IWETH weth, address) { MANAGER = manager; WETH = weth; }

    receive() external payable {}

    /// Every trip at four sizes, and the best size of those that pay something. Nothing stays changed. looked: how many were reached before the gas ran low.
    function look(Trip[] calldata trips) external returns (Result[] memory out, uint256 looked) {
        out = new Result[](trips.length);
        for (; looked < trips.length; looked++) {
            if (looked != 0 && gasleft() < 120_000_000) break;
            out[looked] = _one(trips[looked]);
        }
    }

    function _one(Trip calldata t) internal returns (Result memory r) {
        uint256 at = t.min;
        r.failedAt = 255;
        r.profit = type(int256).min;
        for (uint256 k; k < 4; k++) {
            r.quick[k] = type(int256).min;
            if (k == 2 && r.profit <= 0) { r.quick[3] = type(int256).min; break; } // it loses at the two smallest sizes, so at every size
            (bool ok, int256 p, uint8 step, bytes memory why) = _try(t, at, r);
            if (ok) r.quick[k] = p; else if (k == 0) (r.failedAt, r.error) = (step, why);
            at *= 30;
        }
        if (r.profit <= 0) return r;
        uint256 lo = r.amount / 30;
        uint256 hi = r.amount * 30;
        for (uint256 k; k < 22 && gasleft() > 2 * TRY_GAS + 20_000_000; k++) {
            uint256 a = lo + (hi - lo) / 3;
            uint256 b = hi - (hi - lo) / 3;
            (bool x, int256 pa,,) = _try(t, a, r);
            (bool y, int256 pb,,) = _try(t, b, r);
            if (!y || (x && pa >= pb)) hi = b; else lo = a;
        }
    }

    function _try(Trip calldata t, uint256 amount, Result memory r) internal returns (bool ok, int256 profit, uint8 step, bytes memory why) {
        try this.attempt{gas: TRY_GAS}(t, amount) {} catch (bytes memory e) {
            if (bytes4(e) == Answer.selector) {
                uint256 used;
                assembly { profit := mload(add(e, 36)) used := mload(add(e, 68)) }
                if (profit > r.profit) (r.profit, r.amount, r.gasUsed) = (profit, amount, used);
                return (true, profit, 255, "");
            }
            if (bytes4(e) != Failed.selector) return (false, 0, 254, e.length == 0 ? abi.encodePacked(bytes4(0xffffffff)) : e);
            assembly { let n := mload(e) e := add(e, 4) mstore(e, sub(n, 4)) }
            (step, why) = abi.decode(e, (uint8, bytes));
        }
    }

    /// One whole trip: the loan, the swaps, the repayment with its fee. It always undoes everything and tells the result through an error.
    function attempt(Trip calldata t, uint256 amount) external {
        uint256 g = gasleft();
        lender = t.lender;
        IFlash(t.lender).flash(address(this), t.loanIsZero ? amount : 0, t.loanIsZero ? 0 : amount, abi.encode(t, amount));
        lender = address(0);
        revert Answer(int256(IERC20(t.loan).balanceOf(address(this))), g - gasleft());
    }

    function _repay(uint256 fee, bytes memory data) internal {
        (Trip memory t, uint256 amount) = abi.decode(data, (Trip, uint256));
        address have = t.loan;
        uint256 out = amount;
        for (uint256 i; i < t.steps.length; i++) {
            Step memory s = t.steps[i];
            address need = s.leg.zeroForOne ? s.leg.key.currency0 : s.leg.key.currency1;
            if (need != have) { if (need == address(0)) WETH.withdraw(out); else WETH.deposit{value: out}(); }
            try this.step(s, out) returns (uint256 o) { out = o; } catch (bytes memory why) { revert Failed(uint8(i), why.length == 0 ? abi.encodePacked(bytes4(0xffffffff)) : why); }
            if (out == 0) revert Failed(uint8(i), "");
            have = s.leg.zeroForOne ? s.leg.key.currency1 : s.leg.key.currency0;
        }
        if (t.loan == address(WETH) && address(this).balance != 0) WETH.deposit{value: address(this).balance}();
        uint256 end = IERC20(t.loan).balanceOf(address(this));
        if (end < amount + fee) revert Answer(int256(end) - int256(amount + fee), 0); // a loss cannot repay the loan
        _send(t.loan, msg.sender, amount + fee);
    }

    /// One swap with real transfers. Gives what came in.
    function step(Step calldata s, uint256 amount) external returns (uint256) {
        require(msg.sender == address(this));
        Leg calldata l = s.leg;
        (address tokenIn, address tokenOut) = l.zeroForOne ? (l.key.currency0, l.key.currency1) : (l.key.currency1, l.key.currency0);
        uint256 b = _balance(tokenOut);
        if (s.router != address(0)) _route(s, tokenIn, tokenOut, amount);
        else if (l.kind == 0) MANAGER.unlock(abi.encode(s, amount));
        else if (l.kind == 1) {
            (paying, payToken) = (l.target, tokenIn);
            IV3Pool(l.target).swap(address(this), l.zeroForOne, int256(amount), l.zeroForOne ? MIN_PRICE : MAX_PRICE, "");
            paying = address(0);
        } else _pair(l, tokenIn, amount);
        return _balance(tokenOut) - b;
    }

    /// The router gets the tokens first and pays from its own balance: one exact swap, pay all of it, take all of what came out.
    function _route(Step calldata s, address tokenIn, address tokenOut, uint256 amount) internal {
        uint256 value = tokenIn == address(0) ? amount : 0;
        if (value == 0) _send(tokenIn, s.router, amount);
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encodePacked(uint256(32), _swapData(s, amount)); // a struct with an offset in front, its last two words are empty hook data
        params[1] = abi.encode(tokenIn, uint256(0), false);
        params[2] = abi.encode(tokenOut, address(this), uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(hex"060b0e", params);
        IRouter(s.router).execute{value: value}(hex"10", inputs, block.timestamp);
    }

    function _swapData(Step calldata s, uint256 amount) internal pure returns (bytes memory) {
        return abi.encode(s.leg.key, s.leg.zeroForOne, uint128(amount), uint256(0), uint256(0), uint256(320), uint256(0));
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        require(msg.sender == address(MANAGER));
        (Step memory s, uint256 amount) = abi.decode(raw, (Step, uint256));
        Leg memory l = s.leg;
        int256 d = MANAGER.swap(l.key, SwapParams(l.zeroForOne, -int256(amount), s.limit != 0 ? s.limit : l.zeroForOne ? MIN_PRICE : MAX_PRICE), "");
        (int128 a, int128 b) = l.zeroForOne ? (int128(d >> 128), int128(d)) : (int128(d), int128(d >> 128));
        (address tokenIn, address tokenOut) = l.zeroForOne ? (l.key.currency0, l.key.currency1) : (l.key.currency1, l.key.currency0);
        if (a < 0) {
            uint256 pays = uint256(uint128(-a));
            if (tokenIn == address(0)) MANAGER.settle{value: pays}(); else { MANAGER.sync(tokenIn); _send(tokenIn, address(MANAGER), pays); MANAGER.settle(); }
        }
        if (b > 0) MANAGER.take(tokenOut, address(this), uint256(uint128(b)));
        return "";
    }

    function _pair(Leg calldata l, address tokenIn, uint256 amount) internal {
        uint256 came = IERC20(tokenIn).balanceOf(l.target);
        _send(tokenIn, l.target, amount);
        came = IERC20(tokenIn).balanceOf(l.target) - came;
        uint256 pays;
        if (l.kind == 3) pays = IPair(l.target).getAmountOut(came, tokenIn);
        else {
            (uint256 r0, uint256 r1,) = IPair(l.target).getReserves();
            uint256 x = came * (1e6 - l.key.fee);
            pays = l.zeroForOne ? x * r1 / (r0 * 1e6 + x) : x * r0 / (r1 * 1e6 + x);
        }
        if (pays != 0) IPair(l.target).swap(l.zeroForOne ? 0 : pays, l.zeroForOne ? pays : 0, address(this), "");
    }

    /// The callbacks of V3 pools, for swaps and for the loan, whatever their names are.
    fallback() external {
        if (msg.sender == paying) {
            (int256 d0, int256 d1) = abi.decode(msg.data[4:68], (int256, int256));
            return _send(payToken, msg.sender, uint256(d0 > 0 ? d0 : d1));
        }
        require(msg.sender == lender, "not the pool");
        (uint256 f0, uint256 f1, bytes memory data) = abi.decode(msg.data[4:], (uint256, uint256, bytes));
        _repay(f0 + f1, data);
    }

    function _send(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory r) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "the token refused a transfer");
    }

    function _balance(address token) internal view returns (uint256) { return token == address(0) ? address(this).balance : IERC20(token).balanceOf(address(this)); }
}
