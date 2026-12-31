// What is an address that several liquidators pay into? A vault token, a router or a fee contract is known and is not the winner's.
// A plain wallet, a Safe or a contract nobody published can belong to the winner or not, so it stays unclear.
import { chains } from '../core.js';
import { createHash } from 'node:crypto';
import { shape } from './newcomers.js';
import { Cache, hex, pool } from './rpc.js';

const SYMBOL = '0x95d89b41';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WALLET = /safe|wallet|account|multisig/i; // the contract is somebody's wallet
const BLANK = /^(erc1967|transparentupgradeable|adminupgradeability|beacon|minimal|upgradeable)?proxy$/i; // says nothing about what is behind it

/// size of the code in bytes, symbol and published source name -> { known, kind }. twin is the published name of a known contract with
/// the same code, for the many copies that nobody published.
export function judge({ size, symbol, name, twin }) {
  if (size <= 23) return { known: false, kind: 'plain wallet' };
  if (name && WALLET.test(name)) return { known: false, kind: `wallet contract (${name})` };
  if (symbol) return { known: true, kind: `token or vault ${symbol}` };
  if (name && !BLANK.test(name)) return { known: true, kind: `contract ${name}` };
  if (!name && twin) return { known: true, kind: `same code as ${twin}` };
  return { known: false, kind: 'contract without published source' };
}

const text = (h) => {
  if (!h || h === '0x') return null;
  const b = Buffer.from(h.slice(2), 'hex');
  const s = (b.length >= 96 ? b.subarray(64, 64 + Number(BigInt(`0x${b.subarray(32, 64).toString('hex')}`) & 0xffn)) : b).toString('utf8').replace(/\0/g, '').trim();
  return /^[\x20-\x7e]{1,40}$/.test(s) ? s.replaceAll('|', '/') : null;
};

/// kindsOf(addresses) -> Map of address to { known, kind }, read once and kept in the cache folder. Published sources come from Sourcify.
export function kinds(chain, rpc, block) {
  const cache = new Cache('kinds');
  const same = (code) => Cache.key(['same code', chain, code]);
  const look = async (a) => {
    const k = Cache.key(['contract', chain, a]);
    if (cache.has(k)) return cache.get(k);
    const code = await rpc.request('eth_getCode', [a, hex(block)]);
    const v = { size: (code.length - 2) / 2, symbol: null, name: null, code: null };
    if (v.size > 23) {
      v.code = createHash('sha256').update(shape(code)).digest('hex').slice(0, 32);
      v.symbol = text(await rpc.request('eth_call', [{ to: a, data: SYMBOL }, hex(block)]).catch(() => null));
      v.name = await published(chains[chain].chainId, a);
    }
    if (v.name && judge(v).known && !v.symbol && !cache.has(same(v.code))) cache.set(same(v.code), v.name);
    cache.set(k, v);
    return v;
  };
  return async (list) => {
    const seen = new Map();
    await pool([...new Set(list)].sort(), 5, async (a) => seen.set(a, await look(a)));
    return new Map([...seen].map(([a, v]) => [a, judge({ ...v, twin: v.code && cache.has(same(v.code)) ? cache.get(same(v.code)) : null })]));
  };
}

async function published(id, a) {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://sourcify.dev/server/v2/contract/${id}/${a}?fields=compilation`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r?.status === 404) return null;
    if (r?.ok) return (await r.json()).compilation?.name ?? null;
    if (i === 5) throw new Error('Sourcify does not answer');
    await sleep(1000 * 2 ** i);
  }
}
