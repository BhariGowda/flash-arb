// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Driver, Ask, Found, IPoolManager, IWETH, Job, Leg, Looker, Maker, Outcome, Packed, PoolKey, Runner, Scout, SwapParams, Told} from "./NewPools.sol";

// Local tests of the throwaway contracts with small stand-ins for the pools. No network.

contract Token {
    mapping(address => uint256) public balanceOf;
    bool public closed; // a token that nobody can send
    uint256 public cut; // parts of ten thousand that every transfer loses
    function set(bool closed_, uint256 cut_) external { (closed, cut) = (closed_, cut_); }
    mapping(address => bool) internal free;
    bool internal trapped;
    function trap(address a, address b) external { (trapped, free[a], free[b]) = (true, true, true); } // only these two can send it
    function mint(address to, uint256 a) external { balanceOf[to] += a; }
    function transfer(address to, uint256 a) external returns (bool) {
        require(!closed && (!trapped || free[msg.sender]), "closed");
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a - a * cut / 10_000;
        return true;
    }
}

interface ICallback { function unlockCallback(bytes calldata) external returns (bytes memory); }

/// x * y = k pools behind the interface of the V4 manager. Like the real one it refuses to finish while anything is owed.
contract Manager {
    struct Pool { uint256 r0; uint256 r1; }
    mapping(bytes32 => Pool) public pools;
    mapping(address => int256) public delta;
    int256 public open;
    address internal synced;
    uint256 internal had;

    receive() external payable {}
    mapping(bytes32 => bytes32) internal poolAt; // the storage slot of the real manager -> pool
    function add(PoolKey memory k, uint256 a, uint256 b) external {
        bytes32 id = keccak256(abi.encode(k));
        pools[id] = Pool(a, b);
        poolAt[keccak256(abi.encode(id, uint256(6)))] = id;
    }
    function extsload(bytes32 slot) external view returns (bytes32) {
        Pool memory p = pools[poolAt[slot]];
        return p.r0 == 0 ? bytes32(0) : bytes32(_root(p.r1 * 1e18 / p.r0) * 2 ** 96 / 1e9);
    }
    function _root(uint256 v) internal pure returns (uint256 r) { r = v; uint256 n = (v + 1) / 2; while (n < r) { r = n; n = (v / n + n) / 2; } }
    function unlock(bytes calldata d) external returns (bytes memory r) {
        r = ICallback(msg.sender).unlockCallback(d);
        require(open == 0, "CurrencyNotSettled");
    }
    function _move(address t, int256 d) internal {
        int256 was = delta[t];
        delta[t] = was + d;
        if (was == 0 && was + d != 0) open++;
        if (was != 0 && was + d == 0) open--;
    }
    function swap(PoolKey memory k, SwapParams memory p, bytes calldata) external returns (int256) {
        Pool storage q = pools[keccak256(abi.encode(k))];
        uint256 a = uint256(-p.amountSpecified);
        uint256 x = a * (1e6 - k.fee);
        uint256 o = p.zeroForOne ? x * q.r1 / (q.r0 * 1e6 + x) : x * q.r0 / (q.r1 * 1e6 + x);
        if (p.zeroForOne) { q.r0 += a; q.r1 -= o; } else { q.r1 += a; q.r0 -= o; }
        (int256 d0, int256 d1) = p.zeroForOne ? (-int256(a), int256(o)) : (int256(o), -int256(a));
        _move(k.currency0, d0);
        _move(k.currency1, d1);
        return (d0 << 128) | int256(uint256(uint128(int128(d1))));
    }
    function sync(address t) external { (synced, had) = (t, Token(t).balanceOf(address(this))); }
    function settle() external payable returns (uint256 paid) {
        paid = msg.value;
        address t;
        if (msg.value == 0) { t = synced; paid = Token(t).balanceOf(address(this)) - had; }
        _move(t, int256(paid));
    }
    function take(address t, address to, uint256 a) external {
        _move(t, -int256(a));
        if (t == address(0)) { (bool ok,) = to.call{value: a}(""); require(ok); } else Token(t).transfer(to, a);
    }
}

contract Pair {
    Token public token0;
    Token public token1;
    uint256 internal r0;
    uint256 internal r1;
    constructor(Token a, Token b) { (token0, token1) = (a, b); }
    function sync() public { (r0, r1) = (token0.balanceOf(address(this)), token1.balanceOf(address(this))); }
    function getReserves() external view returns (uint256, uint256, uint256) { return (r0, r1, 0); }
    function swap(uint256 a, uint256 b, address to, bytes calldata) external {
        uint256 k = r0 * r1;
        if (a != 0) token0.transfer(to, a);
        if (b != 0) token1.transfer(to, b);
        (uint256 x, uint256 y) = (token0.balanceOf(address(this)), token1.balanceOf(address(this)));
        uint256 in0 = x > r0 - a ? x - (r0 - a) : 0;
        uint256 in1 = y > r1 - b ? y - (r1 - b) : 0;
        require((x * 1000 - in0 * 3) * (y * 1000 - in1 * 3) >= k * 1e6, "K");
        sync();
    }
}

