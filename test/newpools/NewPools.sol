// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Throwaway contracts for the new pool study. They are only ever run inside eth_call and were never deployed.
// engine/newpools/simulate.js creates the Driver and uses it in one call on the real state at the end of a block, without any override.

struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }

/// One swap. kind 0 is a V4 pool, 1 a pool with the V3 swap function, 2 a V2 pair with its fee in key.fee (parts of a million), 3 a pair that
/// quotes itself (Aerodrome). For kinds 1 to 3 key.currency0 and key.currency1 are token0 and token1 of the pool.
struct Leg { uint8 kind; address target; PoolKey key; bool zeroForOne; }
struct Plan { uint256 route; uint256 amountIn; }
/// What the best trade of a route does. in_ is what it really used of the start currency.
struct Try { bool ok; uint256 in_; int256 profit; uint256 gasUsed; bytes error; }
struct Found { uint256 route; uint256 amountIn; int256 profit; uint256 in_; uint256 gasUsed; }
/// routes and the smallest size that is tried for each of them. before are trades that come first on the same state (shared liquidity).
struct Job { Leg[][] routes; uint256[] min; Leg[][] beforeLegs; uint256[] beforeIn; uint256 rounds; }
struct Outcome { Found[] found; int256[] beforeProfit; Found[] firstOfRoute; uint256 totalGas; }
struct State { bool ok; uint160 sqrtPriceX96; uint128 liquidity; uint256 out0; uint256 out1; bytes error; }

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
}

interface IWETH {
    function deposit() external payable;
    function withdraw(uint256) external;
}

interface IPoolManager {
    function unlock(bytes calldata) external returns (bytes memory);
    function swap(PoolKey memory, SwapParams memory, bytes calldata) external returns (int256);
    function sync(address) external;
    function settle() external payable returns (uint256);
    function take(address, address, uint256) external;
    function extsload(bytes32) external view returns (bytes32);
}

interface IV3Pool {
    function swap(address, bool, int256, uint160, bytes calldata) external returns (int256, int256);
    function liquidity() external view returns (uint128);
}

interface IPair {
    function getReserves() external view returns (uint256, uint256, uint256);
    function getAmountOut(uint256, address) external view returns (uint256);
    function swap(uint256, uint256, address, bytes calldata) external;
}

