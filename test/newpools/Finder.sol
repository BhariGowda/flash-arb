// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// A throwaway contract for the new pool study. It is only ever run inside eth_call and was never deployed.

/// One kind of pool of one factory: the function that gives a pool for two tokens and a third value, and the values to ask for.
struct Spec { address factory; bytes4 fn; uint256[] values; }

/// Asks many factories for the pools of many tokens in one call.
contract Finder {
    /// One word for each pool: token (32 bits), ys (16), spec (16), value (16), pool (160, the lowest).
    function find(address[] calldata tokens, address[] calldata ys, Spec[] calldata specs) external view returns (uint256[] memory out) {
        out = new uint256[](tokens.length * 64);
        uint256 n;
        for (uint256 t; t < tokens.length; t++) for (uint256 y; y < ys.length; y++) {
            if (tokens[t] == ys[y]) continue;
            for (uint256 s; s < specs.length; s++) for (uint256 v; v < specs[s].values.length; v++) {
                (bool ok, bytes memory d) = specs[s].factory.staticcall(abi.encodeWithSelector(specs[s].fn, tokens[t], ys[y], specs[s].values[v]));
                require(ok && d.length == 32, "a factory did not answer");
                uint256 pool = abi.decode(d, (uint256));
                if (pool != 0) out[n++] = t << 208 | y << 192 | s << 176 | v << 160 | pool;
            }
        }
        assembly { mstore(out, n) }
    }
}
