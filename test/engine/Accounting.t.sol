// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ForkBase} from "./ForkBase.sol";
import {IERC20, IMorpho, IPoolManager, IV3Pool, PoolKey, SwapParams} from "../../src/engine/Interfaces.sol";

interface ITload {
    function exttload(bytes32 slot) external view returns (bytes32);
    function extsload(bytes32 slot) external view returns (bytes32);
}

interface IWeth {
    function withdraw(uint256) external;
}

contract PlainToken {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }
}

/// Throwaway contract, only for the tables in engine/ACCOUNTING.md. It has no access control and is not the engine.
/// After every step it writes down three different things: what PoolManager holds, what this contract owes or is owed
/// inside PoolManager, and the liquidity of one pool.
contract DeltaProbe {
    struct Row {
        string step;
        uint256 managerA;
        uint256 managerB;
        uint256 mineA;
        uint256 mineB;
        int256 deltaA;
        int256 deltaB;
        uint256 open; // number of nonzero deltas, NonzeroDeltaCount in the source
        uint256 liquidity;
        uint256 lender; // token A held by Morpho
        uint256 allowance; // token A, from this contract to Morpho
    }

    bytes32 constant COUNT_SLOT = bytes32(uint256(keccak256("NonzeroDeltaCount")) - 1);

    address immutable manager;
    address immutable morpho;
    address public a; // the loan token, address(0) is native ETH
    address public b;
    bytes32 public poolId;
    Row[] public rows;
    function() internal body; // what to do inside unlock
    function() internal lentBody; // what to do inside the Morpho callback

    uint256 public loan;
    uint256 public out1;
    uint256 public out2;
    address public poolOne;
    address public poolTwo;
    PoolKey public key;

    uint160 constant MIN_LIMIT = 4295128740;
    uint160 constant MAX_LIMIT = 1461446703485210103287273052203988822378723970341;

    constructor(address manager_, address morpho_) {
        manager = manager_;
        morpho = morpho_;
    }

    receive() external payable {}

    function setUp(address a_, address b_, uint256 loan_, address one, address two, PoolKey memory k) external {
        (a, b, loan, poolOne, poolTwo, key) = (a_, b_, loan_, one, two, k);
        poolId = keccak256(abi.encode(k));
    }

    function count() external view returns (uint256) {
        return rows.length;
    }

    function row(uint256 i) external view returns (Row memory) {
        return rows[i];
    }

    function held(address token, address who) public view returns (uint256) {
        return token == address(0) ? who.balance : IERC20(token).balanceOf(who);
    }

    /// CurrencyDelta._computeSlot: keccak256(target, currency)
    function delta(address token) public view returns (int256) {
        return int256(uint256(ITload(manager).exttload(keccak256(abi.encode(address(this), token)))));
    }

    function open() public view returns (uint256) {
        return uint256(ITload(manager).exttload(COUNT_SLOT));
    }

    /// _pools is at storage slot 6 and liquidity is the fourth word of Pool.State.
    function liquidity() public view returns (uint256) {
        return uint256(ITload(manager).extsload(bytes32(uint256(keccak256(abi.encode(poolId, uint256(6)))) + 3)));
    }

    function _snap(string memory step) internal {
        Row memory r;
        r.step = step;
        (r.managerA, r.managerB) = (held(a, manager), held(b, manager));
        (r.mineA, r.mineB) = (held(a, address(this)), held(b, address(this)));
        (r.deltaA, r.deltaB, r.open, r.liquidity) = (delta(a), delta(b), open(), liquidity());
        if (a != address(0)) (r.lender, r.allowance) = (held(a, morpho), IERC20(a).allowance(address(this), morpho));
        rows.push(r);
    }

    // ---------------------------------------------------------------- steps

    function _take(address token, uint256 amount, string memory step) internal {
        IPoolManager(manager).take(token, address(this), amount);
        _snap(step);
    }

    function _pay(address token, uint256 amount) internal {
        IPoolManager(manager).sync(token);
        _snap("sync");
        IERC20(token).transfer(manager, amount);
        _snap("transfer");
        uint256 paid = IPoolManager(manager).settle();
        require(paid == amount, "paid");
        _snap("settle");
    }

    function _payNative(uint256 amount) internal {
        IPoolManager(manager).sync(address(0));
        _snap("sync");
        uint256 paid = IPoolManager(manager).settle{value: amount}();
        require(paid == amount, "paid");
        _snap("settle");
    }

    function _outside(address pool, address tokenIn, address tokenOut, uint256 amount) internal returns (uint256) {
        bool zeroForOne = tokenIn < tokenOut;
        (int256 d0, int256 d1) = IV3Pool(pool).swap(
            address(this), zeroForOne, int256(amount), zeroForOne ? MIN_LIMIT : MAX_LIMIT, abi.encode(tokenIn)
        );
        (int256 dIn, int256 dOut) = zeroForOne ? (d0, d1) : (d1, d0);
        require(dIn == int256(amount) && dOut < 0, "V3 signs");
        _snap("outside swap");
        return uint256(-dOut);
    }

    function _pay3(int256 d0, int256 d1, bytes calldata data) internal {
        IERC20(abi.decode(data, (address))).transfer(msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    function uniswapV3SwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        _pay3(d0, d1, data);
    }

    function pancakeV3SwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        _pay3(d0, d1, data);
    }

    function _v4(address tokenIn, uint256 amount) internal returns (uint256) {
        bool zeroForOne = tokenIn == key.currency0;
        int256 d = IPoolManager(manager)
            .swap(key, SwapParams(zeroForOne, -int256(amount), zeroForOne ? MIN_LIMIT : MAX_LIMIT), "");
        (int128 d0, int128 d1) = (int128(d >> 128), int128(d));
        (int128 dIn, int128 dOut) = zeroForOne ? (d0, d1) : (d1, d0);
        require(dIn == -int256(amount) && dOut > 0, "V4 signs");
        _snap("V4 swap");
        return uint256(int256(dOut));
    }

    // ------------------------------------------------------------ entry points

    function _unlock() internal {
        _snap("start");
        IPoolManager(manager).unlock("");
        _snap("end");
    }

    function unlockCallback(bytes calldata) external returns (bytes memory) {
        require(msg.sender == manager, "manager");
        _snap("unlock");
        body();
        return "";
    }

    function _lend() internal {
        _snap("start");
        IMorpho(morpho).flashLoan(a, loan, "");
        _snap("end"); // Morpho has pulled the repayment by now
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        require(msg.sender == morpho && assets == loan, "morpho");
        _snap("loan arrives");
        lentBody();
    }

    /// Table 1
    function v4LoanOutsideLegs() external {
        body = _b1;
        _unlock();
    }

    function _b1() internal {
        _take(a, loan, "take the loan");
        out1 = _outside(poolOne, a, b, loan);
        out2 = _outside(poolTwo, b, a, out1);
        _pay(a, loan);
    }

    /// Table 2
    function v4LoanV4LegLast() external {
        body = _b2;
        _unlock();
    }

    function _b2() internal {
        _take(a, loan, "take the loan");
        out1 = _outside(poolOne, a, b, loan);
        out2 = _v4(b, out1);
        _pay(b, out1);
        _take(a, out2 - loan, "take the difference");
    }

    /// Table 3. The loan is never moved: the swap itself creates the debt.
    function v4LoanV4LegFirst() external {
        body = _b3;
        _unlock();
    }

    function _b3() internal {
        out1 = _v4(a, loan);
        _take(b, out1, "take the output");
        out2 = _outside(poolTwo, b, a, out1);
        _pay(a, loan);
    }

    /// Table 4
    function morphoLoanOutsideLegs() external {
        lentBody = _b4;
        _lend();
    }

    function _b4() internal {
        out1 = _outside(poolOne, a, b, loan);
        out2 = _outside(poolTwo, b, a, out1);
        IERC20(a).approve(morpho, loan);
        _snap("approve the loan");
    }

    /// Table 5
    function morphoLoanV4Leg() external {
        lentBody = _b5;
        body = _b5Inner;
        _lend();
    }

    function _b5() internal {
        out1 = _outside(poolOne, a, b, loan);
        IPoolManager(manager).unlock("");
        _snap("unlock returns");
        IERC20(a).approve(morpho, loan);
        _snap("approve the loan");
    }

    function _b5Inner() internal {
        out2 = _v4(b, out1);
        _pay(b, out1);
        _take(a, out2, "take the output");
    }

    /// Table 6, token A is native ETH
    function nativeLoan() external {
        body = _b6;
        _unlock();
    }

    function _b6() internal {
        _take(a, loan, "take the loan");
        _payNative(loan);
    }

    /// Table 7, WETH becomes native ETH and is sold in a V4 pool. Token A is native ETH.
    function nativeLeg(address weth) external {
        body = _b7;
        _snap("before unwrap");
        IWeth(weth).withdraw(loan);
        _unlock();
    }

    function _b7() internal {
        out1 = _v4(a, loan);
        _payNative(loan);
        _take(b, out1, "take the output");
    }

    // ------------------------------------------------------------ mistakes that must revert

    function badDebt() external {
        body = _badDebt;
        _unlock();
    }

    function _badDebt() internal {
        _take(a, loan, "take the loan");
    }

    function badCreditFromSwap() external {
        body = _badCreditFromSwap;
        _unlock();
    }

    function _badCreditFromSwap() internal {
        _take(b, loan, "take the input");
        _v4(b, loan); // owes 2 * loan of B, is owed A
        _payMore(b, loan * 2);
    }

    function badCreditFromOverpaying() external {
        body = _badCreditFromOverpaying;
        _unlock();
    }

    function _badCreditFromOverpaying() internal {
        _take(a, loan, "take the loan");
        _payMore(a, loan + 1);
    }

    function _payMore(address token, uint256 amount) internal {
        IPoolManager(manager).sync(token);
        IERC20(token).transfer(manager, amount);
        IPoolManager(manager).settle();
        _snap("settle");
    }

    /// The tokens arrive but nobody called sync first, so settle counts zero.
    function badNoSync() external {
        body = _badNoSync;
        _unlock();
    }

    function _badNoSync() internal {
        _take(a, loan, "take the loan");
        IERC20(a).transfer(manager, loan);
        require(IPoolManager(manager).settle() == 0, "counted");
    }

    function badNativeWithSyncedToken(address token) external {
        body = _badNativeWithSyncedToken;
        b = token;
        _unlock();
    }

    function _badNativeWithSyncedToken() internal {
        _take(a, loan, "take the loan");
        IPoolManager(manager).sync(b);
        IPoolManager(manager).settle{value: loan}();
    }

    function badNestedUnlock() external {
        body = _badNestedUnlock;
        _unlock();
    }

    function _badNestedUnlock() internal {
        IPoolManager(manager).unlock("");
    }

    function badMorpho(uint256 approval, bool pushInstead) external {
        lentBody = _badMorpho;
        out1 = approval;
        out2 = pushInstead ? 1 : 0;
        _lend();
    }

    function _badMorpho() internal {
        if (out2 == 1) IERC20(a).transfer(morpho, loan);
        IERC20(a).approve(morpho, out1);
    }

    // ------------------------------------------------------------ what limits the size of a loan

    function emptyTheManager() external {
        body = _emptyTheManager;
        _unlock();
    }

    function _emptyTheManager() internal {
        _take(a, loan, "take every token");
        // The pool still prices a swap, although PoolManager has none of the output token left.
        _take(b, 1e6, "take some input");
        out1 = _v4(b, 1e6);
        (bool ok,) = manager.call(abi.encodeCall(IPoolManager.take, (a, address(this), out1)));
        require(!ok, "paid from nothing");
        _pay(a, loan);
        _pay(b, 2e6);
        _take(a, out1, "take the output");
    }
}

