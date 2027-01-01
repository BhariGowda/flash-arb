// Writes engine/fork-records/<name>.json: the state of one route at the END of one block, and what the trade must give.
// Every read names the block and goes through the meter, which must be running (engine/tools/rpc-meter.js).
//
//   node engine/tools/record-gap.js            # all of them
//   node engine/tools/record-gap.js gap-a      # one
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { clSwap, sqrtAtTick, swapLeg } from './reference.js';

const { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, getAddress, keccak256, parseAbi } =
  createRequire(new URL('../../scanner/package.json', import.meta.url))('viem');

const METER = 'http://127.0.0.2:8546/base'; // never an RPC URL
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const USDT = '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2';
const WETH = '0x4200000000000000000000000000000000000006';
const VVV = '0xacfE6019Ed1A7Dc6f7B508C02d1b04ec88cC21bf';
const MANAGER = '0x498581fF718922c3f8e6A244956aF099B2652b2b';
const MORPHO = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';
const VIEW = '0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71';
const QUOTER = {
  'uniswap-v3': '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
  'aerodrome-cl': '0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0',
  'pancake-v3': '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
  'uniswap-v2': '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24', // the router, its getAmountsOut is a view
  'uniswap-v4': '0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47',
};
const KIND = { 'uniswap-v3': 1, 'aerodrome-cl': 1, 'pancake-v3': 2, 'uniswap-v2': 3, 'uniswap-v4': 4 };

const gap = (block, loan, watcherGrossUsd, mid, one, two) => ({ block, loan, watcherGrossUsd, mid, legs: [one, two] });
const v4 = (poolId, fee, tickSpacing) => ({ type: 'uniswap-v4', poolId, lpFee: fee, tickSpacing });
const pool = (type, address) => ({ type, pool: address });
const A = (b, usd) => gap(b, 712009000n, usd, WETH, pool('aerodrome-cl', '0xb2cc224c1c9feE385f8ad6a55b4d94E92359DC59'), pool('uniswap-v3', '0xb4CB800910B228ED3d0834cF79D697127BBB00e5'));
const B = (b, usd) => gap(b, 202782700n, usd, USDT, pool('uniswap-v3', '0xD56da2B74bA826f19015E6B7Dd9Dae1903E85DA1'), v4('0x841c1a22d9a505cbba3e9bf90fd43e1201a09932ca0a90816579346be5f092af', 100, 1));
const C = (b, usd) => gap(b, 71200900n, usd, WETH, pool('pancake-v3', '0x72AB388E2E2F6FaceF59E3C3FA2C4E29011c2D38'), pool('uniswap-v2', '0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C'));
// not in the plan, added because it starts in a V4 pool and makes a profit: run3 in data/arbitrage-gaps.csv
const D = (b, usd) => gap(b, 37997800n, usd, VVV, v4('0x363fe74e05aa32b2cf6fe11e632cae4eabc9238c09d3ca626ef3afd414e2944e', 3000, 60), pool('pancake-v3', '0x687e9ca2cF5777310EEe6d1913c625E7e73051CD'));
// Not gaps. Two V4 pools next to each other, USDC to USDT and back, for what the route of gap A gives for 50 USDC.
// The pair loses less than gap A makes, so the four legs together go through on real pools.
const SMALL = { ...A(77742420), loan: 50000000n };
const PAIR = gap(77742420, 50066901n, undefined, USDT, v4('0x841c1a22d9a505cbba3e9bf90fd43e1201a09932ca0a90816579346be5f092af', 100, 1), v4('0xf2ea2ff082a026f1a939674d78057b52f6d7d5927dea069ae3093dfc7b15c30b', 500, 10));
const GAPS = {
  'gap-a-50': SMALL, 'v4-pair': PAIR,
  'gap-a': A(77742420, '0.5053'), 'gap-a-next': A(77742421), 'gap-b': B(77727624, '0.1212'), 'gap-b-next': B(77727625),
  'gap-c': C(77715380, '0.0116'), 'gap-c-next': C(77715381), 'gap-d': D(77567393, '0.0114'), 'gap-d-next': D(77567394),
};

let id = 0;
async function rpc(method, params) {
  const res = await fetch(METER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), signal: AbortSignal.timeout(60_000) });
  const body = await res.json();
  if (body.error || body.result == null) throw new Error(`${method}: ${body.error?.message ?? 'no result'}`);
  return body.result;
}

