// Geometry of the PPFD scene's objects as merged vertex buffers (mesh-kit):
// tent walls / frame / floor, the fixture of the chosen model, its light cone,
// stylised plants and the small textures (glow, fades). Pure: no three.js, no
// DOM; scene-build.ts turns the buffers into meshes.

import type { Vec3 } from "./camera";
import type { PpfdLight } from "./lights";
import type { PlantPos } from "./model";
import { box, disc, frustum, I3, leaflet, MeshData, mulM, quadGrid, rgb, rotY, rotZ, shade, type RGB } from "./mesh-kit";

/** Scene colours for HA's dark and light themes. */
export interface Palette {
  dark: boolean;
  floor: string; wall: string; wallOpacity: number; pole: string;
  floorGrid: number; floorGridOpacity: number;
  outline: number; outlineOpacity: number;
  guide: number; guideOpacity: number;
  pill: string; pillBorder: string; text: string;
}

export function paletteOf(dark: boolean): Palette {
  return dark
    ? { dark, floor: "#20252d", wall: "#aab3bf", wallOpacity: 0.2, pole: "#7c8592", floorGrid: 0xffffff, floorGridOpacity: 0.1,
      outline: 0xffffff, outlineOpacity: 0.55, guide: 0xffffff, guideOpacity: 0.6,
      pill: "rgba(18,22,30,0.88)", pillBorder: "rgba(255,255,255,0.22)", text: "#f2f4f7" }
    : { dark, floor: "#c9cfd7", wall: "#dfe4ea", wallOpacity: 0.55, pole: "#8d96a2", floorGrid: 0x1c2530, floorGridOpacity: 0.12,
      outline: 0x1c2530, outlineOpacity: 0.45, guide: 0x2a3340, guideOpacity: 0.65,
      pill: "rgba(255,255,255,0.95)", pillBorder: "rgba(20,30,45,0.18)", text: "#1b222c" };
}

// ── tent ─────────────────────────────────────────────────────────────────────
/** Deterministic noise in [0, 1) (Mylar crinkle, leaf shades). */
export function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The inside faces of the four walls and the roof (front face = inward, so from
 * outside only the far walls show): silver with vertical crinkle streaks and
 * brighter where the lamp shines on them.
 */
export function tentWalls(tW: number, tL: number, tH: number, lampY: number, pal: Palette): MeshData {
  const md = new MeshData();
  const base = rgb(pal.wall);
  const hw = tW / 2, hl = tL / 2;
  const glow = (y: number) => 0.72 + 0.42 * Math.exp(-Math.pow((y - lampY) / Math.max(0.35, tH * 0.28), 2));
  const wall = (o: Vec3, u: Vec3, v: Vec3, span: number, seed: number) => {
    const nu = Math.max(8, Math.round(span * 28));
    quadGrid(md, o, u, v, nu, 6, (s, t) => {
      const streak = 0.9 + 0.2 * hash01(seed + Math.round(s * nu));
      const edge = 0.82 + 0.18 * Math.sin(Math.PI * s);
      return shade(base, glow(t * tH) * streak * edge);
    });
  };
  wall([-hw, 0, -hl], [tW, 0, 0], [0, tH, 0], tW, 1);    // back
  wall([-hw, 0, hl], [0, 0, -tL], [0, tH, 0], tL, 2);    // left
  wall([hw, 0, -hl], [0, 0, tL], [0, tH, 0], tL, 3);     // right
  wall([hw, 0, hl], [-tW, 0, 0], [0, tH, 0], tW, 4);     // front
  quadGrid(md, [-hw, tH, -hl], [tW, 0, 0], [0, 0, tL], 4, 4, () => shade(base, 0.75)); // roof
  return md;
}

const poleSize = (tW: number, tL: number) => Math.max(0.009, Math.min(0.016, Math.max(tW, tL) * 0.012));

/** The eight horizontal frame poles (floor and roof rectangles) as thin boxes. */
export function tentFrame(tW: number, tL: number, tH: number, pal: Palette): MeshData {
  const md = new MeshData();
  const c = rgb(pal.pole), d = poleSize(tW, tL);
  const hw = tW / 2, hl = tL / 2;
  for (const z of [-hl, hl]) for (const y of [0, tH]) box(md, [tW + d, d, d], [0, y, z], c);
  for (const x of [-hw, hw]) for (const y of [0, tH]) box(md, [d, d, tL + d], [x, y, 0], c);
  return md;
}

/** One corner pole (the scene hides the one right in front of the camera). */
export function tentPole(tW: number, tL: number, tH: number, x: number, z: number, pal: Palette): MeshData {
  const md = new MeshData();
  const d = poleSize(tW, tL);
  box(md, [d, tH, d], [x, tH / 2, z], rgb(pal.pole));
  return md;
}

/** Floor: solid, a little lighter under the lamp. */
export function tentFloor(tW: number, tL: number, pal: Palette): MeshData {
  const md = new MeshData();
  const c = rgb(pal.floor);
  quadGrid(md, [-tW / 2, 0, tL / 2], [tW, 0, 0], [0, 0, -tL], 6, 6, (s, t) => {
    const r = Math.hypot(s - 0.5, t - 0.5) * 1.41;
    return shade(c, 1.12 - 0.22 * r);
  });
  return md;
}

