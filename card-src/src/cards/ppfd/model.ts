// Pure PPFD maths and layout helpers (and the pure parts
// of the card class).
// test/unit/ppfd/model.test.ts snapshots them.

import { PANEL_LIGHT_RE, sfId } from "../../core/ids";
import type { HassEntity } from "../../core/hass";
import { PPFD_LIGHTS, type PpfdLight } from "./lights";

// ── catalogue grouping ──────────────────────────────────────────────────────
/** Series code and picker label, in picker order (SF, G, SE). Labels are English; show with loc(). */
export const PPFD_SERIES: readonly [string, string][] = [["SF", "SF Series"], ["G", "G Series"], ["SE", "SE Series"]];

export function ppfdSeriesOf(code: string): string {
  if (code.startsWith("SE")) return "SE";
  if (code.startsWith("SF")) return "SF";
  if (code.startsWith("G")) return "G";
  return "SF";
}

export function ppfdGrouped(): { label: string; models: string[] }[] {
  const codes = Object.keys(PPFD_LIGHTS);
  return PPFD_SERIES
    .map(([s, label]) => ({
      label,
      models: codes.filter((c) => ppfdSeriesOf(c) === s).sort((a, b) => a.localeCompare(b)),
    }))
    .filter((g) => g.models.length);
}

// ── PPFD at a height ─────────────────────────────────────────────────────────
export interface PpfdTriple { center: number; avg: number; edge: number }

/** Interpolated centre / average / edge PPFD at `hin` inches and `dim` % brightness. */
export function ppfdAt(light: PpfdLight, hin: number, dim: number): PpfdTriple {
  const t = light.ppfd;
  const ks = Object.keys(t).map(Number).sort((a, b) => a - b);
  let lo = ks[0], hi = ks[ks.length - 1];
  for (let i = 0; i < ks.length - 1; i++) {
    if (hin >= ks[i] && hin <= ks[i + 1]) { lo = ks[i]; hi = ks[i + 1]; break; }
  }
  if (hin <= ks[0]) lo = hi = ks[0];
  if (hin >= ks[ks.length - 1]) lo = hi = ks[ks.length - 1];
  const f = lo === hi ? 0 : (hin - lo) / (hi - lo);
  const ip = (a: number, b: number) => Math.round((a + (b - a) * f) * dim / 100);
  return { center: ip(t[lo].c, t[hi].c), avg: ip(t[lo].a, t[hi].a), edge: ip(t[lo].e, t[hi].e) };
}

/** Heat-map colour (0-255 RGB) of `v` on a 0..mx scale: blue → cyan → green → yellow → red. */
export function ppfdColor(v: number, mx: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, v / mx));
  let r: number, g: number, b: number;
  if (t < 0.2) { const s = t / 0.2; r = 0; g = Math.round(s * 80); b = Math.round(160 + s * 95); }
  else if (t < 0.4) { const s = (t - 0.2) / 0.2; r = 0; g = Math.round(80 + s * 175); b = Math.round(255 - s * 255); }
  else if (t < 0.6) { const s = (t - 0.4) / 0.2; r = Math.round(s * 220); g = 255; b = 0; }
  else if (t < 0.8) { const s = (t - 0.6) / 0.2; r = Math.round(220 + s * 35); g = Math.round(255 - s * 120); b = 0; }
  else { const s = (t - 0.8) / 0.2; r = 255; g = Math.round(135 - s * 135); b = 0; }
  return [r, g, b];
}

/** Growth zone of a canopy average. The label is English; show it with loc(). */
export function ppfdZone(avg: number): { label: string; color: string } {
  if (avg < 200) return { label: "Too dim", color: "#4488dd" };
  if (avg < 400) return { label: "Seedling / early veg", color: "#22bbaa" };
  if (avg < 600) return { label: "Vegetative growth", color: "#44bb44" };
  if (avg < 800) return { label: "Transition / early flower", color: "#bbaa22" };
  if (avg < 1000) return { label: "Peak flower zone", color: "#ee8800" };
  return { label: "High intensity — watch heat", color: "#dd2222" };
}

