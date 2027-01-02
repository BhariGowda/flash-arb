// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IPoolManager, IWETH, Leg, Maker, Runner} from "./NewPools.sol";

// A throwaway check for the new pool study, only run inside eth_call. One swap in each of many pools with a hook, and the whole error when it reverts.

/// liquidity: what is active at the current price. out: what the swap paid. error: empty when the swap went through. gasUsed also counts when it did not.
struct Answered { uint128 liquidity; uint160 sqrtPriceX96; uint256 out; uint256 gasUsed; bytes error; }

contract Refused {
    bytes32 internal constant POOLS_SLOT = bytes32(uint256(6));
    IPoolManager internal immutable MANAGER;
    IWETH internal immutable WETH;
    Maker internal immutable MAKER;

    constructor(IPoolManager manager, IWETH weth, Maker maker) { MANAGER = manager; WETH = weth; MAKER = maker; }

    /// Stops before the gas is used up. looked tells how many were reached.
    function ask(Leg[] calldata legs, uint256[] calldata amounts, uint256 gasEach) external returns (Answered[] memory o, uint256 looked) {
        Runner r = MAKER.make(MANAGER, WETH);
        o = new Answered[](legs.length);
        for (; looked < legs.length; looked++) {
            if (gasleft() < gasEach + gasEach / 32 + 5_000_000) break;
            Answered memory a = o[looked];
            uint256 slot = uint256(keccak256(abi.encode(keccak256(abi.encode(legs[looked].key)), POOLS_SLOT)));
            a.sqrtPriceX96 = uint160(uint256(MANAGER.extsload(bytes32(slot))));
            a.liquidity = uint128(uint256(MANAGER.extsload(bytes32(slot + 3))));
            Leg[] memory one = new Leg[](1);
            one[0] = legs[looked];
            uint256 g = gasleft();
            try r.path{gas: gasEach}(one, amounts[looked], false) {} catch (bytes memory e) {
                a.gasUsed = g - gasleft();
                if (bytes4(e) == Runner.Taste.selector) { uint256 out; assembly { out := mload(add(e, 68)) } a.out = out; }
                else a.error = e.length == 0 ? abi.encodePacked(bytes4(0xffffffff)) : e.length > 600 ? abi.encodePacked(bytes32(e)) : e;
            }
        }
    }
}