/** Line-segment positions of the floor grid: every `step` m from the centre, majors every 5th. */
export function floorGrid(tW: number, tL: number, step = 0.1): { minor: number[]; major: number[] } {
  const minor: number[] = [], major: number[] = [];
  const hw = tW / 2, hl = tL / 2, y = 0.0015;
  for (let k = -Math.floor(hw / step); k <= Math.floor(hw / step); k++) {
    const x = k * step;
    if (Math.abs(x) > hw - 1e-6) continue;
    (k % 5 === 0 ? major : minor).push(x, y, -hl, x, y, hl);
  }
  for (let k = -Math.floor(hl / step); k <= Math.floor(hl / step); k++) {
    const z = k * step;
    if (Math.abs(z) > hl - 1e-6) continue;
    (k % 5 === 0 ? major : minor).push(-hw, y, z, hw, y, z);
  }
  return { minor, major };
}

/** The light-map plane at canopy height (front face up, UV v = 0 at the front edge like the baked rows). */
export function canopyPlane(tW: number, tL: number, y: number): MeshData {
  const md = new MeshData();
  quadGrid(md, [-tW / 2, y, tL / 2], [tW, 0, 0], [0, 0, -tL], 1, 1, () => [1, 1, 1]);
  return md;
}

// ── fixture ──────────────────────────────────────────────────────────────────
export interface FixtureParts {
  /** Frame, bars and driver (lit metal). */
  metal: MeshData;
  /** LED strips / board (emissive). */
  led: MeshData;
  /** Hanging ropes (line-segment positions), empty when the lamp is at the roof. */
  ropes: number[];
}

/**
 * The chosen fixture at height `y` (its LED plane), in its own frame: long axis
 * along x (lL), bars across z (lW), as drawn; the scene rotates
 * the group for tents wider than deep.
 */
export function fixture(light: PpfdLight, y: number, tH: number): FixtureParts {
  const metal = new MeshData(), led = new MeshData();
  const alu = rgb("#c3c9d1"), dark = rgb("#2e343c"), warm = rgb("#fff3d9");
  const { lL, lW } = light;
  const top = y + 0.004;
  if (light.isBar) {
    const n = Math.max(1, light.barCount);
    const barW = Math.min(0.036, (lL / Math.max(1, n)) * 0.55);
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0 : -lL / 2 + barW / 2 + ((lL - barW) / (n - 1)) * i;
      box(metal, [barW, 0.014, lW * 0.97], [x, top + 0.007, 0], dark);
      box(led, [barW * 0.72, 0.003, lW * 0.92], [x, y, 0], warm);
    }
    for (const z of [-lW / 2, lW / 2]) box(metal, [lL + 0.03, 0.02, 0.026], [0, top + 0.016, z], alu);
  } else {
    box(metal, [lL, 0.016, lW], [0, top + 0.008, 0], alu);
    box(metal, [lL + 0.012, 0.01, lW + 0.012], [0, top + 0.002, 0], dark);
    box(led, [lL * 0.94, 0.003, lW * 0.92], [0, y, 0], warm);
  }
 // Driver on top, centred.
  box(metal, [Math.min(0.2, lL * 0.4), 0.042, Math.min(0.11, lW * 0.3)], [0, top + 0.05, 0], dark);
  const ropes: number[] = [];
  const roof = tH - 0.01;
  if (roof - (top + 0.03) > 0.04) {
    const rx = lL / 2 - 0.02, rz = light.isBar ? lW / 2 : lW / 2 - 0.02;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) ropes.push(sx * rx, top + 0.026, sz * rz, sx * rx * 0.55, roof, sz * rz * 0.55);
  }
  return { metal, led, ropes };
}

/**
 * The light cone: from the LED area at `y` widening to the canopy at `pY`
 * (clipped to the tent), four open sides with v = 1 at the lamp and 0 at the canopy.
 * In the fixture's frame (long axis x).
 */