async function record(name, g) {
  const tag = `0x${g.block.toString(16)}`;
  const read = async (to, sig, args = []) => {
    const abi = parseAbi([`function ${sig}`]);
    const data = encodeFunctionData({ abi, args });
    return decodeFunctionResult({ abi, data: await rpc('eth_call', [{ to, data }, tag]) });
  };
  if (await rpc('eth_chainId', []) !== '0x2105') throw new Error('not Base');
  const block = await rpc('eth_getBlockByNumber', [tag, false]);

  const contracts = [];
  async function add(label, address) {
    if (contracts.some((c) => c.address === getAddress(address))) return;
    const code = await rpc('eth_getCode', [address, tag]);
    if (code === '0x') throw new Error(`${label} has no code`);
    const c = { label, address: getAddress(address), codeHash: keccak256(code), points: 'no', slot: `0x${'0'.repeat(64)}`, implementation: `0x${'0'.repeat(40)}` };
    contracts.push(c);
    const clone = /363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3/.exec(code);
    if (clone) { c.points = 'clone'; c.implementation = getAddress(`0x${clone[1]}`); }
    else for (const slot of [
      '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc', // EIP-1967
      '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3', // the older one of USDC
    ]) {
      const v = await rpc('eth_getStorageAt', [address, slot, tag]);
      if (BigInt(v) !== 0n) { c.points = 'slot'; c.slot = slot; c.implementation = getAddress(`0x${v.slice(-40)}`); break; }
    }
    if (c.points !== 'no') await add(`${label}, code behind it`, c.implementation);
  }
  const balance = async (token, who) => String(await read(token, 'balanceOf(address) view returns (uint256)', [who]));

  await add('Morpho', MORPHO);
  await add('PoolManager', MANAGER);
  await add('loan token', USDC);
  await add('other token', g.mid);

  const legs = [];
  let amount = g.loan;
  for (const [i, x] of g.legs.entries()) {
    const [tokenIn, tokenOut] = i === 0 ? [USDC, g.mid] : [g.mid, USDC];
    const down = tokenIn.toLowerCase() < tokenOut.toLowerCase();
    const [token0, token1] = down ? [tokenIn, tokenOut] : [tokenOut, tokenIn];
    const leg = { type: x.type, kind: KIND[x.type], pool: x.pool ?? MANAGER, poolId: x.poolId ?? `0x${'0'.repeat(64)}`, quoter: QUOTER[x.type], tokenIn, tokenOut, token0, token1 };
    await add(`pool ${i + 1}`, leg.pool);
    await add(`quoter ${i + 1}`, leg.quoter);
    Object.assign(leg, { balance0: await balance(token0, leg.pool), balance1: await balance(token1, leg.pool) });
    if (x.type !== 'uniswap-v4') {
      const factory = await read(x.pool, 'factory() view returns (address)');
      await add(`factory ${i + 1}`, factory);
      if (x.type === 'aerodrome-cl') await add(`fee module ${i + 1}`, await read(factory, 'swapFeeModule() view returns (address)'));
      const order = [await read(x.pool, 'token0() view returns (address)'), await read(x.pool, 'token1() view returns (address)')];
      if (order[0] !== getAddress(token0) || order[1] !== getAddress(token1)) throw new Error('token order');
    } else await add('StateView', VIEW);

    if (x.type === 'uniswap-v2') {
      const [r0, r1] = await read(x.pool, 'getReserves() view returns (uint112, uint112, uint32)');
      Object.assign(leg, { fee: 30, reserve0: String(r0), reserve1: String(r1) });
    } else {
      let net;
      let word;
      if (x.type === 'uniswap-v4') {
        const key = { currency0: token0, currency1: token1, fee: x.lpFee, tickSpacing: x.tickSpacing, hooks: `0x${'0'.repeat(40)}` };
        const hash = keccak256(encodeAbiParameters(['address', 'address', 'uint24', 'int24', 'address'].map((type) => ({ type })), Object.values(key)));
        if (hash !== x.poolId) throw new Error('the key does not give the pool id');
        const [price, tick, protocolFee, lpFee] = await read(VIEW, 'getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)', [x.poolId]);
        const liquidity = await read(VIEW, 'getLiquidity(bytes32) view returns (uint128)', [x.poolId]);
        const mine = down ? protocolFee & 0xfff : protocolFee >> 12;
        // V4 takes the protocol fee first and the LP fee from the rest. The overlap is rounded down.
        const swapFee = mine + lpFee - Math.floor((mine * lpFee) / 1e6);
        Object.assign(leg, { fee: x.lpFee, lpFee, protocolFee, swapFee, tickSpacing: x.tickSpacing, hooks: key.hooks, sqrtPriceX96: String(price), tick, liquidity: String(liquidity) });
        word = (w) => read(VIEW, 'getTickBitmap(bytes32, int16) view returns (uint256)', [x.poolId, w]);
        net = async (t) => (await read(VIEW, 'getTickLiquidity(bytes32, int24) view returns (uint128, int128)', [x.poolId, t]))[1];
      } else {
        const fee = await read(x.pool, 'fee() view returns (uint24)');
        const tickSpacing = await read(x.pool, 'tickSpacing() view returns (int24)');
        const liquidity = await read(x.pool, 'liquidity() view returns (uint128)');
        const [price, tick] = await read(x.pool, 'slot0() view returns (uint160, int24)');
        // Inside the fee, so it does not change the output. Aerodrome has another name for its share.
        const protocolFee = x.type === 'aerodrome-cl'
          ? await read(x.pool, 'unstakedFee() view returns (uint24)')
          : (await read(x.pool, 'slot0() view returns (uint160, int24, uint16, uint16, uint16, uint32, bool)'))[5];
        Object.assign(leg, { fee, lpFee: fee, protocolFee, swapFee: fee, tickSpacing, hooks: `0x${'0'.repeat(40)}`, sqrtPriceX96: String(price), tick, liquidity: String(liquidity) });
        word = (w) => read(x.pool, 'tickBitmap(int16) view returns (uint256)', [w]);
        net = async (t) => (await read(x.pool, 'ticks(int24) view returns (uint128, int128)', [t]))[1];
      }
      if (BigInt(leg.sqrtPriceX96) < sqrtAtTick(leg.tick) || BigInt(leg.sqrtPriceX96) > sqrtAtTick(leg.tick + 1)) throw new Error('price and tick do not fit');
      // Walk, and read a word or a tick when the walk asks for it.
      const [bitmap, ticks] = [{}, {}];
      for (;;) {
        try { clSwap({ ...leg, bitmap, ticks }, amount, down); break; } catch (e) {
          const m = /^(bitmap word|tick) (-?\d+) is not recorded$/.exec(e.message);
          if (!m) throw e;
          if (m[1] === 'tick') ticks[m[2]] = String(await net(Number(m[2])));
          else bitmap[m[2]] = `0x${(await word(Number(m[2]))).toString(16).padStart(64, '0')}`;
        }
      }
      Object.assign(leg, { words: Object.keys(bitmap).map(Number), bitmaps: Object.values(bitmap), ticks: Object.keys(ticks).map(Number), liquidityNet: Object.values(ticks) });
    }
    const r = swapLeg(leg, amount);
    leg.expected = { amountIn: String(amount), amountOut: String(r.out), crossed: r.crossed, steps: r.steps };
    legs.push(leg);
    amount = r.out;
  }

  const out = {
    name, chainId: 8453, block: { number: g.block, hash: block.hash, timestamp: Number(block.timestamp) },
    ...(g.watcherGrossUsd && { watcherGrossUsd: g.watcherGrossUsd }),
    loanToken: USDC, otherToken: g.mid, loan: String(g.loan), lenders: { morpho: await balance(USDC, MORPHO), manager: await balance(USDC, MANAGER) },
    expected: { other: legs[0].expected.amountOut, out: String(amount), gross: String(amount - g.loan) },
    contracts, legs,
  };
  writeFileSync(new URL(`../fork-records/${name}.json`, import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
  return `${name} block ${g.block}: ${g.loan} -> ${out.expected.other} -> ${amount}, gross ${amount - g.loan}, ticks crossed ${legs.map((l) => l.expected.crossed.length)}, steps ${legs.map((l) => l.expected.steps)}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(GAPS);
  const done = await Promise.allSettled(names.map((n) => record(n, GAPS[n])));
  done.forEach((d, i) => console.log(d.status === 'fulfilled' ? d.value : `${names[i]} FAILED: ${d.reason.message}`));
  if (done.some((d) => d.status !== 'fulfilled')) process.exitCode = 1;
}
