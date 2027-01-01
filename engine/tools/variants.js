// Writes the test-only copies of the engine for the benchmark, test/engine/bench/variants/*.sol. Each copy has one group
// of checks less, or one piece of Yul written in plain Solidity. They are never shipped.
//
//   node engine/tools/variants.js            # writes them
//   node engine/tools/variants.js --check    # fails if they are not what this file makes of the engine today
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ENGINE = new URL('../../src/engine/FlashEngine.sol', import.meta.url);
const DIR = new URL('../../test/engine/bench/variants/', import.meta.url);

/// An edit is [from, to] or [from, to, after], as in the list of mutants. `from` must be there, and only once if there
/// is no `after`.
const gone = (line, after) => [line, '', after];
/// From the line with `start` up to the closing brace of that function.
const body = (start, to) => ({ start, to });

const sender = [
  gone('        uint256 before = _balance(token, address(this));\n', 'function _send('),
  gone('        if (_balance(token, address(this)) + amount != before) revert InexactTransfer(token);\n'),
];
const paid = [
  gone('        uint256 before = _balance(token, to);\n'),
  gone('        if (_balance(token, to) != before + amount) revert InexactTransfer(token);\n'),
];
const arrived = [
  gone('        if (_balance(token, address(this)) != startBalance + amount) revert InexactTransfer(token);\n'),
  gone('        startBalance = start;\n'),
  gone('        startBalance = 0;\n'),
  gone('        uint256 before = _balance(tokenOut, address(this));\n', 'function _v3Leg('),
  gone('        if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);\n', 'function _v3Leg('),
  gone('        uint256 before = _balance(tokenOut, address(this));\n', 'function _v2Leg('),
  gone('        if (_balance(tokenOut, address(this)) != before + out) revert InexactTransfer(tokenOut);\n', 'function _v2Leg('),
  gone('        uint256 before = _balance(token, address(this));\n', 'function _take('),
  gone('        if (_balance(token, address(this)) != before + amount) revert InexactTransfer(token);\n', 'function _take('),
];
const settle = [['if (IPoolManager(manager).settle() != amount) revert InexactTransfer(token);', 'IPoolManager(manager).settle();']];
const allowance = [gone('            if (IERC20(token).allowance(address(this), morpho) != 0) revert AllowanceLeft();\n')];
const dataHash = [
  gone('        expectedData = keccak256(legs);\n'),
  gone('        expectedData = keccak256(leg);\n'),
  gone('        if (keccak256(data) != expectedData) revert WrongData();\n'),
  gone('        expectedData = 0;\n'),
];
// Without the stage, the caller and the clearing. Token and amount stay, because the callback needs them to pay.
const expectations = [
  gone('        expected = uint160(caller) | (stage << 160);\n'),
  gone('        uint256 e = expected;\n'),
  gone('        if ((e >> 160) & 0xff != stage) revert WrongStage();\n'),
  gone('        if (address(uint160(e)) != msg.sender) revert WrongCaller();\n'),
  ['(address(uint160(expectedToken)), expectedAmount, e >> 168 != 0)', '(address(uint160(expectedToken)), expectedAmount, false)'],
  gone('        expected = 0;\n        expectedToken = 0;\n        expectedAmount = 0;\n'),
  gone('            _requireConsumed();\n', 'IMorpho(morpho).flashLoan('),
  gone('            _requireConsumed();\n', '_expect(STAGE_V4_LOAN'),
  gone('        _requireConsumed();\n', 'IV3Pool(pool).swap('),
  gone('        _requireConsumed();\n', '_expect(STAGE_V4_LEG'),
  ['(expected >> 160) & 0xff == STAGE_V4_LEG', 'data.length == V4_LEG_SIZE'], // a loan has two legs, so it is longer
  ['zeroForOne ? (amount0, amount1) : (amount1, amount0)', '(zeroForOne = amount0 > 0) ? (amount0, amount1) : (amount1, amount0)'],
];

