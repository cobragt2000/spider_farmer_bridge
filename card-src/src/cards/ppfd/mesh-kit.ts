// Small geometry kit for the PPFD scene: primitives (box, frustum, quad grid,
// leaflet) are appended into one vertex buffer per material, so all plants are
// one draw call, the fixture two, the tent frame one (phones). Pure arrays; the
// scene turns a MeshData into a three.js BufferGeometry.

import type { Vec3 } from "./camera";

/** Row-major 3x3 rotation. */
export type M3 = readonly [number, number, number, number, number, number, number, number, number];
export const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const rotX = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const rotY = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
export const rotZ = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
export function mulM(a: M3, b: M3): M3 {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return o as unknown as M3;
}
export const applyM = (m: M3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

export type RGB = [number, number, number];
/** "#rrggbb" → 0..1 RGB. */
export const rgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const shade = (c: RGB, k: number): RGB => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

export class MeshData {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }
  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** Append local vertices rotated by `m`, moved by `t`, with one colour (or one per vertex). */
  add(vs: Vec3[], ns: Vec3[], idx: number[], m: M3, t: Vec3, color: RGB | RGB[], uvs?: [number, number][]): void {
    const base = this.vertexCount;
    vs.forEach((v, i) => {
      const p = applyM(m, v), n = applyM(m, ns[i]);
      this.pos.push(p[0] + t[0], p[1] + t[1], p[2] + t[2]);
      this.nor.push(n[0], n[1], n[2]);
      const c = Array.isArray(color[0]) ? (color as RGB[])[i] : (color as RGB);
      this.col.push(c[0], c[1], c[2]);
      if (uvs) this.uv.push(uvs[i][0], uvs[i][1]);
    });
    for (const k of idx) this.idx.push(base + k);
  }
}

/** Axis-aligned box of size (sx, sy, sz) centred on `t` (rotated by `m`), flat-shaded. */
export function box(md: MeshData, size: Vec3, t: Vec3, color: RGB, m: M3 = I3): void {
  const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
  const faces: [Vec3, Vec3, Vec3][] = [ // normal, u, v (u x v = normal)
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [n, u, v] of faces) {
    const c: Vec3 = [n[0] * hx, n[1] * hy, n[2] * hz];
    const su = Math.abs(u[0]) * hx + Math.abs(u[1]) * hy + Math.abs(u[2]) * hz;
    const sv = Math.abs(v[0]) * hx + Math.abs(v[1]) * hy + Math.abs(v[2]) * hz;
    const vs: Vec3[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
      [c[0] + u[0] * su * a + v[0] * sv * b, c[1] + u[1] * su * a + v[1] * sv * b, c[2] + u[2] * su * a + v[2] * sv * b] as Vec3);
 // Lighter tops, darker bottoms: a little form without extra lights.
    const k = n[1] > 0 ? 1.12 : n[1] < 0 ? 0.7 : 0.92;
    md.add(vs, [n, n, n, n], [0, 1, 2, 0, 2, 3], m, t, shade(color, k));
  }
}

/** Frustum along +Y from y = 0 (radius rBot) to y = h (radius rTop), smooth sides, optional caps. */
export function frustum(md: MeshData, rTop: number, rBot: number, h: number, seg: number, t: Vec3, color: RGB, caps = true, m: M3 = I3): void {
  const vs: Vec3[] = [], ns: Vec3[] = [], idx: number[] = [];
  const slope = (rBot - rTop) / (h || 1);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const nl = Math.hypot(1, slope);
    vs.push([rBot * c, 0, rBot * s], [rTop * c, h, rTop * s]);
    ns.push([c / nl, slope / nl, s / nl], [c / nl, slope / nl, s / nl]);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  md.add(vs, ns, idx, m, t, color);
  if (caps) {
    disc(md, rTop, seg, [t[0], t[1] + h, t[2]], shade(color, 1.1), m, 1);
    disc(md, rBot, seg, t, shade(color, 0.6), m, -1);
  }
}

/** Horizontal disc facing up (dir 1) or down (dir -1). */
export function disc(md: MeshData, r: number, seg: number, t: Vec3, color: RGB, m: M3 = I3, dir: 1 | -1 = 1): void {
  const vs: Vec3[] = [[0, 0, 0]], ns: Vec3[] = [[0, dir, 0]], idx: number[] = [];
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; vs.push([r * Math.cos(a), 0, r * Math.sin(a)]); ns.push([0, dir, 0]); }
  for (let i = 1; i <= seg; i++) dir > 0 ? idx.push(0, i + 1, i) : idx.push(0, i, i + 1);
  md.add(vs, ns, idx, m, t, color);
}

/**
 * A flat grid quad from `o` spanned by `u` and `v` (front face = u x v), nu x nv
 * cells, colour per vertex from `colorAt(s, t)` (s, t in 0..1), UVs = (s, t).
 */
export function quadGrid(md: MeshData, o: Vec3, u: Vec3, v: Vec3, nu: number, nv: number, colorAt: (s: number, t: number) => RGB): void {
  const n: Vec3 = (() => {
    const c: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...c) || 1;
    return [c[0] / l, c[1] / l, c[2] / l];
  })();
  const vs: Vec3[] = [], ns: Vec3[] = [], cs: RGB[] = [], uvs: [number, number][] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const s = i / nu, t = j / nv;
    vs.push([o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t]);
    ns.push(n); cs.push(colorAt(s, t)); uvs.push([s, t]);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 2, d = a + nu + 1;
    idx.push(a, b, c, a, c, d);
  }
  md.add(vs, ns, idx, I3, [0, 0, 0], cs, uvs);
}

/**
 * A leaflet along local +X (length `len`, width `wid`), lying flat (normal +Y),
 * pointed tip, slight V fold and droop. Placed by `m` / `t`.
 */
export function leaflet(md: MeshData, len: number, wid: number, t: Vec3, color: RGB, m: M3, segs = 6): void {
  const vs: Vec3[] = [], ns: Vec3[] = [], cs: RGB[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const s = i / segs;
    const x = s * len;
    const hw = (wid / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.08)), 0.85) * (1 - 0.3 * s);
    const y = -0.16 * len * s * s;
    const fold = 0.22 * hw;
    vs.push([x, y + fold, -hw], [x, y, 0], [x, y + fold, hw]);
    ns.push([0, 1, 0], [0, 1, 0], [0, 1, 0]);
    const k = 0.9 + 0.2 * s;
    cs.push(shade(color, k * 0.92), shade(color, k * 1.08), shade(color, k * 0.92));
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3;
    idx.push(a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4);
  }
  md.add(vs, ns, idx, m, t, cs);
}
