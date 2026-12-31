// A tiny chain for the watcher tests: one HTTP JSON-RPC endpoint and one websocket on the same port.
import { createServer } from 'node:http';
import { decodeFunctionData, encodeAbiParameters, encodeFunctionResult, parseAbi, parseAbiParameters, toFunctionSelector, zeroAddress } from 'viem';
import { WebSocketServer } from 'ws'; // installed with viem
import { TOPICS } from '../events.js';

const mc = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[])',
]);
const sel = Object.fromEntries(['symbol()', 'decimals()', 'getPair(address,address)', 'token0()', 'balanceOf(address)', 'getReserves()', 'getBlockNumber()', 'oraclePaused()'].map((s) => [toFunctionSelector(s), s.split('(')[0]]));
const enc = (types, vals) => encodeAbiParameters(parseAbiParameters(types), vals);
export const hash = (n) => `0x${BigInt(n).toString(16).padStart(64, '0')}`;
export const KEY = 'SECRETKEY_abc-123';

export const WETH = '0x00000000000000000000000000000000000000e1';
export const USDC = '0x00000000000000000000000000000000000000c1';
export const POOL_A = '0x000000000000000000000000000000000000a001';
export const POOL_B = '0x000000000000000000000000000000000000b001';
const FACTORY = { '0x000000000000000000000000000000000000fa01': POOL_A, '0x000000000000000000000000000000000000fb01': POOL_B };

export class MockNode {
  constructor() {
    this.head = 1000;
    this.reserves = new Map(); // pool -> [{ block, r }]
    this.subs = [];
    this.connections = 0;
    this.calls = 0;
    this.snapshots = 0;
    this.paused = false;
    this.missingBlocks = 0; // answer this many pinned calls with "header not found"
  }

  /// token0 is WETH (18 decimals), token1 is USDC (6 decimals)
  set(pool, price, block = this.head, depth = 1000) {
    const r = [BigInt(depth) * 10n ** 18n, BigInt(Math.round(depth * price * 1e6))];
    const k = pool.toLowerCase();
    this.reserves.set(k, [...(this.reserves.get(k) ?? []), { block, r }]);
    return r;
  }

  async start() {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const j = JSON.parse(body);
        res.setHeader('content-type', 'application/json');
        try { res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: this.answer(j) })); } catch (e) {
          res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, error: { code: -32000, message: e.message } }));
        }
      });
    });
    this.wss = new WebSocketServer({ server: this.server });
    this.wss.on('connection', (ws) => {
      this.connections++;
      ws.on('message', (m) => {
        const j = JSON.parse(m);
        if (j.method === 'eth_subscribe') this.subs.push({ ws, id: `0x${this.subs.length + 1}`, filter: j.params[1] });
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: j.method === 'eth_subscribe' ? this.subs.at(-1).id : '0x1' }));
      });
    });
    await new Promise((r) => { this.server.listen(0, '127.0.0.1', r); });
    this.url = `http://127.0.0.1:${this.server.address().port}/v2/${KEY}`;
  }

  answer({ method, params }) {
    this.calls++;
    if (method === 'eth_chainId') return '0x2105';
    if (method === 'eth_blockNumber') return `0x${this.head.toString(16)}`;
    if (method === 'eth_gasPrice') return '0x5f5e100';
    if (method !== 'eth_call') throw new Error(`mock has no ${method}`);
    const at = params[1]?.startsWith?.('0x') ? Number(params[1]) : this.head;
    if (at > this.head || (params[1] !== 'latest' && this.missingBlocks-- > 0)) throw new Error('header not found');
    const { args: [calls] } = decodeFunctionData({ abi: mc, data: params[0].data });
    const rows = calls.map(({ target, callData }) => {
      const out = this.view(target.toLowerCase(), sel[callData.slice(0, 10)], callData, at);
      return out ? { success: true, returnData: out } : { success: false, returnData: '0x' };
    });
    return encodeFunctionResult({ abi: mc, functionName: 'aggregate3', result: rows });
  }

  view(target, fn, data, at) {
    const pool = this.reserves.get(target);
    if (fn === 'getBlockNumber') return enc('uint256', [BigInt(at)]);
    if (fn === 'symbol') return enc('string', [target === WETH.toLowerCase() ? 'WETH' : 'USDC']);
    if (fn === 'decimals') return enc('uint8', [target === WETH.toLowerCase() ? 18 : 6]);
    if (fn === 'getPair') return enc('address', [FACTORY[target] ?? zeroAddress]);
    if (fn === 'oraclePaused' && target === WETH.toLowerCase()) return enc('bool', [this.paused]);
    if (fn === 'token0' && pool) return enc('address', [WETH]);
    if (fn === 'balanceOf') return enc('uint256', [10n ** 13n]);
    if (fn === 'getReserves' && pool) return enc('uint112, uint112', pool.filter((x) => x.block <= at).at(-1).r);
    return null;
  }

  /// A Sync log. The pool's state changes at that block too.
  sync(pool, price, block, { tx = block * 10, logIndex = 0, send = true, depth } = {}) {
    this.head = Math.max(this.head, block);
    const r = this.set(pool, price, block, depth);
    const log = {
      address: pool.toLowerCase(), topics: [TOPICS.v2], data: enc('uint112, uint112', r), blockNumber: `0x${block.toString(16)}`, blockHash: hash(block),
      transactionHash: hash(tx), transactionIndex: '0x0', logIndex: `0x${logIndex.toString(16)}`, blockTimestamp: '0x6a93f000', removed: false,
    };
    if (send) this.send(log);
    return log;
  }

  send(log) {
    for (const s of this.subs) if (s.ws.readyState === 1) s.ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'eth_subscription', params: { subscription: s.id, result: log } }));
  }
  dropAll() { for (const c of this.wss.clients) c.terminate(); }
  stop() { this.dropAll(); this.wss.close(); this.server.closeAllConnections(); this.server.close(); }
}