// ── plant positions ──────────────────────────────────────────────────────────
export type Placement = "row" | "grid" | "perimeter" | "custom";
export const PLACEMENTS: readonly Placement[] = ["row", "grid", "perimeter", "custom"];
/** Button labels (English; shown with loc()). */
export const PLACE_LABEL: Readonly<Record<Placement, string>> = { row: "Row", grid: "Grid", perimeter: "Perimeter", custom: "Custom" };
export const isPlacement = (v: unknown): v is Placement => typeof v === "string" && (PLACEMENTS as readonly string[]).includes(v);

/** [x, z] as fractions of the tent (-0.5..0.5); a missing entry means "centre". */
export type PlantPos = [number, number];
export type PosList = (PlantPos | null)[];

/**
 * Deep copy of custom plant positions. Array entries are copied as [x, z]; a
 * missing entry stays missing (holes are kept, anything else becomes null), so
 * the JSON round-trips every value the card writes.
 */
export function ppfdCopyPos(a: readonly unknown[] | null | undefined): PosList {
  return (a || []).map((p) => (Array.isArray(p) ? [p[0] as number, p[1] as number] : null));
}

export interface LayoutInput {
  tW: number; tL: number; numPlants: number; margin: number;
  placement: Placement; rows: number; cols: number; custom: PosList;
}

/** Plant (x, z) positions in metres, tent centred at the origin, from the chosen layout. */
export function plantPositions(s: LayoutInput): PlantPos[] {
  const { tW, tL, numPlants } = s;
  const marg = Math.min(0.45, Math.max(0, s.margin ?? 0.14));
  const hw = (tW / 2) * (1 - 2 * marg), hl = (tL / 2) * (1 - 2 * marg);
  const n = Math.max(1, numPlants);
  const out: PlantPos[] = [];
  if (s.placement === "custom") {
    const c = s.custom || [];
    for (let i = 0; i < n; i++) { const q = c[i]; out.push(q ? [q[0] * tW, q[1] * tL] : [0, 0]); }
    return out;
  }
  if (s.placement === "grid") {
    const cols = Math.max(1, s.cols), rows = Math.max(1, s.rows);
    for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) {
      const fx = cols === 1 ? 0 : (cc / (cols - 1) - 0.5) * 2;
      const fz = rows === 1 ? 0 : (rr / (rows - 1) - 0.5) * 2;
      out.push([fx * hw, fz * hl]);
    }
    return out;
  }
  if (s.placement === "perimeter") {
    const w2 = hw * 2, l2 = hl * 2, peri = 2 * (w2 + l2);
    for (let i = 0; i < n; i++) {
      let d = (i / n) * peri; let x = -hw, z = -hl;
      if (d < w2) { x = -hw + d; z = -hl; }
      else if ((d -= w2) < l2) { x = hw; z = -hl + d; }
      else if ((d -= l2) < w2) { x = hw - d; z = hl; }
      else { d -= w2; x = -hw; z = hl - d; }
      out.push([x, z]);
    }
    return out;
  }
  const rot = tW > tL, half = rot ? hw : hl;
  for (let i = 0; i < n; i++) {
    const off = n > 1 ? -half + (2 * half) * (i / (n - 1)) : 0;
    out.push(rot ? [off, 0] : [0, off]);
  }
  return out;
}

/**
 * PPFD at normalised radius r (0 = tent centre, 1 = far corner), anchored on the
 * fixture's published centre / footprint-average / edge values. Monotone.
 */
export function radialPpfd(center: number, avg: number, edge: number, r: number): number {
  const rm = 0.577; // area-mean radius of a uniform footprint
  if (r <= rm) return center + (avg - center) * (r / rm);
  return avg + (edge - avg) * Math.min(1, (r - rm) / (1 - rm));
}

/** Calibrated PPFD at each plant. */
export function plantPpfds(s: LayoutInput & { cal: number }, center: number, avg: number, edge: number): number[] {
  const maxR = Math.hypot(s.tW / 2, s.tL / 2) || 1;
  const cal = s.cal || 1;
  return plantPositions(s).map(([x, z]) =>
    Math.round(radialPpfd(center, avg, edge, Math.hypot(x, z) / maxR) * cal));
}

/**
 * Plant-map geometry in SVG units: the tent outline keeps its true proportions
 * (Ht tall, from y0) inside a viewBox at least 40 tall; the longer side is horizontal.
 */
