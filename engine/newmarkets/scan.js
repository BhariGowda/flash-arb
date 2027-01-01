// Reads every log of a filter in a block range, in chunks. Nothing is cut short: a chunk without an answer stops the run, and every answer is checked.
import { ask, each, hex, viem } from './rpc.js';

export const TOPIC = {
  market: viem.toEventSelector('CreateMarket(bytes32,(address,address,address,address,uint256))'),
  vault: viem.toEventSelector('ProxyCreated(address,bool,address,bytes)'),
  eulerLiquidate: viem.toEventSelector('Liquidate(address,address,address,uint256,uint256)'),
};

/// The chunks of a range, without a gap and without an overlap.
export function chunks(from, to, size) {
  const out = [];
  for (let a = from; a <= to; a += size) out.push([a, Math.min(a + size - 1, to)]);
  return out;
}

/// What is wrong with a list of [from, to] that should cover a range exactly once. Empty when nothing is.
export function holes(parts, from, to) {
  const out = [];
  let at = from;
  for (const [a, b] of [...parts].sort((x, y) => x[0] - y[0])) {
    if (a > at) out.push([at, a - 1, 'missing']);
    if (a < at) out.push([a, Math.min(b, at - 1), 'twice']);
    at = Math.max(at, b + 1);
  }
  if (at <= to) out.push([at, to, 'missing']);
  return out;
}

/// An answer that is not a list of logs of this range and filter is an error, never an empty range.
export function checked(logs, [a, b], topics) {
  if (!Array.isArray(logs)) throw new Error(`blocks ${a} to ${b}: no list of logs`);
  for (const l of logs) {
    const n = Number(l.blockNumber);
    if (!(n >= a && n <= b) || l.removed || !topics.includes(l.topics[0])) throw new Error(`blocks ${a} to ${b}: a log that does not belong there`);
  }
  return logs;
}

/// filter: { address?, topics }. only is a list of chunks when not the whole range is read. For such a scan a chunk that the meter refuses, because the
/// limit is reached, is written down as not read. Everywhere else it stops the run. Returns the logs in chain order and what was asked.
export async function scan(endpoint, filter, from, to, size, { width = 6, say, only } = {}) {
  const parts = only ?? chunks(from, to, size);
  const topics = [filter.topics[0]].flat();
  let n = 0;
  const read = [];
  const got = await each(parts, async ([a, b]) => {
    let answer;
    try { answer = await ask('eth_getLogs', [{ ...filter, fromBlock: hex(a), toBlock: hex(b) }], endpoint); } catch (e) { if (only && /limit of \d+ CU is reached/.test(e.message)) return []; throw e; }
    const l = checked(answer, [a, b], topics);
    read.push([a, b]);
    if (say && ++n % 100 === 0) say(`${endpoint}: ${n} of ${parts.length} chunks`);
    return l;
  }, width);
  return { logs: got.flat(), part: { endpoint, method: 'eth_getLogs', chunk: size, from, to, requests: read.length, notRead: holes(read, from, to), mostLogsInOneAnswer: Math.max(0, ...got.map((l) => l.length)) } };
}
