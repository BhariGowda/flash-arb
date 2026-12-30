// What the winner of a liquidation really kept, from the logs and native balances. Auction bids are a cost.
import { toEventSelector } from 'viem';
import { TRANSFER } from './measure.js';
import { hex, pool } from './rpc.js';

export const BID = '0x55e296174f36ba9a31749a5aa57250d20c2d72f19774c393762cddd0847e9493'; // auction settled, first word is the ETH paid
export const DEPOSIT = toEventSelector('Deposit(address,uint256)');
export const WITHDRAWAL = toEventSelector('Withdrawal(address,uint256)');
const low = (a) => a?.toLowerCase();
const word = (d) => BigInt(d.slice(0, 66));

/// Token balance changes per address in one transaction. Wrapping and unwrapping ETH moves WETH without a Transfer log.
export function flows(receipt, weth) {
  const net = new Map();
  const wrapped = new Map();
  const emitters = new Set();
  let bid = 0n;
  const move = (who, token, v) => { if (!net.has(who)) net.set(who, new Map()); const m = net.get(who); m.set(token, (m.get(token) ?? 0n) + v); };
  for (const [a, topics, data] of receipt.logs) {
    const token = low(a);
    emitters.add(token);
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
  return { net, wrapped, emitters, bid };
}

/// Addresses that belong to the winner: the liquidator, the sender unless it is an auction relay, and silent addresses.
/// Pools emit events, wallets do not. A silent address that also pays out counts only when one liquidator uses it,
/// otherwise it is a market maker.
export function ownAddresses(tx, f, users, skip) {
  const own = new Set([low(tx.liquidator)]);
  if (!f.bid) own.add(low(tx.receipt.from));
  for (const [who, m] of f.net) {
    if (own.has(who) || skip.has(who) || f.emitters.has(who) || /^0x0{30}/.test(who)) continue;
    const v = [...m.values()].filter((x) => x !== 0n);
    if (v.length && (v.every((x) => x > 0n) || users.get(who).size === 1)) own.add(who);
  }
  return own;
}

/// Sets seenUsd (profit after bid and gas) and bidUsd on every event. price(x, token) gives dollars per raw unit or null.
export async function keptProfit(rpc, rows, receipts, { morpho, weth, price, ethUsd }) {
  const txs = new Map();
  for (const x of rows) { if (!txs.has(x.tx)) txs.set(x.tx, { tx: x.tx, liquidator: x.liquidator, block: x.block, ts: x.ts, rows: [], receipt: receipts(x.tx) }); txs.get(x.tx).rows.push(x); }
  const list = [...txs.values()];
  const users = new Map();
  for (const t of list) {
    t.f = flows(t.receipt, weth);
    for (const who of t.f.net.keys()) { if (!users.has(who)) users.set(who, new Set()); users.get(who).add(low(t.liquidator)); }
  }
  const skip = new Set([low(morpho), low(weth)]);
  const wallets = new Map(); // receive-only wallet -> liquidators, a link between them
  const used = new Set(); // one balance change per address and block
  await pool(list, 40, async (t) => {
    const own = ownAddresses(t, t.f, users, skip);
    const L = low(t.liquidator);
    const sum = new Map();
    for (const who of own) {
      const m = t.f.net.get(who) ?? new Map();
      for (const [token, v] of m) sum.set(token, (sum.get(token) ?? 0n) + v);
      if (who !== L && who !== low(t.receipt.from) && [...m.values()].every((v) => v >= 0n)) { if (!wallets.has(who)) wallets.set(who, new Set()); wallets.get(who).add(L); }
    }
    let native = 0n;
    if (t.f.bid || [...own].some((a) => t.f.wrapped.get(a))) {
      const change = async (who) => {
        const k = `${t.block}|${who}`;
        if (used.has(k)) return 0n;
        used.add(k);
        const [a, b] = await Promise.all([t.block - 1, t.block].map((n) => rpc.request('eth_getBalance', [who, hex(n)])));
        return BigInt(b) - BigInt(a);
      };
      native = await change(L);
      if (t.f.bid) { // what was unwrapped and not bid went to a wallet of the winner
        const left = (t.f.wrapped.get(L) ?? 0n) - t.f.bid;
        if (left > native) native = left;
      } else if (low(t.receipt.from) !== L) native += (await change(low(t.receipt.from))) + BigInt(t.receipt.gasUsed) * BigInt(t.receipt.price) + BigInt(t.receipt.l1Fee ?? 0);
      else native += BigInt(t.receipt.gasUsed) * BigInt(t.receipt.price) + BigInt(t.receipt.l1Fee ?? 0);
    }
    let usd = (Number(native) / 1e18) * ethUsd(t.ts);
    for (const [token, v] of sum) { const p = t.rows.map((x) => price(x, token)).find((y) => y !== null) ?? 0; usd += Number(v) * p; }
    const repaid = t.rows.reduce((s, x) => s + (x.repaidUsd ?? 0), 0);
    for (const x of t.rows) {
      const part = repaid > 0 ? (x.repaidUsd ?? 0) / repaid : 1 / t.rows.length;
      x.bidUsd = (Number(t.f.bid) / 1e18) * ethUsd(t.ts) * part;
      x.paysGas = !t.f.bid; // a relay sends auction transactions
      x.seenUsd = usd * part - (x.paysGas ? x.gasUsd : 0);
    }
  });
  return wallets;
}
