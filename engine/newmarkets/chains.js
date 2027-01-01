// Where everything is and which blocks are read. The window blocks are the ones of the published studies.
// Euler's addresses come from its official repository, euler-xyz/euler-interfaces, addresses/<chain id>/CoreAddresses.json at commit 5f9bacae.
import { random } from './calc.js';
import { chunks } from './scan.js';

export const WINDOW = { from: '2026-10-31T18:00:00Z', to: '2026-12-30T18:00:00Z', crash: ['2026-12-03', '2026-12-04', '2026-12-05'] };
export const CHAINS = {
  ethereum: { name: 'Ethereum', id: 1, first: 26_314_395, last: 26_744_763, wait: 1, morpho: '0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb', euler: '0x29a56a1b8214d9cf7c5561811750d5cbdb45cc8e', evc: '0x0c9a3dd6b8f28529d72d7f9ce918d493519ee383' },
  base: { name: 'Base', id: 8453, first: 53_340_127, last: 77_316_121, wait: 3, morpho: '0xbbbbbbbbbb9cc5e90e3b3af64bdaf62c37eeffcb', euler: '0x7f321498a801a191a93c840750ed637149ddf8d0', evc: '0x5301c7dd20bd945d2013b48ed0dee3a284ca8989' },
  robinhood: { name: 'Robinhood Chain', id: 4663, first: 102_744_124, last: 149_950_498, wait: 5, morpho: '0x9d53d5e3bd5e8d4cbfa6db1ca238aea02e651010' },
};

/// The scans of a chain. what names the kinds of events that the scan would have seen in its range.
/// On Base one scan reads Morpho and Euler together, because the public node gives only 10,000 blocks at a time there.
export function plan(chain, { deployed }) {
  const c = CHAINS[chain];
  if (chain === 'robinhood') return [{ endpoint: 'robinhood.official', size: 10_000_000, from: deployed.morpho, to: c.last, address: [c.morpho], what: ['market'] }];
  if (chain === 'ethereum') return [
    { endpoint: 'ethereum.nownodes', size: 1_000_000, from: deployed.morpho, to: c.last, address: [c.morpho, c.euler], what: ['market', 'vault'] },
    { endpoint: 'ethereum.nownodes', size: 100_000, from: c.first, to: c.last, what: ['eulerLiquidate'] },
  ];
  return [
    { endpoint: 'base.tenderly', size: 10_000, from: deployed.morpho, to: OLD_BASE.last, address: [c.morpho, c.euler], what: ['market', 'vault'], only: oldBaseParts(deployed.morpho) },
    { endpoint: 'base.tenderly', size: 10_000, from: OLD_BASE.last + 1, to: c.last, what: ['market', 'vault', 'eulerLiquidate'] },
  ];
}

/// Base before 30 days before the window. It takes 3,807 requests, and the limit of this study did not reach for all of them. The plan was the newest
/// part without a gap and then chunks in a random order, to check a second source against. The budget ended before the plan did, so the newest part has
/// two gaps as well: 51,447,148 to 51,457,147 and 51,517,148 to 52,039,999. What was not read is NOT CHECKED and is listed in census.json.
export const OLD_BASE = { last: 52_039_999, newest: 264, random: 1600, seed: 20_270_101 };
export function oldBaseParts(from) {
  const all = chunks(from, OLD_BASE.last, 10_000);
  const older = all.slice(0, all.length - OLD_BASE.newest);
  const rnd = random(OLD_BASE.seed);
  for (let i = older.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [older[i], older[k]] = [older[k], older[i]]; }
  return [...all.slice(all.length - OLD_BASE.newest), ...older.slice(0, OLD_BASE.random)].sort((a, b) => a[0] - b[0]);
}
