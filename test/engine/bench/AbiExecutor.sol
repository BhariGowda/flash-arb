// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, IMorpho} from "../../../src/engine/Interfaces.sol";

/// A Morpho loan and a list of router calls that were ABI-encoded off chain, the usual shape of a general executor.
/// Written only to be compared with in the benchmark. It has the same checks as FlashArb: owner, lender, deadline and
/// the minimum profit after the repayment.
contract AbiExecutor {
    struct Step {
        address router;
        address tokenIn;
        uint256 amountAt; // where in `data` the input amount goes, which is known only after the step before
        bytes data;
    }

    address public immutable owner;
    address public immutable morpho;

    constructor(address morpho_) {
        (owner, morpho) = (msg.sender, morpho_);
    }

    function execute(address token, uint256 amount, Step[] calldata steps, uint256 minProfit, uint256 deadline)
        external
        returns (uint256 profit)
    {
        require(msg.sender == owner, "owner");
        require(block.timestamp <= deadline, "expired");
        uint256 start = IERC20(token).balanceOf(address(this));
        IMorpho(morpho).flashLoan(token, amount, abi.encode(token, steps));
        uint256 end = IERC20(token).balanceOf(address(this));
        require(end >= start + minProfit, "profit");
        profit = end - start;
        _call(token, abi.encodeCall(IERC20.transfer, (owner, end)));
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        require(msg.sender == morpho, "morpho");
        (address token, Step[] memory steps) = abi.decode(data, (address, Step[]));
        for (uint256 i; i < steps.length; ++i) {
            Step memory s = steps[i];
            uint256 amount = IERC20(s.tokenIn).balanceOf(address(this));
            _call(s.tokenIn, abi.encodeCall(IERC20.approve, (s.router, amount)));
            bytes memory input = s.data;
            uint256 at = s.amountAt;
            require(at + 32 <= input.length, "offset");
            assembly ("memory-safe") {
                mstore(add(add(input, 32), at), amount)
            }
            (bool ok,) = s.router.call(input);
            require(ok, "router");
        }
        _call(token, abi.encodeCall(IERC20.approve, (msg.sender, assets)));
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        require(ok && token.code.length != 0 && (ret.length == 0 || abi.decode(ret, (bool))), "token");
    }
}
