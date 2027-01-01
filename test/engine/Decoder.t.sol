// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {FlashEngine} from "../../src/engine/FlashEngine.sol";
import {Payloads} from "./EngineBase.sol";

contract OpenDecoder is FlashEngine {
    constructor() FlashEngine(msg.sender, msg.sender) {} // any address with code will do

    function decode(bytes calldata p) external pure returns (uint256, address, uint256, uint256, uint256, bytes memory) {
        return _decode(p);
    }

    function leg(bytes calldata legs, uint256 at)
        external
        pure
        returns (uint256, address, address, uint256, uint256, uint256)
    {
        return _leg(legs, at);
    }
}

/// The same layout in plain Solidity, written from engine/README.md, without assembly.
contract ReferenceDecoder {
    struct Leg {
        uint256 kind;
        address pool;
        address tokenOut;
        uint256 fee;
        uint256 spacing;
        uint256 next;
    }

    function _number(bytes calldata p, uint256 at, uint256 size) private pure returns (uint256 n) {
        for (uint256 i; i < size; ++i) n = n * 256 + uint8(p[at + i]);
    }

    function _address(bytes calldata p, uint256 at) private pure returns (address) {
        return address(uint160(_number(p, at, 20)));
    }

    function decode(bytes calldata p) external pure returns (uint256, address, uint256, uint256, uint256, bytes memory) {
        _check(p);
        return (_number(p, 0, 1), _address(p, 2), _number(p, 22, 16), _number(p, 38, 16), _number(p, 54, 5), p[59:]);
    }

    function _check(bytes calldata p) private pure {
        if (p.length < 59) revert FlashEngine.PayloadTooShort();
        uint256 source = _number(p, 0, 1);
        address token = _address(p, 2);
        uint256 amount = _number(p, 22, 16);
        if (source == 0 || source > 2) revert FlashEngine.UnknownSource(source);
        if (token == address(0)) revert FlashEngine.ZeroToken();
        if (amount == 0) revert FlashEngine.ZeroAmount();
        if (amount >= 2 ** 127) revert FlashEngine.AmountTooLarge();
        if (_number(p, 1, 1) < 2) revert FlashEngine.TooFewLegs();
        address tokenIn = token;
        uint256 at = 59;
        for (uint256 i; i < _number(p, 1, 1); ++i) {
            Leg memory l = leg(p, at);
            if (l.tokenOut == address(0)) revert FlashEngine.ZeroToken();
            if (l.tokenOut == tokenIn) revert FlashEngine.SameToken();
            if (l.kind != 4 && l.pool == address(0)) revert FlashEngine.ZeroPool();
            if (l.fee > (l.kind == 4 ? 1_000_000 : 9_999)) revert FlashEngine.BadFee();
            if (l.kind == 4 && (l.spacing < 1 || l.spacing > 32_767)) revert FlashEngine.BadTickSpacing();
            (tokenIn, at) = (l.tokenOut, l.next);
        }
        if (at < p.length) revert FlashEngine.PayloadTooLong();
        if (tokenIn != token) revert FlashEngine.RouteNotClosed();
    }

    function leg(bytes calldata p, uint256 at) public pure returns (Leg memory l) {
        if (at >= p.length) revert FlashEngine.PayloadTooShort();
        l.kind = _number(p, at, 1);
        if (l.kind < 1 || l.kind > 4) revert FlashEngine.UnknownLeg(l.kind);
        l.next = at + (l.kind == 4 ? 27 : l.kind == 3 ? 43 : 41);
        if (l.next > p.length) revert FlashEngine.PayloadTooShort();
        if (l.kind == 4) {
            (l.tokenOut, l.fee, l.spacing) = (_address(p, at + 1), _number(p, at + 21, 3), _number(p, at + 24, 3));
        } else {
            (l.pool, l.tokenOut) = (_address(p, at + 1), _address(p, at + 21));
            if (l.kind == 3) l.fee = _number(p, at + 41, 2);
        }
    }
}

