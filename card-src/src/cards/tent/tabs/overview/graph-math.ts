// Pure parts of the Overview history graphs (
// 2226-2236): band scale, value scale, step path, cursor sampling, axis labels.
import type { Band } from "../../targets";

export interface Pt { t: number; v: number }

/** Scale + zones of a tile's dead-zone band. */
export interface BandInfo { min: number; max: number; bandLo: number; bandHi: number; warnLo: number; warnHi: number }

export function bandInfo(b: Band | null): BandInfo | null {
  if (!b) return null;
  const width = b.hi - b.lo;
  return {
    min: b.lo - width - b.margin, max: b.hi + width + b.margin,
    bandLo: b.lo, bandHi: b.hi,
    warnLo: b.lo - b.margin, warnHi: b.hi + b.margin,
  };
}

/** Tile graph windows (hours, label). */
export const GRAPH_RANGES: [number, string][] = [[1, "1h"], [6, "6h"], [12, "12h"], [24, "24h"], [168, "7d"]];

/**
 * Extend the recorded points to now with the live value, so every graph reaches
 * the present (a held value stays flat to now).
 */
export function withLive(raw: Pt[] | undefined, live: number, now: number): Pt[] {
  return raw && raw.length && Number.isFinite(live) && now - raw[raw.length - 1].t > 1000
    ? [...raw, { t: now, v: live }]
    : raw || [];
}

/** The value in effect at time t (last point at or before t), clamped to the data span. */
export function sampleAt(pts: Pt[], t: number): Pt {
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const tt = Math.max(t0, Math.min(t1, t));
  let j = 0;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].t <= tt) j = i;
    else break;
  }
  return { t: tt, v: pts[j].v };
}

/** Step-after path: a recorded value holds until the next change. */
export function stepPath(pts: Pt[], x: (t: number) => number, y: (v: number) => number): string {
  const px = (t: number) => x(t).toFixed(1), py = (v: number) => y(v).toFixed(1);
  let d = `M${px(pts[0].t)} ${py(pts[0].v)}`;
  for (let i = 1; i < pts.length; i++) d += ` L${px(pts[i].t)} ${py(pts[i - 1].v)} L${px(pts[i].t)} ${py(pts[i].v)}`;
  return d;
}

export interface LineScale { lo: number; hi: number; vmin: number; vmax: number; avg: number; last: number; dec: number }

/**
 * Value axis of the single-line graph: gear graphs (unit-less device levels)
 * get whole-number bounds; others are padded 8 %, widened to the band, kept
 * at/above 0 when nothing is negative, and capped at 100 for percentages.
 */
export function lineScale(vals: number[], gear: boolean, band: BandInfo | null, unit: string): LineScale {
  const vmin = Math.min(...vals), vmax = Math.max(...vals);
  const avg = vals.reduce((a, c) => a + c, 0) / vals.length;
  const last = vals[vals.length - 1];
  const dec = gear ? 0 : Math.abs(avg) < 10 ? 2 : Math.abs(avg) < 100 ? 1 : 0;
  let lo = vmin, hi = vmax;
  if (gear) {
    lo = Math.floor(vmin);
    hi = Math.ceil(vmax);
    if (hi - lo < 1) { lo -= 1; hi += 1; }
    lo = Math.max(0, lo);
  } else {
    if (band) { lo = Math.min(lo, band.warnLo); hi = Math.max(hi, band.warnHi); }
    const vpad = (hi - lo) * 0.08 || 1;
    lo -= vpad;
    hi += vpad;
    if (vmin >= 0 && (!band || band.warnLo >= 0)) lo = Math.max(0, lo);
    if (unit === "%" && vmax <= 100) hi = Math.min(100, hi);
  }
  return { lo, hi, vmin, vmax, avg, last, dec };
}

/** Value axis of the multi-line soil graph (no percentage cap, decimals from the midpoint). */
export function soilScale(vals: number[], band: BandInfo | null): { lo: number; hi: number; vmin: number; vmax: number; dec: number } {
  const vmin = Math.min(...vals), vmax = Math.max(...vals);
  let lo = vmin, hi = vmax;
  if (band) { lo = Math.min(lo, band.warnLo); hi = Math.max(hi, band.warnHi); }
  const vpad = (hi - lo) * 0.08 || 1;
  lo -= vpad;
  hi += vpad;
  if (vmin >= 0 && (!band || band.warnLo >= 0)) lo = Math.max(0, lo);
  const mid = (vmin + vmax) / 2;
  const dec = Math.abs(mid) < 10 ? 2 : Math.abs(mid) < 100 ? 1 : 0;
  return { lo, hi, vmin, vmax, dec };
}

/** Clock time of a cursor ("14:05"). */
export const fmtTime = (t: number): string =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** x-axis label: dates for the 7-day range, clock times otherwise. */
export function axisLabel(range: number, hour12: boolean): (t: number) => string {
  return (t) => range >= 168
    ? new Date(t).toLocaleDateString([], { month: "numeric", day: "numeric" })
    : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12 });
}

/** Tick times across [t0, t1]: 7 intervals for 7 days, else 6. */
export function axisTicks(range: number, t0: number, t1: number): number[] {
  const n = range >= 168 ? 7 : 6;
  return Array.from({ length: n + 1 }, (_, i) => t0 + (i / n) * (t1 - t0));
}