const plainBalance = [body('    function _balance(', `    function _balance(address token, address who) private view returns (uint256 amount) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeCall(IERC20.balanceOf, (who)));
        if (!ok || ret.length < 32) revert TokenCallFailed(token);
        amount = abi.decode(ret, (uint256));
    }
`)];
const plainCallToken = [body('    function _callToken(', `    function _callToken(address token, bytes4 selector, address to, uint256 amount) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(selector, to, amount));
        if (!ok || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) != 1))) revert TokenCallFailed(token);
    }
`)];
const plainHeader = [{ start: '        assembly ("memory-safe") {\n            let p := payload.offset', end: '        }\n', to: `        source = uint8(payload[0]);
        count = uint8(payload[1]);
        token = address(bytes20(payload[2:22]));
        amount = uint128(bytes16(payload[22:38]));
        minProfit = uint128(bytes16(payload[38:54]));
        deadline = uint40(bytes5(payload[54:59]));
        legs = payload[HEADER:];
` }];
const plainLeg = [{ start: '        assembly ("memory-safe") {\n            let p := add(legs.offset, at)', end: '\n        }\n', to: `        kind = uint8(legs[at]);
        next = at + (kind == LEG_V4 ? V4_LEG_SIZE : kind == LEG_V2 ? 43 : 41);
        if (next > legs.length) return (kind, pool, tokenOut, fee, spacing, next);
        if (kind == LEG_V4) {
            tokenOut = address(bytes20(legs[at + 1:at + 21]));
            fee = uint24(bytes3(legs[at + 21:at + 24]));
            spacing = uint24(bytes3(legs[at + 24:at + 27]));
        } else {
            pool = address(bytes20(legs[at + 1:at + 21]));
            tokenOut = address(bytes20(legs[at + 21:at + 41]));
            if (kind == LEG_V2) fee = uint16(bytes2(legs[at + 41:at + 43]));
        }
` }];

export const variants = {
  NoSenderBalance: { what: 'sender balance: read around every payment of the engine', edits: sender },
  NoReceiverBalance: { what: 'receiver balance, others: read around every payment to a pool or the owner', edits: paid },
  NoArrivalBalance: { what: 'receiver balance, the engine: a loan, an output or a take arrived', edits: arrived },
  NoSettleValue: { what: 'return value of settle', edits: settle },
  NoAllowanceRead: { what: 'allowance to Morpho read after the loan', edits: allowance },
  NoDataHash: { what: 'hash of the callback data', edits: dataHash },
  NoExpectations: { what: 'transient expectations: stage, caller, clearing, callback did come', edits: expectations },
  NoChecks: { what: 'all of the groups above', edits: [...sender, ...paid, ...arrived, ...settle, ...allowance, ...dataHash, ...expectations] },
  PlainHeader: { what: 'decoder of the header in plain Solidity', edits: plainHeader },
  PlainLeg: { what: 'decoder of a leg in plain Solidity', edits: plainLeg },
  PlainBalance: { what: '_balance in plain Solidity', edits: plainBalance },
  PlainCallToken: { what: '_callToken in plain Solidity', edits: plainCallToken },
};

export function make(source, name) {
  let text = source;
  for (const e of variants[name].edits) {
    const [from, to, after] = Array.isArray(e) ? e : [e.start, e.to];
    const at = text.indexOf(from, after ? text.indexOf(after) : 0);
    if (at < 0 || (after && text.indexOf(after) < 0)) throw new Error(`${name}: "${from}" is missing`);
    if (!after && text.indexOf(from, at + 1) >= 0) throw new Error(`${name}: "${from}" is not unique`);
    let end = at + from.length;
    if (!Array.isArray(e)) { const close = e.end ?? '\n    }\n'; end = text.indexOf(close, at) + close.length; }
    text = text.slice(0, at) + to + text.slice(end);
  }
  return text
    .replace('contract FlashEngine is', `contract ${name} is`)
    .replace('"./Interfaces.sol"', '"../../../../src/engine/Interfaces.sol"')
    .split('\n').filter((l) => !/^\s*\/\//.test(l) || l.startsWith('// SPDX')).map((l) => l.replace(/\s+\/\/ .*$/, '')).join('\n')
    .replace(/\n{2,}/g, '\n')
    .replace(/\n/, `\n// Made by engine/tools/variants.js, do not edit. FlashEngine for the benchmark only. Changed: ${variants[name].what}.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = readFileSync(ENGINE, 'utf8');
  const files = Object.fromEntries(Object.keys(variants).map((n) => [`${n}.sol`, make(source, n)]));
  mkdirSync(DIR, { recursive: true });
  const there = readdirSync(DIR);
  if (process.argv.includes('--check')) {
    const bad = [...new Set([...there, ...Object.keys(files)])].filter((f) => !there.includes(f) || readFileSync(new URL(f, DIR), 'utf8') !== files[f]);
    if (bad.length) { console.error(`not up to date: ${bad.join(', ')}`); process.exitCode = 1; } else console.log(`${there.length} copies are up to date`);
  } else {
    for (const f of there) if (!files[f]) rmSync(new URL(f, DIR));
    for (const [f, text] of Object.entries(files)) writeFileSync(new URL(f, DIR), text);
    console.log(`${Object.keys(files).length} copies written`);
  }
}
