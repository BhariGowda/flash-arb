// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Throwaway contracts for the unwind study. They are only ever run inside eth_call and were never deployed.
// engine/unwind/simulate.js deploys the Driver and uses it in one call on the real state at the end of a block, without any override.

struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }
struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }

/// One sale. amount 0 means everything we hold of tokenIn.
struct Step { uint8 kind; address target; address tokenIn; address tokenOut; uint256 amount; bytes data; }

struct Job {
    bool flash; // false is path A, true is path B
    bool keep; // keeps the changed state for the jobs after this one, if at least minLeft is left
    uint256 minLeft;
    MarketParams market;
    address borrower;
    uint256 seized;
    Step[] steps;
}

/// got and need tell how much the sale brought and how much had to be repaid, also when that failed.
struct Result { bool ok; bool kept; uint256 seized; uint256 repaid; uint256 flashRepaid; uint256 got; uint256 left; uint256 unsold; uint256 gasUsed; bytes error; }

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
}

interface IMorpho {
    function liquidate(MarketParams memory, address, uint256, uint256, bytes memory) external returns (uint256, uint256);
    function flashLoan(address, uint256, bytes calldata) external;
    function position(bytes32, address) external view returns (uint256, uint128, uint128);
}

interface IPoolManager {
    function unlock(bytes calldata) external returns (bytes memory);
    function swap(PoolKey memory, SwapParams memory, bytes calldata) external returns (int256);
    function sync(address) external;
    function settle() external payable returns (uint256);
    function take(address, address, uint256) external;
}

interface IVault {
    function maxRedeem(address) external view returns (uint256);
    function redeem(uint256, address, address) external returns (uint256);
}

interface IPool {
    function swap(address, bool, int256, uint160, bytes calldata) external returns (int256, int256);
}

interface IPsm {
    function buyGem(address, uint256) external returns (uint256);
    function sellGem(address, uint256) external returns (uint256);
}

