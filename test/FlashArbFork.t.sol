// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FlashArb, IERC20, IV2Router} from "../src/FlashArb.sol";

/// Real mainnet contracts, but the price gap is CREATED by the test (a whale sells WETH on Sushi).
/// This proves the plumbing. It does not prove that a live opportunity exists.
contract FlashArbForkTest is Test {
    address constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address constant V3 = 0xE592427A0AEce92De3Edee1F18E0157C05861564;
    address constant SUSHI = 0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F;
    address constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;
    address constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;

    function test_forkArb() public {
        string memory rpc = vm.envOr("ETH_RPC_URL", string(""));
        vm.skip(bytes(rpc).length == 0);
        vm.createSelectFork(rpc);

        address pair = 0x397FF1542f962076d0BFE58eA045FfA2d347ACa0; // Sushi USDC/WETH
        uint256 dump = IERC20(WETH).balanceOf(pair) / 5;
        deal(WETH, address(this), dump);
        IERC20(WETH).approve(SUSHI, dump);
        address[] memory path = new address[](2);
        path[0] = WETH;
        path[1] = USDC;
        IV2Router(SUSHI).swapExactTokensForTokens(dump, 0, path, address(this), block.timestamp);

        uint256 loan = IERC20(USDC).balanceOf(pair) / 20;
        FlashArb arb = new FlashArb(MORPHO);
        FlashArb.Leg[] memory l = new FlashArb.Leg[](2);
        l[0] = FlashArb.Leg(FlashArb.Dex.V2, SUSHI, WETH, 0);
        l[1] = FlashArb.Leg(FlashArb.Dex.V3, V3, USDC, 500);
        uint256 profit = arb.execute(USDC, loan, l, 1, block.timestamp);
        assertGt(profit, 0);
        emit log_named_decimal_uint("USDC profit (artificial gap)", profit, 6);
    }
}
