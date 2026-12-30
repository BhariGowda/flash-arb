// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

interface IMorpho {
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
}

interface IV2Router {
    function swapExactTokensForTokens(uint256 amountIn, uint256 minOut, address[] calldata path, address to, uint256 deadline)
        external
        returns (uint256[] memory);
}

interface IV3Router {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata) external payable returns (uint256);
}

/// @notice Borrow from Morpho Blue, run a cycle of swaps, repay, keep the difference.
/// The whole transaction reverts unless profit >= minProfit.
contract FlashArb {
    enum Dex {
        V2,
        V3
    }

    struct Leg {
        Dex dex;
        address router;
        address tokenOut;
        uint24 fee; // V3 only
    }

    address public immutable owner;
    IMorpho public immutable morpho;

    error NotOwner();
    error NotMorpho();
    error Expired();
    error BadCycle();
    error Unprofitable(uint256 finalBalance, uint256 required);
    error TokenCallFailed(address token);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address _morpho) {
        owner = msg.sender;
        morpho = IMorpho(_morpho);
    }

    /// @param minProfit in `token` units. Set it above your gas cost plus builder tip.
    function execute(address token, uint256 amount, Leg[] calldata legs, uint256 minProfit, uint256 deadline)
        external
        onlyOwner
        returns (uint256 profit)
    {
        if (block.timestamp > deadline) revert Expired();
        if (legs.length < 2 || legs[legs.length - 1].tokenOut != token) revert BadCycle();

        uint256 beforeBal = IERC20(token).balanceOf(address(this));
        morpho.flashLoan(token, amount, abi.encode(token, legs));
        uint256 afterBal = IERC20(token).balanceOf(address(this));

        // Measured after repayment, so old balances can never hide a loss.
        if (afterBal < beforeBal + minProfit) revert Unprofitable(afterBal, beforeBal + minProfit);
        profit = afterBal - beforeBal;
        _call(token, abi.encodeCall(IERC20.transfer, (owner, afterBal)));
    }

    /// Morpho only calls back the address that requested the loan, so checking msg.sender is enough.
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(morpho)) revert NotMorpho();
        (address token, Leg[] memory legs) = abi.decode(data, (address, Leg[]));

        address tokenIn = token;
        uint256 amountIn = assets;
        for (uint256 i; i < legs.length; ++i) {
            amountIn = _swap(legs[i], tokenIn, amountIn);
            tokenIn = legs[i].tokenOut;
        }
        _approve(token, address(morpho), assets);
    }

    /// Per-leg minimum is zero on purpose: the final profit check covers the full cycle.
    function _swap(Leg memory leg, address tokenIn, uint256 amountIn) private returns (uint256) {
        uint256 beforeOut = IERC20(leg.tokenOut).balanceOf(address(this));
        _approve(tokenIn, leg.router, amountIn);
        if (leg.dex == Dex.V2) {
            address[] memory path = new address[](2);
            path[0] = tokenIn;
            path[1] = leg.tokenOut;
            IV2Router(leg.router).swapExactTokensForTokens(amountIn, 0, path, address(this), block.timestamp);
        } else {
            IV3Router(leg.router).exactInputSingle(
                IV3Router.ExactInputSingleParams({
                    tokenIn: tokenIn,
                    tokenOut: leg.tokenOut,
                    fee: leg.fee,
                    recipient: address(this),
                    deadline: block.timestamp,
                    amountIn: amountIn,
                    amountOutMinimum: 0,
                    sqrtPriceLimitX96: 0
                })
            );
        }
        return IERC20(leg.tokenOut).balanceOf(address(this)) - beforeOut;
    }

    function sweep(address token) external onlyOwner {
        _call(token, abi.encodeCall(IERC20.transfer, (owner, IERC20(token).balanceOf(address(this)))));
    }

    function _approve(address token, address spender, uint256 amount) private {
        _call(token, abi.encodeCall(IERC20.approve, (spender, amount)));
    }

    /// Handles tokens like USDT that return no bool.
    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || token.code.length == 0 || (ret.length != 0 && !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }
}
