// The rules on which pools are studied. No network.
import { DYNAMIC_FEE, ZERO } from './chains.js';

export const REASONS = {
  malformed: 'malformed event',
  hooks: 'the pool has hooks',
  dynamic: 'the fee is dynamic',
  quote: 'no side is a supported quote asset',
  noLiquidity: 'no positive liquidity was ever added in the window',
  notRead: 'the liquidity events were not read',
  late: 'block F + 2L lies after the end of the window',
  noOlder: 'the other token had no older pool at the block of the first liquidity',
  noRoute: 'every older pool is against a token that no known pool changes into the quote asset',
  notUsable: 'the other token had older pools, but a swap of about a dollar went through in none of them',
};
/// ETH and WETH are the same asset here. Everything else is itself.
export const asset = (token, c) => (token === ZERO ? c.weth : token);
/// Which side of a pool is the quote asset and which is the other token. When both sides are quote assets, a dollar is the quote and the ETH side is the other token.
export function sides(row, c) {
  const [q0, q1] = [c.quotes[row.c0], c.quotes[row.c1]];
  if (!q0 && !q1) return null;
  const zeroIsQuote = q0 && q1 ? (q0.usd ? true : !q1.usd) : Boolean(q0);
  return { quote: zeroIsQuote ? row.c0 : row.c1, other: zeroIsQuote ? row.c1 : row.c0, zeroIsQuote };
}
/// Why a pool is out by its key alone, or nothing. The first rule that fails is the reason.
export function staticReason(row, c) {
  if (row.bad) return 'malformed';
  if (row.hooks !== ZERO) return 'hooks';
  if (row.fee === DYNAMIC_FEE) return 'dynamic';
  if (!sides(row, c)) return 'quote';
}
