// What is an address that several liquidators pay into? A vault token, a router or a fee contract is known and is not the winner's.
// A plain wallet, a Safe or a contract nobody published can belong to the winner or not, so it stays unclear.
import { chains } from '../core.js';
import { Cache, hex } from './rpc.js';

const SYMBOL = '0x95d89b41';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WALLET = /safe|wallet|account|multisig/i; // the contract is somebody's wallet
const BLANK = /^(erc1967|transparentupgradeable|adminupgradeability|beacon|minimal|upgradeable)?proxy$/i; // says nothing about what is behind it

/// code, symbol and published source name -> { known, kind }.
export function judge({ code, symbol, name }) {
  if (code.length <= 48) return { known: false, kind: 'plain wallet' };
  if (name && WALLET.test(name)) return { known: false, kind: `wallet contract (${name})` };
  if (symbol) return { known: true, kind: `token or vault ${symbol}` };
  if (name && !BLANK.test(name)) return { known: true, kind: `contract ${name}` };
  return { known: false, kind: 'contract without published source' };
}

const text = (h) => {
  if (!h || h === '0x') return null;
  const b = Buffer.from(h.slice(2), 'hex');
  const s = (b.length >= 96 ? b.subarray(64, 64 + Number(BigInt(`0x${b.subarray(32, 64).toString('hex')}`) & 0xffn)) : b).toString('utf8').replace(/\0/g, '');
  return /^[\x20-\x7e]{1,40}$/.test(s) ? s.replaceAll('|', '/') : null;
};

/// kindOf(address), read once and kept in the cache folder. Published sources come from Sourcify.
export function kinds(chain, rpc, block) {
  const cache = new Cache('kinds');
  const asked = new Map();
  const look = async (a) => {
    const k = Cache.key(['kind', chain, a]);
    if (!cache.has(k)) {
      const code = await rpc.request('eth_getCode', [a, hex(block)]);
      let [symbol, name] = [null, null];
      if (code.length > 48) {
        symbol = text(await rpc.request('eth_call', [{ to: a, data: SYMBOL }, hex(block)]).catch(() => null));
        for (let i = 0; ; i++) {
          const r = await fetch(`https://sourcify.dev/server/v2/contract/${chains[chain].chainId}/${a}?fields=compilation`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
          if (r?.status === 404) break;
          if (r?.ok) { name = (await r.json()).compilation?.name ?? null; break; }
          if (i === 5) throw new Error('Sourcify does not answer');
          await sleep(1000 * 2 ** i);
        }
      }
      cache.set(k, { code: `0x${'0'.repeat(code.length - 2)}`, symbol, name }); // only the size of the code matters
    }
    return judge(cache.get(k));
  };
  return (a) => { if (!asked.has(a)) asked.set(a, look(a)); return asked.get(a); };
}
