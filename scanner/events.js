// Decodes the pool events that move a price. Signatures were checked against verified source:
// UniswapV2Pair, Aerodrome Pool, UniswapV3Pool, Aerodrome CLPool, PancakeV3Pool and Uniswap V4 PoolManager.
import { decodeEventLog, parseAbi, toEventSelector } from 'viem';
import { midFromSqrt, rateOf, stableOut } from './math.js';

const events = {
  v2: 'event Sync(uint112 reserve0, uint112 reserve1)',
  aero: 'event Sync(uint256 reserve0, uint256 reserve1)',
  v3: 'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)', // Aerodrome CL uses the same one
  cake: 'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint128 protocolFeesToken0, uint128 protocolFeesToken1)',
  v4: 'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
};
export const TOPICS = Object.fromEntries(Object.entries(events).map(([k, e]) => [k, toEventSelector(e)]));
const byTopic = new Map(Object.entries(events).map(([k, e]) => [TOPICS[k], { kind: k, abi: parseAbi([e]) }]));

/// { kind, pool, sqrt } or { kind, pool, reserves }. pool is the lowercase address, or the pool id for V4.
export function decode(log) {
  const known = byTopic.get(log.topics[0]);
  if (!known) return null;
  const { args } = decodeEventLog({ abi: known.abi, topics: log.topics, data: log.data });
  const pool = (known.kind === 'v4' ? log.topics[1] : log.address).toLowerCase();
  return args.sqrtPriceX96 === undefined
    ? { kind: known.kind, pool, reserves: [args.reserve0, args.reserve1] }
    : { kind: known.kind, pool, sqrt: args.sqrtPriceX96 };
}

/// Puts the event's price into the pool. No RPC call.
export function applyEvent(pool, pair, ev) {
  if (ev.sqrt !== undefined) {
    pool.mid = ev.sqrt > 0n ? midFromSqrt(ev.sqrt, pool.loanIs0) : 0;
  } else {
    const [rl, rt] = pool.loanIs0 ? ev.reserves : [ev.reserves[1], ev.reserves[0]];
    if (pool.isStable) {
      pool.reserves = [rl, rt];
      setStableRate(pool, pair);
      return;
    }
    pool.mid = rl > 0n && rt > 0n ? Number(rt) / Number(rl) : 0;
  }
  pool.rate = pool.mid ? rateOf(pool) : null;
}

export function setStableRate(pool, pair) {
  const [rl, rt] = pool.reserves;
  const { loan, token } = pair;
  const buy = stableOut(pool.probeLoan, rl, rt, loan.dec, token.dec, pool.feePpm);
  const sell = stableOut(pool.probeTok, rt, rl, token.dec, loan.dec, pool.feePpm);
  pool.rate = buy > 0n && sell > 0n ? { buy: Number(buy) / Number(pool.probeLoan), sell: Number(sell) / Number(pool.probeTok) } : null;
}
