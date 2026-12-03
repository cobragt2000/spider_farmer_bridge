// The canopy light map: the PPFD field of model.ts sampled over the tent, its
// colour scale, contour levels, the baked RGBA texture and where labels go.
// Pure (no DOM, no three.js); test/unit/ppfd/lightmap.test.ts checks that every
// sample equals the model's own per-plant formula (plantPpfds).
//
// The field is the one the stat tiles and per-plant values use: radialPpfd
// anchored on ppfdAt's centre / average / edge, times the calibration.

import { lightOrDefault } from "./lights";
import { ppfdAt, radialPpfd, ppfdZone, type PlantPos } from "./model";

export interface Field {
  /** Tent width / length, metres. */
  tW: number; tL: number;
  /** ppfdAt() at the light-to-canopy distance and brightness (uncalibrated, as the model rounds them). */
  center: number; avg: number; edge: number;
  cal: number;
}

/** The field of a light model at `effectiveIn` inches light-to-canopy and `dim` % brightness. */
export function fieldOf(model: string, effectiveIn: number, dim: number, cal: number, tW: number, tL: number): Field {
  const raw = ppfdAt(lightOrDefault(model), effectiveIn, dim);
  return { tW, tL, center: raw.center, avg: raw.avg, edge: raw.edge, cal: cal || 1 };
}

const maxROf = (f: Field) => Math.hypot(f.tW / 2, f.tL / 2) || 1;

/** Calibrated PPFD at (x, z) metres from the tent centre, unrounded (plantPpfds' formula). */
export function ppfdAtXZ(f: Field, x: number, z: number): number {
  return radialPpfd(f.center, f.avg, f.edge, Math.hypot(x, z) / maxROf(f)) * f.cal;
}

/** What the probe shows at (x, z): rounded like the per-plant values. */
export function probePpfd(f: Field, x: number, z: number): number {
  return Math.round(ppfdAtXZ(f, x, z));
}

