// Reads the market list of Stage 0.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { parseCsv } from '../../scanner/tables.js';

export const loadMarkets = () => parseCsv(gunzipSync(readFileSync(new URL('markets.csv.gz', import.meta.url))).toString('utf8')).map((m) => ({ ...m, created_block: Number(m.created_block), ts: Date.parse(m.created_utc) / 1000 }));
