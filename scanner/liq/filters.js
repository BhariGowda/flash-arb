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

export const WHY = {
  loan: 'loan token not verified by our rule', none: 'no oracle', spot: 'DEX spot price',
  owner: 'an owner or role can change the price or its source', fixed: 'fixed price or no outside source found', unclear: 'unclear whether anyone can change the price',
};

/// Contracts behind a price that have a function to change it, or that look like Chainlink and are not. Pools and tokens are left out:
/// a function such as setDelegate(address) of a token names a voter or a bridge endpoint and does not touch a price.
export const suspectsOf = (oracle) => {
  const all = [oracle.self, ...oracle.reads].filter((x, i, l) => l.findIndex((y) => y.address === x.address) === i);
  const setters = all.filter((x) => !x.isPool && !x.isToken && x.setters.length);
  return setters.length ? setters : oracle.reads.filter((x) => x.feedOwnerOk === false);
};

/// oracle: { address, self, reads: [{ address, setters, spot, average, rate, isPool, isToken, feedOwnerOk }] }. address is lowercase.
/// control: contract -> what simulate() in control.js found, or { by } when its published source names who may change the price.
/// Returns null when the market stays in, otherwise { why, detail }. A function with a telling name leaves a market out, and
/// control only decides which of the three reasons it gets.
export function exclusion({ loan, genuineLoans, oracle, reviewed = {}, control = new Map() }) {
  if (!genuineLoans.has(loan.toLowerCase())) return { why: WHY.loan, detail: loan };
  if (!oracle) return { why: WHY.none, detail: '' };
  const said = reviewed[oracle.address];
  if (said) return said.keep ? null : { why: said.why, detail: said.detail };
  const all = [oracle.self, ...oracle.reads];
  const outside = oracle.reads.some((x) => (!x.isToken || x.rate) && x.address !== oracle.address);
  const suspects = suspectsOf(oracle);
  if (suspects.length) {
    const found = suspects.map((x) => [x, control.get(x.address)]);
    const what = (x) => (x.setters.length ? `${x.address} has ${x.setters.join(', ')}` : `feed ${x.address} looks like Chainlink but is not run by Chainlink`);
    for (const [x, c] of found) {
      if (c?.by) return { why: WHY.owner, detail: `${what(x)}. By its published source ${c.by}` };
      if (c?.who) return { why: WHY.owner, detail: `${what(x)}. A simulated ${c.setter} from ${c.role === 'anyone' ? 'any address' : `${c.who} (${c.role})`} changed price()${c.proxy ? `, called through the proxy ${c.proxy}` : ''}${c.how === 'delay' ? ', not at once but after a delay' : c.how === 'morpho' ? `, in the answer Morpho gets${c.sender ? ` in a transaction from ${c.sender}` : ''}` : ''}` };
    }
    const [x, c] = found[0];
    const end = c?.burned ? `. Only ${c.burned} may call it, and nobody has its key` : c?.accepted?.length ? `. A simulated ${c.accepted.join(', ')} went through and price() stayed the same` : '. No simulated call changed price()';
    // A setter that somebody can call without a visible effect leaves the question open, whether or not there is an outside source.
    return { why: outside || c?.accepted?.length ? WHY.unclear : WHY.fixed, detail: `${what(x)}${end}` };
  }
  // A pool that is read through an average is fine. A pool read through its current state is not.
  const reader = all.filter((x) => !x.isPool && !x.isToken);
  const readsPool = oracle.reads.some((x) => x.isPool) || reader.some((x) => x.spot.length);
  if (readsPool && !reader.some((x) => x.average.length)) return { why: WHY.spot, detail: `${reader.find((x) => x.spot.length)?.address ?? oracle.address} reads a pool's current state` };
  if (!outside) return { why: WHY.fixed, detail: 'no outside price source found, so the price is stored, fixed or configured in the oracle itself' };
  return null;
}

/// The borrower liquidating their own position, directly or through a contract they call.
export const isSelf = ({ borrower, liquidator, from }) => {
  const b = borrower.toLowerCase();
  return b === liquidator.toLowerCase() || (!!from && b === from.toLowerCase());
};
