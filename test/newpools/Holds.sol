// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// A throwaway contract for the new pool study. It is only ever run inside eth_call and was never deployed.

interface IManagerState {
    function extsload(bytes32) external view returns (bytes32);
    function balanceOf(address owner, uint256 id) external view returns (uint256);
}

struct Walk { bytes32 id; int24 spacing; }
/// Every tick at which the liquidity of a V4 pool changes, lowest first, with its change. So what the pool holds can be added up exactly, without a swap.
struct Steps { uint160 sqrtPriceX96; int24 tick; uint128 liquidity; int24[] ticks; int128[] nets; }
/// claim: what `who` has as a credit at the pool manager, instead of in its own balance.
struct Balance { address token; address who; bool claim; }

contract Holds {
    uint256 internal constant POOLS_SLOT = 6;
    int24 internal constant MAX_TICK = 887272;

    /// known[i] is false for a balance that could not be read. looked tells how many pools were reached before the gas ran low.
    function read(IManagerState manager, Walk[] calldata pools, Balance[] calldata who) external view returns (Steps[] memory steps, uint256 looked, uint256[] memory amounts, bool[] memory known) {
        (amounts, known) = (new uint256[](who.length), new bool[](who.length));
        for (uint256 i; i < who.length; i++) {
            if (!who[i].claim && who[i].token == address(0)) { (amounts[i], known[i]) = (who[i].who.balance, true); continue; }
            (bool ok, bytes memory d) = who[i].claim
                ? address(manager).staticcall(abi.encodeCall(IManagerState.balanceOf, (who[i].who, uint256(uint160(who[i].token)))))
                : who[i].token.staticcall(abi.encodeWithSelector(0x70a08231, who[i].who));
            if (ok && d.length >= 32) (amounts[i], known[i]) = (abi.decode(d, (uint256)), true);
        }
        steps = new Steps[](pools.length);
        for (; looked < pools.length; looked++) {
            if (looked != 0 && gasleft() < 100_000_000) break;
            steps[looked] = _walk(manager, pools[looked]);
        }
    }

    function _walk(IManagerState manager, Walk calldata p) internal view returns (Steps memory s) {
        uint256 pool = uint256(keccak256(abi.encode(p.id, POOLS_SLOT)));
        uint256 slot0 = uint256(manager.extsload(bytes32(pool)));
        (s.sqrtPriceX96, s.tick) = (uint160(slot0), int24(uint24(slot0 >> 160)));
        s.liquidity = uint128(uint256(manager.extsload(bytes32(pool + 3))));
        int256 last = MAX_TICK / p.spacing;
        uint256 n;
        (s.ticks, s.nets) = (new int24[](64), new int128[](64));
        for (int256 word = -last - 1 >> 8; word <= last >> 8; word++) {
            uint256 bits = uint256(manager.extsload(keccak256(abi.encode(word, pool + 5))));
            for (uint256 bit; bits != 0; (bits >>= 1, bit++)) {
                if (bits & 1 == 0) continue;
                int256 tick = (word * 256 + int256(bit)) * p.spacing;
                if (n == s.ticks.length) (s.ticks, s.nets) = _longer(s.ticks, s.nets);
                s.ticks[n] = int24(tick);
                s.nets[n++] = int128(int256(uint256(manager.extsload(keccak256(abi.encode(tick, pool + 4))))) >> 128);
            }
        }
        (int24[] memory t, int128[] memory d) = (s.ticks, s.nets);
        assembly { mstore(t, n) mstore(d, n) }
    }

    function _longer(int24[] memory a, int128[] memory b) internal pure returns (int24[] memory x, int128[] memory y) {
        (x, y) = (new int24[](2 * a.length), new int128[](2 * a.length));
        for (uint256 i; i < a.length; i++) (x[i], y[i]) = (a[i], b[i]);
    }
}