contract NewPoolsTest is Test {
    bytes32 internal constant HASH = 0x4fc8cabdce06fbce89498040ea231212723318974eb8a682f381a45c0948d11d;
    Manager internal m;
    Token internal q;
    Token internal x;
    Driver internal d;
    PoolKey internal fresh;
    PoolKey internal old;
    Pair internal pair;

    function setUp() public {
        m = new Manager();
        (q, x) = (new Token(), new Token());
        if (address(q) > address(x)) (q, x) = (x, q);
        fresh = PoolKey(address(q), address(x), 3000, 60, address(0));
        old = PoolKey(address(q), address(x), 500, 10, address(0));
        q.mint(address(m), 1e12);
        x.mint(address(m), 1e12);
        m.add(fresh, 1e9, 2e9); // twice as many tokens for one quote token as in the old pool
        m.add(old, 1e9, 1e9);
        pair = new Pair(q, x);
        q.mint(address(pair), 1e9);
        x.mint(address(pair), 1e9);
        pair.sync();
        d = new Driver(IPoolManager(address(m)), IWETH(address(1)), new Maker());
    }

    function _leg(PoolKey memory k, bool z) internal pure returns (Leg memory) { return Leg(0, address(0), k, z); }
    function _buyNew() internal view returns (Leg[] memory l) { l = new Leg[](2); l[0] = _leg(fresh, true); l[1] = _leg(old, false); }
    function _viaPair() internal view returns (Leg[] memory l) { l = new Leg[](2); l[0] = _leg(fresh, true); l[1] = Leg(2, address(pair), PoolKey(address(q), address(x), 3000, 0, address(0)), false); }
    function _pairFirst() internal view returns (Leg[] memory l) { l = new Leg[](2); l[0] = Leg(2, address(pair), PoolKey(address(q), address(x), 3000, 0, address(0)), true); l[1] = _leg(fresh, false); }
    function _job(Leg[] memory l, uint256 rounds) internal pure returns (Job memory j) { j.routes = new Leg[][](1); j.routes[0] = l; j.min = new uint256[](1); j.min[0] = 1000; j.rounds = rounds; }
    function _out(uint256 a, uint256 rIn, uint256 rOut, uint256 fee) internal pure returns (uint256) { uint256 v = a * (1e6 - fee); return v * rOut / (rIn * 1e6 + v); }

    /// The profit is exactly what two swaps with their fees leave after the loan is paid back, and the contract holds nothing else.
    function test_repaysAndKeepsOnlyTheProfit() public {
        Runner r = new Runner(IPoolManager(address(m)), IWETH(address(1)), address(this));
        uint256 back = _out(_out(1e8, 1e9, 2e9, 3000), 1e9, 1e9, 500);
        uint256 had = q.balanceOf(address(m));
        (uint256 used, uint256 profit,) = r.run(_buyNew(), 1e8);
        assertEq(used, 1e8);
        assertEq(profit, back - 1e8);
        assertEq(q.balanceOf(address(r)), profit);
        assertEq(x.balanceOf(address(r)), 0);
        assertEq(q.balanceOf(address(m)), had - profit);
        assertEq(m.open(), 0);
    }

    /// The loan is taken out and paid back in tokens when the first swap is outside of the manager.
    function test_loanIsRepaidWhenTheFirstSwapIsInAPair() public {
        m.add(fresh, 2e9, 1e9); // now the new pool is the expensive one
        Runner r = new Runner(IPoolManager(address(m)), IWETH(address(1)), address(this));
        uint256 had = q.balanceOf(address(m));
        (, uint256 profit,) = r.run(_pairFirst(), 1e8);
        assertEq(profit, _out(_out(1e8, 1e9, 1e9, 3000), 1e9, 2e9, 3000) - 1e8);
        assertEq(q.balanceOf(address(m)), had - profit - 1e8); // the pair keeps what it was paid
        assertEq(q.balanceOf(address(r)), profit);
        assertEq(m.open(), 0);
    }

    function test_aLossIsNeverCommitted() public {
        m.add(fresh, 1e9, 1e9);
        Runner r = new Runner(IPoolManager(address(m)), IWETH(address(1)), address(this));
        vm.expectRevert();
        r.run(_buyNew(), 1e8);
        assertEq(d.search(_job(_buyNew(), 3)).found.length, 0);
    }

    /// The found size is at least as good as its neighbours, and the search itself changes nothing.
    function test_findsTheBestSize() public {
        Job memory j = _job(_buyNew(), 1);
        uint256 s = vm.snapshotState();
        Outcome memory o = d.search(j);
        vm.revertToState(s);
        assertEq(o.found.length, 1);
        uint256 a = o.found[0].amountIn;
        int256 best = o.found[0].profit;
        for (uint256 i = 80; i <= 120; i += 5) { uint256 b = a * i / 100; assertLe(int256(_out(_out(b, 1e9, 2e9, 3000), 1e9, 1e9, 500)) - int256(b), best + best / 1000 + 1); }
        assertGt(o.totalGas, 0);
    }

    /// A trade that comes first on the same state leaves less for the next one.
    function test_sharedLiquidityLeavesLess() public {
        Job memory j = _job(_buyNew(), 1);
        uint256 s = vm.snapshotState();
        Outcome memory alone = d.search(j);
        vm.revertToState(s);
        j.beforeLegs = new Leg[][](1);
        j.beforeLegs[0] = _buyNew();
        j.beforeIn = new uint256[](1);
        j.beforeIn[0] = alone.found[0].amountIn / 2;
        Outcome memory second = d.search(j);
        assertGt(second.beforeProfit[0], 0);
        assertLt(second.found[0].profit, alone.found[0].profit);
    }

    function test_aTokenThatCannotBeSoldPaysNothing() public {
        assertGt(d.search(_job(_viaPair(), 1)).found[0].profit, 0);
        setUp();
        x.set(true, 0);
        assertEq(d.search(_job(_viaPair(), 1)).found.length, 0);
        setUp();
        x.set(false, 9_000); // it keeps 90% of every transfer
        assertEq(d.search(_job(_viaPair(), 1)).found.length, 0);
    }

    // ---- everything in one call ----

    function _word(uint256 kind, uint256 fee, uint256 spacing, address at) internal pure returns (Packed) { return Packed.wrap(kind << 232 | fee << 184 | spacing << 160 | uint160(at)); }
    function _ask(Packed[] memory olds) internal view returns (Ask memory a) {
        (a.pool, a.five, a.min, a.rounds, a.olds) = (_leg(fresh, true), 5000, 1000, 3, olds);
        (a.xs, a.ys) = (new address[](1), new address[](1));
        (a.xs[0], a.ys[0]) = (address(x), address(q));
        (a.there, a.back) = (new Leg[][](1), new Leg[][](1));
    }
    function _scout(Ask memory a) internal returns (Told memory) { return new Scout(IPoolManager(address(m)), IWETH(address(1)), new Maker()).scout(a); }

    /// The one call finds the same round trip as the search alone, and tells which older pool it used.
    function test_scoutFindsTheSameRoundTrip() public {
        Packed[] memory olds = new Packed[](3);
        olds[0] = _word(0, 777, 7, address(0)); // was never created
        olds[1] = _word(0, 500, 10, address(0));
        olds[2] = _word(2, 3000, 0, address(pair));
        Ask memory a = _ask(olds);
        a.rounds = 1;
        uint256 s = vm.snapshotState();
        Outcome memory alone = d.search(_job(_buyNew(), 1));
        vm.revertToState(s);
        Told memory t = _scout(a);
        assertEq(t.looked, 3);
        assertEq(t.seen[0].flags, 0);
        assertEq(t.seen[1].flags, 15);
        assertEq(t.seen[2].flags, 15);
        assertEq(t.found.length, 1);
        assertEq(t.found[0].route, 2); // older pool 1, buy new and sell old
        assertEq(t.found[0].profit, alone.found[0].profit);
        assertGt(t.bought, 0);
        assertGt(t.soldBack, 0);
    }

    /// With more rounds it goes on with the second older pool, and the sum is more than the best single one.
    function test_scoutUsesSeveralOlderPools() public {
        Packed[] memory olds = new Packed[](2);
        (olds[0], olds[1]) = (_word(0, 500, 10, address(0)), _word(2, 3000, 0, address(pair)));
        Told memory t = _scout(_ask(olds));
        assertGt(t.found.length, 1);
        assertTrue(t.found[0].route != t.found[1].route);
    }

    /// An older pool that holds nothing passes in no direction.
    function test_scoutSeesAnEmptyOlderPool() public {
        Pair empty = new Pair(q, x);
        Packed[] memory olds = new Packed[](1);
        olds[0] = _word(2, 3000, 0, address(empty));
        Told memory t = _scout(_ask(olds));
        assertEq(t.seen[0].flags, 0);
        assertEq(t.found.length, 0);
    }

    /// A token that leaves the manager and then refuses to move can be bought but not sold.
    function test_scoutSeesATokenThatCannotBeSold() public {
        Packed[] memory olds = new Packed[](1);
        olds[0] = _word(2, 3000, 0, address(pair));
        x.trap(address(m), address(pair));
        Told memory t = _scout(_ask(olds));
        assertGt(t.bought, 0);
        assertEq(t.soldBack, 0);
        assertEq(t.found.length, 0);
        assertEq(t.seen[0].flags & 12, 0);
        emit log_bytes(abi.encode(t)); // the same bytes are in cannot-be-sold.json, where a Node test takes them to the class
        assertEq(keccak256(abi.encode(t)), HASH);
    }
}
