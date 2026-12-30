// Step 2: which markets are left out, and why. The rules work on facts that oracles.js reads from the chain.
import { toFunctionSelector } from 'viem';

// Functions that let one account decide the price, or swap the contract that decides it.
const SETTERS = ['setPrice(uint256)', 'setPrice(int256)', 'setAnswer(int256)', 'updateAnswer(int256)', 'set(uint256)', 'set(int256)', 'setKnob(uint256)', 'setBasePrice(uint256)', 'arm(uint256)', 'lower(uint256)',
  'setDelegate(address)', 'updateSharePrice(address,uint256)', 'updatePrice(uint256)', 'setValue(uint256)', 'setRate(uint256)', 'configureOracle(address,address,address)'];
export const SETTER = Object.fromEntries(SETTERS.map((s) => [toFunctionSelector(s).slice(2), s]));
const SPOT = { '3850c7bd': 'slot0', '0902f1ac': 'getReserves', c815641c: 'getSlot0', '1e2eaeaf': 'extsload', f140a35a: 'getAmountOut' };
const AVERAGE = { '883bdbfd': 'observe', '5909c0d5': 'price0CumulativeLast', '5a3d5493': 'price1CumulativeLast' };
const RATE = { '07a2d13a': 'convertToAssets' };
const has = (code, table) => Object.entries(table).filter(([sel]) => code.includes(`63${sel}`)).map(([, name]) => name);

/// Facts about one contract, from its bytecode.
export const readCode = (code) => ({ size: (code.length - 2) / 2, setters: has(code, SETTER), spot: has(code, SPOT), average: has(code, AVERAGE), rate: has(code, RATE).length > 0 });

/// oracle: { address, self, reads: [{ address, setters, spot, average, rate, isPool, isToken, feedOwnerOk }] }. address is lowercase.
/// Returns null when the market stays in, otherwise { why, detail }.
export function exclusion({ loan, genuineLoans, oracle, reviewed = {} }) {
  if (!genuineLoans.has(loan.toLowerCase())) return { why: 'fake or unverified loan token', detail: loan };
  if (!oracle) return { why: 'no oracle', detail: '' };
  const said = reviewed[oracle.address];
  if (said) return said.keep ? null : { why: said.why, detail: said.detail };
  const all = [oracle.self, ...oracle.reads];
  const setter = all.find((x) => !x.isPool && !x.isToken && x.setters.length);
  if (setter) return { why: 'owner-settable price', detail: `${setter.address} has ${setter.setters.join(', ')}` };
  const foreign = oracle.reads.find((x) => x.feedOwnerOk === false);
  if (foreign) return { why: 'owner-settable price', detail: `feed ${foreign.address} looks like Chainlink but is not run by Chainlink` };
  // A pool that is read through an average is fine. A pool read through its current state is not.
  const reader = all.filter((x) => !x.isPool && !x.isToken);
  const readsPool = oracle.reads.some((x) => x.isPool) || reader.some((x) => x.spot.length);
  if (readsPool && !reader.some((x) => x.average.length)) return { why: 'DEX spot price', detail: `${reader.find((x) => x.spot.length)?.address ?? oracle.address} reads a pool's current state` };
  if (!oracle.reads.some((x) => (!x.isToken || x.rate) && x.address !== oracle.address)) return { why: 'owner-settable price', detail: 'no outside price source found, so the price is stored, fixed or configured in the oracle itself' };
  return null;
}

/// The borrower liquidating their own position, directly or through a contract they call.
export const isSelf = ({ borrower, liquidator, from }) => {
  const b = borrower.toLowerCase();
  return b === liquidator.toLowerCase() || (!!from && b === from.toLowerCase());
};
