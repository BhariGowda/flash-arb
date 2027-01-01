// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {
    IERC20,
    IMorpho,
    IMorphoFlashLoanCallback,
    IPoolManager,
    IUnlockCallback,
    IV2Pair,
    IV3Pool,
    PoolKey,
    SwapParams
} from "./Interfaces.sol";

/// @notice Borrows from Morpho Blue or Uniswap V4, trades in a circle on pools directly, repays, keeps the difference.
/// Research code. Unaudited, never deployed, not for real funds. Byte layout and limits: engine/README.md.
/// The order of every V4 and Morpho call follows the tables in engine/ACCOUNTING.md.
contract FlashEngine is IUnlockCallback, IMorphoFlashLoanCallback {
    // ------------------------------------------------------------ payload

    uint256 internal constant SOURCE_MORPHO = 1;
    uint256 internal constant SOURCE_V4 = 2;

    uint256 internal constant LEG_V3 = 1; // Uniswap V3 and Aerodrome CL
    uint256 internal constant LEG_PANCAKE = 2; // the same pool with another callback name
    uint256 internal constant LEG_V2 = 3;
    uint256 internal constant LEG_V4 = 4;

    uint256 internal constant HEADER = 59;
    uint256 internal constant V4_LEG_SIZE = 27;

    // ------------------------------------------------------------ what a callback may do

    uint256 internal constant STAGE_MORPHO_LOAN = 1;
    uint256 internal constant STAGE_V4_LOAN = 2;
    uint256 internal constant STAGE_V4_LEG = 3;
    uint256 internal constant STAGE_V3_PAY = 4;
    uint256 internal constant STAGE_PANCAKE_PAY = 5;

    uint256 internal transient lock;
    uint256 internal transient expected; // caller, stage << 160, zeroForOne << 168. Zero means no callback is expected
    uint256 internal transient expectedToken;
    uint256 internal transient expectedAmount;
    bytes32 internal transient expectedData; // hash of the data sent with a loan or an unlock
    uint256 internal transient startBalance;

    // ------------------------------------------------------------ limits of other contracts

    uint256 internal constant MAX_AMOUNT = uint256(uint128(type(int128).max)); // V4 deltas are int128
    uint256 internal constant MAX_V4_FEE = 1_000_000; // above this is no static fee. 0x800000 would mean a dynamic one
    uint256 internal constant MAX_TICK_SPACING = 32_767;
    uint160 internal constant MIN_PRICE_LIMIT = 4295128739 + 1;
    uint160 internal constant MAX_PRICE_LIMIT = 1461446703485210103287273052203988822378723970342 - 1;

    address public immutable owner;
    address public immutable morpho;
    address public immutable manager;

    error BadSetup();
    error NotOwner();
    error Reentered();
    error Expired();
    error PayloadTooShort();
    error PayloadTooLong();
    error UnknownSource(uint256 source);
    error UnknownLeg(uint256 kind);
    error TooFewLegs();
    error ZeroToken(); // also what a V4 pool of native ETH would need, which is not supported
    error ZeroPool();
    error ZeroAmount();
    error AmountTooLarge();
    error SameToken();
    error BadFee();
    error BadTickSpacing();
    error RouteNotClosed();
    error WrongStage();
    error WrongCaller();
    error WrongData();
    error WrongInput(); // wrong sign, a partial fill, or any other amount than the one agreed
    error NoOutput();
    error CallbackMissing();
    error TokenCallFailed(address token);
    error InexactTransfer(address token); // fee on transfer, rebase, or a token that moves something else
    error AllowanceLeft();
    error LoanNotCovered(uint256 output, uint256 loan);
    error Unprofitable(uint256 finalBalance, uint256 required);

    constructor(address morpho_, address manager_) {
        if (morpho_.code.length == 0 || manager_.code.length == 0) revert BadSetup();
        (owner, morpho, manager) = (msg.sender, morpho_, manager_);
    }

    /// @notice The only entry. The packed payload follows the four selector bytes directly, without ABI encoding.
    /// On success the owner gets the whole balance of the loan token, as FlashArb does, so nothing stays behind.
    function execute() external returns (uint256 profit) {
        if (msg.sender != owner) revert NotOwner();
        if (lock != 0) revert Reentered();
        lock = 1;
        (uint256 source, address token, uint256 amount, uint256 minProfit, uint256 deadline, bytes calldata legs) =
            _decode(msg.data[4:]);
        if (block.timestamp > deadline) revert Expired();

        uint256 start = _balance(token, address(this));
        startBalance = start;
        expectedData = keccak256(legs);
        if (source == SOURCE_MORPHO) {
            _expect(STAGE_MORPHO_LOAN, morpho, token, amount);
            IMorpho(morpho).flashLoan(token, amount, legs); // Morpho pulls the repayment before this returns
            _requireConsumed();
            if (IERC20(token).allowance(address(this), morpho) != 0) revert AllowanceLeft();
        } else {
            _expect(STAGE_V4_LOAN, manager, token, amount);
            IPoolManager(manager).unlock(legs); // reverts while any delta is open
            _requireConsumed();
        }
        startBalance = 0;

        // Read after the repayment and compared with the start, so an old balance cannot hide a loss.
        uint256 end = _balance(token, address(this));
        if (end < start + minProfit) revert Unprofitable(end, start + minProfit);
        profit = end - start;
        _pay(token, owner, end);
        lock = 0;
    }

    // ------------------------------------------------------------ callbacks

    function onMorphoFlashLoan(uint256 assets, bytes calldata legs) external {
        (address token, uint256 amount) = _consumeWithData(STAGE_MORPHO_LOAN, legs);
        if (assets != amount) revert WrongInput();
        if (_balance(token, address(this)) != startBalance + amount) revert InexactTransfer(token);

        (uint256 out,) = _runLegs(legs, token, amount, false);
        if (out < amount) revert LoanNotCovered(out, amount);
        _callToken(token, IERC20.approve.selector, morpho, amount);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory result) {
        if ((expected >> 160) & 0xff == STAGE_V4_LEG) {
            (address tokenIn, uint256 amountIn) = _consumeWithData(STAGE_V4_LEG, data);
            (,, address tokenOut, uint256 fee, uint256 spacing,) = _leg(data, 0);
            uint256 bought = _v4Swap(tokenIn, amountIn, tokenOut, fee, spacing);
            _settle(tokenIn, amountIn);
            _take(tokenOut, bought);
            return abi.encode(bought);
        }
        (address token, uint256 amount) = _consumeWithData(STAGE_V4_LOAN, data);
        (uint256 out, bool credit) = _runLegs(data, token, amount, true);
        if (out < amount) revert LoanNotCovered(out, amount);
        if (credit) _take(token, out - amount); // the output paid the debt inside PoolManager
        else _settle(token, amount);
    }

    function uniswapV3SwapCallback(int256 amount0, int256 amount1, bytes calldata data) external {
        _payPool(STAGE_V3_PAY, amount0, amount1, data);
    }

    function pancakeV3SwapCallback(int256 amount0, int256 amount1, bytes calldata data) external {
        _payPool(STAGE_PANCAKE_PAY, amount0, amount1, data);
    }

    function _payPool(uint256 stage, int256 amount0, int256 amount1, bytes calldata data) private {
        (address token, uint256 amount, bool zeroForOne) = _consume(stage);
        if (data.length != 0) revert WrongData();
        (int256 input, int256 output) = zeroForOne ? (amount0, amount1) : (amount1, amount0);
        if (input != int256(amount)) revert WrongInput();
        if (output >= 0) revert NoOutput();
        _pay(token, msg.sender, amount);
    }

    // ------------------------------------------------------------ one expectation at a time

    function _expect(uint256 stage, address caller, address token, uint256 amount) private {
        expected = uint160(caller) | (stage << 160);
        expectedToken = uint160(token);
        expectedAmount = amount;
    }

    /// Checks who calls and when, and clears the expectation. From here on a second callback finds nothing.
    function _consume(uint256 stage) private returns (address token, uint256 amount, bool zeroForOne) {
        uint256 e = expected;
        if ((e >> 160) & 0xff != stage) revert WrongStage();
        if (address(uint160(e)) != msg.sender) revert WrongCaller();
        (token, amount, zeroForOne) = (address(uint160(expectedToken)), expectedAmount, e >> 168 != 0);
        expected = 0;
        expectedToken = 0;
        expectedAmount = 0;
    }

    function _consumeWithData(uint256 stage, bytes calldata data) private returns (address token, uint256 amount) {
        (token, amount,) = _consume(stage);
        if (keccak256(data) != expectedData) revert WrongData();
        expectedData = 0;
    }

    function _requireConsumed() private view {
        if (expected != 0) revert CallbackMissing();
    }

    // ------------------------------------------------------------ legs

    /// @param v4Loan true inside the unlock of a V4 loan. Then the amount in hand starts as a credit in PoolManager
    /// and is only taken out when a pool outside V4 needs it.
    /// @return out output of the last leg
    /// @return credit true when that output is still inside PoolManager
    function _runLegs(bytes calldata legs, address token, uint256 amount, bool v4Loan)
        private
        returns (uint256 out, bool credit)
    {
        (out, credit) = (amount, v4Loan);
        uint256 at;
        while (at < legs.length) {
            amount = out;
            uint256 kind;
            address pool;
            address tokenOut;
            uint256 fee;
            uint256 spacing;
            (kind, pool, tokenOut, fee, spacing, at) = _leg(legs, at);
            if (kind != LEG_V4) {
                if (credit) _take(token, amount);
                credit = false;
                out = _outsideLeg(kind, pool, token, amount, tokenOut, fee);
            } else if (v4Loan) {
                out = _v4Swap(token, amount, tokenOut, fee, spacing);
                if (!credit) _settle(token, amount);
                credit = true;
            } else {
                out = _v4Leg(token, amount, legs[at - V4_LEG_SIZE:at]);
            }
            token = tokenOut;
        }
    }

    function _outsideLeg(uint256 kind, address pool, address tokenIn, uint256 amountIn, address tokenOut, uint256 fee)
        private
        returns (uint256)
    {
        if (kind == LEG_V2) return _v2Leg(pool, tokenIn, amountIn, tokenOut, fee);
        return _v3Leg(kind == LEG_V3 ? STAGE_V3_PAY : STAGE_PANCAKE_PAY, pool, tokenIn, amountIn, tokenOut);
    }

    function _v3Leg(uint256 stage, address pool, address tokenIn, uint256 amountIn, address tokenOut)
        private
        returns (uint256 out)
    {
        bool zeroForOne = tokenIn < tokenOut;
        uint256 before = _balance(tokenOut, address(this));
        _expect(zeroForOne ? stage | 0x100 : stage, pool, tokenIn, amountIn);
        (int256 amount0, int256 amount1) = IV3Pool(pool).swap(
            address(this), zeroForOne, int256(amountIn), zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT, ""
        );
        _requireConsumed();
        int256 output = zeroForOne ? amount1 : amount0;
        if (output >= 0) revert NoOutput();
        if (output < -int256(MAX_AMOUNT)) revert AmountTooLarge();
        out = uint256(-output);
        if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);
    }

    /// Pairs with the Uniswap V2 formula and a fee in basis points. The pair checks its own invariant.
    function _v2Leg(address pair, address tokenIn, uint256 amountIn, address tokenOut, uint256 feeBps)
        private
        returns (uint256 out)
    {
        bool zeroForOne = tokenIn < tokenOut;
        (uint256 reserve0, uint256 reserve1,) = IV2Pair(pair).getReserves();
        (uint256 reserveIn, uint256 reserveOut) = zeroForOne ? (reserve0, reserve1) : (reserve1, reserve0);
        uint256 afterFee = amountIn * (10_000 - feeBps);
        out = afterFee * reserveOut / (reserveIn * 10_000 + afterFee);
        if (out == 0) revert NoOutput();

        uint256 before = _balance(tokenOut, address(this));
        _pay(tokenIn, pair, amountIn);
        IV2Pair(pair).swap(zeroForOne ? 0 : out, zeroForOne ? out : 0, address(this), "");
        if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);
    }

    /// A V4 leg of a Morpho loan, in an unlock of its own.
    function _v4Leg(address tokenIn, uint256 amountIn, bytes calldata leg) private returns (uint256 out) {
        expectedData = keccak256(leg);
        _expect(STAGE_V4_LEG, manager, tokenIn, amountIn);
        out = abi.decode(IPoolManager(manager).unlock(leg), (uint256));
        _requireConsumed();
    }

    /// Changes two deltas and moves no tokens. The key has no hooks by construction.
    function _v4Swap(address tokenIn, uint256 amountIn, address tokenOut, uint256 fee, uint256 spacing)
        private
        returns (uint256)
    {
        bool zeroForOne = tokenIn < tokenOut;
        (address currency0, address currency1) = zeroForOne ? (tokenIn, tokenOut) : (tokenOut, tokenIn);
        int256 delta = IPoolManager(manager)
            .swap(
                PoolKey(currency0, currency1, uint24(fee), int24(uint24(spacing)), address(0)),
                SwapParams(zeroForOne, -int256(amountIn), zeroForOne ? MIN_PRICE_LIMIT : MAX_PRICE_LIMIT),
                ""
            );
        (int256 input, int256 output) =
            zeroForOne ? (delta >> 128, int256(int128(delta))) : (int256(int128(delta)), delta >> 128);
        if (input != -int256(amountIn)) revert WrongInput();
        if (output <= 0) revert NoOutput();
        return uint256(output);
    }

    // ------------------------------------------------------------ tokens, each move checked to the last unit

    /// Pays a debt in PoolManager.
    function _settle(address token, uint256 amount) private {
        IPoolManager(manager).sync(token);
        _send(token, manager, amount);
        if (IPoolManager(manager).settle() != amount) revert InexactTransfer(token); // what PoolManager saw arrive
    }

    function _take(address token, uint256 amount) private {
        uint256 before = _balance(token, address(this));
        IPoolManager(manager).take(token, address(this), amount);
        if (_balance(token, address(this)) != before + amount) revert InexactTransfer(token);
    }

    function _pay(address token, address to, uint256 amount) private {
        uint256 before = _balance(token, to);
        _send(token, to, amount);
        if (_balance(token, to) != before + amount) revert InexactTransfer(token);
    }

    function _send(address token, address to, uint256 amount) private {
        uint256 before = _balance(token, address(this));
        _callToken(token, IERC20.transfer.selector, to, amount);
        if (_balance(token, address(this)) + amount != before) revert InexactTransfer(token);
    }

    /// Fails for an address without code, because such a call returns nothing.
    function _balance(address token, address who) private view returns (uint256 amount) {
        bool ok;
        assembly ("memory-safe") {
            mstore(0x00, 0x70a08231) // balanceOf(address)
            mstore(0x20, who)
            ok := staticcall(gas(), token, 0x1c, 0x24, 0x00, 0x20)
            ok := and(ok, gt(returndatasize(), 0x1f))
            amount := mload(0x00)
        }
        if (!ok) revert TokenCallFailed(token);
    }

    /// transfer or approve. Tokens like USDT on Ethereum return nothing, others must return true.
    /// Whether the token has code is known from the balance read around every use.
    function _callToken(address token, bytes4 selector, address to, uint256 amount) private {
        bool ok;
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, selector)
            mstore(add(p, 0x04), to)
            mstore(add(p, 0x24), amount)
            ok := call(gas(), token, 0, p, 0x44, 0x00, 0x20)
            ok := and(ok, or(iszero(returndatasize()), and(gt(returndatasize(), 0x1f), eq(mload(0x00), 1))))
        }
        if (!ok) revert TokenCallFailed(token);
    }

    // ------------------------------------------------------------ decoder

    /// Checks the whole payload before the first external call. After that the legs are bound by their hash.
    function _decode(bytes calldata payload)
        internal
        pure
        returns (
            uint256 source,
            address token,
            uint256 amount,
            uint256 minProfit,
            uint256 deadline,
            bytes calldata legs
        )
    {
        if (payload.length < HEADER) revert PayloadTooShort();
        uint256 count;
        assembly ("memory-safe") {
            let p := payload.offset
            let w := calldataload(p)
            source := byte(0, w)
            count := byte(1, w)
            token := shr(96, shl(16, w))
            amount := shr(128, calldataload(add(p, 22)))
            w := calldataload(add(p, 38))
            minProfit := shr(128, w)
            deadline := and(shr(88, w), 0xffffffffff)
            legs.offset := add(p, HEADER)
            legs.length := sub(payload.length, HEADER)
        }
        if (source != SOURCE_MORPHO && source != SOURCE_V4) revert UnknownSource(source);
        if (token == address(0)) revert ZeroToken();
        if (amount == 0) revert ZeroAmount();
        if (amount > MAX_AMOUNT) revert AmountTooLarge();
        if (count < 2) revert TooFewLegs();

        address tokenIn = token;
        uint256 at;
        for (; count != 0; --count) {
            if (at >= legs.length) revert PayloadTooShort();
            (uint256 kind, address pool, address tokenOut, uint256 fee, uint256 spacing, uint256 next) = _leg(legs, at);
            if (kind == 0 || kind > LEG_V4) revert UnknownLeg(kind);
            if (next > legs.length) revert PayloadTooShort();
            if (tokenOut == address(0)) revert ZeroToken();
            if (tokenOut == tokenIn) revert SameToken();
            if (kind == LEG_V4) {
                if (fee > MAX_V4_FEE) revert BadFee();
                if (spacing == 0 || spacing > MAX_TICK_SPACING) revert BadTickSpacing();
            } else {
                if (pool == address(0)) revert ZeroPool();
                if (fee >= 10_000) revert BadFee();
            }
            (tokenIn, at) = (tokenOut, next);
        }
        if (at != legs.length) revert PayloadTooLong();
        if (tokenIn != token) revert RouteNotClosed();
    }

    /// Reads one leg without checking it. Fields that a leg type does not have are zero.
    function _leg(bytes calldata legs, uint256 at)
        internal
        pure
        returns (uint256 kind, address pool, address tokenOut, uint256 fee, uint256 spacing, uint256 next)
    {
        assembly ("memory-safe") {
            let p := add(legs.offset, at)
            let w := calldataload(p)
            kind := byte(0, w)
            switch kind
            case 4 {
                tokenOut := shr(96, shl(8, w))
                fee := and(shr(64, w), 0xffffff)
                spacing := and(shr(40, w), 0xffffff)
                next := add(at, V4_LEG_SIZE)
            }
            default {
                pool := shr(96, shl(8, w))
                w := calldataload(add(p, 21))
                tokenOut := shr(96, w)
                next := add(at, 41)
                if eq(kind, 3) {
                    fee := and(shr(80, w), 0xffff)
                    next := add(at, 43)
                }
            }
        }
    }
}