/// Starts with no tokens. It borrows from the V4 pool manager, which lends inside unlock for free, swaps in a cycle and repays in the same call.
contract Runner {
    uint160 internal constant MIN_PRICE = 4295128740;
    uint160 internal constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;

    IPoolManager internal immutable MANAGER;
    IWETH internal immutable WETH;
    address internal immutable OWNER;
    address internal paying; // the V3 pool that may ask for its tokens now
    address internal payToken;

    error Answer(uint256 in_, int256 profit, uint256 gasUsed);
    error Reach(uint256 out);
    error Stopped(string why);

    constructor(IPoolManager manager, IWETH weth) { MANAGER = manager; WETH = weth; OWNER = msg.sender; }

    receive() external payable {}

    // ---- the round trip ----

    /// Runs a cycle and keeps its profit. Everything is undone when the profit is not above zero.
    function run(Leg[] calldata legs, uint256 amountIn) public returns (uint256 in_, uint256 profit, uint256 gasUsed) {
        require(msg.sender == OWNER || msg.sender == address(this));
        address start = _in(legs[0]);
        uint256 before = _balance(start);
        uint256 g = gasleft();
        in_ = abi.decode(MANAGER.unlock(abi.encode(uint8(0), abi.encode(legs, amountIn))), (uint256));
        gasUsed = g - gasleft();
        uint256 after_ = _balance(start);
        if (after_ <= before) revert Stopped("no profit");
        profit = after_ - before;
    }

    /// The same, but it always undoes everything and tells the result through an error, also when it is a loss.
    function attempt(Leg[] calldata legs, uint256 amountIn) external {
        uint256 g = gasleft();
        bytes memory r = MANAGER.unlock(abi.encode(uint8(1), abi.encode(legs, amountIn)));
        (uint256 in_, int256 profit) = abi.decode(r, (uint256, int256));
        revert Answer(in_, profit, g - gasleft());
    }

    /// Everything that a pool can pay out of one token when its price is pushed to the end.
    function reach(Leg calldata leg) external {
        if (leg.kind == 0) MANAGER.unlock(abi.encode(uint8(2), abi.encode(leg)));
        paying = address(0);
        IV3Pool(leg.target).swap(address(this), leg.zeroForOne, type(int256).max, leg.zeroForOne ? MIN_PRICE : MAX_PRICE, "");
    }

    function unlockCallback(bytes calldata raw) external returns (bytes memory) {
        require(msg.sender == address(MANAGER));
        (uint8 what, bytes memory data) = abi.decode(raw, (uint8, bytes));
        if (what == 2) {
            Leg memory leg = abi.decode(data, (Leg));
            int256 d = MANAGER.swap(leg.key, SwapParams(leg.zeroForOne, -int256(uint256(type(uint128).max >> 1)), leg.zeroForOne ? MIN_PRICE : MAX_PRICE), "");
            int128 out = leg.zeroForOne ? int128(d) : int128(d >> 128);
            revert Reach(out > 0 ? uint256(uint128(out)) : 0);
        }
        (Leg[] memory legs, uint256 amountIn) = abi.decode(data, (Leg[], uint256));
        (uint256 used, uint256 out_, bool inHand) = _cycle(legs, amountIn);
        address start = _in(legs[0]);
        // A loss cannot be settled from nothing. When it is only asked for, it is told. Otherwise the whole transaction fails.
        int256 profit = int256(out_) - int256(used);
        if (profit <= 0) {
            if (what == 0) revert Stopped("no profit");
            revert Answer(used, profit, 0);
        }
        if (inHand) _settle(start, used); else MANAGER.take(start, address(this), uint256(profit));
        return what == 0 ? abi.encode(used) : abi.encode(used, profit);
    }

    /// used is the debt in the start currency, out what came back of it. inHand tells whether that is in this contract or a credit at the manager.
    function _cycle(Leg[] memory legs, uint256 amount) internal returns (uint256 used, uint256 out, bool inHand) {
        address have = _in(legs[0]);
        used = amount;
        out = amount;
        if (legs[0].kind != 0) { MANAGER.take(have, address(this), amount); inHand = true; }
        for (uint256 i; i < legs.length; i++) {
            Leg memory leg = legs[i];
            address need = _in(leg);
            if (need != have) { (out, inHand) = (_wrap(have, need, out, inHand), true); have = need; }
            uint256 took;
            uint256 given = out;
            if (leg.kind == 0) {
                if (inHand) given = _settle(have, out);
                (took, out) = _v4(leg, given);
                // What a pool without enough liquidity leaves over: less debt in the first swap, otherwise a rest that cannot be sold and counts as zero.
                if (took < given) { if (i == 0) used = took; else MANAGER.take(have, address(this), given - took); }
                inHand = false;
            } else {
                if (!inHand) {
                    uint256 b = _balance(have);
                    MANAGER.take(have, address(this), out);
                    given = _balance(have) - b;
                    inHand = true;
                }
                (took, out) = _pool(leg, given);
                if (took < given && i == 0) { _settle(have, given - took); used = took; }
            }
            have = _out(leg);
            if (out == 0) break;
        }
        address start = _in(legs[0]);
        if (out != 0 && have != start) { out = _wrap(have, start, out, inHand); inHand = true; }
    }

    function _v4(Leg memory leg, uint256 amount) internal returns (uint256 took, uint256 out) {
        int256 d = MANAGER.swap(leg.key, SwapParams(leg.zeroForOne, -int256(amount), leg.zeroForOne ? MIN_PRICE : MAX_PRICE), "");
        (int128 a, int128 b) = leg.zeroForOne ? (int128(d >> 128), int128(d)) : (int128(d), int128(d >> 128));
        if (a > 0 || b < 0) revert Stopped("the swap went the wrong way");
        return (uint256(uint128(-a)), uint256(uint128(b)));
    }

    function _pool(Leg memory leg, uint256 amount) internal returns (uint256 took, uint256 out) {
        (address tokenIn, address tokenOut) = (_in(leg), _out(leg));
        uint256 b = _balance(tokenOut);
        if (leg.kind == 1) {
            uint256 a = _balance(tokenIn);
            (paying, payToken) = (leg.target, tokenIn);
            IV3Pool(leg.target).swap(address(this), leg.zeroForOne, int256(amount), leg.zeroForOne ? MIN_PRICE : MAX_PRICE, "");
            paying = address(0);
            took = a - _balance(tokenIn);
        } else {
            took = amount;
            if (!_pair(leg, tokenIn, amount)) return (amount, 0);
        }
        out = _balance(tokenOut) - b;
    }

    function _pair(Leg memory leg, address tokenIn, uint256 amount) internal returns (bool) {
        uint256 came = IERC20(tokenIn).balanceOf(leg.target);
        _send(tokenIn, leg.target, amount);
        came = IERC20(tokenIn).balanceOf(leg.target) - came; // less than amount when the token keeps a part of every transfer
        uint256 pays;
        if (leg.kind == 3) pays = IPair(leg.target).getAmountOut(came, tokenIn);
        else {
            (uint256 r0, uint256 r1,) = IPair(leg.target).getReserves();
            uint256 x = came * (1e6 - leg.key.fee);
            pays = leg.zeroForOne ? x * r1 / (r0 * 1e6 + x) : x * r0 / (r1 * 1e6 + x);
        }
        if (pays == 0) return false;
        IPair(leg.target).swap(leg.zeroForOne ? 0 : pays, leg.zeroForOne ? pays : 0, address(this), "");
        return true;
    }

    /// The swap callback of every V3 pool, whatever its name is. All of them have the same arguments.
    fallback() external {
        (int256 d0, int256 d1) = abi.decode(msg.data[4:68], (int256, int256));
        if (paying == address(0)) revert Reach(uint256(-(d0 < d1 ? d0 : d1)));
        if (msg.sender != paying) revert Stopped("not the pool");
        _send(payToken, msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    function _wrap(address have, address need, uint256 amount, bool inHand) internal returns (uint256) {
        if (!(have == address(0) && need == address(WETH)) && !(have == address(WETH) && need == address(0))) revert Stopped("the legs do not fit");
        if (!inHand) MANAGER.take(have, address(this), amount);
        if (have == address(0)) WETH.deposit{value: amount}(); else WETH.withdraw(amount);
        return amount;
    }

    function _settle(address token, uint256 amount) internal returns (uint256) {
        if (token == address(0)) return MANAGER.settle{value: amount}();
        MANAGER.sync(token);
        _send(token, address(MANAGER), amount);
        return MANAGER.settle();
    }

    function _send(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory r) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert Stopped("the token refused a transfer");
    }

    function _balance(address token) internal view returns (uint256) { return token == address(0) ? address(this).balance : IERC20(token).balanceOf(address(this)); }
    function _in(Leg memory l) internal pure returns (address) { return l.zeroForOne ? l.key.currency0 : l.key.currency1; }
    function _out(Leg memory l) internal pure returns (address) { return l.zeroForOne ? l.key.currency1 : l.key.currency0; }
}

contract Driver {
    bytes32 internal constant POOLS_SLOT = bytes32(uint256(6));
    uint256 internal constant TRY_GAS = 30_000_000;

    IPoolManager internal immutable MANAGER;
    IWETH internal immutable WETH;

    constructor(IPoolManager manager, IWETH weth) { MANAGER = manager; WETH = weth; }

    /// Price, active liquidity and what can be taken out of each pool.
    function states(Leg[] calldata pools) external returns (State[] memory out) {
        Runner r = new Runner(MANAGER, WETH);
        out = new State[](pools.length);
        for (uint256 i; i < pools.length; i++) {
            Leg memory p = pools[i];
            State memory s = out[i];
            s.ok = true;
            if (p.kind == 0) {
                bytes32 slot = keccak256(abi.encode(keccak256(abi.encode(p.key)), POOLS_SLOT));
                s.sqrtPriceX96 = uint160(uint256(MANAGER.extsload(slot)));
                s.liquidity = uint128(uint256(MANAGER.extsload(bytes32(uint256(slot) + 3))));
                if (s.sqrtPriceX96 == 0) { s.ok = false; continue; }
            } else if (p.target.code.length == 0) { s.ok = false; continue; }
            else if (p.kind == 1) {
                (bool ok, bytes memory d) = p.target.staticcall(abi.encodeWithSelector(0x3850c7bd)); // slot0()
                if (!ok || d.length < 32) { s.ok = false; continue; }
                assembly { mstore(add(s, 32), and(mload(add(d, 32)), 0xffffffffffffffffffffffffffffffffffffffff)) }
                s.liquidity = IV3Pool(p.target).liquidity();
                if (s.sqrtPriceX96 == 0) { s.ok = false; continue; }
            } else {
                (s.out0, s.out1,) = IPair(p.target).getReserves();
                continue;
            }
            p.zeroForOne = true;
            (s.out1, s.error) = _reach(r, p);
            p.zeroForOne = false;
            bytes memory e;
            (s.out0, e) = _reach(r, p);
            if (e.length != 0) s.error = e;
        }
    }

    function _reach(Runner r, Leg memory p) internal returns (uint256 out, bytes memory error) {
        try r.reach{gas: TRY_GAS}(p) {} catch (bytes memory e) {
            if (bytes4(e) == Runner.Reach.selector) assembly { out := mload(add(e, 36)) } else error = e.length > 200 ? abi.encodePacked(bytes32(e)) : e;
        }
    }

    function _try(Runner r, Leg[] memory legs, uint256 amount) internal returns (Try memory t) {
        uint256 g = gasleft();
        try r.attempt{gas: TRY_GAS}(legs, amount) {} catch (bytes memory e) {
            t.gasUsed = g - gasleft();
            if (bytes4(e) == Runner.Answer.selector) { t.ok = true; assembly { mstore(add(t, 32), mload(add(e, 36))) mstore(add(t, 64), mload(add(e, 68))) } } else t.error = e.length > 200 ? abi.encodePacked(bytes32(e)) : e;
        }
    }

    /// Fixed sizes for every route.
    function tries(Leg[][] calldata routes, uint256[][] calldata sizes) external returns (Try[][] memory out) {
        Runner r = new Runner(MANAGER, WETH);
        out = new Try[][](routes.length);
        for (uint256 i; i < routes.length; i++) {
            out[i] = new Try[](sizes[i].length);
            for (uint256 k; k < sizes[i].length; k++) out[i][k] = _try(r, routes[i], sizes[i][k]);
        }
    }

    /// Finds the best size of every route, takes the best of them, and looks again on the changed state, up to `rounds` times. Then a second contract
    /// that holds nothing repeats the found trades from the state as it was. The smallest size of a route is worth about ten cents.
    function search(Job calldata job) external returns (Outcome memory o) {
        o.beforeProfit = new int256[](job.beforeIn.length);
        Runner first = new Runner(MANAGER, WETH);
        for (uint256 i; i < job.beforeIn.length; i++) try first.run(job.beforeLegs[i], job.beforeIn[i]) returns (uint256, uint256 p, uint256) { o.beforeProfit[i] = int256(p); } catch { o.beforeProfit[i] = -1; }
        Plan[] memory plans;
        (plans, o.firstOfRoute) = _look(job.routes, job.min, job.rounds);
        (o.found, o.totalGas) = _repeat(new Runner(MANAGER, WETH), job.routes, plans);
    }

    function _repeat(Runner r, Leg[][] calldata routes, Plan[] memory plans) internal returns (Found[] memory found, uint256 totalGas) {
        found = new Found[](plans.length);
        uint256 g = gasleft();
        for (uint256 i; i < plans.length; i++) {
            (uint256 in_, uint256 p, uint256 used) = r.run(routes[plans[i].route], plans[i].amountIn);
            found[i] = Found(plans[i].route, plans[i].amountIn, int256(p), in_, used);
        }
        totalGas = g - gasleft();
    }

    function _look(Leg[][] calldata routes, uint256[] calldata min, uint256 rounds) internal returns (Plan[] memory, Found[] memory) {
        try this.look(routes, min, rounds) { revert(); } catch (bytes memory e) {
            if (bytes4(e) != this.look.selector) assembly { revert(add(e, 32), mload(e)) }
            assembly { let n := mload(e) e := add(e, 4) mstore(e, sub(n, 4)) }
            return abi.decode(e, (Plan[], Found[]));
        }
    }

    /// Only for search. Undoes itself and tells the plans through an error.
    function look(Leg[][] calldata routes, uint256[] calldata min, uint256 rounds) external {
        require(msg.sender == address(this));
        Runner r = new Runner(MANAGER, WETH);
        Plan[] memory plans = new Plan[](rounds);
        Found[] memory firstOfRoute = new Found[](routes.length);
        uint256 n;
        for (; n < rounds; n++) {
            Found memory best;
            for (uint256 i; i < routes.length; i++) {
                if (n != 0 && firstOfRoute[i].profit <= 0) continue; // another trade never opens a closed route by enough to matter
                Found memory f = _best(r, routes[i], min[i]);
                f.route = i;
                if (n == 0) firstOfRoute[i] = f;
                if (f.profit > best.profit) best = f;
            }
            if (best.profit <= 0) break;
            plans[n] = Plan(best.route, best.amountIn);
            r.run(routes[best.route], best.amountIn);
        }
        assembly { mstore(plans, n) }
        bytes memory out = abi.encodeWithSelector(this.look.selector, plans, firstOfRoute);
        assembly { revert(add(out, 32), mload(out)) }
    }

    /// The best size of one route. What a cycle pays is concave in its size, so a route that loses at the two smallest sizes loses at every size.
    function _best(Runner r, Leg[] memory legs, uint256 min) internal returns (Found memory f) {
        uint256 at = min;
        uint256 misses;
        f.profit = type(int256).min;
        for (uint256 k; k < 40; k++) {
            Try memory t = _try(r, legs, at);
            if (t.ok && t.profit > f.profit) { f.amountIn = at; f.profit = t.profit; f.in_ = t.in_; f.gasUsed = t.gasUsed; misses = 0; }
            else if (++misses == 2) break;
            at *= 3;
        }
        if (f.amountIn == 0 || f.profit <= 0) return f;
        uint256 lo = f.amountIn / 3;
        uint256 hi = f.amountIn * 3;
        for (uint256 k; k < 16; k++) { // the range gets a third smaller each time
            uint256 a = lo + (hi - lo) / 3;
            uint256 b = hi - (hi - lo) / 3;
            (int256 pa, int256 pb) = (_keep(r, legs, a, f), _keep(r, legs, b, f));
            if (pa >= pb) hi = b; else lo = a;
        }
    }

    function _keep(Runner r, Leg[] memory legs, uint256 at, Found memory f) internal returns (int256) {
        Try memory t = _try(r, legs, at);
        if (!t.ok) return type(int256).min;
        if (t.profit > f.profit) { f.amountIn = at; f.profit = t.profit; f.in_ = t.in_; f.gasUsed = t.gasUsed; }
        return t.profit;
    }
}