contract DecoderTest is Test, Payloads {
    OpenDecoder yul;
    ReferenceDecoder plain = new ReferenceDecoder();

    function setUp() public {
        yul = new OpenDecoder();
    }

    address constant T = address(0xA11CE);
    address constant U = address(0xB0B);
    address constant P = address(0xCAFE);

    /// Same answer or same revert, to the byte. Then every leg, field by field.
    function _compare(bytes memory p) internal view returns (bool valid) {
        (bool ok1, bytes memory r1) = address(yul).staticcall(abi.encodeCall(yul.decode, (p)));
        (bool ok2, bytes memory r2) = address(plain).staticcall(abi.encodeCall(plain.decode, (p)));
        assertEq(ok1, ok2, "one accepts, the other does not");
        assertEq(r1, r2, "different answer");
        if (!ok1) return false;
        (,,,,, bytes memory legs) = abi.decode(r1, (uint256, address, uint256, uint256, uint256, bytes));
        for (uint256 at; at < legs.length;) {
            (, r1) = address(yul).staticcall(abi.encodeCall(yul.leg, (legs, at)));
            (, r2) = address(plain).staticcall(abi.encodeCall(plain.leg, (legs, at)));
            assertEq(r1, r2, "different leg");
            at = abi.decode(r1, (ReferenceDecoder.Leg)).next;
        }
        return true;
    }

    function _random(uint256 seed, uint256 i) private pure returns (uint256) {
        return uint256(keccak256(abi.encode(seed, i)));
    }

    /// A valid payload of 2 to 6 random legs.
    function _valid(uint256 seed) internal pure returns (bytes memory p) {
        uint256 n = 2 + seed % 5;
        address token = address(uint160(_random(seed, 1000) | 1));
        bytes memory legs;
        address last = token;
        for (uint256 i; i < n; ++i) {
            uint256 r = _random(seed, i);
            address out = i == n - 1 ? token : address(uint160(r | 2));
            if (out == last || (i == n - 2 && out == token)) out = address(uint160(out) ^ 4);
            uint256 kind = 1 + (r >> 200) % 4;
            address pool = address(uint160(r >> 90 | 1));
            if (kind == 3) legs = bytes.concat(legs, _v2(pool, out, uint16((r >> 210) % 10_000)));
            else if (kind == 4) legs = bytes.concat(legs, _v4(out, uint24((r >> 210) % 1_000_001), uint24(1 + (r >> 230) % 32_767)));
            else legs = bytes.concat(legs, abi.encodePacked(uint8(kind), pool, out));
            last = out;
        }
        uint256 h = _random(seed, 2000);
        return abi.encodePacked(
            uint8(1 + h % 2), uint8(n), token, uint128(1 + (h >> 8) % (2 ** 127 - 1)), uint128(h >> 128), uint40(h >> 60), legs
        );
    }

    /// forge-config: default.fuzz.runs = 10000
    function testFuzz_validPayloads(uint256 seed) public view {
        assertTrue(_compare(_valid(seed)), "a valid payload must be accepted");
    }

    /// Cut short, made longer, or with one to three bytes replaced, half of the time by a small number.
    /// forge-config: default.fuzz.runs = 20000
    function testFuzz_damagedPayloads(uint256 seed, uint256 how, uint256 where, bytes calldata extra) public view {
        bytes memory p = _valid(seed);
        if (how % 4 == 0) {
            uint256 cut = where % p.length;
            assembly ("memory-safe") {
                mstore(p, cut)
            }
        } else if (how % 4 == 1) {
            p = bytes.concat(p, extra);
        } else {
            for (uint256 i; i <= (how >> 8) % 3; ++i) {
                uint256 r = _random(where, i);
                p[(r >> 16) % p.length] = bytes1(uint8(r % 2 == 0 ? (r >> 8) % 8 : r >> 8));
            }
        }
        _compare(p);
    }

    /// forge-config: default.fuzz.runs = 10000
    function testFuzz_anyBytes(bytes calldata p) public view {
        _compare(p);
    }

    /// Every token, pool, fee and tick spacing that the checks are about, in every position.
    function test_zeroedFieldsInEveryLeg() public view {
        for (uint256 kind = 1; kind <= 4; ++kind) {
            bytes memory leg = kind == 3 ? _v2(P, U, 30) : kind == 4 ? _v4(U, 100, 1) : abi.encodePacked(uint8(kind), P, U);
            bytes memory p = _payload(1, T, 5, 0, leg, _v3(P, T));
            for (uint256 i; i < p.length; ++i) {
                for (uint256 size = 1; size <= 20 && i + size <= p.length; size += size == 1 ? 2 : 17) { // 1, 3, 20
                    bytes memory q = bytes.concat(p);
                    for (uint256 j; j < size; ++j) q[i + j] = 0;
                    _compare(q);
                }
            }
        }
    }

    function _rejects(bytes memory p, bytes4 why) internal view {
        _rejects(p, abi.encodeWithSelector(why));
    }

    function _rejects(bytes memory p, bytes memory why) internal view {
        (bool ok, bytes memory r) = address(yul).staticcall(abi.encodeCall(yul.decode, (p)));
        assertFalse(ok, "must be rejected");
        assertEq(r, why, "revert reason");
        _compare(p);
    }

    function test_length() public view {
        bytes memory p = _payload(1, T, 5, 0, _v3(P, U), _v2(P, T, 30));
        assertEq(p.length, 59 + 41 + 43);
        assertTrue(_compare(p));
        for (uint256 n; n < p.length; ++n) {
            bytes memory q = bytes.concat(p);
            assembly ("memory-safe") {
                mstore(q, n)
            }
            _rejects(q, FlashEngine.PayloadTooShort.selector);
        }
        // 59 bytes are a whole header, so its fields are looked at before the legs are missed
        bytes memory header = _payload(3, T, 5, 0, "", "");
        assertEq(header.length, 59);
        _rejects(header, abi.encodeWithSelector(FlashEngine.UnknownSource.selector, 3));
        _rejects(bytes.concat(p, hex"00"), FlashEngine.PayloadTooLong.selector);
        _rejects(bytes.concat(p, _v3(P, T)), FlashEngine.PayloadTooLong.selector);
    }

    function test_header() public view {
        bytes memory x = _v3(P, U);
        bytes memory y = _v3(P, T);
        for (uint256 s; s < 256; ++s) {
            bytes memory p = _payload(uint8(s), T, 5, 0, x, y);
            if (s == 1 || s == 2) assertTrue(_compare(p));
            else _rejects(p, abi.encodeWithSelector(FlashEngine.UnknownSource.selector, s));
        }
        _rejects(_payload(1, address(0), 5, 0, x, y), FlashEngine.ZeroToken.selector);
        _rejects(_payload(1, T, 0, 0, x, y), FlashEngine.ZeroAmount.selector);
        _rejects(_payload(1, T, 2 ** 127, 0, x, y), FlashEngine.AmountTooLarge.selector);
        assertTrue(_compare(_payload(1, T, 2 ** 127 - 1, type(uint128).max, x, y)));
        for (uint8 n; n < 2; ++n) {
            bytes memory p = _payload(1, T, 5, 0, x, y);
            p[1] = bytes1(n);
            _rejects(p, FlashEngine.TooFewLegs.selector);
        }
    }

    function test_legs() public view {
        bytes memory y = _v3(P, T);
        for (uint256 k; k < 256; ++k) {
            if (k >= 1 && k <= 4) continue;
            _rejects(
                _payload(1, T, 5, 0, abi.encodePacked(uint8(k), P, U), y),
                abi.encodeWithSelector(FlashEngine.UnknownLeg.selector, k)
            );
        }
        _rejects(_payload(1, T, 5, 0, _v3(P, address(0)), y), FlashEngine.ZeroToken.selector);
        _rejects(_payload(1, T, 5, 0, _v4(address(0), 100, 1), y), FlashEngine.ZeroToken.selector); // native ETH
        _rejects(_payload(1, T, 5, 0, _v3(address(0), U), y), FlashEngine.ZeroPool.selector);
        _rejects(_payload(1, T, 5, 0, _cake(address(0), U), y), FlashEngine.ZeroPool.selector);
        _rejects(_payload(1, T, 5, 0, _v2(address(0), U, 30), y), FlashEngine.ZeroPool.selector);
        _rejects(_payload(1, T, 5, 0, _v3(P, T), y), FlashEngine.SameToken.selector);
        _rejects(_payload(1, T, 5, 0, _v4(T, 100, 1), y), FlashEngine.SameToken.selector);
        _rejects(_payload(1, T, 5, 0, y, _v3(P, U)), FlashEngine.SameToken.selector);
        _rejects(_payload(1, T, 5, 0, _v3(P, U), _v3(P, P)), FlashEngine.RouteNotClosed.selector);
    }

    function test_fees() public view {
        bytes memory y = _v3(P, T);
        assertTrue(_compare(_payload(1, T, 5, 0, _v2(P, U, 9_999), y)));
        _rejects(_payload(1, T, 5, 0, _v2(P, U, 10_000), y), FlashEngine.BadFee.selector);
        assertTrue(_compare(_payload(1, T, 5, 0, _v4(U, 1_000_000, 32_767), y)));
        _rejects(_payload(1, T, 5, 0, _v4(U, 1_000_001, 1), y), FlashEngine.BadFee.selector);
        _rejects(_payload(1, T, 5, 0, _v4(U, 0x800000, 1), y), FlashEngine.BadFee.selector); // the dynamic fee flag
        _rejects(_payload(1, T, 5, 0, _v4(U, 100, 0), y), FlashEngine.BadTickSpacing.selector);
        _rejects(_payload(1, T, 5, 0, _v4(U, 100, 32_768), y), FlashEngine.BadTickSpacing.selector);
        _rejects(_payload(1, T, 5, 0, _v4(U, 100, 0xffffff), y), FlashEngine.BadTickSpacing.selector); // -1
    }
}
