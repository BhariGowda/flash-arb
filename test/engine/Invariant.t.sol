// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {EngineBase} from "./EngineBase.sol";
import {ICallbacks, MockManager, MockMorpho, MockToken, MockV3Pool} from "./Mocks.sol";

/// Strangers. Every function makes calls that anyone can make, with any arguments, directly or through the
/// lenders and pools. None of them is the owner.
contract Strangers is EngineBase {
    uint256 public calls;
    uint256 public successes; // calls into the engine that did not revert. There must be none

    constructor(FlashEngine e, MockMorpho m, MockManager mm, MockV3Pool p, MockV3Pool c, MockToken a_, MockToken b_) {
        (engine, morpho, manager, v3, cake, a, b) = (e, m, mm, p, c, a_, b_);
    }

    function setUp() public override {}

    function _try(address via, bytes memory data) private {
        ++calls;
        bool ok;
        if (via == address(0)) (ok,) = address(engine).call(data);
        else (ok,) = via.call(abi.encodeCall(MockV3Pool.relay, (address(engine), data)));
        if (ok) ++successes;
    }

    function _via(uint256 who) private view returns (address) {
        return who % 3 == 0 ? address(0) : who % 3 == 1 ? address(v3) : address(cake);
    }

    function execute(bytes calldata payload, uint256 who) external {
        _try(_via(who), bytes.concat(FlashEngine.execute.selector, payload));
    }

    function executeValid(uint8 source, uint256 buy, uint256 sell, uint256 who) external {
        bytes memory p = _payload(1 + source % 2, address(a), LOAN, 0, _buy(buy % 2 * 3 + 1), _sell(sell % 2 + 1));
        _try(_via(who), bytes.concat(FlashEngine.execute.selector, p));
    }

    function swapCallback(bool pancake, int256 d0, int256 d1, bytes calldata data, uint256 who) external {
        bytes4 s = pancake ? ICallbacks.pancakeV3SwapCallback.selector : ICallbacks.uniswapV3SwapCallback.selector;
        _try(_via(who), abi.encodeWithSelector(s, d0, d1, data));
    }

    function loanCallback(bool v4, uint256 amount, bytes calldata data, uint256 who) external {
        _try(
            _via(who),
            v4 ? abi.encodeCall(ICallbacks.unlockCallback, (data)) : abi.encodeCall(ICallbacks.onMorphoFlashLoan, (amount, data))
        );
    }

    function anything(bytes calldata data, uint256 who) external {
        _try(_via(who), data);
    }

    /// A swap with the engine as receiver of nothing it asked for, and loans taken by somebody else.
    function aroundTheEngine(uint256 amount) external {
        amount = bound(amount, 1, 1e20);
        ++calls;
        try morpho.flashLoan(address(a), amount, abi.encode(address(engine))) {} catch {}
        try manager.unlock(abi.encode(address(engine))) {} catch {}
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        (bool ok,) = address(engine).call(abi.encodeCall(ICallbacks.onMorphoFlashLoan, (assets, data)));
        if (ok) ++successes;
        a.approve(address(morpho), assets);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (bool ok,) = address(engine).call(abi.encodeCall(ICallbacks.unlockCallback, (data)));
        if (ok) ++successes;
        return "";
    }
}

contract InvariantTest is EngineBase {
    Strangers strangers;
    uint256[36] first;

    function setUp() public override {
        super.setUp();
        a.mint(address(engine), 1000e18);
        b.mint(address(engine), 1000e18);
        strangers = new Strangers(engine, morpho, manager, v3, cake, a, b);
        targetContract(address(strangers));
        bytes4[] memory f = new bytes4[](6);
        f[0] = Strangers.execute.selector;
        f[1] = Strangers.executeValid.selector;
        f[2] = Strangers.swapCallback.selector;
        f[3] = Strangers.loanCallback.selector;
        f[4] = Strangers.anything.selector;
        f[5] = Strangers.aroundTheEngine.selector;
        targetSelector(FuzzSelector(address(strangers), f));
        first = _state();
    }

    /// forge-config: default.invariant.runs = 128
    /// forge-config: default.invariant.depth = 100
    /// forge-config: default.invariant.fail-on-revert = true
    function invariant_strangersMoveNothing() public view {
        _assertState(first);
        assertEq(strangers.successes(), 0, "a stranger got an answer");
    }
}
