import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chart } from '../chart.js';
import { readAll, readData } from '../open-data.js';
import { cells, compare, GAP_COLUMNS, gapRows, gapTotals, leaks, LIQUIDATION_COLUMNS, liquidationRows, parseCsv, section, toCsv, winnable } from '../tables.js';

const T = Date.UTC(2026, 11, 31, 15);
const gap = (o) => ({ type: 'gap', t: new Date(T).toISOString(), chain: 'base-tail', route: 'USDC>ABC.1234|aero-1>uni-v3-100', token: '0xAA', buy: '0xB1', sell: '0xB2', openBlock: 1, lifetimeBlocks: 10, reactionBlocks: 3, sizeUsd: 25, netUsd: 1, netAtReaction: -1, ...o });
const lost = { sizeUsd: undefined, netUsd: undefined, netAtReaction: undefined, reactionBlocks: undefined };
const event = (o) => ({ tx: '0x1', logIndex: 1, block: 5, ts: Date.UTC(2026, 10, 20) / 1000, market: '0xm', pair: 'A/B/USDC', collateral: '0xc', liquidator: '0xl', self: false, stock: false, repaidUsd: 100, bonusUsd: 5, gasUsd: 1, netUsd: 4, seenUsd: 3, held: 0.5, delay: 0, capped: false, trigger: 'oracle', bidUsd: 0, ...o });
const how = { kept: (x) => x.seenUsd, crash: (ts) => ts === 0 };

test('text with commas, quotes and line breaks survives a round trip, and a cut file is refused', () => {
  const rows = [{ a: 'x,"y"', b: 'two\nlines' }, { a: '', b: '0' }];
  assert.deepEqual(parseCsv(toCsv(['a', 'b'], rows)), rows);
  assert.throws(() => parseCsv('a,b\n1'), /cut off/);
  assert.throws(() => parseCsv('a,b\n1\n'), /1 values/);
  assert.throws(() => toCsv(['a', 'c'], rows), /no column c/);
});
test('a gap without a price is empty with a reason, never zero', () => {
  const [r] = gapRows('run4', [gap({ ...lost, skipped: 'rpc error' }), gap({ ...lost, skipped: 'rpc error', lifetimeBlocks: 2 })]);
  assert.deepEqual([r.size_usd, r.paper_profit_usd, r.reachable_profit_usd, r.profit_when_quoted_usd, r.reaction_blocks], ['', '', '', '', '']);
  assert.deepEqual([r.no_price_reason, r.routes, r.routes_with_rpc_error, r.lifetime_blocks], ['rpc error', 2, 2, 10]);
});
test('routes of one gap become one row with the best route, and a real zero stays zero', () => {
  const [r, ...more] = gapRows('run3', [gap({ netUsd: -0.5 }), gap({ netUsd: 2, route: 'USDG>A>B|uni-v2>aero-50', session: 'extended', netAtReaction: 0 }), { type: 'hb' }]);
  assert.equal(more.length, 0);
  assert.deepEqual([r.loan, r.token, r.buy_dex, r.sell_dex, r.stock_token, r.market_session], ['USDG', 'A>B', 'uni-v2', 'aero-50', 'yes', 'extended']);
  assert.deepEqual([r.paper_profit_usd, r.reachable_profit_usd, r.profit_when_quoted_usd, r.no_price_reason], ['2', '2', '0', '']);
});
test('unknown values of a liquidation stay empty and self-liquidations are left out', () => {
  const [a, b, ...more] = liquidationRows({ chain: 'ethereum', events: [event({ block: 9, trigger: 'unknown', payUsd: null, bidUsd: 7, repaidUsd: null, bonusUsd: null, seenUsd: null, netUsd: null, ts: 0 }), event({ payUsd: 0 }), event({ self: true })] }, how);
  assert.equal(more.length, 0);
  assert.deepEqual([a.collateral, a.loan, a.payment_type, a.payment_usd, a.kept_usd, a.kept_unsold_usd, a.calm, a.profitable_delay_blocks], ['A/B', 'USDC', 'builder', '0', '3', '1.5', 'yes', '']);
  assert.deepEqual([b.trigger, b.payment_usd, b.repaid_usd, b.bonus_usd, b.kept_usd, b.kept_unsold_usd, b.quote_profit_usd, b.calm], ['', '', '', '', '', '', '', 'no']);
});
test('winnable drops the largest event and follows the delay of the chain', () => {
  const rows = parseCsv(toCsv(LIQUIDATION_COLUMNS, liquidationRows({ chain: 'base', events: [event({ delay: 3, netUsd: 10, paidDelay: 0, paidNet: 1 }), event({ delay: 4, netUsd: 6, paidDelay: 4, paidNet: 5 }), event({ delay: 2, netUsd: 99 })] }, how)));
  assert.deepEqual(winnable(rows, 60, false), { n: 2, month: 8, without: 3 });
  assert.deepEqual(winnable(rows, 60, true), { n: 1, month: 2.5, without: 0 });
});
test('report tables are read by heading and label', () => {
  const doc = '## A\n| x | 1 |\n### A1\n| y | **2** |\n## B\n| x | 3 |';
  assert.deepEqual(cells(section(doc, '## A'), 'y'), ['y', '2']);
  assert.deepEqual(cells(section(doc, '## B'), 'x'), ['x', '3']);
  assert.throws(() => cells(section(doc, '## B'), 'y'), /no row/);
  assert.throws(() => section(doc, '## C'), /no section/);
});
test('keys, URLs and local paths are counted', () => {
  assert.deepEqual(leaks('wss://a.example.io/v2/x /home/me api_key me@site.com'), { urls: 1, hosts: 2, 'local paths': 1, 'key words': 1, emails: 1 });
});

test('the published files are complete, hold nothing private, and add up to the reports', () => {
  const all = readAll();
  assert.deepEqual([Object.keys(all.gaps[0]), Object.keys(all.liquidations[0])], [GAP_COLUMNS, LIQUIDATION_COLUMNS]);
  for (const name of ['arbitrage-gaps', 'liquidations']) assert.deepEqual(Object.values(leaks(readData(name))), [0, 0, 0, 0, 0]);
  for (const r of all.gaps) assert.equal(r.paper_profit_usd === '', r.no_price_reason !== '');
  assert.equal(new Set(all.liquidations.map((r) => `${r.chain}|${r.tx}|${r.log_index}`)).size, all.liquidations.length);
  const rows = compare(all);
  assert.ok(rows.length > 150);
  assert.deepEqual(rows.filter(([, a, b]) => a !== b), []);
});
test('the chart in docs is drawn from the published file, and the README describes it', () => {
  const { svg, alt } = chart(gapTotals(parseCsv(readData('arbitrage-gaps'))));
  assert.equal(readFileSync(new URL('../../docs/arbitrage-chart.svg', import.meta.url), 'utf8'), svg);
  assert.ok(readFileSync(new URL('../../README.md', import.meta.url), 'utf8').includes(`![${alt}](docs/arbitrage-chart.svg)`));
});
