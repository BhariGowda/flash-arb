// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {PoolKey} from "../../src/engine/Interfaces.sol";
import {Caller, MockManager, MockMorpho, MockToken, MockV2Pair, MockV3Pool} from "./Mocks.sol";

/// Builds payloads, as written down in engine/README.md.
abstract contract Payloads {
    uint8 internal constant MORPHO_LOAN = 1;
    uint8 internal constant V4_LOAN = 2;

    function _v3(address pool, address out) internal pure returns (bytes memory) {
        return abi.encodePacked(uint8(1), pool, out);
    }

    function _cake(address pool, address out) internal pure returns (bytes memory) {
        return abi.encodePacked(uint8(2), pool, out);
    }

    function _v2(address pair, address out, uint16 feeBps) internal pure returns (bytes memory) {
        return abi.encodePacked(uint8(3), pair, out, feeBps);
    }

    function _v4(address out, uint24 fee, uint24 spacing) internal pure returns (bytes memory) {
        return abi.encodePacked(uint8(4), out, fee, spacing);
    }

    function _payload(uint8 source, address token, uint256 amount, uint256 minProfit, bytes memory leg1, bytes memory leg2)
        internal
        view
        returns (bytes memory)
    {
        return abi.encodePacked(
            source, uint8(2), token, uint128(amount), uint128(minProfit), uint40(block.timestamp), leg1, leg2
        );
    }

    function _execute(address engine, bytes memory payload) internal returns (uint256) {
        (bool ok, bytes memory ret) = engine.call(bytes.concat(FlashEngine.execute.selector, payload));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        return abi.decode(ret, (uint256));
    }
}

