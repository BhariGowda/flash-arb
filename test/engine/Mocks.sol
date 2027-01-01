// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";
import {PoolKey, SwapParams} from "../../src/engine/Interfaces.sol";

// Mocks for the tests that run without an RPC URL. None of this is copied from the real contracts.
// By default they behave. Every field that starts with "bad" makes one thing go wrong.

/// Runs any call as another address and writes down how it went. Used for strangers and for calls in the middle of a trade.
contract Caller {
    bool public ok;
    bytes public ret;
    uint256 public calls;

    function go(address target, bytes calldata data) external {
        (ok, ret) = target.call(data);
        ++calls;
    }
}

contract MockToken {
    enum Mode {
        Good,
        NoReturn, // moves the tokens, returns nothing, like USDT on Ethereum
        ReturnsFalse, // moves nothing and says so
        ReturnsGarbage, // moves the tokens, returns 2
        Reverts,
        MovesNothing, // returns true
        ShortForReceiver, // fee on transfer
        ExtraFromSender, // fee on top, paid by the sender
        GrowsSender, // rebases while it moves
        GrowsReceiver,
        ShortReturn, // moves the tokens, returns 31 bytes
        RevertsEmpty,
        RevertsWithOne // fails, and the reason looks like a success
    }

    enum Read {
        Good,
        Short, // 31 bytes
        RevertsWithNumber // fails, and the reason looks like a balance
    }

    mapping(address => uint256) internal held;
    mapping(address => mapping(address => uint256)) public allowance;

    Mode public mode;
    Read public read;
    address public onlyFrom; // zero means any
    address public onlyTo;
    Mode public approveMode;
    bool public keepsAllowance; // transferFrom does not use it up
    Caller public hook;
    address public hookTarget;
    bytes public hookData;

    function mint(address to, uint256 a) external {
        held[to] += a;
    }

    function balanceOf(address who) external view returns (uint256 x) {
        x = held[who];
        Read r = read;
        assembly {
            mstore(0, x)
            if eq(r, 1) { return(0, 31) }
            if eq(r, 2) { revert(0, 32) }
        }
    }

    function setRead(Read r) external {
        read = r;
    }

    function setMode(Mode m, address from, address to) external {
        (mode, onlyFrom, onlyTo) = (m, from, to);
    }

    function setApprove(Mode m, bool keeps) external {
        (approveMode, keepsAllowance) = (m, keeps);
    }

    /// Calls target.data from `hook_` in the middle of every transfer that the filter matches.
    function setHook(Caller hook_, address target, bytes calldata data, address from, address to) external {
        (hook, hookTarget, hookData, onlyFrom, onlyTo) = (hook_, target, data, from, to);
    }

    function forceAllowance(address from, address to, uint256 a) external {
        allowance[from][to] = a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        if (approveMode == Mode.Reverts) revert("approve");
        _revertOddly(approveMode);
        if (approveMode == Mode.ReturnsFalse) return false;
        if (approveMode != Mode.MovesNothing) allowance[msg.sender][s] = a;
        return _result(approveMode);
    }

    function transfer(address to, uint256 a) external returns (bool) {
        return _result(_move(msg.sender, to, a));
    }

    function transferFrom(address from, address to, uint256 a) external returns (bool) {
        require(allowance[from][msg.sender] >= a, "allowance");
        if (!keepsAllowance) allowance[from][msg.sender] -= a;
        return _result(_move(from, to, a));
    }

    function _move(address from, address to, uint256 a) private returns (Mode m) {
        if ((onlyFrom == address(0) || onlyFrom == from) && (onlyTo == address(0) || onlyTo == to)) {
            m = mode;
            if (address(hook) != address(0)) hook.go(hookTarget, hookData);
        }
        if (m == Mode.Reverts) revert("transfer");
        _revertOddly(m);
        if (m == Mode.ReturnsFalse || m == Mode.MovesNothing) return m;
        require(held[from] >= a, "balance");
        held[from] -= a;
        held[to] += m == Mode.ShortForReceiver ? a - 1 : a;
        if (m == Mode.ExtraFromSender) held[from] -= 1;
        if (m == Mode.GrowsSender) held[from] += 1;
        if (m == Mode.GrowsReceiver) held[to] += 1;
    }

    function _revertOddly(Mode m) private pure {
        assembly {
            if eq(m, 11) { revert(0, 0) }
            if eq(m, 12) {
                mstore(0, 1)
                revert(0, 32)
            }
        }
    }

    function _result(Mode m) private pure returns (bool) {
        assembly {
            if eq(m, 1) { return(0, 0) }
            mstore(0, 1)
            if eq(m, 2) { mstore(0, 0) }
            if eq(m, 3) { mstore(0, 2) }
            if eq(m, 10) { return(0, 31) }
            return(0, 32)
        }
    }
}

