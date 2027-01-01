import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOST, createMeter } from '../tools/rpc-meter.js';

const open = [];
after(() => open.forEach((s) => s.close()));
const listen = (s) => new Promise((r) => { open.push(s); s.listen(0, HOST, () => r(`http://${HOST}:${s.address().port}`)); });

/// A node that gives the same answer to everything, and a meter in front of it.
async function setup(answer, { dir = mkdtempSync(join(tmpdir(), 'meter-')), ...more } = {}) {
  let asked = 0;
  const node = await listen(createServer((req, res) => { req.resume(); req.on('end', () => { asked++; const a = typeof answer === 'function' ? answer(asked) : answer; res.statusCode = a.status ?? 200; res.end(a.raw ?? JSON.stringify(a.body ?? a)); }); }));
  const secret = `${node}/v2/SECRETKEY`;
  const meter = await listen(createMeter({ urls: { base: secret }, dir, pause: 1, ...more }));
  const send = async (method, params) => (await fetch(`${meter}/base`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  const file = join(dir, 'answers.jsonl');
  return { send, meter, dir, secret, asked: () => asked, kept: () => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0) };
}
const A = '0x498581fF718922c3f8e6A244956aF099B2652b2b';

test('a state read without a block is refused, never sent and never kept', async () => {
  const m = await setup({ result: '0x01' });
  for (const [method, params] of [['eth_getBalance', [A]], ['eth_getCode', [A]], ['eth_getTransactionCount', [A]], ['eth_call', [{ to: A }]], ['eth_getAccountInfo', [A]], ['eth_getStorageAt', [A, '0x0']], ['eth_getProof', [A, []]], ['eth_call', [{ to: A }, null]], ['eth_getCode', undefined]]) {
    assert.match((await m.send(method, params)).error.message, /without a block parameter means "latest"/, method);
  }
  assert.equal(m.asked(), 0);
  assert.equal(m.kept(), 0);
});

test('"latest" and its relatives are passed on and never kept', async () => {
  const m = await setup({ result: '0x01' });
  for (const tag of ['latest', 'pending', 'safe', 'finalized', 'earliest']) for (let i = 0; i < 2; i++) assert.equal((await m.send('eth_getCode', [A, tag])).result, '0x01');
  assert.equal(m.asked(), 10);
  assert.equal(m.kept(), 0);
});

test('an answer at a named block is asked for once', async () => {
  const m = await setup({ result: '0x01' });
  for (let i = 0; i < 3; i++) assert.equal((await m.send('eth_getStorageAt', [A, '0x0', '0x4a244d4'])).result, '0x01');
  assert.equal(m.asked(), 1);
  assert.equal(m.kept(), 1);
});

test('null, errors and "not found" are never kept', async () => {
  for (const [answer, method, params] of [
    [{ result: null }, 'eth_getBlockByNumber', ['0x4a244d4', false]],
    [{ error: { code: -32000, message: 'header not found' } }, 'eth_getBalance', [A, '0x4a244d4']],
    [{ error: { code: 3, message: 'execution reverted', data: '0x12' } }, 'eth_call', [{ to: A }, '0x4a244d4']],
    [{}, 'eth_getCode', [A, '0x4a244d4']],
    [{ status: 404, body: { result: '0x01' } }, 'eth_getCode', [A, '0x4a244d4']],
  ]) {
    const m = await setup(answer);
    for (let i = 0; i < 2; i++) assert.notEqual((await m.send(method, params)).result, '0x01');
    assert.equal(m.asked(), 2);
    assert.equal(m.kept(), 0);
  }
});

test('a line in the file that breaks the rules is not used', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-'));
  const line = (method, params, v) => JSON.stringify({ q: JSON.stringify(['base', method, params]), v });
  writeFileSync(join(dir, 'answers.jsonl'), `${[line('eth_getCode', [A], '0xbad'), line('eth_getCode', [A, 'latest'], '0xbad'), line('eth_getCode', [A, '0x1'], null), line('eth_getCode', [A, '0x2'], '0x02')].join('\n')}\n`);
  const m = await setup({ result: '0x01' }, { dir });
  assert.equal((await (await fetch(m.meter)).json()).cached, 1);
  assert.equal((await m.send('eth_getCode', [A, 'latest'])).result, '0x01');
  assert.equal((await m.send('eth_getCode', [A, '0x2'])).result, '0x02');
});

test('the URL is in no answer, also when the node repeats it', async () => {
  let m;
  m = await setup(() => ({ error: { code: -1, message: `bad key in ${m.secret}`, data: m.secret } }));
  assert.doesNotMatch(JSON.stringify(await m.send('eth_getCode', [A, '0x1'])), /SECRETKEY|http/);
});

test('stops at the limit, retries included', async () => {
  const m = await setup({ status: 429, body: {} }, { limit: 60 });
  assert.match((await m.send('eth_getCode', [A, '0x1'])).error.message, /limit of 60 CU/);
  assert.equal(m.asked(), 3);
});

test('its files cannot be inside the repository, and it listens on loopback only', () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  assert.throws(() => createMeter({ urls: {}, dir: join(repo, 'engine', 'cache') }), /outside the repository/);
  assert.throws(() => createMeter({ urls: {}, dir: repo }), /outside the repository/);
  assert.match(HOST, /^127\./);
});

test('an answer that is cut short with status 200 is asked again, counted, and never kept', async () => {
  const m = await setup((n) => (n < 3 ? { raw: '{"jsonrpc":"2.0","id":1,"resu' } : { result: '0x01' }));
  assert.equal((await m.send('eth_getCode', [A, '0x4a244d4'])).result, '0x01');
  assert.equal(m.asked(), 3);
  assert.equal(m.kept(), 1);
  assert.equal((await (await fetch(m.meter)).json()).total, 60);
  const never = await setup({ raw: '' });
  assert.ok((await never.send('eth_getCode', [A, '0x4a244d4'])).error);
  assert.equal(never.asked(), 7);
  assert.equal(never.kept(), 0);
});
