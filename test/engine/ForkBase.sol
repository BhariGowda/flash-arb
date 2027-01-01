// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

/// Addresses on Base and one way to open a fork: pinned to a block, or not at all.
abstract contract ForkBase is Test {
    address internal constant MANAGER = 0x498581fF718922c3f8e6A244956aF099B2652b2b; // the one in scanner/config.js
    address internal constant MORPHO = 0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb;
    address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address internal constant USDT = 0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;

    bytes32 internal constant MANAGER_CODE_HASH = 0x83b2af6e9f3158defc2811cbcb0db71ecf8b2ba2abea39c39e370ac5c6f43eb6;
    bytes32 internal constant MORPHO_CODE_HASH = 0xaa76348c0b91e5dfcece228ef6847b0c5081656d2def05c5617bcab659f0b819;

    /// Opens the state at the END of `blockNumber`. Without BASE_RPC_URL the test is skipped.
    /// Any other problem, such as a node without that state, fails the test. There is no fallback to another block.
    function _fork(uint256 blockNumber) internal {
        string memory rpc = vm.envOr("BASE_RPC_URL", string(""));
        vm.skip(bytes(rpc).length == 0, "BASE_RPC_URL is not set");
        vm.createSelectFork(rpc, blockNumber);
        assertEq(block.chainid, 8453, "the RPC URL is not for Base");
        assertEq(block.number, blockNumber, "the fork is not at the pinned block");
        assertEq(MANAGER.codehash, MANAGER_CODE_HASH, "PoolManager code differs from the source that was read");
        assertEq(MORPHO.codehash, MORPHO_CODE_HASH, "Morpho code differs from the source that was read");
    }
}
