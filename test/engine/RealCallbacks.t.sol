// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {IERC20, IPoolManager, PoolKey} from "../../src/engine/Interfaces.sol";
import {Payloads} from "./EngineBase.sol";
import {ForkBase} from "./ForkBase.sol";
import {Caller, ICallbacks, MockToken} from "./Mocks.sol";

interface IFactoryOf {
    function factory() external view returns (address);
}

interface IFactoryV3 {
    function createPool(address, address, uint24) external returns (address);
}

interface IRealPool {
    function initialize(uint160) external;
    function mint(address, int24, int24, uint128, bytes calldata) external;
    function token0() external view returns (address);
    function token1() external view returns (address);
}

interface IRealManager {
    struct Change {
        int24 tickLower;
        int24 tickUpper;
        int256 liquidityDelta;
        bytes32 salt;
    }

    function initialize(PoolKey memory, uint160) external returns (int24);
    function modifyLiquidity(PoolKey memory, Change memory, bytes calldata) external returns (int256, int256);
}

/// Puts liquidity into real pools. Holds as much of both tokens as it needs.
contract Maker {
    int24 constant END = 887_220; // a multiple of 10 and 60

    function v3(address pool, uint160 price, uint128 liquidity) external {
        IRealPool(pool).initialize(price);
        IRealPool(pool).mint(address(this), -END, END, liquidity, "");
    }

    function v4(address manager, PoolKey calldata key, uint160 price, uint128 liquidity) external {
        IRealManager(manager).initialize(key, price);
        IPoolManager(manager).unlock(abi.encode(key, liquidity));
    }

    function _mint(uint256 x, uint256 y) private {
        IERC20(IRealPool(msg.sender).token0()).transfer(msg.sender, x);
        IERC20(IRealPool(msg.sender).token1()).transfer(msg.sender, y);
    }

    function uniswapV3MintCallback(uint256 x, uint256 y, bytes calldata) external {
        _mint(x, y);
    }

    function pancakeV3MintCallback(uint256 x, uint256 y, bytes calldata) external {
        _mint(x, y);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, uint128 liquidity) = abi.decode(data, (PoolKey, uint128));
        (int256 delta,) = IRealManager(msg.sender)
            .modifyLiquidity(key, IRealManager.Change(-END, END, int256(uint256(liquidity)), 0), "");
        _pay(key.currency0, uint256(-(delta >> 128)));
        _pay(key.currency1, uint256(-int256(int128(delta))));
        return "";
    }

    function _pay(address token, uint256 amount) private {
        IPoolManager(msg.sender).sync(token);
        IERC20(token).transfer(msg.sender, amount);
        IPoolManager(msg.sender).settle();
    }
}