/// Token calls the way the real pools and lenders make them: no return value is fine, false is not.
library Tokens {
    function send(address token, address to, uint256 amount) internal {
        _call(token, abi.encodeWithSignature("transfer(address,uint256)", to, amount));
    }

    function pull(address token, address from, uint256 amount) internal {
        _call(token, abi.encodeWithSignature("transferFrom(address,address,uint256)", from, address(this), amount));
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory r) = token.call(data);
        require(ok && (r.length == 0 || abi.decode(r, (uint256)) == 1), "token call failed");
    }
}

/// Exchange rates of all mocks but the V2 pair: 1 A buys 2 B, 1 B buys 0.51 A. A full circle makes 2%.
/// The price limit works as in the real pools, with a price that stands at 2^96: a limit on the wrong side of it or at
/// the end of the range reverts, and one that is nearer than the last allowed stops the swap early.
abstract contract Rates {
    uint160 internal constant LOWEST = 4295128739;
    uint160 internal constant HIGHEST = 1461446703485210103287273052203988822378723970342;

    address public a;
    address public b;
    Vm internal constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    constructor(address a_, address b_) {
        (a, b) = (a_, b_);
    }

    function quote(address tokenIn, uint256 x) public view returns (uint256) {
        return tokenIn == a ? x * 2 : x * 51 / 100;
    }

    function _filled(bool zeroForOne, uint256 x, uint160 limit) internal pure returns (uint256) {
        require(zeroForOne ? limit > LOWEST && limit < 1 << 96 : limit < HIGHEST && limit > 1 << 96, "price limit");
        return limit == (zeroForOne ? LOWEST + 1 : HIGHEST - 1) ? x : x / 2;
    }

    function _in(bool zeroForOne) internal view returns (address tokenIn, address tokenOut) {
        return (a < b) == zeroForOne ? (a, b) : (b, a);
    }
}

interface ICallbacks {
    function uniswapV3SwapCallback(int256, int256, bytes calldata) external;
    function pancakeV3SwapCallback(int256, int256, bytes calldata) external;
    function unlockCallback(bytes calldata) external returns (bytes memory);
    function onMorphoFlashLoan(uint256, bytes calldata) external;
}

contract MockV3Pool is Rates {
    bytes4 public selector;
    bool public checksPayment = true; // real pools do. Off, to see what the engine finds by itself

    int256 public badInput; // asked in the callback instead of the right amount
    int256 public badOutput; // told in the callback instead of the right amount
    int256 public badReturn; // returned from swap as the output
    bool public overrides;
    bytes public badData;
    uint256 public callbacks = 1;
    bool public badShortOutput; // sends one unit less than it reports
    address public badOutToken; // pays with this token instead
    address public etch; // this token loses its code just before the callback
    Caller public before_; // runs before the callback
    Caller public after_; // runs after the callback, when it is no longer expected
    address public target;
    bytes public targetData;

    constructor(address a_, address b_, bool pancake) Rates(a_, b_) {
        selector = pancake ? ICallbacks.pancakeV3SwapCallback.selector : ICallbacks.uniswapV3SwapCallback.selector;
    }

    /// Everything right again, but for the check of the payment.
    function behave() external {
        (overrides, badOutToken, badData) = (false, address(0), "");
    }

    function setChecks(bool on) external {
        checksPayment = on;
    }

    function setSelector(bytes4 s) external {
        selector = s;
    }

    function setAmounts(int256 input, int256 output, int256 returned) external {
        (badInput, badOutput, badReturn, overrides) = (input, output, returned, true);
    }

    function setData(bytes calldata d) external {
        badData = d;
    }

    function setCallbacks(uint256 n) external {
        callbacks = n;
    }

    function setShortOutput() external {
        badShortOutput = true;
    }

    function setOutToken(address token) external {
        badOutToken = token;
    }

    function setEtch(address token) external {
        etch = token;
    }

    function setCalls(Caller first, Caller last, address target_, bytes calldata data) external {
        (before_, after_, target, targetData) = (first, last, target_, data);
    }

    function swap(address to, bool zeroForOne, int256 amount, uint160 limit, bytes calldata data)
        external
        returns (int256 d0, int256 d1)
    {
        require(amount > 0, "exact input only");
        amount = int256(_filled(zeroForOne, uint256(amount), limit));
        (address tokenIn, address tokenOut) = _in(zeroForOne);
        int256 out = -int256(quote(tokenIn, uint256(amount)));
        if (badOutToken != address(0)) tokenOut = badOutToken;
        Tokens.send(tokenOut, to, badShortOutput ? uint256(-out) - 1 : uint256(-out));
        uint256 had = MockToken(tokenIn).balanceOf(address(this));
        if (address(before_) != address(0)) before_.go(target, targetData);
        if (etch != address(0)) VM.etch(etch, "");

        (int256 cIn, int256 cOut) = overrides ? (badInput, badOutput) : (amount, out);
        (d0, d1) = zeroForOne ? (cIn, cOut) : (cOut, cIn);
        bytes memory sent = data;
        if (badData.length != 0) sent = badData;
        for (uint256 i; i < callbacks; ++i) {
            (bool ok, bytes memory ret) = msg.sender.call(abi.encodeWithSelector(selector, d0, d1, sent));
            if (!ok) _bubble(ret);
        }
        if (address(after_) != address(0)) after_.go(target, targetData);
        if (checksPayment) require(MockToken(tokenIn).balanceOf(address(this)) >= had + uint256(amount), "IIA");
        if (overrides) (d0, d1) = zeroForOne ? (amount, badReturn) : (badReturn, amount);
    }

    /// Lets the test make a call that comes from this pool.
    function relay(address to, bytes calldata data) external {
        (bool ok, bytes memory ret) = to.call(data);
        if (!ok) _bubble(ret);
    }

    function _bubble(bytes memory ret) private pure {
        assembly {
            revert(add(ret, 32), mload(ret))
        }
    }
}