export function mapGeom(tW: number, tL: number): { land: boolean; W: number; H: number; y0: number; Ht: number } {
  const land = tL >= tW;
  const longL = land ? tL : tW, shortL = land ? tW : tL;
  const W = 100, Ht = 100 * shortL / longL, H = Math.max(40, Ht);
  return { land, W, H, y0: (H - Ht) / 2, Ht };
}

/** Default camera distance that frames the whole tent. */
export function fitDistance(tW: number, tL: number, tH: number): number {
  return Math.min(10, Math.max(4.2, 2.0 + Math.max(tW, tL, tH) * 1.8));
}

// ── live readings ────────────────────────────────────────────────────────────
/** Brightness in % of a light (0 when off) or of a numeric entity (clamped 0..100). */
export function brightnessOf(st: HassEntity | undefined): number {
  if (!st) return 0;
  if (String(st.entity_id).startsWith("light.")) {
    if (st.state !== "on") return 0;
    const b = st.attributes && st.attributes.brightness;
    return b != null ? Math.round(Number(b) / 255 * 100) : 100;
  }
  const v = parseFloat(st.state);
  return isNaN(v) ? 0 : Math.max(0, Math.min(100, Math.round(v)));
}

const SF_LIGHT_RE = PANEL_LIGHT_RE;     // /^light\.sf_(.+)_(light_\d+)$/

/**
 * On-hours of a Spider Farmer light's ACTIVE schedule: Time Slot → its schedule
 * window, PPFD / PPFD - Plan → the PPFD window, Manual → null (no schedule),
 * anything else → PPFD window, else the Time Slot one. `state(id)` returns the
 * live state, "" while unknown/unavailable.
 */
export function lightPhotoperiod(src: string, state: (id: string) => string): number | null {
  const m = SF_LIGHT_RE.exec(src || "");
  if (!m) return null;
  const panel = m[1], slot = m[2];
  const mode = state(sfId("select", panel, `${slot}_mode`));
  const ppfd = (): [string, string] => [state(sfId("text", panel, `${slot}_ppfd_start`)), state(sfId("text", panel, `${slot}_ppfd_stop`))];
  const slotWin = (): [string, string] => [state(sfId("text", panel, `${slot}_schedule_start`)), state(sfId("text", panel, `${slot}_schedule_stop`))];
  let a = "", b = "";
  if (mode === "Time Slot") { [a, b] = slotWin(); }
  else if (mode === "PPFD" || mode === "PPFD - Plan") { [a, b] = ppfd(); }
  else if (mode === "Manual") { return null; }
  else { [a, b] = ppfd(); if (!(a && b) || (a === "00:00" && b === "00:00")) [a, b] = slotWin(); }
  const pa = /^(\d{1,2}):(\d{2})/.exec(a), pb = /^(\d{1,2}):(\d{2})/.exec(b);
  if (!pa || !pb) return null;
  const mins = ((+pb[1] * 60 + +pb[2]) - (+pa[1] * 60 + +pa[2]) + 1440) % 1440;
  return Math.round(mins / 60);
}

// ── calibration reference ────────────────────────────────────────────────────
/**
 * Where a calibration came from: the panel's PPFD sensor, or meter readings at
 * the given light-to-meter heights (inches). "" = none; any other string is
 * unrecognised display text from an older card, shown as is.
 */
export type PpfdCalRef = string | { src: "sensor" } | { src: "meter"; in: number[] };

/** Saved value → PpfdCalRef (reads the display-text forms older cards stored). */
export function ppfdCalRefIn(v: unknown): PpfdCalRef {
  if (v && typeof v === "object") {
    const o = v as { src?: unknown; in?: unknown };
    if (o.src === "sensor") return { src: "sensor" };
    if (o.src === "meter" && Array.isArray(o.in)) return { src: "meter", in: o.in.map(Number).filter((n: number) => n > 0) };
    return "";
  }
  const t = String(v ?? "").trim();
  if (!t) return "";
  if (/^panel[ -]sensor$/i.test(t)) return { src: "sensor" };
  const parts = t.split(" + ");
  const at = parts.map((p) => {
    const m = /^(\d+)(?:"| cm)$/.exec(p);
    return m ? (p.endsWith("cm") ? Math.round(Number(m[1]) / 2.54) : Number(m[1])) : NaN;
  });
  return at.every((n) => n > 0) ? { src: "meter", in: at } : t;
}
