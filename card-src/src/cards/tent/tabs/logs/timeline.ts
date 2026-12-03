// Pure helpers of the on/off timelines. Display text goes
// through loc; in English it is the card's text (test/unit/logs).

import type { Transition } from "../../../../core/history";
import { loc } from "../../../../core/i18n";

export interface Segment { left: number; width: number }
export interface LogEvent { on: boolean; t: number; dur: number | null }

/** The selectable windows in hours, with their button labels. */
export const LOG_RANGES: [number, string][] = [[1, "1h"], [6, "6h"], [12, "12h"], [24, "24h"], [168, "7d"]];

/** "On" stretches as % of the window [s, e]. */
export function segments(tr: Transition[], s: number, e: number): Segment[] {
  const span = e - s;
  const segs: Segment[] = [];
  for (let i = 0; i < tr.length; i++) {
    if (!tr[i].on) continue;
    const a = Math.max(tr[i].t, s);
    const b = i + 1 < tr.length ? tr[i + 1].t : e;
    if (b <= a) continue;
    segs.push({ left: ((a - s) / span) * 100, width: ((b - a) / span) * 100 });
  }
  return segs;
}

/** The latest switch events (newest first), with the on-duration of each "on". */
export function events(tr: Transition[], e: number, max = 10): LogEvent[] {
  const out: LogEvent[] = [];
  for (let i = tr.length - 1; i >= 0 && out.length < max; i--) {
    const next = i + 1 < tr.length ? tr[i + 1].t : e;
    out.push({ on: tr[i].on, t: tr[i].t, dur: tr[i].on ? next - tr[i].t : null });
  }
  return out;
}

/** Five evenly spaced axis labels (oldest -> now) for a window of `range` hours. */
export function axisMarks(range: number): string[] {
  if (range >= 168) return [7, 5, 3, 1].map((n) => loc("{n}d", { n })).concat(loc("now"));
  const fmt = (h: number) => (h === 0 ? loc("now")
    : h < 1 ? loc("{n}m", { n: Math.round(h * 60) })
    : loc("{n}h", { n: Number.isInteger(h) ? h : h.toFixed(1) }));
  return [1, 0.75, 0.5, 0.25, 0].map((f) => fmt(range * f));
}

/** Vertical gridlines over a track: daily for 7 d, else hourly (6 for the 1 h window). */
export function tickStyle(range: number): string {
  const n = range >= 168 ? 7 : range <= 1 ? 6 : range;
  const step = (100 / n).toFixed(4);
  const c = "rgba(255,255,255,0.12)";
  return `background-image:repeating-linear-gradient(to right,${c} 0,${c} 1px,transparent 1px,transparent ${step}%)`;
}

/** Clock time of an event ("9:36" / "9:36 AM"). */
export function eventTime(ms: number, hour12: boolean): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12 });
}

/** On-duration: "45m", "2h", "2h24m". */
export function duration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${h}h${mm}m` : `${h}h`;
}

/** "just now", "5m ago", "2h ago", "3d ago". */
export function ago(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 1) return loc("just now");
  if (m < 60) return loc("{n}m ago", { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return loc("{n}h ago", { n: h });
  return loc("{n}d ago", { n: Math.floor(h / 24) });
}
