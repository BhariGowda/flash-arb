// Long-tail support: find candidate tokens, then reject the ones that tax or block transfers.
import { decodeFunctionResult, encodeFunctionData, isAddress, parseAbi } from 'viem';

// Runtime code of contracts/Probe.sol. It is only ever injected into a simulated eth_call, never deployed.
const PROBE = '0x608060405234801561001057600080fd5b50600436106100365760003560e01c80630779afe61461003b5780638892170a14610050575b600080fd5b61004e6100493660046103f3565b61007c565b005b61006361005e3660046103f3565b61018b565b6040805192835260208301919091520160405180910390f35b6040516001600160a01b03838116602483015260448201839052600091829186169060640160408051601f198184030181529181526020820180516001600160e01b031663a9059cbb60e01b179052516100d6919061042f565b6000604051808303816000865af19150503d8060008114610113576040519150601f19603f3d011682016040523d82523d6000602084013e610118565b606091505b5091509150818015610142575080511580610142575080806020019051810190610142919061045e565b6101845760405162461bcd60e51b815260206004820152600f60248201526e1d1c985b9cd9995c8819985a5b1959608a1b604482015260640160405180910390fd5b5050505050565b6040516370a0823160e01b81526001600160a01b03838116600483015260009182918291908716906370a0823190602401602060405180830381865afa1580156101d9573d6000803e3d6000fd5b505050506040513d601f19601f820116820180604052508101906101fd9190610487565b905061020a86868661007c565b6040516370a0823160e01b81526001600160a01b0386811660048301528291908816906370a0823190602401602060405180830381865afa158015610253573d6000803e3d6000fd5b505050506040513d601f19601f820116820180604052508101906102779190610487565b61028191906104a0565b6040516370a0823160e01b81523060048201529093506001600160a01b038716906370a0823190602401602060405180830381865afa1580156102c8573d6000803e3d6000fd5b505050506040513d601f19601f820116820180604052508101906102ec9190610487565b6040516303bcd7f360e11b81526001600160a01b0388811660048301523060248301526044820186905291925090861690630779afe690606401600060405180830381600087803b15801561034057600080fd5b505af1158015610354573d6000803e3d6000fd5b50506040516370a0823160e01b81523060048201528392506001600160a01b03891691506370a0823190602401602060405180830381865afa15801561039e573d6000803e3d6000fd5b505050506040513d601f19601f820116820180604052508101906103c29190610487565b6103cc91906104a0565b915050935093915050565b80356001600160a01b03811681146103ee57600080fd5b919050565b60008060006060848603121561040857600080fd5b610411846103d7565b925061041f602085016103d7565b9150604084013590509250925092565b6000825160005b818110156104505760208186018101518583015201610436565b506000920191825250919050565b60006020828403121561047057600080fd5b8151801515811461048057600080fd5b9392505050565b60006020828403121561049957600080fd5b5051919050565b818103818111156104c157634e487b7160e01b600052601160045260246000fd5b9291505056fea164736f6c634300081c000a';
const PEER = '0x00000000000000000000000000000000a7b17a6e';
const probeAbi = parseAbi(['function run(address,address,uint256) returns (uint256, uint256)']);

// Token names are written by strangers. Keep plain characters only, so they cannot mess with the terminal.
export const safeSymbol = (s) => String(s ?? '').replace(/[^\w.$+-]/g, '').slice(0, 14) || 'token';

/// Active but not huge pools from DexPaprika's free API (first page of each query).
export async function findTokens(network, { minLiquidityUsd, maxVolumeUsd, minVolumeUsd }) {
  const base = process.env.PAPRIKA_URL || 'https://api.dexpaprika.com';
  const found = new Map();
  for (const order of ['volume_usd_24h', 'txns_24h', 'liquidity_usd']) {
    const q = new URLSearchParams({
      limit: '100', order_by: order, sort: 'desc',
      liquidity_usd_min: String(minLiquidityUsd), volume_usd_24h_min: String(minVolumeUsd), volume_usd_24h_max: String(maxVolumeUsd),
    });
    const res = await fetch(`${base}/networks/${network}/pools/search?${q}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`DexPaprika answered HTTP ${res.status} for ${network}`);
    const body = await res.json();
    if (!Array.isArray(body.results)) throw new Error('DexPaprika changed its response format');
    for (const pool of body.results) for (const t of pool.tokens || []) {
      const a = String(t.id || t.address || '').toLowerCase();
      if (!isAddress(a) || /^0x0+$/.test(a)) continue;
      found.set(a, Math.max(found.get(a) || 0, Number(pool.volume_usd_24h) || 0));
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return [...found].sort((x, y) => y[1] - x[1]).map(([a]) => a);
}

/// Simulates holder -> wallet -> holder with the real token code. Returns '' when every unit arrives both ways.
export async function transferProblem(send, token, holder, balance) {
  const amount = balance / 1000n;
  if (amount === 0n) return 'balance too small to test';
  const data = encodeFunctionData({ abi: probeAbi, functionName: 'run', args: [token, PEER, amount] });
  let res;
  try {
    res = await send({ to: holder, data, stateOverride: [{ address: holder, code: PROBE }, { address: PEER, code: PROBE }] });
  } catch (e) {
    if (/revert/i.test(`${e?.shortMessage} ${e?.details} ${e?.message}`)) return 'transfer reverts';
    throw e;
  }
  const [got, back] = decodeFunctionResult({ abi: probeAbi, functionName: 'run', data: res.data });
  if (got < amount) return `takes ${(100 - Number((got * 10_000n) / amount) / 100).toFixed(2)}% when bought`;
  if (back < got) return `takes ${(100 - Number((back * 10_000n) / got) / 100).toFixed(2)}% when sold`;
  return '';
}
