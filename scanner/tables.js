// The open data in ../data: rows, CSV text, and the totals that can be computed again from the files. Pure code, no network, no files.
import { mergeGaps } from './gaps.js';
import { nyseSession } from './session.js';

const CHAIN = { base: 'Base', robinhood: 'Robinhood Chain', ethereum: 'Ethereum' };
const MIN_DELAY = { Ethereum: 1, Base: 3, 'Robinhood Chain': 5 };
const PAYMENT = { base: 'auction bid', robinhood: 'auction bid', ethereum: 'builder' };

export const GAP_COLUMNS = ['run', 'chain', 'time_utc', 'open_block', 'loan', 'token', 'token_address', 'buy_dex', 'buy_pool', 'sell_dex', 'sell_pool', 'routes', 'stock_token', 'market_session',
  'lifetime_blocks', 'reaction_blocks', 'size_usd', 'paper_profit_usd', 'reachable_profit_usd', 'profit_when_quoted_usd', 'no_price_reason', 'routes_with_rpc_error'];
export const LIQUIDATION_COLUMNS = ['chain', 'time_utc', 'block', 'tx', 'log_index', 'market_id', 'collateral', 'loan', 'collateral_address', 'stock_collateral', 'liquidator', 'repaid_usd', 'bonus_usd', 'delay_blocks', 'delay_is_minimum', 'trigger',
  'payment_type', 'payment_usd', 'gas_usd', 'kept_usd', 'kept_unsold_usd', 'quote_profit_usd', 'profitable_delay_blocks', 'profitable_delay_profit_usd', 'calm'];

const yes = (x) => (x ? 'yes' : 'no');
const none = (x) => x === null || x === undefined || x === '' || Number.isNaN(x);
/// Six decimals at most. Unknown stays empty and never turns into 0.
const num = (x) => (none(x) ? '' : String(+x.toFixed(6) || 0));

const quote = (v) => { const s = none(v) ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
export const toCsv = (columns, rows) => `${[columns, ...rows.map((r) => columns.map((c) => { if (!(c in r)) throw new Error(`no column ${c}`); return r[c]; }))].map((r) => r.map(quote).join(',')).join('\n')}\n`;

/// Reads what toCsv wrote. Every value comes back as text, and an empty one is unknown.
export function parseCsv(text) {
  const lines = [];
  let [row, cell, quoted] = [[], '', false];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') { row.push(cell); cell = ''; if (c === '\n') { lines.push(row); row = []; } } else cell += c;
  }
  if (quoted || cell || row.length) throw new Error('the file is cut off');
  const [head, ...rest] = lines;
  return rest.map((r) => { if (r.length !== head.length) throw new Error(`a row has ${r.length} values, not ${head.length}`); return Object.fromEntries(head.map((h, i) => [h, r[i]])); });
}

const gapKey = (r) => `${r.chain}|${r.openBlock}|${String(r.token).toLowerCase()}`;
/// One row per gap of one run, the same gaps the arbitrage report counts. rows are the saved lines of one chain.
export function gapRows(run, rows) {
  const raw = rows.filter((r) => r.type === 'gap');
  const errors = new Map();
  for (const r of raw) if (r.skipped === 'rpc error') errors.set(gapKey(r), (errors.get(gapKey(r)) ?? 0) + 1);
  return mergeGaps(raw).map((g) => {
    const [, loan, token, buy, sell] = g.route.match(/^([^>]*)>(.*)\|([^>|]*)>([^>|]*)$/);
    const priced = !none(g.netUsd);
    return {
      run, chain: CHAIN[g.chain.replace(/-tail$/, '')], time_utc: g.t, open_block: g.openBlock, loan, token, token_address: g.token, buy_dex: buy, buy_pool: g.buy, sell_dex: sell, sell_pool: g.sell, routes: g.routes,
      stock_token: yes(g.session), market_session: g.session ?? nyseSession(Date.parse(g.t)), lifetime_blocks: g.lifetimeBlocks, reaction_blocks: num(g.reactionBlocks), size_usd: num(g.sizeUsd),
      paper_profit_usd: num(g.netUsd), reachable_profit_usd: priced ? num(g.reachableNet) : '', profit_when_quoted_usd: num(g.netAtReaction), no_price_reason: priced ? '' : g.skipped ?? 'unknown', routes_with_rpc_error: errors.get(gapKey(g)) ?? 0,
    };
  });
}