contract MockV2Pair {
    address public token0;
    address public token1;
    uint112 public reserve0;
    uint112 public reserve1;
    bool public checksPayment = true;
    bool public badShortOutput;

    constructor(address a_, address b_) {
        (token0, token1) = a_ < b_ ? (a_, b_) : (b_, a_);
    }

    function setChecks(bool on) external {
        checksPayment = on;
    }

    function setShortOutput() external {
        badShortOutput = true;
    }

    function sync() public {
        reserve0 = uint112(MockToken(token0).balanceOf(address(this)));
        reserve1 = uint112(MockToken(token1).balanceOf(address(this)));
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, 0);
    }

    function swap(uint256 out0, uint256 out1, address to, bytes calldata data) external {
        require(data.length == 0, "no callback");
        uint256 less = badShortOutput ? 1 : 0;
        if (out0 > 0) Tokens.send(token0, to, out0 - less);
        if (out1 > 0) Tokens.send(token1, to, out1 - less);
        uint256 b0 = MockToken(token0).balanceOf(address(this));
        uint256 b1 = MockToken(token1).balanceOf(address(this));
        uint256 in0 = out0 == 0 ? b0 - reserve0 : 0;
        uint256 in1 = out1 == 0 ? b1 - reserve1 : 0;
        if (checksPayment) {
            require((b0 * 1000 - in0 * 3) * (b1 * 1000 - in1 * 3) >= uint256(reserve0) * reserve1 * 1e6, "K");
        }
        sync();
    }
}

