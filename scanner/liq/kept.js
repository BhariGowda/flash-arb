// What the winner of a liquidation really kept, from the logs and native balances. Auction bids are a cost.
import { toEventSelector } from 'viem';
import { TRANSFER } from './measure.js';
import { ETH, realized } from './payments.js';
import { operators } from './math.js';
import { hex, pool } from './rpc.js';

export const BID = '0x55e296174f36ba9a31749a5aa57250d20c2d72f19774c393762cddd0847e9493'; // auction settled, first word is the ETH paid
export const DEPOSIT = toEventSelector('Deposit(address,uint256)');
export const WITHDRAWAL = toEventSelector('Withdrawal(address,uint256)');
// Whose Morpho position a transaction changed, apart from the liquidated one: event -> topic that holds the owner.
const OWNER = new Map([
  ['Supply(bytes32,address,address,uint256,uint256)', 3], ['Repay(bytes32,address,address,uint256,uint256)', 3], ['SupplyCollateral(bytes32,address,address,uint256)', 3],
  ['Withdraw(bytes32,address,address,address,uint256,uint256)', 2], ['Borrow(bytes32,address,address,address,uint256,uint256)', 2], ['WithdrawCollateral(bytes32,address,address,address,uint256)', 2],
].map(([e, i]) => [toEventSelector(e), i]));
const low = (a) => a?.toLowerCase();
const PROTOCOL = ['0x37305b1cd40574e4c5ce33f8e8306be057fd7341']; // holds the USDC of Sky's peg module, has no code and never emits
const DUST = 10_000n; // raw units, too little to matter in any token
const SWAPS = new Set(['Swap(address,uint256,uint256,uint256,uint256,address)', 'Swap(address,address,int256,int256,uint160,uint128,int24)', 'Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)', 'Swap(address,address,uint256,uint256,uint256,uint256)'].map((e) => toEventSelector(e)));
const SWAP_V4 = toEventSelector('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)'); // the pool is an id, not an address

/// Pools a transaction traded in, for the Swap events of Uniswap V2 to V4, PancakeSwap V3 and Aerodrome.
export function swapPools(receipt) {
  const out = new Set();
  for (const [a, topics] of receipt.logs) {
    if (SWAPS.has(topics[0])) out.add(low(a));
    if (topics[0] === SWAP_V4) out.add(low(topics[1]));
  }
  return out;
}
const word = (d) => BigInt(d.slice(0, 66));

/// Token balance changes per address in one transaction. Wrapping and unwrapping ETH moves WETH without a Transfer log.
/// moves adds the ETH transfers, when they are known: [[from, to, wei]].
export function flows(receipt, weth, moves = []) {
  const net = new Map();
  const wrapped = new Map();
  const emitters = new Set();
  const holders = new Set();
  let bid = 0n;
  const move = (who, token, v) => { if (!net.has(who)) net.set(who, new Map()); const m = net.get(who); m.set(token, (m.get(token) ?? 0n) + v); };
  for (const [a, topics, data] of receipt.logs) {
    const token = low(a);
    emitters.add(token);
    if (OWNER.has(topics[0])) holders.add(`0x${topics[OWNER.get(topics[0])]?.slice(26)}`);
    if (topics[0] === BID) bid += word(data);
    if (token === low(weth) && (topics[0] === DEPOSIT || topics[0] === WITHDRAWAL) && topics.length === 2) {
      const who = `0x${topics[1].slice(26)}`;
      const v = topics[0] === DEPOSIT ? word(data) : -word(data);
      move(who, token, v);
      wrapped.set(who, (wrapped.get(who) ?? 0n) - v); // positive: ETH came out
    }
    if (topics[0] !== TRANSFER || topics.length !== 3 || data.length < 66) continue;
    move(`0x${topics[1].slice(26)}`, token, -word(data));
    move(`0x${topics[2].slice(26)}`, token, word(data));
  }
  for (const [from, to, v] of moves) { move(from, ETH, -BigInt(v)); move(to, ETH, BigInt(v)); }
  return { net, wrapped, emitters, holders, bid };
}