/// One row per measured liquidation of one chain. kept and crash are keptUsd() and inCrash() of the study, so both use one definition.
export function liquidationRows(res, { kept, crash }) {
  return res.events.filter((x) => !x.self).sort((a, b) => a.block - b.block || a.logIndex - b.logIndex).map((x) => {
    const at = x.pair.lastIndexOf('/');
    const profit = kept(x);
    const pays = res.chain === 'ethereum' ? x.payUsd : x.bidUsd;
    return {
      chain: CHAIN[res.chain], time_utc: new Date(x.ts * 1000).toISOString().replace('.000', ''), block: x.block, tx: x.tx, log_index: x.logIndex, market_id: x.market, collateral: x.pair.slice(0, at), loan: x.pair.slice(at + 1), collateral_address: x.collateral,
      stock_collateral: yes(x.stock), liquidator: x.liquidator, repaid_usd: num(x.repaidUsd), bonus_usd: num(x.bonusUsd), delay_blocks: num(x.delay), delay_is_minimum: yes(x.capped), trigger: x.trigger === 'unknown' ? '' : x.trigger,
      payment_type: PAYMENT[res.chain], payment_usd: num(pays), gas_usd: num(x.gasUsd), kept_usd: num(profit), kept_unsold_usd: none(profit) || none(x.held) ? '' : num(profit * x.held),
      quote_profit_usd: num(x.netUsd), profitable_delay_blocks: num(x.paidDelay), profitable_delay_profit_usd: num(x.paidNet), calm: yes(!crash(x.ts)),
    };
  });
}

const val = (r, k) => (r[k] === '' ? null : Number(r[k]));
const sum = (rows, k) => rows.reduce((s, r) => s + (val(r, k) ?? 0), 0);
export const int = (x) => x.toLocaleString('en-US');
const cents = (x) => `$${x.toFixed(2)}`;
export const usd = (x) => { const a = Math.abs(x); return `${x < 0 ? '-' : ''}$${a >= 1000 ? int(Math.round(a)) : a.toFixed(2)}`; };
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

export function gapTotals(rows) {
  const paying = rows.filter((r) => val(r, 'paper_profit_usd') > 0);
  const open = rows.filter((r) => val(r, 'lifetime_blocks') > 0);
  return {
    gaps: rows.length, sameBlock: rows.length - open.length, open: open.length, paying: paying.length, paper: sum(paying, 'paper_profit_usd'), reachable: sum(rows, 'reachable_profit_usd'),
    stillPaid: paying.reduce((s, r) => s + Math.max(0, val(r, 'profit_when_quoted_usd')), 0), noSecondQuote: paying.filter((r) => r.profit_when_quoted_usd === '').length,
    rpcErrors: open.filter((r) => r.no_price_reason === 'rpc error').length, anyError: open.filter((r) => val(r, 'routes_with_rpc_error') > 0).length,
    reaction: median(rows.filter((r) => r.reaction_blocks !== '').map((r) => val(r, 'reaction_blocks'))),
  };
}

/// Dollars a month without the largest event. By the time it was possible, or by the time it paid.
export function winnable(rows, days, paid) {
  const min = MIN_DELAY[rows[0].chain];
  const first = rows.filter((r) => val(r, 'quote_profit_usd') > 0 && val(r, 'delay_blocks') >= min);
  const list = paid ? first.filter((r) => val(r, 'profitable_delay_blocks') >= min && val(r, 'profitable_delay_profit_usd') > 0) : first;
  const v = list.map((r) => val(r, paid ? 'profitable_delay_profit_usd' : 'quote_profit_usd'));
  return { n: v.length, month: (v.reduce((s, x) => s + x, 0) * 30) / days, without: ((v.reduce((s, x) => s + x, 0) - Math.max(0, ...v)) * 30) / days };
}