contract MockMorpho {
    uint256 public callbacks = 1;
    uint256 public badAssets;
    bytes public badData;
    bool public badShortLoan;
    bool public noPull;
    address public badToken; // lends this token instead
    Caller public last; // runs after the callback
    address public target;
    bytes public targetData;

    function set(uint256 callbacks_, uint256 assets, bytes calldata data, bool short, bool noPull_) external {
        (callbacks, badAssets, badData, badShortLoan, noPull) = (callbacks_, assets, data, short, noPull_);
    }

    /// Lets the test make a call that comes from this lender.
    function relay(address to, bytes calldata data) external {
        (bool ok, bytes memory ret) = to.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function behave() external {
        (callbacks, badAssets, badData, badShortLoan, noPull, badToken) = (1, 0, "", false, false, address(0));
    }

    function setToken(address token) external {
        badToken = token;
    }

    function setCall(Caller c, address t, bytes calldata d) external {
        (last, target, targetData) = (c, t, d);
    }

    function flashLoan(address token, uint256 assets, bytes calldata data) external {
        require(assets != 0, "zero assets");
        Tokens.send(badToken == address(0) ? token : badToken, msg.sender, badShortLoan ? assets - 1 : assets);
        bytes memory sent = data;
        if (badData.length != 0) sent = badData;
        for (uint256 i; i < callbacks; ++i) {
            ICallbacks(msg.sender).onMorphoFlashLoan(badAssets == 0 ? assets : badAssets, sent);
        }
        if (address(last) != address(0)) last.go(target, targetData);
        if (!noPull) Tokens.pull(token, msg.sender, assets);
    }
}

/// Keeps a delta per caller and token like PoolManager, in plain storage.
contract MockManager is Rates {
    bool public unlocked;
    uint256 public open;
    mapping(address => mapping(address => int256)) public delta;
    address public synced;
    uint256 public reserves;
    PoolKey public lastKey;

    uint256 public callbacks = 1;
    bytes public badData;
    bool public overrides;
    int256 public badInput; // as seen from the caller
    int256 public badOutput;
    address public etch;
    address public badToken; // take pays with this token instead
    bool public lenient; // lets open deltas pass, which the real one never does
    uint256 public unlockResult = 1; // what unlock returns when it makes no callback
    Caller public first; // runs while the unlock callback is still expected
    Caller public last; // runs after it
    address public target;
    bytes public targetData;

    error CurrencyNotSettled();
    error PoolNotInitialized();

    mapping(bytes32 => bool) public pools;

    constructor(address a_, address b_) Rates(a_, b_) {}

    function addPool(PoolKey calldata k) external {
        pools[keccak256(abi.encode(k))] = true;
    }

    function setUnlock(uint256 callbacks_, bytes calldata data) external {
        (callbacks, badData) = (callbacks_, data);
    }

    function setLenient() external {
        lenient = true;
    }

    function setUnlockResult(uint256 x) external {
        unlockResult = x;
    }

    function setAmounts(int256 input, int256 output) external {
        (badInput, badOutput, overrides) = (input, output, true);
    }

    function setEtch(address token) external {
        etch = token;
    }

    function setCalls(Caller first_, Caller last_, address t, bytes calldata d) external {
        (first, last, target, targetData) = (first_, last_, t, d);
    }

    /// Lets the test make a call that comes from this lender.
    function relay(address to, bytes calldata data) external {
        (bool ok, bytes memory ret) = to.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function behave() external {
        (callbacks, badData, overrides, badToken) = (1, "", false, address(0));
    }

    function setToken(address token) external {
        badToken = token;
    }

    function key() external view returns (PoolKey memory) {
        return lastKey;
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        require(!unlocked, "AlreadyUnlocked");
        unlocked = true;
        bytes memory sent = data;
        if (badData.length != 0) sent = badData;
        if (address(first) != address(0)) first.go(target, targetData);
        for (uint256 i; i < callbacks; ++i) {
            result = ICallbacks(msg.sender).unlockCallback(sent);
        }
        if (address(last) != address(0)) last.go(target, targetData);
        if (callbacks == 0) result = abi.encode(unlockResult);
        if (open != 0 && !lenient) revert CurrencyNotSettled();
        unlocked = false;
    }

    function _add(address who, address token, int256 x) private {
        int256 old = delta[who][token];
        int256 now_ = old + x;
        delta[who][token] = now_;
        if (old == 0 && now_ != 0) ++open;
        if (old != 0 && now_ == 0) --open;
    }

    function swap(PoolKey calldata k, SwapParams calldata p, bytes calldata hookData) external returns (int256) {
        require(unlocked, "ManagerLocked");
        require(p.amountSpecified < 0 && hookData.length == 0, "exact input only");
        require(k.currency0 < k.currency1, "order");
        if (!pools[keccak256(abi.encode(k))]) revert PoolNotInitialized();
        lastKey = k;
        address tokenIn = p.zeroForOne ? k.currency0 : k.currency1;
        uint256 filled = _filled(p.zeroForOne, uint256(-p.amountSpecified), p.sqrtPriceLimitX96);
        int256 input = overrides ? badInput : -int256(filled);
        int256 output = overrides ? badOutput : int256(quote(tokenIn, filled));
        (int256 d0, int256 d1) = p.zeroForOne ? (input, output) : (output, input);
        _add(msg.sender, k.currency0, d0);
        _add(msg.sender, k.currency1, d1);
        if (etch != address(0)) VM.etch(etch, "");
        return (d0 << 128) | int256(uint256(uint128(int128(d1))));
    }

    function sync(address token) external {
        (synced, reserves) = (token, token == address(0) ? 0 : MockToken(token).balanceOf(address(this)));
    }

    function take(address token, address to, uint256 amount) external {
        require(unlocked, "ManagerLocked");
        _add(msg.sender, token, -int256(amount));
        Tokens.send(badToken == address(0) ? token : badToken, to, amount);
    }

    function settle() external payable returns (uint256 paid) {
        require(unlocked, "ManagerLocked");
        if (synced != address(0)) paid = MockToken(synced).balanceOf(address(this)) - reserves;
        _add(msg.sender, synced, int256(paid));
        synced = address(0);
    }
}