/// Starts with no tokens, does one liquidation, and holds nothing but the loan token afterwards.
contract Unwinder {
    IMorpho internal constant MORPHO = IMorpho(0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb);
    uint160 internal constant MIN_PRICE = 4295128740;
    uint160 internal constant MAX_PRICE = 1461446703485210103287273052203988822378723970341;

    error Short(uint256 got, uint256 need);
    error NotEmpty();

    uint256 public seized;
    uint256 public repaid;
    uint256 public flashRepaid;
    uint256 public got;

    function go(Job calldata job) external {
        if (IERC20(job.market.loanToken).balanceOf(address(this)) != 0 || IERC20(job.market.collateralToken).balanceOf(address(this)) != 0) revert NotEmpty();
        if (!job.flash) return _liquidate(job);
        // Enough for the repayment: what the winner's amount costs is never more than its oracle value.
        uint256 amount = abi.decode(job.steps[job.steps.length - 1].data, (uint256));
        MORPHO.flashLoan(job.market.loanToken, amount, abi.encode(job));
    }

    function onMorphoFlashLoan(uint256 amount, bytes calldata data) external {
        require(msg.sender == address(MORPHO));
        Job memory job = abi.decode(data, (Job));
        this.liquidateFromFlash(job);
        uint256 have = IERC20(job.market.loanToken).balanceOf(address(this));
        if (have < amount) revert Short(got, repaid);
        flashRepaid = amount;
        _approve(job.market.loanToken, address(MORPHO), amount);
    }

    function liquidateFromFlash(Job calldata job) external {
        require(msg.sender == address(this));
        _liquidate(job);
    }

    function _liquidate(Job calldata job) internal {
        bytes memory data = abi.encode(job.market, job.flash, job.steps);
        try MORPHO.liquidate(job.market, job.borrower, job.seized, 0, data) {} catch (bytes memory why) {
            // The winner closed the whole debt, and one block earlier the same collateral would repay a little more than all of it.
            // Then the whole debt is repaid instead, which seizes a little less.
            if (bytes4(why) != 0x4e487b71) _throw(why);
            (, uint128 shares,) = MORPHO.position(keccak256(abi.encode(job.market)), job.borrower);
            if (shares == 0) _throw(why);
            MORPHO.liquidate(job.market, job.borrower, 0, shares, data);
        }
    }

    function onMorphoLiquidate(uint256 repaidAssets, bytes calldata data) external {
        require(msg.sender == address(MORPHO));
        (MarketParams memory market, bool flash, Step[] memory steps) = abi.decode(data, (MarketParams, bool, Step[]));
        uint256 before = IERC20(market.loanToken).balanceOf(address(this));
        seized = IERC20(market.collateralToken).balanceOf(address(this));
        repaid = repaidAssets;
        for (uint256 i; i < steps.length; i++) if (steps[i].kind != 255) _sell(steps[i]);
        uint256 have = IERC20(market.loanToken).balanceOf(address(this));
        got = have - before;
        if (!flash && have < repaidAssets) revert Short(got, repaidAssets);
        _approve(market.loanToken, address(MORPHO), repaidAssets);
    }

    receive() external payable {}

    function _sell(Step memory s) internal {
        if (s.kind == 8) {
            (bool sent,) = s.target.call{value: address(this).balance}("");
            require(sent, "wrap");
            return;
        }
        uint256 have = IERC20(s.tokenIn).balanceOf(address(this));
        uint256 amount = s.amount == 0 || s.amount > have ? have : s.amount;
        if (amount == 0) return;
        if (s.kind == 0) {
            (int128 i, int128 j) = abi.decode(s.data, (int128, int128));
            _approve(s.tokenIn, s.target, amount);
            _call(s.target, abi.encodeWithSignature("exchange(int128,int128,uint256,uint256)", i, j, amount, uint256(0)));
        } else if (s.kind == 1) {
            IPoolManager(s.target).unlock(abi.encode(s, amount));
        } else if (s.kind == 2) {
            bool zeroForOne = s.tokenIn < s.tokenOut;
            IPool(s.target).swap(address(this), zeroForOne, int256(amount), zeroForOne ? MIN_PRICE : MAX_PRICE, abi.encode(s.tokenIn, s.target));
        } else if (s.kind == 3) {
            _approve(s.tokenIn, s.target, amount);
            IPsm(s.target).buyGem(address(this), amount / 1e12);
        } else if (s.kind == 4) {
            _approve(s.tokenIn, s.target, amount);
            IPsm(s.target).sellGem(address(this), amount);
        } else if (s.kind == 5) {
            uint256 most = IVault(s.target).maxRedeem(address(this));
            if (most > 0) IVault(s.target).redeem(amount < most ? amount : most, address(this), address(this));
        } else if (s.kind == 6) {
            // Through the share token of a Curve pool: put the collateral in alone and take the other coin out alone. Winners did this, it can pay more.
            (int128 i, int128 j) = abi.decode(s.data, (int128, int128));
            uint256[] memory amounts = new uint256[](2);
            amounts[uint256(uint128(i))] = amount;
            _approve(s.tokenIn, s.target, amount);
            _call(s.target, abi.encodeWithSignature("add_liquidity(uint256[],uint256)", amounts, uint256(0)));
            _call(s.target, abi.encodeWithSignature("remove_liquidity_one_coin(uint256,int128,uint256)", IERC20(s.target).balanceOf(address(this)), j, uint256(0)));
        } else if (s.kind == 7) {
            (int128 i, int128 j) = abi.decode(s.data, (int128, int128));
            _approve(s.tokenIn, s.target, amount);
            _call(s.target, abi.encodeWithSignature("exchange(uint256,uint256,uint256,uint256)", uint256(uint128(i)), uint256(uint128(j)), amount, uint256(0)));
        } else {
            revert("kind");
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (Step memory s, uint256 amount) = abi.decode(data, (Step, uint256));
        require(msg.sender == s.target);
        (PoolKey memory key, uint160 limit) = abi.decode(s.data, (PoolKey, uint160));
        bool zeroForOne = key.currency0 == s.tokenIn;
        int256 delta = IPoolManager(s.target).swap(key, SwapParams(zeroForOne, -int256(amount), limit), "");
        (int128 d0, int128 d1) = (int128(delta >> 128), int128(delta));
        (int128 paid, int128 out) = zeroForOne ? (d0, d1) : (d1, d0);
        if (paid < 0) {
            IPoolManager(s.target).sync(s.tokenIn);
            _call(s.tokenIn, abi.encodeWithSignature("transfer(address,uint256)", s.target, uint256(uint128(-paid))));
            IPoolManager(s.target).settle();
        }
        if (out > 0) IPoolManager(s.target).take(s.tokenOut, address(this), uint256(uint128(out)));
        return "";
    }

    function uniswapV3SwapCallback(int256 a, int256 b, bytes calldata data) external {
        (address tokenIn, address pool) = abi.decode(data, (address, address));
        require(msg.sender == pool);
        _call(tokenIn, abi.encodeWithSignature("transfer(address,uint256)", pool, uint256(a > 0 ? a : b)));
    }

    function _approve(address token, address to, uint256 amount) internal {
        _call(token, abi.encodeWithSignature("approve(address,uint256)", to, 0));
        _call(token, abi.encodeWithSignature("approve(address,uint256)", to, amount));
    }

    function _call(address to, bytes memory data) internal {
        (bool ok, bytes memory r) = to.call(data);
        if (!ok) _throw(r);
    }

    function _throw(bytes memory why) internal pure {
        assembly ("memory-safe") { revert(add(why, 32), mload(why)) }
    }
}

/// Runs jobs one after another on one evolving state. A job that is not kept leaves no trace.
contract Driver {
    error Undone(Result r);
    error Quote(uint256 paid, uint256 out);

    /// What Uniswap V4 pools would pay for each size, down to a price limit. Every answer is [taken, paid out], and the state does not change.
    /// A pool that needs more than 1.5 million gas for one answer counts as empty: most of those have no liquidity near the price.
    function quotes(address manager, PoolKey[] calldata keys, address tokenIn, uint160[] calldata limits, uint256[] calldata sizes) external returns (uint256[2][][] memory out) {
        out = new uint256[2][][](keys.length);
        for (uint256 i; i < keys.length; i++) {
            out[i] = new uint256[2][](sizes.length);
            for (uint256 k; k < sizes.length; k++) {
                try this.quote{gas: 1_500_000}(manager, keys[i], tokenIn, limits[i], sizes[k]) {} catch (bytes memory why) {
                    if (why.length == 68 && bytes4(why) == Quote.selector) assembly ("memory-safe") {
                        let to := mload(add(add(mload(add(add(out, 32), mul(i, 32))), 32), mul(k, 32)))
                        mstore(to, mload(add(why, 36)))
                        mstore(add(to, 32), mload(add(why, 68)))
                    }
                }
                if (out[i][k][0] == 0) break;
            }
        }
    }

    function quote(address manager, PoolKey calldata key, address tokenIn, uint160 limit, uint256 size) external {
        IPoolManager(manager).unlock(abi.encode(key, key.currency0 == tokenIn, limit, size));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, bool zeroForOne, uint160 limit, uint256 size) = abi.decode(data, (PoolKey, bool, uint160, uint256));
        int256 delta = IPoolManager(msg.sender).swap(key, SwapParams(zeroForOne, -int256(size), limit), "");
        (int128 d0, int128 d1) = (int128(delta >> 128), int128(delta));
        (int128 paid, int128 got) = zeroForOne ? (d0, d1) : (d1, d0);
        revert Quote(paid < 0 ? uint256(uint128(-paid)) : 0, got > 0 ? uint256(uint128(got)) : 0);
    }

    function run(Job[] calldata jobs) external returns (Result[] memory out) {
        out = new Result[](jobs.length);
        for (uint256 i; i < jobs.length; i++) {
            try this.once(jobs[i]) returns (Result memory r) { out[i] = r; }
            catch (bytes memory why) { out[i] = _undone(why); }
        }
    }

    function once(Job calldata job) external returns (Result memory r) {
        Unwinder u = new Unwinder();
        uint256 g = gasleft();
        try u.go(job) { r.ok = true; } catch (bytes memory why) { r.error = why; }
        r.gasUsed = g - gasleft();
        if (r.ok) {
            (r.seized, r.repaid, r.flashRepaid, r.got) = (u.seized(), u.repaid(), u.flashRepaid(), u.got());
            r.left = IERC20(job.market.loanToken).balanceOf(address(u));
            r.unsold = IERC20(job.market.collateralToken).balanceOf(address(u));
        }
        r.kept = r.ok && job.keep && r.left >= job.minLeft;
        if (!r.kept) revert Undone(r);
    }

    function _undone(bytes memory why) internal pure returns (Result memory r) {
        if (why.length < 4 || bytes4(why) != Undone.selector) { r.error = why; return r; }
        bytes memory body = new bytes(why.length - 4);
        for (uint256 i; i < body.length; i += 32) assembly ("memory-safe") { mstore(add(add(body, 32), i), mload(add(add(why, 36), i))) }
        return abi.decode(body, (Result));
    }
}