/// The text between a heading and the next one of the same level or higher.
export function section(doc, heading) {
  const lines = doc.split('\n');
  const from = lines.findIndex((l) => l.startsWith(heading));
  if (from < 0) throw new Error(`no section ${heading}`);
  const level = heading.match(/^#+/)[0].length;
  const to = lines.findIndex((l, i) => i > from && /^#+ /.test(l) && l.match(/^#+/)[0].length <= level);
  return lines.slice(from, to < 0 ? undefined : to).join('\n');
}
/// Cells of the first table row that starts with these labels, without bold marks.
export function cells(text, ...labels) {
  for (const l of text.split('\n')) {
    if (!l.startsWith('|')) continue;
    const c = l.slice(1, -1).split('|').map((x) => x.replaceAll('**', '').trim());
    if (labels.every((x, i) => c[i] === x)) return c;
  }
  throw new Error(`no row ${labels.join(', ')}`);
}

/// Every total that both the files and the reports have: [what, from the file, in the report].
export function compare({ gaps, liquidations, arb, liq, eth }) {
  const out = [];
  const add = (what, mine, report) => out.push([what, String(mine), String(report)]);

  // Arbitrage
  const results = section(arb, '## Results');
  const NAMES = ['gaps', 'same block', 'profitable on paper', 'paper profit', 'reachable', 'still paid'];
  const line = (t) => [int(t.gaps), int(t.sameBlock), int(t.paying), cents(t.paper), cents(t.reachable), cents(t.stillPaid)];
  const row = (what, t, c) => line(t).forEach((v, i) => add(`${what}, ${NAMES[i]}`, v, c[i]));
  row('All runs', gapTotals(gaps), cells(results, 'Total').slice(2));
  const unknown = section(arb, '### What is not known');
  const stocks = section(arb, '### Stock tokens');
  for (const run of [...new Set(gaps.map((r) => r.run))]) for (const chain of ['Base', 'Robinhood Chain']) {
    const mine = gaps.filter((r) => r.run === run && r.chain === chain);
    const c = cells(results, run, chain);
    const t = gapTotals(mine);
    row(`${run}, ${chain}`, t, c.slice(2));
    add(`${run}, ${chain}, median reaction`, t.reaction, c[8]);
    if (run !== '20 minute run') {
      const u = cells(unknown, run, chain, 'all');
      add(`${run}, ${chain}, no price because of an RPC error`, int(t.rpcErrors), u[5]);
      add(`${run}, ${chain}, RPC error on a route`, int(t.anyError), u[6]);
      add(`${run}, ${chain}, no second quote`, int(t.noSecondQuote), u[8]);
    }
    const stock = mine.filter((r) => r.stock_token === 'yes');
    for (const [key, name] of [['regular', 'regular hours'], ['extended', 'pre-market'], ['closed', 'market closed']]) {
      const l = stock.filter((r) => r.market_session === key);
      if (l.length) row(`${run}, ${chain}, stock tokens, ${name}`, gapTotals(l), cells(stocks, run, chain, name).slice(3));
    }
  }

  // Liquidations
  const of = (chain) => liquidations.filter((r) => r.chain === chain);
  const calm = (l) => l.filter((r) => r.calm === 'yes');
  const range = section(liq, '## Kept profit is a range');
  const periods = [
    ['Robinhood Chain, 60 days', of('Robinhood Chain'), section(liq, '## Robinhood Chain: '), 'Auction bids paid by the winners', cells(range, 'Robinhood Chain, kept, 60 days')[1]],
    ['Base, 60 days', of('Base'), section(liq, '## Base, all 60 days'), 'Auction bids paid by the winners', cells(range, 'Base, kept, 60 days')[1]],
    ['Base, calm', calm(of('Base')), section(liq, '## Base, calm period'), 'Auction bids paid by the winners', cells(range, 'Base, kept, calm')[1]],
    ['Ethereum, 60 days', of('Ethereum'), section(eth, '## Ethereum, all 60 days'), 'Paid to builders by the winners'],
    ['Ethereum, calm', calm(of('Ethereum')), section(eth, '## Ethereum, calm period'), 'Paid to builders by the winners'],
  ];
  for (const [what, l, text, payment, kept] of periods) {
    const paid = section(text, '### What was paid');
    const find = (start) => paid.split('\n').find((x) => x.startsWith(`| ${start}`)).split('|').map((x) => x.trim());
    if (!what.endsWith('calm')) add(`${what}, measured liquidations`, int(l.length), cells(section(text, '### Coverage'), 'measured')[1].split(' ')[0]);
    add(`${what}, repaid`, usd(sum(l, 'repaid_usd')), find('Repaid')[2]);
    add(`${what}, bonus`, usd(sum(l, 'bonus_usd')), find('Bonus')[2]);
    add(`${what}, payments`, usd(sum(l, 'payment_usd')), find(payment)[2]);
    add(`${what}, gas`, usd(sum(l, 'gas_usd')), find('Gas, all')[2]);
    add(`${what}, kept`, usd(sum(l, 'kept_usd')), kept ?? find('Profit kept')[2]);
    add(`${what}, events with known kept profit`, int(l.filter((r) => r.kept_usd !== '').length), find('Profit kept')[1].match(/([\d,]+) events/)[1]);
    add(`${what}, kept but unsold`, usd(sum(l, 'kept_unsold_usd')), find('of which unsold')[2]);
    add(`${what}, taken in the same block`, int(l.filter((r) => r.delay_blocks === '0').length), cells(section(text, '### How long'), 'same block (0)')[1]);
    const causes = section(text, '### What made');
    for (const t of [...new Set(l.map((r) => r.trigger))].sort()) add(`${what}, trigger ${t || 'unknown'}`, int(l.filter((r) => r.trigger === t).length), cells(causes, t || 'unknown')[1]);
    const w = winnable(l, what.endsWith('calm') ? 57 : 60, false);
    add(`${what}, winnable a month without the largest`, usd(w.without), cells(section(text, '### Winnable profit'), 'A month without the largest')[1]);
  }
  const chains = section(eth, '## Ethereum, Base and Robinhood Chain');
  ['Ethereum', 'Base', 'Robinhood Chain'].forEach((chain, i) => {
    const l = calm(of(chain));
    const at = (label) => cells(chains, label)[i + 1];
    const bonus = sum(l, 'bonus_usd');
    add(`${chain}, calm, liquidations`, int(l.length), at('Liquidations'));
    add(`${chain}, calm, gross bonus a month`, usd((bonus * 30) / 57), at('Gross bonus a month'));
    add(`${chain}, calm, payments as a share of the bonus`, pct(sum(l, 'payment_usd') / bonus), at('Paid to builders or auctions, share of the bonus'));
    add(`${chain}, calm, bonus taken in the same block`, pct(sum(l.filter((r) => r.delay_blocks === '0'), 'bonus_usd') / bonus), at('Bonus taken in the same block it became possible'));
    const w = winnable(l, 57, true);
    add(`${chain}, calm, winnable from the first profitable block, a month`, usd(w.month), at('Winnable a month').split(' ')[0]);
    add(`${chain}, calm, the same without the largest event`, usd(w.without), at('without the largest event').split(' ')[0]);
  });
  return out;
}

/// Counts of things that must not be in a public file. A count, never the text itself.
export const leaks = (text) => Object.fromEntries(Object.entries({
  urls: /\b(?:https?|wss?):\/\/|\bwww\./gi, hosts: /\b[\w-]+\.(?:com|io|org|net|xyz|app|dev)\b/gi, 'local paths': /\/(?:home|Users|root|tmp)\/|\b[A-Z]:\\/g, 'key words': /api[-_ ]?key|secret|passw|mnemonic|private[-_ ]?key|bearer|authorization/gi, emails: /[\w.+-]+@[\w-]+\.\w+/g,
}).map(([k, re]) => [k, (text.match(re) ?? []).length]));
