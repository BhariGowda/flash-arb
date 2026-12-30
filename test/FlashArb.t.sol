// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FlashArb, IV3Router} from "../src/FlashArb.sol";

contract Token {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        allowance[f][msg.sender] -= a;
        balanceOf[f] -= a;
        balanceOf[to] += a;
        return true;
    }
}

contract MockMorpho {
    function flashLoan(address token, uint256 assets, bytes calldata data) external {
        Token(token).transfer(msg.sender, assets);
        FlashArb(msg.sender).onMorphoFlashLoan(assets, data);
        Token(token).transferFrom(msg.sender, address(this), assets);
    }
}

/// Constant product pool with a 0.3% fee. Exposes both router interfaces.
contract MockDex {
    function _swap(address i, address o, uint256 a, address to) internal returns (uint256 out) {
        uint256 x = Token(i).balanceOf(address(this));
        uint256 y = Token(o).balanceOf(address(this));
        Token(i).transferFrom(msg.sender, address(this), a);
        uint256 f = a * 997;
        out = f * y / (x * 1000 + f);
        Token(o).transfer(to, out);
    }

    function swapExactTokensForTokens(uint256 a, uint256, address[] calldata p, address to, uint256)
        external
        returns (uint256[] memory r)
    {
        r = new uint256[](2);
        r[0] = a;
        r[1] = _swap(p[0], p[1], a, to);
    }

    function exactInputSingle(IV3Router.ExactInputSingleParams calldata p) external payable returns (uint256) {
        return _swap(p.tokenIn, p.tokenOut, p.amountIn, p.recipient);
    }
}

contract FlashArbTest is Test {
    Token weth = new Token();
    Token usd = new Token();
    MockMorpho morpho = new MockMorpho();
    MockDex cheap = new MockDex();
    MockDex rich = new MockDex();
    FlashArb arb;

    function setUp() public {
        arb = new FlashArb(address(morpho));
        usd.mint(address(morpho), 10_000_000e18);
        weth.mint(address(cheap), 1000e18);
        usd.mint(address(cheap), 3_000_000e18); // 3000
        weth.mint(address(rich), 1000e18);
        usd.mint(address(rich), 3_150_000e18); // 3150
    }

    function _legs(MockDex a, MockDex b) internal view returns (FlashArb.Leg[] memory l) {
        l = new FlashArb.Leg[](2);
        l[0] = FlashArb.Leg(FlashArb.Dex.V2, address(a), address(weth), 0);
        l[1] = FlashArb.Leg(FlashArb.Dex.V3, address(b), address(usd), 3000);
    }

    function test_profit() public {
        uint256 p = arb.execute(address(usd), 30_000e18, _legs(cheap, rich), 1, block.timestamp);
        assertGt(p, 0);
        assertEq(usd.balanceOf(address(this)), p);
        assertEq(usd.balanceOf(address(morpho)), 10_000_000e18);
        assertEq(usd.allowance(address(arb), address(morpho)), 0);
        emit log_named_decimal_uint("profit", p, 18);
    }

    function test_oversizedLoanReverts() public {
        vm.expectRevert();
        arb.execute(address(usd), 1_000_000e18, _legs(cheap, rich), 1, block.timestamp);
    }

    function test_wrongDirectionReverts() public {
        vm.expectRevert();
        arb.execute(address(usd), 30_000e18, _legs(rich, cheap), 1, block.timestamp);
    }

    /// Leftover tokens must not make a losing trade look profitable.
    function test_existingBalanceCannotHideLoss() public {
        usd.mint(address(arb), 50_000e18);
        vm.expectPartialRevert(FlashArb.Unprofitable.selector);
        arb.execute(address(usd), 30_000e18, _legs(rich, cheap), 0, block.timestamp);
    }

    function test_minProfitEnforced() public {
        vm.expectPartialRevert(FlashArb.Unprofitable.selector);
        arb.execute(address(usd), 30_000e18, _legs(cheap, rich), 5_000e18, block.timestamp);
    }

    function test_accessControl() public {
        vm.startPrank(address(0xBAD));
        vm.expectRevert(FlashArb.NotOwner.selector);
        arb.execute(address(usd), 1, _legs(cheap, rich), 0, block.timestamp);
        vm.expectRevert(FlashArb.NotMorpho.selector);
        arb.onMorphoFlashLoan(1, "");
        vm.expectRevert(FlashArb.NotOwner.selector);
        arb.sweep(address(usd));
    }

    function testFuzz_neverLoses(uint256 amt) public {
        amt = bound(amt, 1e18, 5_000_000e18);
        try arb.execute(address(usd), amt, _legs(cheap, rich), 0, block.timestamp) {} catch {}
        assertGe(usd.balanceOf(address(morpho)), 10_000_000e18);
        assertEq(usd.balanceOf(address(arb)), 0);
    }
}