/// Two tokens, every kind of pool and both lenders. A is the loan token. This contract is the owner.
abstract contract EngineBase is Test, Payloads {
    uint256 internal constant LOAN = 1000e18;
    uint256 internal constant PROFIT = 20e18; // 1000 A, 2000 B, 1020 A

    MockToken internal a;
    MockToken internal b;
    MockMorpho internal morpho;
    MockManager internal manager;
    MockV3Pool internal v3;
    MockV3Pool internal cake;
    MockV2Pair internal buyPair; // sells B for A
    MockV2Pair internal sellPair; // buys B for A, at a higher price
    FlashEngine internal engine;
    Caller internal attacker;

    function setUp() public virtual {
        _deploy(true);
    }

    function _deploy(bool aFirst) internal {
        (a, b) = (new MockToken(), new MockToken());
        if ((address(a) < address(b)) != aFirst) (a, b) = (b, a);
        morpho = new MockMorpho();
        manager = new MockManager(address(a), address(b));
        v3 = new MockV3Pool(address(a), address(b), false);
        cake = new MockV3Pool(address(a), address(b), true);
        buyPair = new MockV2Pair(address(a), address(b));
        sellPair = new MockV2Pair(address(a), address(b));
        manager.addPool(_key());
        attacker = new Caller();
        engine = _newEngine();

        address[4] memory rich = [address(morpho), address(manager), address(v3), address(cake)];
        for (uint256 i; i < 4; ++i) {
            a.mint(rich[i], 1e24);
            b.mint(rich[i], 1e24);
        }
        a.mint(address(buyPair), 1e27);
        b.mint(address(buyPair), 2e27);
        a.mint(address(sellPair), 1.02e27);
        b.mint(address(sellPair), 2e27);
        buyPair.sync();
        sellPair.sync();
    }

    function _newEngine() internal virtual returns (FlashEngine) {
        return new FlashEngine(address(morpho), address(manager));
    }

    function _key() internal view returns (PoolKey memory) {
        (address x, address y) = address(a) < address(b) ? (address(a), address(b)) : (address(b), address(a));
        return PoolKey(x, y, 100, 1, address(0));
    }

    /// kind as in the payload: 1 V3, 2 Pancake, 3 V2, 4 V4
    function _buy(uint256 kind) internal view returns (bytes memory) {
        if (kind == 1) return _v3(address(v3), address(b));
        if (kind == 2) return _cake(address(cake), address(b));
        if (kind == 3) return _v2(address(buyPair), address(b), 30);
        return _v4(address(b), 100, 1);
    }

    function _sell(uint256 kind) internal view returns (bytes memory) {
        if (kind == 1) return _v3(address(v3), address(a));
        if (kind == 2) return _cake(address(cake), address(a));
        if (kind == 3) return _v2(address(sellPair), address(a), 30);
        return _v4(address(a), 100, 1);
    }

    function _route(uint8 source, uint256 buy, uint256 sell) internal view returns (bytes memory) {
        return _payload(source, address(a), LOAN, 1, _buy(buy), _sell(sell));
    }

    function _run(bytes memory payload) internal returns (uint256) {
        return _execute(address(engine), payload);
    }

    /// The trade must go through although somebody attacks it. A raw revert would not say that this is the point.
    function _survives(bytes memory payload) internal {
        (bool ok,) = address(engine).call(bytes.concat(FlashEngine.execute.selector, payload));
        assertTrue(ok, "the attack broke the trade");
    }

    /// A good trade. If the engine refuses it, the test says so and does not just end in the engine's error.
    function _works(bytes memory payload) internal returns (uint256) {
        (bool ok, bytes memory ret) = address(engine).call(bytes.concat(FlashEngine.execute.selector, payload));
        assertTrue(ok, string.concat("a good trade must go through: ", vm.toString(ret)));
        return abi.decode(ret, (uint256));
    }

    /// The execution must revert with exactly this data.
    function _fails(bytes memory payload, bytes memory reason) internal {
        (bool ok, bytes memory ret) = address(engine).call(bytes.concat(FlashEngine.execute.selector, payload));
        assertFalse(ok, "must revert");
        assertEq(ret, reason, "revert reason");
    }

    function _err(bytes4 selector) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(selector);
    }

    function _err(bytes4 selector, address token) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(selector, token);
    }

    /// Runs the trade without the attack first, then with it. Everyone must end up with the same.
    function _sameAsCleanRun(bytes memory payload, function() internal attack) internal {
        uint256 snap = vm.snapshotState();
        _run(payload);
        uint256[36] memory clean = _state();
        vm.revertToState(snap);
        attack();
        _survives(payload);
        _assertState(clean);
    }

    // ------------------------------------------------------------ who holds what, and who may spend it

    function _everyone() internal view returns (address[9] memory) {
        return [
            address(engine), address(this), address(attacker), address(v3), address(cake), address(buyPair),
            address(sellPair), address(morpho), address(manager)
        ];
    }

    /// Balances of both tokens for everyone, and every allowance that the engine gave. Reads storage, so it also
    /// works for a token whose code was taken away in the test.
    function _state() internal view returns (uint256[36] memory s) {
        address[9] memory who = _everyone();
        for (uint256 i; i < 9; ++i) {
            s[i * 4] = _balanceOf(a, who[i]);
            s[i * 4 + 1] = _balanceOf(b, who[i]);
            s[i * 4 + 2] = _allowanceOf(a, address(engine), who[i]);
            s[i * 4 + 3] = _allowanceOf(b, address(engine), who[i]);
        }
    }

    function _balanceOf(MockToken t, address who) private view returns (uint256) {
        return uint256(vm.load(address(t), keccak256(abi.encode(who, uint256(0)))));
    }

    function _allowanceOf(MockToken t, address from, address to) private view returns (uint256) {
        return uint256(vm.load(address(t), keccak256(abi.encode(to, keccak256(abi.encode(from, uint256(1)))))));
    }

    /// Around every attack: nobody gained or lost a token, and the engine gave no allowance.
    modifier nothingMoves() {
        uint256[36] memory s = _state();
        _;
        _assertState(s);
    }

    function _assertState(uint256[36] memory s) internal view {
        uint256[36] memory e = _state();
        string[4] memory what = ["A balance", "B balance", "A allowance", "B allowance"];
        for (uint256 i; i < 36; ++i) {
            if (e[i] != s[i]) assertEq(e[i], s[i], string.concat(what[i % 4], " of party ", vm.toString(i / 4)));
        }
    }
}
