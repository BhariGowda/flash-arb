// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ask, IPoolManager, IWETH, Leg, Maker, Runner, Scout, Seen, Told, Try, _worth} from "./NewPools.sol";

// A throwaway check for the new pool study, only run inside eth_call. It repeats the swaps of Scout and tells which of them reverted and why.

/// The first four bytes of the error of the swap of $5 (buy, sell) and of the smallest round trip (buy old, buy new). 0 when nothing reverted.
struct Why { bytes4 buy; bytes4 sell; bytes4 buyOld; bytes4 buyNew; }

contract Reverts is Scout {
    constructor(IPoolManager manager, IWETH weth, Maker maker) Scout(manager, weth, maker) {}

    function why(Ask calldata a) external returns (Why[] memory o, uint256 looked) {
        Work memory w;
        Told memory t;
        w.r = _runner();
        if (a.usd.length == 0) w.five = a.five; else (, w.five,) = _path(w.r, a.usd, a.five, false);
        _own(a, w, t);
        o = new Why[](a.olds.length);
        for (; looked < a.olds.length; looked++) {
            if (gasleft() < 180_000_000 && looked != 0) break;
            (Leg memory p, uint256 y) = _unpack(a, looked);
            Seen memory s;
            uint256 five = w.five;
            if (a.there[y].length != 0) (, five,) = _path(w.r, a.there[y], w.five, false);
            uint256 x = _price(p, s, five);
            if (s.price == 0 || five == 0) continue;
            _one(a, w, t, p, y, x, o[looked]);
        }
    }

    function _one(Ask calldata a, Work memory w, Told memory t, Leg memory p, uint256 y, uint256 x, Why memory o) internal {
        Leg memory n = a.pool;
        uint256 out;
        if (t.sell != 0 && _canPay(p)) {
            (, out, o.buy) = _path(w.r, _join(a.there[y], p, _none()), w.five, false);
            n.zeroForOne = !n.zeroForOne;
            if (out != 0) o.buyOld = _error(_try(w.r, _join(a.there[y], p, _one(n)), a.min));
            n.zeroForOne = !n.zeroForOne;
        }
        p.zeroForOne = !p.zeroForOne;
        if (t.buy != 0 && x != 0 && _canPay(p)) {
            (, out, o.sell) = _path(w.r, _join(_none(), p, a.back[y]), x < t.heldByManager ? x : t.heldByManager, false);
            if (out != 0) o.buyNew = _error(_try(w.r, _join(_one(n), p, a.back[y]), a.min));
        }
    }

    function _error(Try memory r) internal pure returns (bytes4) { return r.ok ? bytes4(0) : r.error.length < 4 ? bytes4(0xffffffff) : bytes4(r.error); }
}