export function lightCone(light: PpfdLight, y: number, pY: number, spanX: number, spanZ: number): MeshData {
  const md = new MeshData();
  const ax = light.lL * 0.46, az = light.lW * 0.46;
  const d = Math.max(0, y - pY);
  const bx = Math.min(spanX / 2, ax + d * 0.9), bz = Math.min(spanZ / 2, az + d * 0.9);
  const top = y - 0.004, bot = pY + 0.004;
  const T: Vec3[] = [[-ax, top, -az], [ax, top, -az], [ax, top, az], [-ax, top, az]];
  const B: Vec3[] = [[-bx, bot, -bz], [bx, bot, -bz], [bx, bot, bz], [-bx, bot, bz]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    md.add([B[i], B[j], T[j], T[i]], [[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]], [0, 1, 2, 0, 2, 3], I3, [0, 0, 0], [1, 1, 1],
      [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  return md;
}

// ── plants ───────────────────────────────────────────────────────────────────
export interface PlantDims { potH: number; potR: number }

/** Fan-leaf length of a plant `h` metres tall. */
const leafLen = (h: number) => Math.max(0.034, Math.min(0.16, 0.2 * h + 0.025));

/** How far the leaf crown rises above the plant height (the canopy plane): the tops show through the map. */
export function plantCrown(h: number): number {
  return leafLen(h) * 0.42;
}

/** Pot size for a plant `h` metres tall (the pot is part of the plant height). */
export function plantDims(h: number): PlantDims {
  const potH = Math.max(0.018, Math.min(0.24, h * 0.38));
  return { potH, potR: Math.max(0.035, Math.min(0.13, 0.025 + potH * 0.55)) };
}

/**
 * Stylised plants (fabric pot, soil, stem, fan leaves in opposite pairs, a top
 * cluster) whose tops reach `h`, all in one buffer.
 */
export function plants(positions: readonly PlantPos[], h: number): MeshData {
  const md = new MeshData();
  const pot = rgb("#2b2c30"), soil = rgb("#4a3424"), stem = rgb("#5e8a33");
  const greens = [rgb("#3f9a3d"), rgb("#4fae45"), rgb("#2f8238"), rgb("#5bb84c")];
  const { potH, potR } = plantDims(h);
  const stemH = Math.max(0.006, h - potH);
  positions.forEach(([x, z], pi) => {
    frustum(md, potR, potR * 0.82, potH, 20, [x, 0, z], pot);
    disc(md, potR * 0.93, 20, [x, potH - 0.002, z], soil);
    frustum(md, 0.0035, 0.006, stemH * 0.92, 6, [x, potH - 0.002, z], stem, false);
    const nodes = Math.max(1, Math.min(6, Math.round(stemH / 0.07)));
    const L0 = leafLen(h);
    const spin = hash01(pi + 7) * Math.PI;
    for (let k = 0; k < nodes; k++) {
 // The top pair of fans spreads at the canopy height, their tips rising above it.
      const f = nodes === 1 ? 1 : 0.3 + (0.7 * k) / (nodes - 1);
      const y = potH + stemH * f;
      const L = L0 * (1 - (0.38 * k) / Math.max(1, nodes));
      for (const side of [0, Math.PI]) {
        const az = spin + side + (k * Math.PI) / 2;
        const c = greens[(k * 2 + (side ? 1 : 0) + pi) % greens.length];
        fan(md, [x, y, z], az, L, c, k === nodes - 1 ? 0.55 : 0.42 - 0.04 * k);
      }
    }
 // Top cluster: small leaflets pointing up and out.
 // Top cluster: small leaflets pointing up and out, crowning just above the canopy plane.
    const tl = Math.max(0.018, L0 * 0.55);
    for (let a = 0; a < 4; a++) {
      const m = mulM(rotY(spin + (a * Math.PI) / 2 + 0.4), rotZ(0.9));
      leaflet(md, tl, tl * 0.34, [x, h, z], greens[(a + pi + 1) % greens.length], m, 4);
    }
  });
  return md;
}

/** A fan leaf: five to seven leaflets from one point, pointing along azimuth `az`, tilted up by `tilt`. */
function fan(md: MeshData, at: Vec3, az: number, len: number, color: RGB, tilt: number): void {
  const fingers = len > 0.05 ? 7 : 5;
  const spread = fingers === 7 ? 0.42 : 0.5;
  for (let i = 0; i < fingers; i++) {
    const c = i - (fingers - 1) / 2;
    const l = len * (1 - 0.15 * Math.abs(c) - 0.05 * c * c);
    const m = mulM(rotY(az + c * spread), rotZ(tilt + 0.05 * Math.abs(c)));
    leaflet(md, Math.max(0.008, l), Math.max(0.004, l * 0.24), at, shade(color, 1 - 0.04 * Math.abs(c)), m, 5);
  }
}

// ── textures (RGBA bytes) ────────────────────────────────────────────────────
/** A soft radial glow (white, alpha falling off), `n` x `n`. */
export function glowTexture(n = 64): Uint8Array {
  const d = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = Math.hypot((i + 0.5) / n - 0.5, (j + 0.5) / n - 0.5) * 2;
    const a = Math.max(0, 1 - r);
    const k = (j * n + i) * 4;
    d[k] = 255; d[k + 1] = 244; d[k + 2] = 214; d[k + 3] = Math.round(255 * a * a * a);
  }
  return d;
}

/** A vertical fade (1 x n): alpha 0 at row 0 (canopy) rising to 1 at the top (lamp). */
export function fadeTexture(n = 64): Uint8Array {
  const d = new Uint8Array(n * 4);
  for (let j = 0; j < n; j++) {
    const t = (j + 0.5) / n;
    d[j * 4] = 255; d[j * 4 + 1] = 255; d[j * 4 + 2] = 255; d[j * 4 + 3] = Math.round(255 * Math.pow(t, 1.6));
  }
  return d;
}