contract AccountingTest is ForkBase {
    uint256 constant GAP_A = 77742420;
    uint256 constant GAP_B = 77727624;
    address constant CL_WETH_USDC = 0xb2cc224c1c9feE385f8ad6a55b4d94E92359DC59;
    address constant V3_WETH_USDC = 0xb4CB800910B228ED3d0834cF79D697127BBB00e5;
    address constant V3_USDC_USDT = 0xD56da2B74bA826f19015E6B7Dd9Dae1903E85DA1;
    bytes32 constant V4_USDC_USDT = 0x841c1a22d9a505cbba3e9bf90fd43e1201a09932ca0a90816579346be5f092af;

    uint256 constant LOAN_A = 712_009_000;
    uint256 constant LOAN_B = 202_782_700;

    bytes4 constant NOT_SETTLED = bytes4(keccak256("CurrencyNotSettled()"));

    DeltaProbe probe;

    function _at(uint256 blockNumber) internal {
        _fork(blockNumber);
        probe = new DeltaProbe(MANAGER, MORPHO);
    }

    function _usdtKey() internal pure returns (PoolKey memory) {
        return PoolKey(USDC, USDT, 100, 1, address(0));
    }

    function _ethKey() internal pure returns (PoolKey memory) {
        return PoolKey(address(0), USDC, 500, 10, address(0));
    }

    /// USDC keeps balances in a mapping at slot 9. This gives tokens to the probe and touches nobody else.
    function _giveUsdc(address to, uint256 amount) internal {
        vm.store(USDC, keccak256(abi.encode(to, uint256(9))), bytes32(amount));
        assertEq(IERC20(USDC).balanceOf(to), amount, "USDC balance slot");
    }

    /// Row i of the table: the step, both deltas, how many are open, and how much PoolManager's balances moved in total.
    function _row(uint256 i, string memory step, int256 dA, int256 dB, uint256 open, int256 movedA, int256 movedB)
        internal
    {
        DeltaProbe.Row memory first = probe.row(0);
        DeltaProbe.Row memory r = probe.row(i);
        string memory at = string.concat("row ", vm.toString(i), " ", step);
        assertEq(r.step, step, at);
        assertEq(r.deltaA, dA, string.concat(at, ": delta A"));
        assertEq(r.deltaB, dB, string.concat(at, ": delta B"));
        assertEq(r.open, open, string.concat(at, ": open deltas"));
        assertEq(int256(r.managerA) - int256(first.managerA), movedA, string.concat(at, ": PoolManager A"));
        assertEq(int256(r.managerB) - int256(first.managerB), movedB, string.concat(at, ": PoolManager B"));
        emit log_named_string("row", at);
        emit log_named_decimal_int("  delta A", r.deltaA, 6);
        emit log_named_decimal_int("  delta B", r.deltaB, 6);
        emit log_named_decimal_int("  PoolManager A moved", movedA, 6);
        emit log_named_decimal_int("  PoolManager B moved", movedB, 6);
        emit log_named_uint("  pool liquidity", r.liquidity);
    }

    function _lender(uint256 i, int256 moved, uint256 allowance) internal view {
        string memory at = string.concat("row ", vm.toString(i));
        assertEq(int256(probe.row(i).lender) - int256(probe.row(0).lender), moved, string.concat(at, ": Morpho A"));
        assertEq(probe.row(i).allowance, allowance, string.concat(at, ": allowance"));
    }

    function test_table1_v4LoanOutsideLegs() public {
        _at(GAP_A);
        probe.setUp(USDC, WETH, LOAN_A, CL_WETH_USDC, V3_WETH_USDC, _ethKey());
        probe.v4LoanOutsideLegs();
        int256 L = int256(LOAN_A);
        _row(0, "start", 0, 0, 0, 0, 0);
        _row(1, "unlock", 0, 0, 0, 0, 0);
        _row(2, "take the loan", -L, 0, 1, -L, 0);
        _row(3, "outside swap", -L, 0, 1, -L, 0);
        _row(4, "outside swap", -L, 0, 1, -L, 0);
        _row(5, "sync", -L, 0, 1, -L, 0);
        _row(6, "transfer", -L, 0, 1, 0, 0); // the tokens are back and the debt is still open
        _row(7, "settle", 0, 0, 0, 0, 0);
        _row(8, "end", 0, 0, 0, 0, 0);
        assertEq(probe.count(), 9);
        assertEq(probe.row(8).mineA, probe.out2() - LOAN_A);
    }

    function test_table2_v4LoanV4LegLast() public {
        _at(GAP_B);
        probe.setUp(USDC, USDT, LOAN_B, V3_USDC_USDT, address(0), _usdtKey());
        assertEq(probe.poolId(), V4_USDC_USDT);
        probe.v4LoanV4LegLast();
        (int256 L, int256 X, int256 Y) = (int256(LOAN_B), int256(probe.out1()), int256(probe.out2()));
        assertGt(Y, L);
        _row(2, "take the loan", -L, 0, 1, -L, 0);
        _row(3, "outside swap", -L, 0, 1, -L, 0);
        _row(4, "V4 swap", Y - L, -X, 2, -L, 0); // the debt became a credit, without moving a token
        _row(5, "sync", Y - L, -X, 2, -L, 0);
        _row(6, "transfer", Y - L, -X, 2, -L, X);
        _row(7, "settle", Y - L, 0, 1, -L, X);
        _row(8, "take the difference", 0, 0, 0, -Y, X);
        _row(9, "end", 0, 0, 0, -Y, X);
        assertEq(probe.count(), 10);
        assertEq(probe.row(9).mineA, uint256(Y - L));
        assertEq(probe.row(9).mineB, 0);
    }

    function test_table3_v4LoanV4LegFirst() public {
        _at(GAP_B);
        _giveUsdc(address(probe), 10e6); // this direction loses money here, and the table needs a sequence that ends
        probe.setUp(USDC, USDT, LOAN_B, address(0), V3_USDC_USDT, _usdtKey());
        probe.v4LoanV4LegFirst();
        (int256 L, int256 X) = (int256(LOAN_B), int256(probe.out1()));
        _row(2, "V4 swap", -L, X, 2, 0, 0); // a debt of the full loan, and PoolManager has sent nothing
        _row(3, "take the output", -L, 0, 1, 0, -X);
        _row(4, "outside swap", -L, 0, 1, 0, -X);
        _row(5, "sync", -L, 0, 1, 0, -X);
        _row(6, "transfer", -L, 0, 1, L, -X);
        _row(7, "settle", 0, 0, 0, L, -X);
        _row(8, "end", 0, 0, 0, L, -X);
        assertEq(probe.count(), 9);
    }

    function test_table4_morphoLoanOutsideLegs() public {
        _at(GAP_A);
        probe.setUp(USDC, WETH, LOAN_A, CL_WETH_USDC, V3_WETH_USDC, _ethKey());
        probe.morphoLoanOutsideLegs();
        int256 L = int256(LOAN_A);
        string[6] memory steps = ["start", "loan arrives", "outside swap", "outside swap", "approve the loan", "end"];
        for (uint256 i; i < 6; ++i) {
            _row(i, steps[i], 0, 0, 0, 0, 0); // PoolManager has no part in this
            _lender(i, i == 0 || i == 5 ? int256(0) : -L, i == 4 ? LOAN_A : 0);
        }
        assertEq(probe.count(), 6);
        // In the last row inside the callback the whole output is still here. Profit can only be read after the pull.
        assertEq(probe.row(4).mineA, probe.out2());
        assertEq(probe.row(5).mineA, probe.out2() - LOAN_A);
    }

    function test_table5_morphoLoanV4Leg() public {
        _at(GAP_B);
        probe.setUp(USDC, USDT, LOAN_B, V3_USDC_USDT, address(0), _usdtKey());
        probe.morphoLoanV4Leg();
        (int256 L, int256 X, int256 Y) = (int256(LOAN_B), int256(probe.out1()), int256(probe.out2()));
        _row(0, "start", 0, 0, 0, 0, 0);
        _row(1, "loan arrives", 0, 0, 0, 0, 0);
        _row(2, "outside swap", 0, 0, 0, 0, 0);
        _row(3, "unlock", 0, 0, 0, 0, 0);
        _row(4, "V4 swap", Y, -X, 2, 0, 0);
        _row(5, "sync", Y, -X, 2, 0, 0);
        _row(6, "transfer", Y, -X, 2, 0, X);
        _row(7, "settle", Y, 0, 1, 0, X);
        _row(8, "take the output", 0, 0, 0, -Y, X);
        _row(9, "unlock returns", 0, 0, 0, -Y, X);
        _row(10, "approve the loan", 0, 0, 0, -Y, X);
        _row(11, "end", 0, 0, 0, -Y, X);
        assertEq(probe.count(), 12);
        for (uint256 i = 1; i < 11; ++i) _lender(i, -L, i == 10 ? LOAN_B : 0);
        _lender(11, 0, 0);
        assertEq(probe.row(11).mineA, uint256(Y - L));
    }

    function test_table6_nativeLoan() public {
        _at(GAP_A);
        probe.setUp(address(0), USDC, 1 ether, address(0), address(0), _ethKey());
        probe.nativeLoan();
        _row(2, "take the loan", -1 ether, 0, 1, -1 ether, 0);
        _row(3, "sync", -1 ether, 0, 1, -1 ether, 0);
        _row(4, "settle", 0, 0, 0, 0, 0); // value and credit arrive in one step
        _row(5, "end", 0, 0, 0, 0, 0);
        assertEq(probe.count(), 6);
    }

    function test_table7_nativeLeg() public {
        _at(GAP_A);
        probe.setUp(address(0), USDC, 0.1 ether, address(0), address(0), _ethKey());
        vm.store(WETH, keccak256(abi.encode(address(probe), uint256(3))), bytes32(uint256(0.1 ether)));
        assertEq(IERC20(WETH).balanceOf(address(probe)), 0.1 ether, "WETH balance slot");
        probe.nativeLeg(WETH);
        int256 X = int256(probe.out1());
        _row(1, "start", 0, 0, 0, 0, 0);
        assertEq(probe.row(1).mineA, 0.1 ether); // unwrapped
        _row(3, "V4 swap", -0.1 ether, X, 2, 0, 0);
        _row(4, "sync", -0.1 ether, X, 2, 0, 0);
        _row(5, "settle", 0, X, 1, 0.1 ether, 0);
        _row(6, "take the output", 0, 0, 0, 0.1 ether, -X);
        _row(7, "end", 0, 0, 0, 0.1 ether, -X);
        assertEq(probe.count(), 8);
    }

    function test_openDebtReverts() public {
        _at(GAP_B);
        probe.setUp(USDC, USDT, LOAN_B, address(0), address(0), _usdtKey());
        vm.expectRevert(NOT_SETTLED);
        probe.badDebt();
    }

    function test_openCreditReverts() public {
        _at(GAP_B);
        probe.setUp(USDC, USDT, 1e6, address(0), address(0), _usdtKey());
        // USDT for the second payment comes from the probe's own trade, outside PoolManager.
        _giveUsdc(address(probe), 10e6);
        vm.prank(address(probe));
        IERC20(USDC).transfer(address(this), 2e6);
        _buyUsdt(address(probe), 2e6);
        vm.expectRevert(NOT_SETTLED);
        probe.badCreditFromSwap();
        vm.expectRevert(NOT_SETTLED);
        probe.badCreditFromOverpaying();
    }

    function _buyUsdt(address to, uint256 usdcIn) internal {
        IV3Pool(V3_USDC_USDT).swap(to, true, int256(usdcIn), 4295128740, "");
    }

    function uniswapV3SwapCallback(int256 d0, int256, bytes calldata) external {
        IERC20(USDC).transfer(msg.sender, uint256(d0));
    }

    function test_paymentWithoutSyncCountsNothing() public {
        _at(GAP_B);
        probe.setUp(USDC, USDT, LOAN_B, address(0), address(0), _usdtKey());
        vm.expectRevert(NOT_SETTLED);
        probe.badNoSync();
    }

    function test_nativeValueWithSyncedTokenReverts() public {
        _at(GAP_A);
        probe.setUp(address(0), USDC, 1 ether, address(0), address(0), _ethKey());
        vm.expectRevert(bytes4(keccak256("NonzeroNativeValue()")));
        probe.badNativeWithSyncedToken(USDC);
    }

    function test_lockedAndNestedCallsRevert() public {
        _at(GAP_B);
        probe.setUp(USDC, USDT, LOAN_B, address(0), address(0), _usdtKey());
        vm.expectRevert(bytes4(keccak256("AlreadyUnlocked()")));
        probe.badNestedUnlock();
        vm.expectRevert(bytes4(keccak256("ManagerLocked()")));
        IPoolManager(MANAGER).take(USDC, address(this), 1);
        vm.expectRevert(bytes4(keccak256("ManagerLocked()")));
        IPoolManager(MANAGER).settle();
        vm.expectRevert(bytes4(keccak256("ManagerLocked()")));
        IPoolManager(MANAGER).swap(_usdtKey(), SwapParams(true, -1, 4295128740), "");
    }

    /// Morpho only accepts an allowance. Too little, or sending the tokens instead, reverts.
    function test_morphoPullsTheRepayment() public {
        _at(GAP_A);
        probe.setUp(USDC, WETH, LOAN_A, address(0), address(0), _ethKey());
        vm.expectRevert(bytes("transferFrom reverted"));
        probe.badMorpho(0, false);
        vm.expectRevert(bytes("transferFrom reverted"));
        probe.badMorpho(LOAN_A - 1, false);
        vm.expectRevert(bytes("transferFrom reverted"));
        probe.badMorpho(0, true);
        probe.badMorpho(LOAN_A, false);
        assertEq(IERC20(USDC).allowance(address(probe), MORPHO), 0, "an exact approval is used up");
    }

    /// The limit is the token balance of PoolManager. The liquidity of a pool has no part in it.
    function test_loanIsLimitedByTheTokenBalance() public {
        _at(GAP_B);
        uint256 all = IERC20(USDC).balanceOf(MANAGER);
        _giveUsdc(address(this), 3e6);
        _buyUsdt(address(probe), 2e6);

        probe.setUp(USDC, USDT, all + 1, address(0), address(0), _usdtKey());
        vm.expectRevert(_wrapped(USDC, abi.encodeWithSignature("Error(string)", "ERC20: transfer amount exceeds balance")));
        probe.emptyTheManager();

        probe.setUp(USDC, USDT, all, address(0), address(0), _usdtKey());
        uint256 poolLiquidity = probe.liquidity();
        assertEq(poolLiquidity, 278741302187);
        probe.emptyTheManager();
        DeltaProbe.Row memory r = probe.row(2);
        assertEq(r.managerA, 0, "PoolManager is empty");
        assertEq(r.deltaA, -int256(all));
        assertEq(r.liquidity, poolLiquidity, "the pool has not changed");
        assertGt(probe.out1(), 0, "the pool still prices a swap");
        emit log_named_decimal_uint("USDC in PoolManager", all, 6);
    }

    /// How PoolManager reports a failed token transfer, CustomRevert.bubbleUpAndRevertWith in the source.
    function _wrapped(address token, bytes memory reason) internal pure returns (bytes memory) {
        return abi.encodeWithSignature(
            "WrappedError(address,bytes4,bytes,bytes)",
            token,
            IERC20.transfer.selector,
            reason,
            abi.encodeWithSignature("ERC20TransferFailed()")
        );
    }

    /// A token without any pool can be borrowed as well, up to what somebody once sent there.
    function test_tokenWithoutPoolCanBeBorrowed() public {
        _at(GAP_B);
        PlainToken t = new PlainToken();
        t.mint(MANAGER, 1000);
        TokenLoan borrower = new TokenLoan(MANAGER);
        borrower.borrow(address(t), 1000);
        assertEq(borrower.peak(), 1000);
        assertEq(t.balanceOf(MANAGER), 1000);
        vm.expectRevert(_wrapped(address(t), abi.encodeWithSignature("Panic(uint256)", 0x11)));
        borrower.borrow(address(t), 1001);
    }
}

contract TokenLoan {
    IPoolManager immutable manager;
    uint256 public peak;

    constructor(address m) {
        manager = IPoolManager(m);
    }

    function borrow(address token, uint256 amount) external {
        manager.unlock(abi.encode(token, amount));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (address token, uint256 amount) = abi.decode(data, (address, uint256));
        manager.take(token, address(this), amount);
        peak = IERC20(token).balanceOf(address(this));
        manager.sync(token);
        IERC20(token).transfer(address(manager), amount);
        manager.settle();
        return "";
    }
}
