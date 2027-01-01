// The limit on what the pools hold: a round trip cannot bring more money than the pool it sells to has. The proof is in STUDY.md. It was decided after the
// preliminary result on Robinhood Chain and after the first tighter bound.
import { at, leg } from './simulate.js';
import { RpcError } from './rpc.js';
import { ZERO } from './chains.js';

const Q96 = 2n ** 96n, MAX = 2n ** 256n - 1n;
const RATIOS = ['fffcb933bd6fad37aa2d162d1a594001', 'fff97272373d413259a46990580e213a', 'fff2e50f5f656932ef12357cf3c7fdcc', 'ffe5caca7e10e4e61c3624eaa0941cd0', 'ffcb9843d60f6159c9db58835c926644', 'ff973b41fa98c081472e6896dfb254c0', 'ff2ea16466c96a3843ec78b326b52861', 'fe5dee046a99a2a811c461f1969c3053', 'fcbe86c7900a88aedcffc83b479aa3a4', 'f987a7253ac413176f2b074cf7815e54', 'f3392b0822b70005940c7a398e4b70f3', 'e7159475a2c29b7443b29c7fa6e889d9', 'd097f3bdfd2022b8845ad8f792aa5825', 'a9f746462d870fdf8a65dc1f90e061e5', '70d869a156d2a1b890bb3df62baf32f7', '31be135f97d08fd981231505542fcfa6', '9aa508b5b7a84e1c677de54f3e99bc9', '5d6af8dedb81196699c329225ee604', '2216e584f5fa1ea926041bedfe98', '48a170391f7dc42444e8fa2'].map((x) => BigInt(`0x${x}`));
/// The root of the price at a tick, exactly as Uniswap calculates it. Plain numbers are not good enough for a narrow range with a huge liquidity.
export function rootAt(tick) {
  let r = 2n ** 128n;
  RATIOS.forEach((x, i) => { if (Math.abs(tick) >> i & 1) r = r * x >> 128n; });
  if (tick > 0) r = MAX / r;
  return (r >> 32n) + (r % 2n ** 32n ? 1n : 0n);
}
/// The raw tokens of one side that the positions of a V4 pool hold, rounded up. zero: the side of the first token. Fees that nobody collected are not in
/// it, a swap cannot pay them. null when the steps do not add up to the liquidity that the pool itself knows.
export function inside({ sqrtPriceX96: s, tick, liquidity, ticks, nets }, zero) {
  if (s === 0n) return 0n;
  let l = 0n, sum = 0n, now = 0n;
  for (let i = 0; i < ticks.length; i++) {
    l += nets[i];
    if (l < 0n) return null;
    if (ticks[i] <= tick) now = l;
    if (!l || i + 1 === ticks.length) continue;
    const a = rootAt(ticks[i]), b = rootAt(ticks[i + 1]);
    if (zero && b > s) { const from = a > s ? a : s; sum += l * Q96 * (b - from) / (b * from) + 1n; }
    if (!zero && a < s) sum += l * ((b < s ? b : s) - a) / Q96 + 1n;
  }
  return l === 0n && now === liquidity ? sum : null;
}
const CHANGES = 0xcn, ACTS = 0xccn; // flags of a hook that changes the amounts of a swap, and of any hook that is called in one
/// Whether the limit is known for a pool. A hook that changes the amounts can pay with money from anywhere: `0x8adceeee` on Robinhood Chain holds $0.05, its
/// hook holds nothing, and a real swap gets $659 out of it. Any other hook could only add liquidity, and what it has itself is added.
export const readable = (p) => p.kind !== 0 || !(BigInt(p.hooks) & CHANGES);
/// Everything that the pools in payers could pay, in raw quote tokens, as the sum over all of them. payers: { p: the pool, token: the one it pays, worth: raw
/// quote tokens for one raw token of it }. What a hook has is added once for each token. { sum, why }: sum is null when one amount cannot be read.
export async function money(c, endpoint, payers, block) {
  const eth = (t) => t === ZERO || t === c.weth, no = (why) => ({ sum: null, why });
  const worth = new Map(), who = new Map(), add = (token, holder, claim, w) => { const k = `${token}|${holder}|${claim}`, x = who.get(k); if (!x) who.set(k, { token, who: holder, claim, worth: w }); else x.worth = Math.max(x.worth, w); };
  for (const x of payers) {
    if (x.p.kind !== 0) { add(x.token, x.p.pool, false, x.worth); continue; }
    worth.set(x.p.pool, { ...x, worth: Math.max(x.worth, worth.get(x.p.pool)?.worth ?? 0) });
    if (BigInt(x.p.hooks) & ACTS) for (const t of eth(x.token) ? [ZERO, c.weth] : [x.token]) { add(t, x.p.hooks, false, x.worth); add(t, x.p.hooks, true, x.worth); }
  }
  const strange = payers.find((x) => !readable(x.p));
  if (strange) return no(`the hook of ${strange.p.pool} changes the amounts, so what it can pay cannot be read`);
  // A real swap to the end of the price must not pay more than the positions and the hook have.
  const hooked = [...worth.values()].filter((x) => BigInt(x.p.hooks) & ACTS);
  for (let i = 0; i < hooked.length; i += 5) {
    const some = hooked.slice(i, i + 5), list = some.flatMap((x) => (eth(x.token) ? [ZERO, c.weth] : [x.token]).flatMap((t) => [false, true].map((claim) => ({ token: t, who: x.p.hooks, claim })))), t = await at(c, endpoint, block, [{ on: 'Holds', fn: 'read', args: [c.manager, some.map((x) => ({ id: x.p.pool, spacing: x.p.spacing })), list] }, { on: 'Looker', fn: 'reaches', args: [some.map((x) => leg(x.p, x.p.c0))] }]).catch((e) => { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; return []; });
    if (!t[0] || !t[1] || Number(t[0][1]) < some.length || t[0][3].includes(false)) return no('a pool with a hook could not be checked with a real swap');
    for (const [k, x] of some.entries()) {
      const zero = x.token === x.p.c0, raw = inside(t[0][0][k], zero), own = list.reduce((s, y, j) => (y.who === x.p.hooks && (y.token === x.token || eth(y.token) && eth(x.token)) ? s + t[0][2][j] : s), 0n);
      if (raw === null || t[1][k][zero ? 0 : 1] > raw + own) return no(`the hook of ${x.p.pool} pays from somewhere else`);
    }
  }
  let sum = 0, rest = [...worth.values()], size = 40, asked = [...who.values()];
  while (rest.length || asked.length) {
    const some = rest.slice(0, size), few = asked.slice(0, 300);
    let t = null;
    try { [t] = await at(c, endpoint, block, [{ on: 'Holds', fn: 'read', args: [c.manager, some.map((x) => ({ id: x.p.pool, spacing: x.p.spacing })), few.map(({ token, who: w, claim }) => ({ token, who: w, claim }))] }]); } catch (e) { if (!(e instanceof RpcError) || /limit of \d+ CU/.test(e.message)) throw e; }
    if (!t) { if (some.length <= 1) return no('what an older pool holds could not be read'); size = Math.max(1, Math.min(size, some.length) >> 2); continue; }
    const [steps, looked, amounts, known] = t;
    for (const [i, x] of few.entries()) { if (!known[i]) return no(`what ${x.who} has of ${x.token} cannot be read`); sum += Number(amounts[i]) * x.worth; }
    for (let i = 0; i < Number(looked); i++) {
      const raw = inside(steps[i], some[i].token === some[i].p.c0);
      if (raw === null) return no(`what ${some[i].p.pool} holds cannot be read`);
      sum += Number(raw) * some[i].worth;
    }
    rest = rest.slice(Number(looked)); asked = asked.slice(few.length);
  }
  return Number.isFinite(sum) ? { sum, why: null } : no('the sum is no number');
}
/// How the limits add up over the round trips of one transaction. fresh: the money in the new pool, old: the money in the older pools that take its token.
/// When no older pool takes the token for more than another one gives it for, only one kind of trip can win, and the larger one counts. Otherwise, and when a
/// price is not known, both can win, and they are added.
export const cap = (fresh, old, { high, low, why }) => (!why && (high === null || low === null || high <= low) ? Math.max(high === null ? 0 : old, low === null ? 0 : fresh) : fresh + old);