/// Addresses that belong to the winner: the liquidator, the sender unless it is an auction relay, and silent addresses.
/// Pools emit events, wallets do not. A silent address that also pays out counts only when one liquidator uses it,
/// otherwise it is a market maker.
export function ownAddresses(tx, f, users, skip, funder, single = false) {
  const own = new Set([low(tx.liquidator)]);
  for (const a of funder ?? []) own.add(a);
  if (!f.bid) own.add(low(tx.receipt.from));
  for (const [who, m] of f.net) {
    if (own.has(who) || skip.has(who) || f.emitters.has(who) || /^0x0{30}/.test(who)) continue;
    const v = [...m.values()].filter((x) => x !== 0n);
    if (v.length && ((!single && v.every((x) => x > 0n)) || users.get(who).size === 1)) own.add(who);
  }
  return own;
}

/// Contracts that only receive, are used by one operator, and run the same code size as one that several operators use, such as
/// the many vault tokens of a lending protocol. They are not a winner's wallet. codeOf(address) gives the bytecode.
/// all adds the shared ones themselves.
export async function sharedKinds(list, users, skip, codeOf, all = false) {
  const receivers = new Set();
  for (const t of list) for (const [who, m] of t.f.net) {
    const v = [...m.values()].filter((x) => x !== 0n);
    if (v.length && v.every((x) => x > 0n) && who !== low(t.liquidator) && !skip.has(who) && !t.f.emitters.has(who) && !/^0x0{30}/.test(who)) receivers.add(who);
  }
  const code = new Map(await Promise.all([...receivers].sort().map(async (a) => [a, await codeOf(a)])));
  const contract = (a) => code.get(a).length > 48; // nothing, or the 23 bytes of a delegated wallet
  const sizes = new Set([...receivers].filter((a) => users.get(a).size > 1 && contract(a)).map((a) => code.get(a).length));
  if (all) return [...receivers].filter((a) => contract(a) && (users.get(a).size > 1 || sizes.has(code.get(a).length)));
  return [...receivers].filter((a) => users.get(a).size === 1 && contract(a) && sizes.has(code.get(a).length));
}

/// Some liquidators are only a shell: another address pays the debt and the bid and takes the collateral. An address
/// counts as part of the winner when it is in at least half of its transactions and does at least 80% of its business
/// with it, even if other liquidators trade with it now and then. Returns liquidator -> [address].
export function funders(list, skip) {
  const all = new Map();
  const per = new Map();
  for (const t of list) {
    const L = low(t.liquidator);
    if (!per.has(L)) per.set(L, { n: 0, by: new Map() });
    const p = per.get(L);
    p.n++;
    for (const [who, m] of t.f.net) {
      if (who === L || skip.has(who) || /^0x0{30}/.test(who) || (t.f.emitters.has(who) && !t.f.holders.has(who))) continue;
      if ([...m.values()].every((v) => v === 0n)) continue; // routers pass everything on
      all.set(who, (all.get(who) ?? 0) + 1);
      p.by.set(who, (p.by.get(who) ?? 0) + 1);
    }
  }
  const out = new Map();
  for (const [L, p] of per) for (const [who, n] of p.by) if (2 * n >= p.n && n >= 0.8 * all.get(who)) out.set(L, [...(out.get(L) ?? []), who]);
  return out;
}

