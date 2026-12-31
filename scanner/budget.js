// Counts Alchemy compute units (CU). The day is a UTC day and the count survives a restart.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export const CU_PER_BYTE = 0.04; // subscription messages
const METHOD_CU = { eth_chainId: 0, net_version: 0, eth_blockNumber: 10, eth_subscribe: 10, eth_unsubscribe: 10, eth_gasPrice: 20, eth_getBlockByNumber: 20, eth_call: 26, eth_getLogs: 60, debug_traceTransaction: 40 };
export const methodCu = (m) => METHOD_CU[m] ?? 26;
const WINDOW_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

export class Budget {
  constructor({ daily, file, now = Date.now, onWarn = () => {}, onStop = () => {} }) {
    Object.assign(this, { daily, file, now, onWarn, onStop });
    this.day = this.today();
    this.used = 0;
    this.chains = {};
    if (file && existsSync(file)) {
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (saved.day === this.day) this.used = saved.used;
    }
    this.warned = this.used >= daily * 0.8;
  }
  today() { return new Date(this.now()).toISOString().slice(0, 10); }
  get spent() { return this.used >= this.daily; }

  add(chain, kind, cu) {
    if (this.today() !== this.day) { this.day = this.today(); this.used = 0; this.warned = this.stopped = false; }
    this.used += cu;
    const c = (this.chains[chain] ??= { logs: 0, calls: 0, marks: [] });
    c[kind] += cu;
    if (!this.warned && this.used >= this.daily * 0.8) { this.warned = true; this.onWarn(this); }
    if (!this.stopped && this.spent) { this.stopped = true; this.save(); this.onStop(this); }
  }

  /// Startup is a one-time cost. Projections count from the last start().
  start(chain) { const c = (this.chains[chain] ??= { logs: 0, calls: 0, marks: [] }); c.marks = [{ t: this.now(), logs: c.logs, calls: c.calls }]; }

  /// CU per day at the pace of the last ten minutes, split into logs and calls.
  projected(chain) {
    const c = this.chains[chain];
    if (!c?.marks.length) return { logs: 0, calls: 0, total: 0 };
    const t = this.now();
    while (c.marks.length > 1 && t - c.marks[1].t >= WINDOW_MS) c.marks.shift();
    const from = c.marks[0];
    if (t - c.marks.at(-1).t >= 10_000) c.marks.push({ t, logs: c.logs, calls: c.calls });
    const k = DAY_MS / Math.max(t - from.t, 1000);
    const [logs, calls] = [(c.logs - from.logs) * k, (c.calls - from.calls) * k];
    return { logs, calls, total: logs + calls };
  }

  save() { if (this.file) writeFileSync(this.file, JSON.stringify({ day: this.day, used: Math.round(this.used) })); }
}

/// Which pools to stop watching so the rest costs at most `target`. `pools` holds { pool, pair, cost }.
/// The busiest go first: the quiet ones cost almost nothing, so dropping those never makes a chain fit.
/// A pair needs two pools, so a pool left alone is dropped as well.
export function chooseDrops(pools, target) {
  let keep = [...pools].sort((a, b) => a.cost - b.cost);
  const lonely = () => {
    const n = new Map();
    for (const x of keep) n.set(x.pair, (n.get(x.pair) ?? 0) + 1);
    keep = keep.filter((x) => n.get(x.pair) > 1);
  };
  lonely();
  while (keep.length && keep.reduce((s, x) => s + x.cost, 0) > target) { keep.pop(); lonely(); }
  const left = new Set(keep);
  return pools.filter((x) => !left.has(x)).sort((a, b) => b.cost - a.cost);
}
