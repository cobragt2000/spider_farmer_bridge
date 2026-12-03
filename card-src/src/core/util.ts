// Small pure helpers shared by the cards.
// test/unit/util.test.ts snapshots them.

import { loc } from "./i18n";

/** Point on a circle at a screen-space angle (deg, 0 = right, clockwise with y down). */
export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

/** Arc path over a 270° dial (135° start, gap at the bottom) for fractions f0..f1. */
export function arcPath(cx: number, cy: number, r: number, f0: number, f1: number): string {
  const a0 = 135 + f0 * 270;
  const a1 = 135 + f1 * 270;
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** Decimal places implied by a step: 0.1 -> 1, 10 -> 0. */
export function stepDecimals(step: number): number {
  const s = String(step);
  const dot = s.indexOf(".");
  return dot >= 0 ? s.length - dot - 1 : 0;
}

/** "HH:MM" -> minutes since midnight, null when not a valid time. */
export function hhmmToMin(v?: string): number | null {
  const m = (v || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = +m[1], mm = +m[2];
  return h <= 23 && mm <= 59 ? h * 60 + mm : null;
}

/** Weekday initials, 0 = Sunday. */
export const dayLetters = (): string[] => loc("S M T W T F S").split(" ");

export interface Opt { label: string; value: string }

/** Options for a numeric range; value is the string sent to the device (no float drift). */
export function numOpts(min: number, max: number, step = 1, fmt: (n: number) => string = String): Opt[] {
  const out: Opt[] = [];
  const dec = (String(step).split(".")[1] || "").length;
  const count = step > 0 ? Math.round((max - min) / step) : 0;
  for (let i = 0; i <= count; i++) {
    const n = Number((min + i * step).toFixed(dec));
    out.push({ label: fmt(n), value: String(n) });
  }
  return out;
}
/** "Off" (value 0) followed by a numeric range. Labels are English; render with loc(). */
export function offOpts(min: number, max: number, step = 1, fmt?: (n: number) => string): Opt[] {
  return [{ label: "Off", value: "0" }, ...numOpts(min, max, step, fmt)];
}
/** "Automatic" (value 0) followed by a numeric range. */
export function autoOpts(min: number, max: number, step = 1, fmt?: (n: number) => string): Opt[] {
  return [{ label: "Automatic", value: "0" }, ...numOpts(min, max, step, fmt)];
}

/** Sort by the number inside a slot name ("soil10" after "soil9"). */
export const byNumber = (a: string, b: string): number =>
  Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, ""));

/** Shallow record update without mutation. */
export function withKey<V>(rec: Record<string, V>, key: string, value: V | undefined): Record<string, V> {
  const next = { ...rec };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}