/// The real Morpho, PoolManager and pools of the real factories, with two tokens that can misbehave. So a stranger can
/// call the engine in the middle of a trade although no contract but the tokens is a mock. This is what the tests with
/// mocks are compared with. Pinned to one block. Both pools of a route have all their liquidity from this test.
contract RealCallbacksTest is ForkBase, Payloads {
    uint256 constant LOAN = 1000e18;
    uint256 constant RICH = 1e30;
    uint128 constant LIQUIDITY = 1e26;

    MockToken a; // the loan token
    MockToken b;
    FlashEngine engine;
    Caller attacker;
    address[2] uni; // the first sells 2 B for 1 A, the second buys 1.9 B for 1 A
    address[2] cake;

    function _open() internal {
        _fork(77742420);
        (a, b) = (new MockToken(), new MockToken());
        engine = new FlashEngine(MORPHO, MANAGER);
        attacker = new Caller();
        Maker maker = new Maker();
        a.mint(address(maker), RICH);
        b.mint(address(maker), RICH);
        a.mint(MORPHO, RICH);
        a.mint(MANAGER, RICH);
        IFactoryV3 f = IFactoryV3(IFactoryOf(0xb4CB800910B228ED3d0834cF79D697127BBB00e5).factory()); // Uniswap V3
        IFactoryV3 g = IFactoryV3(IFactoryOf(0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38).factory()); // PancakeSwap V3
        for (uint256 i; i < 2; ++i) {
            uint160 price = _price(i == 0 ? 200 : 190);
            uni[i] = f.createPool(address(a), address(b), i == 0 ? 500 : 3000);
            cake[i] = g.createPool(address(a), address(b), i == 0 ? 500 : 100);
            maker.v3(uni[i], price, LIQUIDITY);
            maker.v3(cake[i], price, LIQUIDITY);
            maker.v4(MANAGER, _key(i), price, LIQUIDITY);
        }
    }

    /// Square root of the price for `percent` / 100 B per A, in the order of the two addresses.
    function _price(uint256 percent) internal view returns (uint160) {
        bool up = address(a) < address(b);
        uint256 x = up ? (percent << 192) / 100 : (100 << 192) / percent;
        uint256 r = x; // Newton, from above
        for (uint256 next = (r + 1) / 2; next < r; next = (next + x / next) / 2) r = next;
        return uint160(r);
    }

    function _key(uint256 i) internal view returns (PoolKey memory) {
        (address x, address y) = address(a) < address(b) ? (address(a), address(b)) : (address(b), address(a));
        return i == 0 ? PoolKey(x, y, 500, 10, address(0)) : PoolKey(x, y, 3000, 60, address(0));
    }

    function _buy4() internal view returns (bytes memory) {
        return _v4(address(b), 500, 10);
    }

    function _try(bytes memory payload) internal returns (bool ok, bytes memory ret) {
        (ok, ret) = address(engine).call(bytes.concat(FlashEngine.execute.selector, payload));
    }

    /// Runs the trade alone, then again from the same state while `from` paying `to` lets a stranger make `call`.
    /// The stranger gets `reason` and nothing else, and the trade ends with the same profit.
    function _attacked(bytes memory payload, MockToken token, address from, address to, bytes memory call, bytes4 reason)
        internal
    {
        uint256 snap = vm.snapshotState();
        (bool ok, bytes memory ret) = _try(payload);
        assertTrue(ok, string.concat("a good trade must go through: ", vm.toString(ret)));
        uint256 clean = abi.decode(ret, (uint256));
        assertGt(clean, 0);
        vm.revertToState(snap);

        token.setHook(attacker, address(engine), call, from, to);
        (ok, ret) = _try(payload);
        assertTrue(ok, "the attack broke the trade");
        assertEq(attacker.calls(), 1, "the attack did not run once");
        assertFalse(attacker.ok(), "the attack must fail");
        assertEq(attacker.ret(), abi.encodeWithSelector(reason), "attack revert reason");
        assertEq(abi.decode(ret, (uint256)), clean, "the same profit as without the attack");
        assertEq(a.balanceOf(address(this)), clean, "the owner has it");
        assertEq(a.balanceOf(address(attacker)) + b.balanceOf(address(attacker)), 0, "the stranger has nothing");
        assertEq(a.balanceOf(address(engine)) + b.balanceOf(address(engine)), 0, "the engine keeps nothing");
    }

    /// The right numbers for a pool that gets A.
    function _pays() internal view returns (int256, int256) {
        return address(a) < address(b) ? (int256(LOAN), -int256(1)) : (-int256(1), int256(LOAN));
    }

    /// The real pool pays B first and then calls back. In between the callback is expected, from the pool only.
    function test_uniswapV3Callback() public {
        _open();
        (int256 x, int256 y) = _pays();
        bytes memory p = _payload(MORPHO_LOAN, address(a), LOAN, 1, _v3(uni[0], address(b)), _cake(cake[1], address(a)));
        bytes memory call = abi.encodeCall(ICallbacks.uniswapV3SwapCallback, (x, y, ""));
        _attacked(p, b, uni[0], address(engine), call, FlashEngine.WrongCaller.selector);
    }

    function test_pancakeV3Callback() public {
        _open();
        (int256 x, int256 y) = _pays();
        bytes memory p = _payload(MORPHO_LOAN, address(a), LOAN, 1, _cake(cake[0], address(b)), _v3(uni[1], address(a)));
        bytes memory call = abi.encodeCall(ICallbacks.pancakeV3SwapCallback, (x, y, ""));
        _attacked(p, b, cake[0], address(engine), call, FlashEngine.WrongCaller.selector);
    }

    /// The real Morpho sends the loan first and then calls back.
    function test_morphoCallback() public {
        _open();
        bytes memory legs = bytes.concat(_v3(uni[0], address(b)), _cake(cake[1], address(a)));
        bytes memory p = _payload(MORPHO_LOAN, address(a), LOAN, 1, legs, "");
        bytes memory call = abi.encodeCall(ICallbacks.onMorphoFlashLoan, (LOAN, legs));
        _attacked(p, a, MORPHO, address(engine), call, FlashEngine.WrongCaller.selector);
    }

    /// The real PoolManager calls nobody between `unlock` and the callback, so a stranger can only come too late.
    function test_unlockCallback_loan() public {
        _open();
        bytes memory legs = bytes.concat(_v3(uni[0], address(b)), _cake(cake[1], address(a)));
        bytes memory p = _payload(V4_LOAN, address(a), LOAN, 1, legs, "");
        bytes memory call = abi.encodeCall(ICallbacks.unlockCallback, (legs));
        _attacked(p, a, MANAGER, address(engine), call, FlashEngine.WrongStage.selector);
    }

    function test_unlockCallback_leg() public {
        _open();
        bytes memory p = _payload(MORPHO_LOAN, address(a), LOAN, 1, _buy4(), _cake(cake[1], address(a)));
        bytes memory call = abi.encodeCall(ICallbacks.unlockCallback, (_buy4()));
        _attacked(p, b, MANAGER, address(engine), call, FlashEngine.WrongStage.selector);
    }

    /// PoolManager gets one unit less than the engine sent. The return value of settle shows it. Without that check the
    /// real PoolManager refuses to close with an open delta, so the trade reverts there too.
    function test_shortPaymentToPoolManager() public {
        _open();
        a.setMode(MockToken.Mode.ShortForReceiver, address(engine), MANAGER);
        bytes memory reason = abi.encodeWithSelector(FlashEngine.InexactTransfer.selector, address(a));
        bytes[2] memory p = [
            _payload(MORPHO_LOAN, address(a), LOAN, 1, _buy4(), _cake(cake[1], address(a))),
            _payload(V4_LOAN, address(a), LOAN, 1, _v3(uni[0], address(b)), _cake(cake[1], address(a)))
        ];
        for (uint256 i; i < 2; ++i) {
            (bool ok, bytes memory ret) = _try(p[i]);
            assertFalse(ok, "must revert");
            assertEq(ret, reason, "revert reason");
        }
    }
}