/** Lowest and highest calibrated PPFD on the canopy (radialPpfd is linear between r = 0, 0.577, 1). */
export function fieldRange(f: Field): { min: number; max: number } {
  const vals = [0, 0.577, 1].map((r) => radialPpfd(f.center, f.avg, f.edge, r) * f.cal);
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

/** Distance from the centre (metres) at which the field equals `level` (bisection; null when never). */
export function radiusOf(f: Field, level: number): number | null {
  const R = maxROf(f);
  const at = (r: number) => radialPpfd(f.center, f.avg, f.edge, r / R) * f.cal;
  let lo = 0, hi = R;
  const a = at(lo) - level, b = at(hi) - level;
  if (a === 0) return 0;
  if (a * b > 0) return null;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if ((at(mid) - level) * a > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ── colour scale ─────────────────────────────────────────────────────────────
/** PPFD → colour. Each growth zone (ppfdZone) owns one 200 µmol band; the band centres use the zone hues. */
export const SCALE_MAX = 1200;
export const SCALE_STOPS: readonly [number, string][] = [
  [0, "#121c4a"], [100, "#2550b8"], [200, "#2b8ad0"], [300, "#22b3a6"], [400, "#36b866"],
  [500, "#5cc23c"], [600, "#a6c62e"], [700, "#e2c22a"], [800, "#f2a024"], [900, "#ef7d18"],
  [1000, "#e2501f"], [1100, "#d42a2a"], [1200, "#9e1238"],
];
/** Zone boundaries labelled on the legend (the bar runs on to SCALE_MAX). */
export const SCALE_TICKS: readonly number[] = [0, 200, 400, 600, 800, 1000];

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const STOP_RGB = SCALE_STOPS.map(([v, h]) => [v, ...hex(h)] as [number, number, number, number]);

/** Colour (0..255 RGB) of a PPFD value; above SCALE_MAX stays at the last stop. */
export function scaleColor(v: number): [number, number, number] {
  const x = Math.max(0, Math.min(SCALE_MAX, Number.isFinite(v) ? v : 0));
  for (let i = 1; i < STOP_RGB.length; i++) {
    const [v1, r1, g1, b1] = STOP_RGB[i];
    if (x <= v1) {
      const [v0, r0, g0, b0] = STOP_RGB[i - 1];
      const t = (x - v0) / (v1 - v0);
      return [Math.round(r0 + (r1 - r0) * t), Math.round(g0 + (g1 - g0) * t), Math.round(b0 + (b1 - b0) * t)];
    }
  }
  const l = STOP_RGB[STOP_RGB.length - 1];
  return [l[1], l[2], l[3]];
}

export const scaleCss = (v: number): string => `rgb(${scaleColor(v).join(",")})`;

/** The scale as a CSS gradient (legend). */
export function scaleGradientCss(): string {
  return `linear-gradient(to right, ${SCALE_STOPS.map(([v, h]) => `${h} ${((v / SCALE_MAX) * 100).toFixed(2)}%`).join(", ")})`;
}

/** Legend position (0..1) of a value. */
export const scaleFrac = (v: number): number => Math.max(0, Math.min(1, v / SCALE_MAX));

/** The growth zones in scale order with their PPFD band (labels English; show with loc()). */
export function scaleZones(): { lo: number; hi: number; label: string; color: string }[] {
  return [0, 200, 400, 600, 800, 1000].map((lo) => ({ lo, hi: lo === 1000 ? Infinity : lo + 200, ...ppfdZone(lo + 100) }));
}

/** Relative luminance (0..1) of an RGB colour. */
export function luminance([r, g, b]: [number, number, number]): number {
  const c = (x: number) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

// ── contours ─────────────────────────────────────────────────────────────────
const STEPS = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/** Round contour levels strictly inside (min, max): the finest "nice" step that gives at most `maxLines`. */
export function contourLevels(min: number, max: number, maxLines = 5): number[] {
  if (!(max - min > 1e-6)) return [];
  for (const s of STEPS) {
    const first = Math.floor(min / s) + 1, last = Math.ceil(max / s) - 1;
    const n = last - first + 1;
    if (n <= maxLines) {
      const out: number[] = [];
      for (let k = first; k <= last; k++) if (k * s > 0) out.push(k * s);
      return out;
    }
  }
  return [];
}

// ── texture ──────────────────────────────────────────────────────────────────
export interface MapImage {
  w: number; h: number;
  /** RGBA, row 0 = the FRONT edge (z = +tL/2; DataTexture rows run bottom-up on a plane laid flat). */
  data: Uint8Array;
  /** The sampled values (calibrated), same layout. */
  values: Float32Array;
}

/** Texture size: `maxPx` on the longer side, the shorter one in proportion. */
export function mapSize(tW: number, tL: number, maxPx = 320): [number, number] {
  const k = maxPx / Math.max(tW, tL);
  return [Math.max(8, Math.round(tW * k)), Math.max(8, Math.round(tL * k))];
}

/** World (x, z) of the centre of texel (i, j). */
export function texelToWorld(f: Field, w: number, h: number, i: number, j: number): [number, number] {
  return [-f.tW / 2 + ((i + 0.5) / w) * f.tW, f.tL / 2 - ((j + 0.5) / h) * f.tL];
}

export interface BakeOptions {
  maxPx?: number;
  /** Contour levels (calibrated µmol). */
  levels?: number[];
  /** Grid spacing in metres (faint lines; every 5th stronger), 0 = none. */
  grid?: number;
}

/**
 * Sample the field at every texel centre and paint it: scale colour, a faint
 * centimetre grid and anti-aliased contour lines (light on dark colours, dark on light ones).
 */
export function bakeLightMap(f: Field, opts: BakeOptions = {}): MapImage {
  const [w, h] = mapSize(f.tW, f.tL, opts.maxPx ?? 320);
  const values = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [x, z] = texelToWorld(f, w, h, i, j);
    values[j * w + i] = ppfdAtXZ(f, x, z);
  }
  const data = new Uint8Array(w * h * 4);
  const levels = (opts.levels || []).slice().sort((a, b) => a - b);
  const texel = f.tW / w; // metres per texel (square texels up to rounding)
  const grid = opts.grid || 0;
  const lut = new Map<number, [number, number, number]>();
  const colorOf = (v: number) => {
    const k = Math.round(v);
    let c = lut.get(k);
    if (!c) { c = scaleColor(k); lut.set(k, c); }
    return c;
  };
  const gridAlpha = (m: number): number => {
    if (!grid) return 0;
    const d = Math.abs(m / grid - Math.round(m / grid)) * grid / texel; // texels to the nearest line
    const major = Math.abs(Math.round(m / grid)) % 5 === 0;
    const a = Math.max(0, Math.min(1, 1.25 - d / 0.75));
    return a * (major ? 0.16 : 0.08);
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i;
    const v = values[k];
    let [r, g, b] = colorOf(v);
 // grid
    const [x, z] = texelToWorld(f, w, h, i, j);
    const ga = Math.max(gridAlpha(x), gridAlpha(z));
    if (ga > 0) { r += (255 - r) * ga; g += (255 - g) * ga; b += (255 - b) * ga; }
 // contour: distance to the nearest level in texels = |v - L| / |grad v|
    if (levels.length) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(w - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(h - 1, j + 1);
      const vx = (values[j * w + i1] - values[j * w + i0]) / Math.max(1, i1 - i0);
      const vz = (values[j1 * w + i] - values[j0 * w + i]) / Math.max(1, j1 - j0);
      const gm = Math.hypot(vx, vz);
      if (gm > 1e-6) {
        let best = Infinity;
        for (const L of levels) best = Math.min(best, Math.abs(v - L));
        const dpx = best / gm;
        const a = Math.max(0, Math.min(1, 1.35 - dpx / 0.8));
        if (a > 0) {
          const light = luminance(colorOf(v)) < 0.3;
          const [lr, lg, lb, la] = light ? [255, 255, 255, 0.7] : [10, 16, 28, 0.55];
          const t = a * la;
          r += (lr - r) * t; g += (lg - g) * t; b += (lb - b) * t;
        }
      }
    }
    data[k * 4] = Math.round(r); data[k * 4 + 1] = Math.round(g); data[k * 4 + 2] = Math.round(b); data[k * 4 + 3] = 255;
  }
  return { w, h, data, values };
}

// ── label placement ──────────────────────────────────────────────────────────
const inside = (f: Field, x: number, z: number, m: number) => Math.abs(x) <= f.tW / 2 - m && Math.abs(z) <= f.tL / 2 - m;
const minDist = (x: number, z: number, pts: readonly PlantPos[]) => pts.reduce((m, [px, pz]) => Math.min(m, Math.hypot(x - px, z - pz)), Infinity);

/**
 * One label point per contour level, on the level's ring, inside the tent and
 * clear of plants and pins; preferred direction `angle` (radians from +x towards +z).
 */
export function contourLabelPoints(f: Field, levels: readonly number[], avoid: readonly PlantPos[], angle = Math.PI / 4): { level: number; x: number; z: number }[] {
  const out: { level: number; x: number; z: number }[] = [];
  const m = 0.03 * Math.min(f.tW, f.tL);
  for (const level of levels) {
    const R = radiusOf(f, level);
    if (R === null || R < 0.02) continue;
    let pick: PlantPos | null = null, pickScore = -Infinity;
    for (let k = 0; k < 48; k++) {
 // Alternate around the preferred direction: 0, +7.5°, -7.5°, +15° …
      const off = (Math.ceil(k / 2) * (k % 2 ? 1 : -1) * 7.5 * Math.PI) / 180;
      const a = angle + off;
      const x = R * Math.cos(a), z = R * Math.sin(a);
      if (!inside(f, x, z, m)) continue;
      const free = Math.min(0.08, minDist(x, z, avoid), minDist(x, z, out.map((o) => [o.x, o.z] as PlantPos)));
      const score = free - Math.abs(off) * 1e-3;
      if (score > pickScore) { pickScore = score; pick = [x, z]; }
      if (free >= 0.08) break;
    }
    if (pick) out.push({ level, x: pick[0], z: pick[1] });
  }
  return out;
}

/** Grid points (metres) every `step` from the centre, inside the tent (the walls excluded). */
export function gridPoints(f: Field, step: number): PlantPos[] {
  const out: PlantPos[] = [];
  const nx = Math.floor((f.tW / 2 - 1e-6) / step), nz = Math.floor((f.tL / 2 - 1e-6) / step);
  for (let b = -nz; b <= nz; b++) for (let a = -nx; a <= nx; a++) {
    const x = a * step, z = b * step;
    if (Math.abs(x) < f.tW / 2 - step * 0.25 && Math.abs(z) < f.tL / 2 - step * 0.25) out.push([x, z]);
  }
  return out;
}

/** Value-grid spacing (metres) so labels stay `minPx` apart at `pxPerMetre`. */
export function gridStep(pxPerMetre: number, minPx = 34): number {
  for (const s of [0.05, 0.1, 0.2, 0.25, 0.5, 1]) if (s * pxPerMetre >= minPx) return s;
  return 1;
}
