// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, IPoolManager, IV2Pair, IV3Pool, PoolKey, SwapParams} from "../../../src/engine/Interfaces.sol";

/// Number (a) of the benchmark: the swaps of a route on the pools themselves, with everything known in advance.
/// It holds the loan amount before it starts, and it checks nothing. `run` returns the gas between the line before the
/// first swap and the line after the last one. In it: both swaps with everything the pools do, the payment to each pool,
/// the callbacks that the pools insist on, and for a V4 pool unlock, sync, settle and take.
/// Not in it: the 21,000, calldata, a loan, a repayment, a payout and every check.
/// Only for the benchmark. Anybody could empty it.
contract DirectSwaps {
    struct Leg {
        uint256 kind; // as in the payload of the engine
        address pool;
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint256 amountOut;
        uint24 fee;
        int24 tickSpacing;
    }

    function run(Leg[2] memory legs) external returns (uint256 used) {
        used = gasleft();
        _swap(legs[0]);
        _swap(legs[1]);
        used -= gasleft();
    }

    function _swap(Leg memory l) private {
        bool down = l.tokenIn < l.tokenOut;
        if (l.kind == 3) {
            IERC20(l.tokenIn).transfer(l.pool, l.amountIn);
            IV2Pair(l.pool).swap(down ? 0 : l.amountOut, down ? l.amountOut : 0, address(this), "");
        } else if (l.kind == 4) {
            IPoolManager(l.pool).unlock(abi.encode(l));
        } else {
            IV3Pool(l.pool).swap(address(this), down, int256(l.amountIn), _limit(down), abi.encode(l.tokenIn));
        }
    }

    function _limit(bool down) private pure returns (uint160) {
        return down ? 4295128740 : 1461446703485210103287273052203988822378723970341;
    }

    function uniswapV3SwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        IERC20(abi.decode(data, (address))).transfer(msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    function pancakeV3SwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        IERC20(abi.decode(data, (address))).transfer(msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        Leg memory l = abi.decode(data, (Leg));
        bool down = l.tokenIn < l.tokenOut;
        (address c0, address c1) = down ? (l.tokenIn, l.tokenOut) : (l.tokenOut, l.tokenIn);
        IPoolManager m = IPoolManager(msg.sender);
        m.swap(PoolKey(c0, c1, l.fee, l.tickSpacing, address(0)), SwapParams(down, -int256(l.amountIn), _limit(down)), "");
        m.sync(l.tokenIn);
        IERC20(l.tokenIn).transfer(msg.sender, l.amountIn);
        m.settle();
        m.take(l.tokenOut, address(this), l.amountOut);
        return "";
    }
}
