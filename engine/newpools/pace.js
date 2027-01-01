// How fast requests may leave: how many at once and how many compute units in any second. Slower after a refusal. No network.
export const REFUSED = /rate limit|too many requests|per second|throughput/i;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class Pace {
  constructor({ width, perSecond, now = Date.now, sleep = wait }) { Object.assign(this, { max: { width, perSecond }, width, perSecond, now, sleep, open: 0, queue: [], sent: [], good: 0, free: 0 }); }
  /// job gives back { refused, value }. cost is in compute units.
  async run(cost, job) {
    await new Promise((go) => { this.queue.push({ cost, go }); this.next(); });
    try {
      const { refused, value } = await job();
      if (refused) this.refuse(); else if (++this.good >= 100) { this.good = 0; this.width = Math.min(this.max.width, this.width + 1); this.perSecond = Math.min(this.max.perSecond, this.perSecond + 30); }
      return value;
    } finally { this.open--; this.next(); }
  }
  /// Half the speed, one request less at once, and two seconds without a new one.
  refuse() { this.good = 0; this.width = Math.max(1, this.width - 1); this.perSecond = Math.max(60, Math.floor(this.perSecond / 2)); this.free = this.now() + 2000; }
  async next() {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length && this.open < this.width) {
      const t = this.now();
      this.sent = this.sent.filter((s) => t - s.t < 1020);
      const used = this.sent.reduce((a, s) => a + s.cost, 0), { cost } = this.queue[0];
      if (t < this.free) { await this.sleep(this.free - t); continue; }
      if (used && used + cost > this.perSecond) { await this.sleep(Math.max(1, this.sent[0].t + 1021 - t)); continue; }
      this.open++;
      this.sent.push({ t, cost });
      this.queue.shift().go();
    }
    this.busy = false;
  }
}
