// Trend arrows: a small in-memory history of every
// Overview reading, sampled on each hass update (no recorder call), capped to
// ~20 min / 60 samples per entity.

export type Trend = "up" | "down" | "flat";
interface Sample { t: number; v: number }

export class TrendRecorder {
  private readonly hist = new Map<string, Sample[]>();

  /** Add a reading: kept when the value changed or the last one is over a minute old. */
  record(eid: string, v: number, now: number): void {
    if (!Number.isFinite(v)) return;
    let arr = this.hist.get(eid);
    if (!arr) this.hist.set(eid, (arr = []));
    const last = arr[arr.length - 1];
    if (!last || last.v !== v || now - last.t > 60000) arr.push({ t: now, v });
    while (arr.length > 60 || (arr.length && now - arr[0].t > 20 * 60000)) arr.shift();
  }

  /** Direction over the kept window, null with fewer than three samples. */
  trend(eid: string): Trend | null {
    const arr = this.hist.get(eid);
    if (!arr || arr.length < 3) return null;
    const first = arr[0].v, last = arr[arr.length - 1].v;
    const span = arr.reduce((m, s) => Math.max(m, Math.abs(s.v)), 0) || 1;
    if (Math.abs(last - first) < Math.max(0.05, span * 0.004)) return "flat";
    return last > first ? "up" : "down";
  }
}