/// Sets seenUsd (profit after bid and gas) and bidUsd on every event. price(x, token) gives dollars per raw unit or null.
/// With moves(tx), every ETH transfer of a transaction, ETH is followed like a token and needs no balances. builders are then
/// neither the winner's nor pools, and payUsd and sideUsd on the events say what they were paid, inside and outside the transaction.
/// strict.tokens: a token of the winner without a price makes the profit unknown. strict.shared: an address belongs to a winner only
/// when a single operator uses it, because many protocols just receive. Both are on with moves. The Base and Robinhood Chain
/// study ran without them. strict.shared 'known' leaves out only what kindsOf(addresses) knows to be a vault, a router or the like, and
/// lets every other address that only receives count as the winner's: the high end where nobody can tell whose wallet it is.
/// strict.groups, lists of addresses, says who is one operator. Without it only the senders say so.
export async function keptProfit(rpc, rows, receipts, { morpho, weth, price, ethUsd, market = async () => null, moves, builders = [], codeOf, kindsOf, strict = { tokens: !!moves, shared: !!moves } }) {
  const txs = new Map();
  for (const x of rows) { if (!txs.has(x.tx)) txs.set(x.tx, { tx: x.tx, liquidator: x.liquidator, block: x.block, ts: x.ts, rows: [], receipt: receipts(x.tx) }); txs.get(x.tx).rows.push(x); }
  const list = [...txs.values()];
  const users = new Map();
  const only = strict.shared === 'known';
  const byOperator = !strict.shared ? null : strict.groups ? new Map(strict.groups.flatMap((g, i) => g.map((a) => [a, i]))) : operators([...rows].sort((a, b) => a.block - b.block || a.logIndex - b.logIndex).map((x) => ({ liquidator: x.liquidator, from: x.from, to: receipts(x.tx).to, sameTx: x.sameTx })));
  const op = strict.shared && !only ? byOperator : null;
  for (const t of list) {
    t.weth = low(weth);
    t.f = flows(t.receipt, weth, moves?.(t.tx) ?? []);
    for (const who of t.f.net.keys()) { if (!users.has(who)) users.set(who, new Set()); users.get(who).add(op ? op.get(low(t.liquidator)) : low(t.liquidator)); }
  }
  // A pool emits an event whenever it trades. An address that mostly stays silent is not one, even if it logs now and then.
  const spoke = new Map();
  for (const t of list) for (const who of t.f.net.keys()) { const c = spoke.get(who) ?? [0, 0]; c[0]++; if (t.f.emitters.has(who)) c[1]++; spoke.set(who, c); }
  for (const t of list) for (const who of [...t.f.emitters]) { const c = spoke.get(who); if (c && 2 * c[1] < c[0]) t.f.emitters.delete(who); }
  const skip = new Set([low(morpho), low(weth), ...builders, ...(moves ? PROTOCOL : [])]);
  if (only) {
    const ops = new Map([...users].map(([who, l]) => [who, new Set([...l].map((a) => byOperator.get(a)))]));
    for (const [a, k] of await kindsOf(await sharedKinds(list, ops, skip, codeOf, true))) if (k.known) skip.add(a);
  } else if (strict.shared && codeOf) for (const a of await sharedKinds(list, users, skip, codeOf)) skip.add(a);
  const funder = funders(list, skip);
  const wallets = new Map(); // receive-only wallet -> liquidators, a link between them
  const used = new Set(); // one balance change per address and block
  await pool(list, 40, async (t) => {
    // Without a known payment to the builder nobody can say what was kept.
    if (moves && t.rows.some((x) => !Number.isFinite(x.payUsd))) { for (const x of t.rows) Object.assign(x, { seenUsd: null, realUsd: null, bidUsd: null, held: null, paysGas: true }); return; }
    const own = ownAddresses(t, t.f, users, skip, funder.get(low(t.liquidator)), strict.shared && !only);
    const L = low(t.liquidator);
    const sum = new Map();
    for (const who of own) {
      const m = t.f.net.get(who) ?? new Map();
      for (const [token, v] of m) sum.set(token, (sum.get(token) ?? 0n) + v);
      if (who !== L && who !== low(t.receipt.from) && (funder.get(L)?.includes(who) || [...m.values()].every((v) => v >= 0n))) { if (!wallets.has(who)) wallets.set(who, new Set()); wallets.get(who).add(L); }
    }
    let native = 0n;
    if (!moves && (t.f.bid || [...own].some((a) => t.f.wrapped.get(a)))) {
      const change = async (who) => {
        const k = `${t.block}|${who}`;
        if (used.has(k)) return 0n;
        used.add(k);
        const [a, b] = await Promise.all([t.block - 1, t.block].map((n) => rpc.request('eth_getBalance', [who, hex(n)])));
        return BigInt(b) - BigInt(a);
      };
      // Both are claimed before anything is awaited. Otherwise timing decides which transaction of a block gets the change.
      const from = low(t.receipt.from);
      const fees = BigInt(t.receipt.gasUsed) * BigInt(t.receipt.price) + BigInt(t.receipt.l1Fee ?? 0);
      const [own1, sender] = await Promise.all([change(L), !t.f.bid && from !== L ? change(from) : 0n]);
      native = own1;
      if (t.f.bid) { // what was unwrapped and not bid went to a wallet of the winner
        const left = (t.f.wrapped.get(L) ?? 0n) - t.f.bid;
        if (left > native) native = left;
      } else native += sender + fees;
    }
    let usd = (Number(native) / 1e18) * ethUsd(t.ts);
    // Everything at one price per token first, so the parts of the bonus add up. The largest event sets the oracle price.
    const big = [...t.rows].sort((x, y) => (y.repaidUsd ?? 0) - (x.repaidUsd ?? 0));
    const at = (token) => big.map((x) => price(x, token)).find((y) => y !== null) ?? 0;
    const worth = (m) => [...m].reduce((s, [token, v]) => s + Number(v) * at(token), 0);
    usd += worth(sum);
    // Collateral can also be kept as a new Morpho position: deposited, with the repayment borrowed against it.
    const bonus = t.rows.reduce((s, x) => s + (x.bonusUsd ?? 0), 0);
    let position = t.f.holders.size ? worth(t.f.net.get(low(morpho)) ?? new Map()) + bonus : 0;
    const mine = [...t.f.holders].every((w) => own.has(w));
    let stock = 0; // collateral still held, at what the pools pay for it
    if (mine) { usd += position; stock += Math.max(0, position); position = 0; }
    // Stock that was kept is worth what the pools paid for a small amount right after, not the oracle price.
    let gap = 0;
    // Stock that no pool we know gives a price for, or another token of the winner that has none.
    let dark = strict.tokens && [...sum].some(([token, v]) => (v > DUST || v < -DUST) && !big.some((x) => price(x, token) !== null));
    for (const [token, v] of sum) {
      const x = big.find((y) => low(y.m.collateralAsset.address) === token);
      if (!x || v <= 0n) continue;
      stock += Number(v) * at(token);
      if (Number(v) * at(token) < 100) continue;
      const p = await market(x, at(token));
      if (p !== null) { gap += Number(v) * (at(token) - p); stock -= Number(v) * (at(token) - p); } else if (moves) dark = true;
    }
    // How much of the seized collateral the winner still had afterwards, as a balance or in its own Morpho position.
    const seized = new Map();
    for (const x of t.rows) { const c = low(x.m.collateralAsset.address); seized.set(c, (seized.get(c) ?? 0n) + BigInt(x.seizedAssets ?? 0)); }
    let [held, all] = [0, 0];
    for (const [token, v] of seized) {
      const own2 = sum.get(token) ?? 0n;
      const back = mine && t.f.holders.size ? (t.f.net.get(low(morpho))?.get(token) ?? 0n) + v : 0n;
      const left = (own2 > 0n ? own2 : 0n) + (back > 0n ? back : 0n);
      held += Number(left < v ? left : v) * at(token);
      all += Number(v) * at(token);
    }
    const heldShare = all > 0 ? held / all : null;
    const side = moves ? t.rows.reduce((s, x) => s + x.sideUsd, 0) : 0;
    const bidUsd = moves ? t.rows.reduce((s, x) => s + x.payUsd, 0) : (Number(t.f.bid) / 1e18) * ethUsd(t.ts);
    usd -= side;
    // Where the rest of the bonus went. ETH that left the WETH contract and is neither bid nor own went through a pool.
    let [pools, others] = [0, position];
    for (const [who, m] of t.f.net) {
      if (own.has(who) || skip.has(who) || /^0x0{30}/.test(who)) continue;
      if (t.f.emitters.has(who) && !t.f.holders.has(who)) pools += worth(m); else others += worth(m);
    }
    if (moves) for (const [who, m] of t.f.net) if (/^0x0{30}/.test(who) || PROTOCOL.includes(who)) pools += worth(m); // wrapped, redeemed and minted tokens
    const loose = [...t.f.wrapped.values()].reduce((s, v) => s + v, 0n) - t.f.bid - native;
    if (!moves && (t.f.bid || t.f.wrapped.size)) pools += (Number(loose) / 1e18) * ethUsd(t.ts);
    const parts = { bidPart: bidUsd, pools, others, gap, rest: bonus - bidUsd - usd - pools - others };
    usd -= gap;
    const repaid = t.rows.reduce((s, x) => s + (x.repaidUsd ?? 0), 0);
    for (const x of t.rows) {
      const part = repaid > 0 ? (x.repaidUsd ?? 0) / repaid : 1 / t.rows.length;
      x.bidUsd = moves ? x.payUsd : (Number(t.f.bid) / 1e18) * ethUsd(t.ts) * part;
      for (const k of ['pools', 'others', 'gap', 'rest']) x[k] = parts[k] * part;
      x.held = heldShare;
      x.paysGas = !t.f.bid; // a relay sends auction transactions
      x.seenUsd = usd * part - (x.paysGas ? x.gasUsd : 0);
      if (strict.tokens) x.dark = dark;
      x.realUsd = realized(x.seenUsd, stock * part);
    }
  });
  return { wallets, funder };
}
