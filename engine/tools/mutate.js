// Takes one safety check out of src/engine/FlashEngine.sol at a time and looks whether a test notices.
//
//   node engine/tools/mutate.js                 # the full run, writes engine/mutants.json
//   node engine/tools/mutate.js --merge id...   # the same for these, and puts them into the file
//   node engine/tools/mutate.js --quick [id]    # only the intended tests, no suite before each mutant, writes nothing
//   BASE_RPC_URL=http://127.0.0.2:8546/base node engine/tools/mutate.js --fork
//                                               # the short list `onFork` against the real contracts, through the meter
//
// Works in clean clones of HEAD outside the repository, without an RPC URL. In a full run the original must pass its
// whole RPC-free suite in the same clone before each mutant. Then the intended test runs. If it fails in the expected
// way the mutant is killed. If not, the whole suite runs: all passed means surviving, anything else is not verified.
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mutants, onFork } from './mutants-list.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = 'src/engine/FlashEngine.sol';
const WORKERS = Number(process.env.WORKERS || 4);
const quick = process.argv.includes('--quick');
const merge = process.argv.includes('--merge');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const fork = process.argv.includes('--fork');
const METER = process.env.BASE_RPC_URL ?? '';
if (fork && !/^http:\/\/127\.0\.0\.2:/.test(METER)) throw new Error('--fork needs the meter, and BASE_RPC_URL set to it');
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8' }).trim();

if (git('status', '--porcelain', '--', 'src', 'test', 'engine/tools')) throw new Error('commit src, test and engine/tools first, the clones are made from HEAD');
const commit = git('rev-parse', 'HEAD');
const original = readFileSync(join(REPO, FILE), 'utf8');
const lineOf = (at) => original.slice(0, at).split('\n').length;

/// Each edit is [from, to] or [from, to, after]: the only place of `from`, or the first one behind the text `after`.
function apply(m) {
  const found = m.edits.map(([from, to, after]) => {
    const start = after ? original.indexOf(after) : 0;
    const at = start < 0 ? -1 : original.indexOf(from, start);
    if (at < 0 || (!after && original.indexOf(from, at + 1) >= 0)) throw new Error(`${m.id}: "${from}" is ${at < 0 ? 'missing' : 'not unique'}`);
    return { at, from, to };
  }).sort((x, y) => y.at - x.at);
  let text = original;
  for (const { at, from, to } of found) text = text.slice(0, at) + to + text.slice(at + from.length);
  const first = (s) => s.search(/\S/) < 0 ? 0 : s.search(/\S/);
  return { text, places: found.reverse().map((e) => ({ line: lineOf(e.at + first(e.from)), last: lineOf(e.at + e.from.length), from: e.from.trim(), to: e.to.trim() })) };
}
const ready = mutants.map((m) => ({ ...m, ...apply(m) }));
const real = onFork.map(([id, test, because]) => { const m = ready.find((x) => x.id === id); if (!m) throw new Error(`onFork: no mutant ${id}`); return { ...m, key: `${id} ${test}`, test, because }; });
if (new Set(ready.map((m) => m.id)).size !== ready.length) throw new Error('two mutants have the same id');

// No revert in the contract may be without a mutant.
original.split('\n').forEach((text, i) => {
  if (/\brevert [A-Z]/.test(text) && !ready.some((m) => m.places.some((p) => p.line <= i + 1 && i + 1 <= p.last))) throw new Error(`no mutant for line ${i + 1}: ${text.trim()}`);
});

function forge(dir, args) {
  return new Promise((done) => {
    execFile('forge', ['test', '--json', ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 240_000, env: { ...process.env, BASE_RPC_URL: fork ? METER : '', ETH_RPC_URL: '', FOUNDRY_DISABLE_NIGHTLY_WARNING: '1' } }, (e, stdout, stderr) => {
      if (e?.killed) return done({ error: 'timeout' });
      const json = stdout.split('\n').find((l) => l.startsWith('{"'));
      if (!json) return done({ error: `no result: ${short((stdout + stderr).replace(/\s+/g, ' ').trim())}` });
      const r = { passed: 0, skipped: 0, failed: [] };
      for (const [suite, { test_results }] of Object.entries(JSON.parse(json))) for (const [name, t] of Object.entries(test_results)) {
        if (t.status === 'Success') r.passed++;
        else if (t.status === 'Skipped') r.skipped++;
        else r.failed.push({ test: `${suite.split(':')[1]}.${name.replace(/\(.*/, '')}`, reason: t.reason ?? '' });
      }
      done(r);
    });
  });
}

// What happens without the check, from the way the intended test failed.
const { toFunctionSelector } = createRequire(new URL('../../scanner/package.json', import.meta.url))('viem');
const ERRORS = Object.fromEntries([...[...original.matchAll(/^    error (\w+)\((.*?)\);/gm)].map(([, n, a]) => `${n}(${a.split(',').map((x) => x.trim().split(' ')[0]).join(',')})`), 'CurrencyNotSettled()', 'PoolNotInitialized()', 'Error(string)'].map((e) => [toFunctionSelector(e), e.split('(')[0]]));
export function without(reason) {
  const other = /revert reason: 0x([0-9a-f]*) != /.exec(reason);
  if (other) return `still reverts, with ${other[1] ? (ERRORS[`0x${other[1].slice(0, 8)}`] ?? 'another error') : 'no reason'}`;
  if (/must revert|did not revert|must fail|must be rejected/.test(reason)) return 'goes through';
  if (/broke the trade/.test(reason)) return 'the attack gets through and breaks the trade';
  return 'a good trade fails, or a slot is left';
}

