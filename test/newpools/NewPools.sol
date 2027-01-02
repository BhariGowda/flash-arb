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
/// quick: the profit of every route at four fixed sizes: min, 30 x min, 900 x min, 27,000 x min. The lowest number means that it failed.
struct Outcome { Found[] found; int256[] beforeProfit; int256[4][] quick; bytes4[] errors; Found[] first; uint256 totalGas; }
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
    bool internal tasting;

    error Answer(uint256 in_, int256 profit, uint256 gasUsed);
    error Reach(uint256 out);
    error Taste(uint256 took, uint256 out);
    error Stopped(string why);

    constructor(IPoolManager manager, IWETH weth, address owner) { MANAGER = manager; WETH = weth; OWNER = owner; }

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

    /// One swap of an exact size in one pool, told through an error.
    function taste(Leg calldata leg, uint256 amount, uint160 limit) external {
        tasting = true;
        if (leg.kind == 0) MANAGER.unlock(abi.encode(uint8(3), abi.encode(leg, amount, limit)));
        IV3Pool(leg.target).swap(address(this), leg.zeroForOne, int256(amount), limit, "");
        revert Taste(0, 0);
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
        if (what == 3) {
            (Leg memory one, uint256 amount, uint160 limit) = abi.decode(data, (Leg, uint256, uint160));
            (uint256 a, uint256 b) = _v4(one, amount, limit);
            revert Taste(a, b);
        }
        (Leg[] memory legs, uint256 amountIn) = abi.decode(data, (Leg[], uint256));
        if (what >= 4) {
            (uint256 a, uint256 b,,) = _cycle(legs, amountIn, false, what == 5);
            revert Taste(a, b);
        }
        (uint256 used, uint256 out_, bool inHand, bool ethLoan) = _cycle(legs, amountIn, true, false);
        address start = _in(legs[0]);
        // A loss cannot be settled from nothing. When it is only asked for, it is told. Otherwise the whole transaction fails.
        int256 profit = int256(out_) - int256(used);
        if (profit <= 0) {
            if (what == 0) revert Stopped("no profit");
            revert Answer(used, profit, 0);
        }
        if (ethLoan) {
            if (!inHand) MANAGER.take(start, address(this), out_);
            _repayEth(used);
        } else if (inHand) _settle(start, used);
        else MANAGER.take(start, address(this), uint256(profit));
        return what == 0 ? abi.encode(used) : abi.encode(used, profit);
    }

    /// Swaps one after another that do not have to come back to the start, told through an error. Real transfers, as in a round trip. With deliver every
    /// token that a V4 pool pays is taken out of the manager, so a token that refuses to move cannot hide there.
    function path(Leg[] calldata legs, uint256 amount, bool deliver) external {
        MANAGER.unlock(abi.encode(deliver ? uint8(5) : uint8(4), abi.encode(legs, amount)));
    }

    /// used is the debt in the start currency, out what came back of it. inHand tells whether that is in this contract or a credit at the manager.
    /// A loan of WETH is taken in ETH, because the manager holds ETH and only little WETH. ethLoan tells that.
    function _cycle(Leg[] memory legs, uint256 amount, bool close, bool deliver) internal returns (uint256 used, uint256 out, bool inHand, bool ethLoan) {
        address have = _in(legs[0]);
        used = amount;
        out = amount;
        if (legs[0].kind != 0) {
            ethLoan = have == address(WETH);
            uint256 b = _balance(have);
            MANAGER.take(ethLoan ? address(0) : have, address(this), amount);
            if (ethLoan) WETH.deposit{value: amount}();
            out = _balance(have) - b;
            inHand = true;
        }
        for (uint256 i; i < legs.length; i++) {
            Leg memory leg = legs[i];
            address need = _in(leg);
            if (need != have) { (out, inHand) = (_wrap(have, need, out, inHand), true); have = need; }
            uint256 took;
            uint256 given = out;
            if (leg.kind == 0) {
                if (inHand) given = _settle(have, out);
                (took, out) = _v4(leg, given, leg.zeroForOne ? MIN_PRICE : MAX_PRICE);
                // What a pool without enough liquidity leaves over: less debt in the first swap, otherwise a rest that cannot be sold and counts as zero.
                if (took < given) { if (i == 0) used = took; else MANAGER.take(have, address(this), given - took); }
                inHand = false;
                if (deliver && out != 0) {
                    uint256 b = _balance(_out(leg));
                    MANAGER.take(_out(leg), address(this), out);
                    out = _balance(_out(leg)) - b;
                    inHand = true;
                }
            } else {
                if (!inHand) {
                    uint256 b = _balance(have);
                    MANAGER.take(have, address(this), out);
                    given = _balance(have) - b;
                    inHand = true;
                }
                (took, out) = _pool(leg, given);
                if (took < given && i == 0) { if (ethLoan) _repayEth(given - took); else _settle(have, given - took); used = amount - (given - took); }
            }
            have = _out(leg);
            if (out == 0) break;
        }
        address start = _in(legs[0]);
        if (close && out != 0 && have != start) { out = _wrap(have, start, out, inHand); inHand = true; }
    }

    function _repayEth(uint256 amount) internal {
        WETH.withdraw(amount);
        MANAGER.settle{value: amount}();
    }

    function _v4(Leg memory leg, uint256 amount, uint160 limit) internal returns (uint256 took, uint256 out) {
        int256 d = MANAGER.swap(leg.key, SwapParams(leg.zeroForOne, -int256(amount), limit), "");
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
        if (tasting) revert Taste(uint256(d0 > 0 ? d0 : d1), uint256(-(d0 > 0 ? d1 : d0)));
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

/// Creates runners for the contracts below. Each of them would be over the size limit with the code of the runner inside.
contract Maker {
    function make(IPoolManager manager, IWETH weth) external returns (Runner) { return new Runner(manager, weth, msg.sender); }
}

contract Driver {
    uint256 internal constant TRY_GAS = 30_000_000;

    IPoolManager internal immutable MANAGER;
    IWETH internal immutable WETH;

    Maker internal immutable MAKER;

    constructor(IPoolManager manager, IWETH weth, Maker maker) { MANAGER = manager; WETH = weth; MAKER = maker; }

    function _runner() internal returns (Runner) { return MAKER.make(MANAGER, WETH); }

    function _try(Runner r, Leg[] memory legs, uint256 amount) internal returns (Try memory t) {
        uint256 g = gasleft();
        try r.attempt{gas: TRY_GAS}(legs, amount) {} catch (bytes memory e) {
            t.gasUsed = g - gasleft();
            if (bytes4(e) == Runner.Answer.selector) { t.ok = true; assembly { mstore(add(t, 32), mload(add(e, 36))) mstore(add(t, 64), mload(add(e, 68))) } } else t.error = e.length > 200 ? abi.encodePacked(bytes32(e)) : e;
        }
    }

    /// Tries every route at four sizes, finds the best size of the best six, takes the best of them, and looks again on the changed state, up to
    /// `rounds` times. Then a second contract that holds nothing repeats the found trades from the state as it was.
    function search(Job calldata job) external returns (Outcome memory o) {
        o.beforeProfit = new int256[](job.beforeIn.length);
        Runner first = _runner();
        for (uint256 i; i < job.beforeIn.length; i++) try first.run(job.beforeLegs[i], job.beforeIn[i]) returns (uint256, uint256 p, uint256) { o.beforeProfit[i] = int256(p); } catch { o.beforeProfit[i] = -1; }
        uint256[] memory top;
        (o.quick, o.errors, top) = _quick(job.routes, job.min);
        if (top.length == 0) return o;
        Plan[] memory plans;
        (plans, o.first) = _look(job.routes, job.min, top, job.rounds);
        (o.found, o.totalGas) = _repeat(_runner(), job.routes, plans);
    }

    function _quick(Leg[][] calldata routes, uint256[] calldata min) internal returns (int256[4][] memory quick, bytes4[] memory errors, uint256[] memory top) {
        Runner r = _runner();
        quick = new int256[4][](routes.length);
        errors = new bytes4[](routes.length);
        int256[] memory best = new int256[](routes.length);
        uint256 good;
        for (uint256 i; i < routes.length; i++) {
            uint256 at = min[i];
            for (uint256 k; k < 4; k++) {
                quick[i][k] = type(int256).min;
                if (k == 2 && best[i] <= 0) { quick[i][3] = type(int256).min; break; } // it loses at the two smallest sizes, so at every size
                Try memory t = _try(r, routes[i], at);
                if (t.ok) { quick[i][k] = t.profit; if (t.profit > best[i]) best[i] = t.profit; } else errors[i] = bytes4(t.error);
                at *= 30;
            }
            if (best[i] > 0) good++;
        }
        top = new uint256[](good < 6 ? good : 6);
        for (uint256 n; n < top.length; n++) {
            uint256 m;
            for (uint256 i; i < best.length; i++) if (best[i] > best[m]) m = i;
            top[n] = m;
            best[m] = 0;
        }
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

    function _look(Leg[][] calldata routes, uint256[] calldata min, uint256[] memory top, uint256 rounds) internal returns (Plan[] memory, Found[] memory) {
        try this.look(routes, min, top, rounds) { revert(); } catch (bytes memory e) {
            if (bytes4(e) != this.look.selector) assembly { revert(add(e, 32), mload(e)) }
            assembly { let n := mload(e) e := add(e, 4) mstore(e, sub(n, 4)) }
            return abi.decode(e, (Plan[], Found[]));
        }
    }

    /// Only for search. Undoes itself and tells the plans through an error.
    function look(Leg[][] calldata routes, uint256[] calldata min, uint256[] calldata top, uint256 rounds) external {
        require(msg.sender == address(this));
        Runner r = _runner();
        Plan[] memory plans = new Plan[](rounds);
        Found[] memory first = new Found[](top.length);
        uint256 n;
        for (; n < rounds; n++) {
            Found memory best;
            for (uint256 i; i < top.length; i++) {
                Found memory f = _best(r, routes[top[i]], min[top[i]]);
                f.route = top[i];
                if (n == 0) first[i] = f;
                if (f.profit > best.profit) best = f;
            }
            if (best.profit <= 0) break;
            plans[n] = Plan(best.route, best.amountIn);
            r.run(routes[best.route], best.amountIn);
        }
        assembly { mstore(plans, n) }
        bytes memory out = abi.encodeWithSelector(this.look.selector, plans, first);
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


/// One older pool in one word: kind (8 bits), which side token of the new pool's other token it has (8), which token is on its other side (16), fee (24),
/// tick spacing (24), and the pool, or the hooks of a V4 pool (160).
type Packed is uint256;

/// pool buys with its quote token. usd are the swaps from a dollar token to the quote token, none when the quote token is a dollar, and five is $5 of it.
/// xs: the other token of the new pool, as ETH and as WETH when it is that. ys: the tokens on the other side of the older pools, with the swaps from the
/// quote token to each of them and back. min is about ten cents of the quote token.
struct Ask {
    Leg pool; Leg[] usd; uint256 five; address[] xs; address[] ys; Leg[][] there; Leg[][] back; Packed[] olds; uint256 min; uint256 rounds;
    Leg[][] beforeLegs; uint256[] beforeIn;
}
/// price: the square root price, or both reserves (128 bits each) of a pair. flags: 1 a real swap of $5 from the quote token into the other token paid
/// something, 2 the same for a sale, 4 and 8 that a whole round trip went through (buy new, buy old), 16 and 32 that a swap ran out of gas.
struct Seen { uint256 price; uint256 flags; int128 buyNew; int128 buyOld; }
/// looked is how many older pools were reached before the gas ran low. five is $5 in the quote token. fives and backs: $5 in each token of ys, and what it
/// is worth when it is changed back. buy and sell are the same $5 in the new pool itself. bought and soldBack: a real purchase of the other token that is
/// delivered, and the quote tokens that its sale in the same pool pays.
struct Told {
    uint160 sqrtPriceX96; uint128 liquidity; uint256 five; uint256 looked; uint256 buy; uint256 sell; uint256 bought; uint256 soldBack; uint256 heldByManager;
    uint256[] fives; uint256[] backs; Seen[] seen; Found[] found; uint256 totalGas; int256[] beforeProfit; bytes4 sellError; bool searchFailed;
}

/// Everything about one new pool in one call: a real swap of $5 in every older pool in both directions, the round trips that are possible, and the search.
contract Scout is Driver {
    bytes32 internal constant POOLS_SLOT = bytes32(uint256(6));
    uint256 internal constant KEEP = 60_000_000; // gas that is left for the end when nothing pays so far
    uint256 internal constant SEARCH = 230_000_000; // gas that is left for the search when something pays
    uint256 internal constant DUST = 1000; // raw tokens. A pool that holds no more than this cannot pay

    constructor(IPoolManager manager, IWETH weth, Maker maker) Driver(manager, weth, maker) {}

    struct Work { Runner r; uint256 five; uint256 xIn; int256[] best; uint256 good; }

    function scout(Ask calldata a) external returns (Told memory t) {
        Work memory w;
        w.r = _runner();
        t.beforeProfit = new int256[](a.beforeIn.length);
        for (uint256 i; i < a.beforeIn.length; i++) try w.r.run(a.beforeLegs[i], a.beforeIn[i]) returns (uint256, uint256 p, uint256) { t.beforeProfit[i] = int256(p); } catch { t.beforeProfit[i] = -1; }
        if (a.usd.length == 0) w.five = a.five;
        else (, w.five,) = _path(w.r, a.usd, a.five, false);
        t.five = w.five;
        (t.fives, t.backs) = (new uint256[](a.ys.length), new uint256[](a.ys.length));
        for (uint256 i; i < a.ys.length; i++) {
            if (a.there[i].length == 0) { (t.fives[i], t.backs[i]) = (w.five, w.five); continue; }
            (, t.fives[i],) = _path(w.r, a.there[i], w.five, false);
            if (t.fives[i] != 0 && a.back[i].length != 0) (, t.backs[i],) = _path(w.r, a.back[i], t.fives[i], false);
        }
        _own(a, w, t);
        t.seen = new Seen[](a.olds.length);
        w.best = new int256[](2 * a.olds.length);
        for (; t.looked < a.olds.length; t.looked++) {
            if (gasleft() < (w.good == 0 ? KEEP : SEARCH) + 2 * TRY_GAS && t.looked != 0) break;
            _old(a, w, t, t.looked);
        }
        _sellable(a, w, t);
        if (w.good != 0) _find(a, w, t);
    }

    /// The price of the new pool, and whether it pays anything out of each side.
    function _own(Ask calldata a, Work memory w, Told memory t) internal {
        Leg memory p = a.pool;
        (t.sqrtPriceX96, t.liquidity) = _v4State(p.key);
        t.heldByManager = _held(_outOf(p), address(MANAGER));
        (, t.buy,) = _path(w.r, _one(p), w.five, false);
        uint256 x = _worth(w.five, t.sqrtPriceX96, p.zeroForOne);
        p.zeroForOne = !p.zeroForOne;
        (, t.sell,) = _path(w.r, _one(p), x == 0 ? uint256(type(uint96).max) : x, false);
    }

    function _old(Ask calldata a, Work memory w, Told memory t, uint256 i) internal {
        (Leg memory p, uint256 y) = _unpack(a, i); // p buys the other token
        Seen memory s = t.seen[i];
        uint256 x = _price(p, s, t.fives[y]);
        if (s.price == 0 || t.fives[y] == 0) return;
        if (t.sell != 0 && _canPay(p)) {
            Leg[] memory legs = _join(a.there[y], p, _none());
            (, uint256 out, bytes4 e) = _path(w.r, legs, w.five, false);
            if (out != 0) {
                s.flags |= 1;
                Leg memory n = a.pool;
                n.zeroForOne = !n.zeroForOne;
                s.buyOld = _trip(w, _join(a.there[y], p, _one(n)), a.min, 2 * i + 1, s, 8);
            } else if (e == 0xffffffff) s.flags |= 16;
        }
        if (t.buy != 0 && x != 0) {
            p.zeroForOne = !p.zeroForOne;
            if (!_canPay(p)) return;
            (, uint256 out, bytes4 e) = _path(w.r, _join(_none(), p, a.back[y]), x < t.heldByManager ? x : t.heldByManager, false);
            if (out != 0) {
                s.flags |= 2;
                Leg[] memory legs = _join(_one(a.pool), p, a.back[y]);
                s.buyNew = _trip(w, legs, a.min, 2 * i, s, 4);
            } else if (e == 0xffffffff) s.flags |= 32;
        }
    }

    /// Two small round trips. What a cycle pays is concave in its size, so one that loses at both loses at every size. Two larger ones only when it pays.
    function _trip(Work memory w, Leg[] memory legs, uint256 at, uint256 route, Seen memory s, uint256 flag) internal returns (int128) {
        int256 best = type(int128).min;
        for (uint256 k; k < 4; k++) {
            if (k == 2 && best <= 0) break;
            Try memory r = _try(w.r, legs, at);
            if (r.ok) { s.flags |= flag; if (r.profit > best) best = r.profit; } else if (r.error.length == 0) s.flags |= flag << 2;
            at *= 30;
        }
        if (best > 0) { w.best[route] = best; w.good++; }
        return best > type(int128).max ? type(int128).max : int128(best);
    }

    function _find(Ask calldata a, Work memory w, Told memory t) internal {
        uint256 n = w.good < 6 ? w.good : 6;
        (Leg[][] memory routes, uint256[] memory min, uint256[] memory top, uint256[] memory which) = (new Leg[][](n), new uint256[](n), new uint256[](n), new uint256[](n));
        for (uint256 k; k < n; k++) {
            uint256 m;
            for (uint256 i; i < w.best.length; i++) if (w.best[i] > w.best[m]) m = i;
            w.best[m] = 0;
            (Leg memory p, uint256 y) = _unpack(a, m / 2);
            Leg memory f = a.pool;
            if (m % 2 == 0) { p.zeroForOne = !p.zeroForOne; routes[k] = _join(_one(f), p, a.back[y]); } else { f.zeroForOne = !f.zeroForOne; routes[k] = _join(a.there[y], p, _one(f)); }
            (min[k], top[k], which[k]) = (a.min, k, m);
        }
        try this.hunt(routes, min, top, a.rounds, a.beforeLegs, a.beforeIn) returns (Found[] memory found, uint256 totalGas) {
            (t.found, t.totalGas) = (found, totalGas);
            for (uint256 i; i < found.length; i++) found[i].route = which[found[i].route];
        } catch { t.searchFailed = true; }
    }

    /// Only for scout, so that a search that runs out of gas does not take the rest with it. route comes back as 2 x older pool, plus 1 for buy old.
    function hunt(Leg[][] calldata routes, uint256[] calldata min, uint256[] calldata top, uint256 rounds, Leg[][] calldata, uint256[] calldata) external returns (Found[] memory found, uint256 totalGas) {
        require(msg.sender == address(this));
        (Plan[] memory plans,) = _look(routes, min, top, rounds);
        return _repeat(_runner(), routes, plans);
    }

    /// Buys $5 of the other token for real, has it delivered, and sells it back where it was bought: in the new pool, or else in the first older one that pays.
    function _sellable(Ask calldata a, Work memory w, Told memory t) internal {
        if (t.buy != 0) _buyAndSell(w, t, _none(), a.pool, w.five);
        for (uint256 i; i < t.looked && t.bought == 0; i++) {
            if (t.seen[i].flags & 1 == 0) continue;
            (Leg memory p, uint256 y) = _unpack(a, i);
            _buyAndSell(w, t, a.there[y], p, w.five);
        }
    }

    function _buyAndSell(Work memory w, Told memory t, Leg[] memory there, Leg memory p, uint256 five) internal {
        (, t.bought,) = _path(w.r, _join(there, p, _none()), five, true);
        if (t.bought == 0) return;
        Leg memory q = Leg(p.kind, p.target, p.key, !p.zeroForOne);
        (, t.soldBack, t.sellError) = _path(w.r, _join(there, p, _one(q)), five, true);
    }

    function _path(Runner r, Leg[] memory legs, uint256 amount, bool deliver) internal returns (uint256 took, uint256 out, bytes4 error) {
        if (amount == 0) return (0, 0, 0);
        try r.path{gas: TRY_GAS}(legs, amount, deliver) {} catch (bytes memory e) {
            if (bytes4(e) == Runner.Taste.selector) assembly { took := mload(add(e, 36)) out := mload(add(e, 68)) } else error = e.length < 4 ? bytes4(0xffffffff) : bytes4(e);
        }
    }

    function _unpack(Ask calldata a, uint256 i) internal pure returns (Leg memory p, uint256 y) {
        uint256 v = Packed.unwrap(a.olds[i]);
        y = uint16(v >> 208);
        (address tx_, address ty) = (a.xs[uint8(v >> 224)], a.ys[y]);
        p.kind = uint8(v >> 232);
        p.zeroForOne = ty < tx_;
        (p.key.currency0, p.key.currency1) = p.zeroForOne ? (ty, tx_) : (tx_, ty);
        (p.key.fee, p.key.tickSpacing) = (uint24(v >> 184), int24(uint24(v >> 160)));
        if (p.kind == 0) p.key.hooks = address(uint160(v)); else p.target = address(uint160(v));
    }

    /// Writes down the price and gives back the other tokens that are worth $5 at it. p buys the other token.
    function _price(Leg memory p, Seen memory s, uint256 five) internal view returns (uint256) {
        if (p.kind == 0) (s.price,) = _v4State(p.key);
        else if (p.target.code.length == 0) return 0;
        else if (p.kind == 1) {
            (bool ok, bytes memory d) = p.target.staticcall(abi.encodeWithSelector(0x3850c7bd)); // slot0()
            if (ok && d.length >= 32) s.price = abi.decode(d, (uint256));
        } else {
            (uint256 r0, uint256 r1,) = IPair(p.target).getReserves();
            if (r0 == 0 || r1 == 0) return 0;
            s.price = r0 << 128 | uint128(r1);
            return p.zeroForOne ? five * r1 / r0 : five * r0 / r1;
        }
        return s.price == 0 ? 0 : _worth(five, s.price, p.zeroForOne);
    }

    function _canPay(Leg memory p) internal view returns (bool) { return p.kind == 0 || _held(_outOf(p), p.target) > DUST; }
    function _held(address token, address who) internal view returns (uint256) {
        if (token == address(0)) return who.balance;
        (bool ok, bytes memory d) = token.staticcall(abi.encodeWithSelector(IERC20.balanceOf.selector, who));
        return ok && d.length >= 32 ? abi.decode(d, (uint256)) : 0;
    }
    function _v4State(PoolKey memory k) internal view returns (uint160, uint128) {
        uint256 slot = uint256(keccak256(abi.encode(keccak256(abi.encode(k)), POOLS_SLOT)));
        return (uint160(uint256(MANAGER.extsload(bytes32(slot)))), uint128(uint256(MANAGER.extsload(bytes32(slot + 3)))));
    }
    function _outOf(Leg memory l) internal pure returns (address) { return l.zeroForOne ? l.key.currency1 : l.key.currency0; }
    function _none() internal pure returns (Leg[] memory) { return new Leg[](0); }
    function _one(Leg memory l) internal pure returns (Leg[] memory o) { o = new Leg[](1); o[0] = Leg(l.kind, l.target, l.key, l.zeroForOne); }
    function _join(Leg[] memory a, Leg memory m, Leg[] memory b) internal pure returns (Leg[] memory o) {
        o = new Leg[](a.length + 1 + b.length);
        for (uint256 i; i < a.length; i++) o[i] = a[i];
        o[a.length] = Leg(m.kind, m.target, m.key, m.zeroForOne);
        for (uint256 i; i < b.length; i++) o[a.length + 1 + i] = b[i];
    }
}

/// Tokens of the other side that are worth `amount` of the quote side at a price. 0 when that is no sensible number.
function _worth(uint256 amount, uint256 sqrt, bool quoteIsZero) pure returns (uint256) {
    unchecked {
        if (quoteIsZero) {
            uint256 x = amount * sqrt >> 96;
            return x != 0 && x < 2 ** 95 ? x * sqrt >> 96 : 0;
        }
        uint256 y = (amount << 96) / sqrt;
        return y < 2 ** 120 ? (y << 96) / sqrt : 0;
    }
}

/// Looks at pools one by one. Nothing stays changed.
contract Looker {
    bytes32 internal constant POOLS_SLOT = bytes32(uint256(6));
    uint256 internal constant TRY_GAS = 30_000_000;

    IPoolManager internal immutable MANAGER;
    IWETH internal immutable WETH;

    Maker internal immutable MAKER;

    constructor(IPoolManager manager, IWETH weth, Maker maker) { MANAGER = manager; WETH = weth; MAKER = maker; }

    /// How deep pools are. For each one: the tokens of the first side that move its price by one percent when they go in, and the tokens of that side that it
    /// really pays when its price moves by one percent the other way. zeroForOne is the direction in which the first side goes in.
    function deep(Leg[] calldata pools) external returns (uint256[2][] memory out) {
        Runner r = MAKER.make(MANAGER, WETH);
        out = new uint256[2][](pools.length);
        for (uint256 i; i < pools.length; i++) {
            Leg memory p = pools[i];
            if (p.kind != 0 && p.target.code.length == 0) continue;
            if (p.kind >= 2) {
                (uint256 r0, uint256 r1,) = IPair(p.target).getReserves();
                out[i][0] = out[i][1] = (p.zeroForOne ? r0 : r1) / 200;
                continue;
            }
            uint256 sqrt;
            if (p.kind == 0) sqrt = uint160(uint256(MANAGER.extsload(bytes32(uint256(keccak256(abi.encode(keccak256(abi.encode(p.key)), POOLS_SLOT)))))));
            else { (bool ok, bytes memory d) = p.target.staticcall(abi.encodeWithSelector(0x3850c7bd)); if (ok && d.length >= 32) sqrt = abi.decode(d, (uint256)); }
            if (sqrt == 0) continue;
            (uint160 down, uint160 up) = (uint160(sqrt * 995 / 1000), uint160(sqrt * 1005 / 1000));
            (out[i][0],) = _taste(r, p, p.zeroForOne ? down : up);
            p.zeroForOne = !p.zeroForOne;
            (, out[i][1]) = _taste(r, p, p.zeroForOne ? down : up);
        }
    }

    function _taste(Runner r, Leg memory p, uint160 limit) internal returns (uint256 took, uint256 out) {
        try r.taste{gas: TRY_GAS}(p, uint256(type(uint128).max >> 1), limit) {} catch (bytes memory e) {
            if (bytes4(e) == Runner.Taste.selector) assembly { took := mload(add(e, 36)) out := mload(add(e, 68)) }
        }
    }

    /// Everything that each pool can pay out of its token0 and its token1.
    function reaches(Leg[] calldata pools) external returns (uint256[2][] memory out) {
        Runner r = MAKER.make(MANAGER, WETH);
        out = new uint256[2][](pools.length);
        for (uint256 i; i < pools.length; i++) {
            Leg memory p = pools[i];
            p.zeroForOne = true;
            (out[i][1],) = _reach(r, p);
            p.zeroForOne = false;
            (out[i][0],) = _reach(r, p);
        }
    }

    function _reach(Runner r, Leg memory p) internal returns (uint256 out, bytes memory error) {
        try r.reach{gas: TRY_GAS}(p) {} catch (bytes memory e) {
            if (bytes4(e) == Runner.Reach.selector) assembly { out := mload(add(e, 36)) } else error = e.length > 200 ? abi.encodePacked(bytes32(e)) : e;
        }
    }
}