const short = (s) => (s.length > 200 ? `${s.slice(0, 200)}...` : s);
async function check(dir, m, baseline) {
  const write = (t) => writeFileSync(join(dir, FILE), t);
  const [contract, name] = m.test.split('.');
  if (!quick) {
    write(original);
    const b = await forge(dir, fork ? ['--match-contract', '^Real(Pools|Callbacks)Test$'] : []);
    if (b.error || b.failed.length || b.passed < (fork ? 28 : 50) || (fork && b.skipped)) return { group: 'not verified', note: `the original did not pass: ${b.error ?? JSON.stringify(b.failed)}` };
    baseline.push(b.passed);
  }
  write(m.text);
  const one = await forge(dir, ['--match-contract', `^${contract}$`, '--match-test', `^${name}\\(`]);
  if (one.error) return { group: 'not verified', note: one.error };
  if (one.passed + one.failed.length !== 1) return { group: 'not verified', note: 'the intended test does not exist' };
  const [f] = one.failed;
  if (f && m.because.test(f.reason)) return { group: 'killed', caughtBy: m.test, failure: short(f.reason), withoutTheCheck: without(f.reason) };
  if (f) return { group: 'not verified', note: `the intended test fails in another way: ${short(f.reason)}` };
  if (quick) return { group: 'not killed by the intended test' };
  if (fork) return { group: 'surviving', note: 'the intended test on the fork passes' };
  const all = await forge(dir, []);
  if (all.error) return { group: 'not verified', note: all.error };
  if (all.failed.length) return { group: 'not verified', note: `only other tests fail: ${short(JSON.stringify(all.failed))}` };
  return m.equivalent ? { group: 'equivalent', reason: m.equivalent } : { group: 'surviving', note: m.note ?? '' };
}

const queue = (fork ? real : ready.map((m) => ({ ...m, key: m.id }))).filter((m) => !only.length || only.includes(m.id));
const chosen = [...queue];
const results = new Map();
const baseline = [];
await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mutants-'));
  try {
    execFileSync('git', ['clone', '-q', '--no-hardlinks', REPO, dir]);
    cpSync(join(REPO, 'lib'), join(dir, 'lib'), { recursive: true });
    for (let m; (m = queue.shift());) {
      const r = await check(dir, m, baseline);
      results.set(m.key, r);
      console.log(`${String(results.size).padStart(3)} ${r.group.padEnd(12)} ${m.key}  ${r.failure ?? r.note ?? r.reason ?? ''}`.slice(0, 260));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));

const list = chosen.map((m) => ({ id: m.id, what: m.what, file: FILE, line: m.places[0].line, change: m.places.map(({ line, from, to }) => ({ line, from, to })), intendedTest: m.test, commit, ...results.get(m.key) }));
const count = (l) => l.reduce((c, x) => ({ ...c, [x.group]: (c[x.group] ?? 0) + 1 }), { killed: 0, surviving: 0, equivalent: 0, 'not verified': 0 });
const groups = (l) => l.reduce((c, x) => (x.withoutTheCheck ? { ...c, [x.withoutTheCheck.replace(/ with .*/, ' later')]: (c[x.withoutTheCheck.replace(/ with .*/, ' later')] ?? 0) + 1 } : c), {});
if (fork && !quick && !only.length) {
  const out = join(REPO, 'engine/mutants.json');
  const { fork: _, ...rest } = JSON.parse(readFileSync(out, 'utf8'));
  writeFileSync(out, `${JSON.stringify({ ...rest, fork: { rerun: 'node engine/tools/mutate.js --fork, with the meter', commit, runsOfBothForkSuites: baseline.length, fewestTestsPassed: Math.min(...baseline), counts: count(list), withoutTheCheck: groups(list), mutants: list.map(({ id, intendedTest, group, failure, note, withoutTheCheck }) => ({ id, intendedTest, group, failure, note, withoutTheCheck })) } }, null, 2)}\n`);
} else if (!fork && !quick && (merge || !only.length)) {
  const out = join(REPO, 'engine/mutants.json');
  const old = merge ? JSON.parse(readFileSync(out, 'utf8')) : { mutants: [] };
  const fresh = new Map(list.map((x) => [x.id, x]));
  const kept = new Map(old.mutants.map((x) => [x.id, x]));
  const all = ready.map((m) => fresh.get(m.id) ?? kept.get(m.id)).filter(Boolean);
  const missing = ready.filter((m) => !all.some((x) => x.id === m.id)).map((m) => m.id);
  const suites = [...(old.suiteRuns ?? []), { commit, runsOfTheWholeSuite: baseline.length, fewestTestsPassed: Math.min(...baseline) }];
  writeFileSync(out, `${JSON.stringify({ rerun: 'node engine/tools/mutate.js', suiteRuns: suites, counts: count(all), withoutTheCheck: groups(all), ...(missing.length && { missing }), mutants: all }, null, 2)}\n`);
  console.log('in the file:', count(all), missing.length ? `missing: ${missing}` : 'none missing');
}
console.log(count(list));
