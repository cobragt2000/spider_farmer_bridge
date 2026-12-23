// Pots and plants. A plant is generated once per shape (a few variants, reused by
// every pot with the same settings) and merged per material, so 36 plants stay
// light. Heights are cm above the pot's soil.
import type * as THREE from "three";
import { Kit, seeded, type Three, type Vec } from "../kit";
import type { PotSpec } from "../layout";
import type { Materials } from "../kit";
import { Eased, type BuildCtx, type Frame, type Part } from "../part";
import { bucketVessel, cupVessel, valveTray, type Vessel } from "./hydro";

const TAU = Math.PI * 2;

/** One leaflet: a pointed, slightly folded blade along +y, `n` segments per side. */
function blade(T: Three, len: number, wide: number, n: number, bend: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = len * t, half = (wide / 2) * Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.92)) * (1 - t * 0.25), z = -bend * len * t * t;
    pos.push(-half, y, z + half * 0.35, 0, y, z, half, y, z + half * 0.35);
    uv.push(0, t, 0.5, t, 1, t);
    if (i < n) { const a = i * 3; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Palmate leaf: 7 (or 5) leaflets fanned around the stalk. */
function palmate(k: Kit, mat: string, at: THREE.Matrix4, size: number, low: boolean): void {
  const fan: [number, number][] = low ? [[0, 1], [-0.62, 0.8], [0.62, 0.8]] : [[0, 1], [-0.5, 0.86], [0.5, 0.86], [-1, 0.62], [1, 0.62], [-1.5, 0.36], [1.5, 0.36]];
  for (const [a, l] of fan) k.add(mat, blade(k.T, size * l, size * l * 0.27, low ? 2 : 4, 0.18), at.clone().multiply(k.matrix([0, 0, 0], [0, 0, -a])));
}
/** Compound (tomato) leaf: leaflet pairs along a midrib. */
function compound(k: Kit, at: THREE.Matrix4, size: number, low: boolean): void {
  const pairs = low ? 2 : 3;
  for (let i = 0; i < pairs; i++) for (const s of [-1, 1]) {
    k.add("leafTomato", blade(k.T, size * (0.5 - i * 0.06), size * 0.24, low ? 2 : 3, 0.25), at.clone().multiply(k.matrix([0, size * (0.25 + i * 0.24), 0], [0, 0, -s * 1.05])));
  }
  k.add("leafTomato", blade(k.T, size * 0.5, size * 0.28, low ? 2 : 3, 0.25), at.clone().multiply(k.matrix([0, size * 0.78, 0])));
}
/** Transform of a leaf at `p` pointing outwards at angle `a`, raised by `up` (0 = flat). */
function leafAt(k: Kit, p: Vec, a: number, up: number): THREE.Matrix4 {
  const T = k.T, out = new T.Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up));
  const nrm = new T.Vector3(-Math.cos(a) * Math.sin(up), Math.cos(up), -Math.sin(a) * Math.sin(up));
  const right = out.clone().cross(nrm);
  return new T.Matrix4().makeBasis(right, out, nrm).setPosition(p[0], p[1], p[2]);
}

/**
 * A flower: small pointed calyxes in a spiral around a stalk, fat below and pointed on
 * top, with sugar leaves sticking out and hairs that turn from white to rust brown.
 * `low` keeps to one material: fewer draw calls when there are many plants.
 */
function bud(k: Kit, p: Vec, len: number, r: number, rnd: () => number, ripe: number, low: boolean): void {
  const T = k.T, n = Math.max(low ? 7 : 12, Math.min(low ? 16 : 40, Math.round(len * (low ? 1.4 : 3))));
  k.rod(low ? "bud" : "budCore", [p[0], p[1] - 0.6, p[2]], [p[0], p[1] + len * 0.92, p[2]], r * 0.62, r * 0.2, 6);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, a = i * 2.39996 + rnd() * 0.5, girth = r * (t < 0.18 ? 0.7 + t * 1.7 : 1.05 - 0.78 * ((t - 0.18) / 0.82)), size = r * (0.62 - 0.22 * t) * (0.85 + rnd() * 0.3);
    const c = Math.cos(a), z = Math.sin(a), q = girth * 0.62;
    k.add(low || i % 3 ? "bud" : "bud2", new T.OctahedronGeometry(size, 0), leafAt(k, [p[0] + c * q, p[1] + t * len, p[2] + z * q], a, 0.75 + t * 0.6).multiply(k.matrix([0, 0, 0], [0, rnd() * 1.5, 0], [0.78, 1.5, 0.78])));
    if (i % (low ? 5 : 3) === 0) k.add(low ? "leaf" : "leaf2", blade(T, r * (2.3 - t), r * 0.5, 2, 0.12), leafAt(k, [p[0] + c * q * 0.6, p[1] + t * len, p[2] + z * q * 0.6], a + 0.4, 0.35 + t * 0.6));
    if (!low && rnd() < 0.45) {
      const h = girth + size * 0.9;
      k.rod(ripe > 0.55 && rnd() < ripe ? "hair" : "hairYoung", [p[0] + c * girth * 0.7, p[1] + t * len + 0.2, p[2] + z * girth * 0.7], [p[0] + Math.cos(a + 0.5) * h, p[1] + t * len + size + 0.5, p[2] + Math.sin(a + 0.5) * h], 0.09, 0.05, 3);
    }
  }
}

/** Bushy plant: a main stem with side branches, or a flat (topped) canopy. */
function bush(k: Kit, H: number, spread: number, flat: boolean, flowering: boolean, ripe: number, rnd: () => number, low: boolean): void {
  const R = Math.min(spread, Math.max(6, H * (flat ? 0.75 : 0.42)));
  const leaf = Math.max(3.5, Math.min(13, 4 + H * 0.12)), mat = () => (low || rnd() > 0.5 ? "leaf" : "leaf2");
  const tips: { p: Vec; len: number }[] = [];
  if (flat) {
    const y0 = H * 0.24, arms = 4, n = Math.max(6, Math.min(low ? 9 : 16, Math.round(R * 0.7)));
    k.rod("stem", [0, 0, 0], [0, y0, 0], 1, 0.8);
    const elbows: Vec[] = [];
    for (let i = 0; i < arms; i++) { const a = (i / arms) * TAU + rnd() * 0.4, e: Vec = [Math.cos(a) * R * 0.4, y0 + H * 0.12, Math.sin(a) * R * 0.4]; k.rod("stem", [0, y0, 0], e, 0.75, 0.6); elbows.push(e); palmate(k, mat(), leafAt(k, [e[0] * 0.5, (y0 + e[1]) / 2, e[2] * 0.5], a + 0.8, 0.05), leaf * 1.3, low); }
    for (let i = 0; i < n; i++) {
      // Sunflower spacing: an even canopy whatever the number of tips.
      const a = i * 2.39996, q = R * Math.sqrt((i + 0.5) / n), blen = flowering ? Math.min(13, H * 0.2) * (0.7 + 0.4 * ripe) : 0;
      const p: Vec = [Math.cos(a) * q, Math.max(y0 + 3, H - blen - rnd() * H * 0.05), Math.sin(a) * q];
      const e = elbows.reduce((b, c) => (Math.hypot(c[0] - p[0], c[2] - p[2]) < Math.hypot(b[0] - p[0], b[2] - p[2]) ? c : b));
      k.rod("stem", e, p, 0.5, 0.35);
      for (const t of [0.12, 0.45, 0.75, 0.97]) palmate(k, mat(), leafAt(k, [e[0] + (p[0] - e[0]) * t, e[1] + (p[1] - e[1]) * t, e[2] + (p[2] - e[2]) * t], a + (rnd() - 0.5) * 2.4, 0.2), leaf * (1.25 - t * 0.35 + rnd() * 0.2), low);
      tips.push({ p, len: blen });
    }
  } else {
    const top = flowering ? H * 0.8 : H * 0.95;
    k.rod("stem", [0, 0, 0], [0, top, 0], Math.min(1.3, 0.5 + H * 0.008), 0.35, 7);
    const nodes = Math.max(3, Math.min(low ? 6 : 9, Math.round(H / 8)));
    for (let i = 0; i < nodes; i++) {
      const t = (i + 0.7) / (nodes + 0.4), y = top * (0.08 + 0.86 * t), reach = R * (1 - 0.66 * t) * (i === 0 ? 0.85 : 1);
      for (const s of [0, Math.PI]) {
        // Branches leave the stem flat and bend up to the light.
        const a = i * 1.57 + s + rnd() * 0.5, blen = flowering ? Math.min(11, 3 + H * 0.07) * (0.6 + 0.5 * ripe) * (1 - t * 0.25) : 0;
        const along = (f: number): Vec => [Math.cos(a) * reach * f, Math.min(H - 2 - blen, y + reach * (0.3 * f + 0.62 * f * f)), Math.sin(a) * reach * f], mid = along(0.55), p = along(1);
        k.rod("stem", [0, y, 0], mid, 0.42, 0.34, 5).rod("stem", mid, p, 0.34, 0.24, 5);
        palmate(k, mat(), leafAt(k, [Math.cos(a + 0.6) * 1.2, y, Math.sin(a + 0.6) * 1.2], a + 0.8, 0.1), leaf * (1.4 - t * 0.5), low);
        palmate(k, mat(), leafAt(k, mid, a - 0.75, 0.15), leaf * (1.2 - t * 0.45), low);
        palmate(k, mat(), leafAt(k, along(0.85), a + 0.6, 0.3), leaf * (0.95 - t * 0.3), low);
        tips.push({ p, len: blen });
        if (flowering && !low && reach > 9) tips.push({ p: [mid[0], mid[1] + 0.5, mid[2]], len: blen * 0.5 });
      }
    }
    tips.push({ p: [0, top, 0], len: flowering ? H * 0.2 : 0 });
  }
  for (const { p, len } of tips) {
    if (len > 0) bud(k, p, len, Math.min(3.2, 0.8 + len * 0.17) * (0.7 + 0.45 * ripe), rnd, ripe, low);
    else for (let q = 0; q < 3; q++) palmate(k, mat(), leafAt(k, p, q * 2.1 + rnd(), 0.6), leaf * 0.55, low);
  }
}

function tomato(k: Kit, H: number, spread: number, ripe: number, rnd: () => number, low: boolean): void {
  const R = Math.min(spread, Math.max(7, H * 0.32)), nodes = Math.max(3, Math.min(low ? 7 : 11, Math.round(H / 8)));
  k.rod("alu", [2, -4, 0], [2, H + 4, 0], 0.35, 0.35, 5);
  k.rod("stemTomato", [0, 0, 0], [0, H, 0], Math.min(1.2, 0.5 + H * 0.007), 0.35, 7);
  for (let i = 0; i < nodes; i++) {
    const t = (i + 0.6) / nodes, y = H * t, a = i * 2.4 + rnd() * 0.4, size = R * (1.05 - 0.45 * t);
    compound(k, leafAt(k, [0, y, 0], a, 0.35 - 0.35 * (1 - t)), size, low);
    compound(k, leafAt(k, [0, y + 1, 0], a + 2.2, 0.25), size * 0.85, low);
    if (i > 0 && i < nodes - 1 && i % 2 === 0) {
      // Lower trusses ripen first.
      const b = a + 1.1, n = low ? 3 : 5;
      for (let q = 0; q < n; q++) {
        const s = q % 2 ? 1 : -1, p: Vec = [Math.cos(b) * (3.4 + q * 0.7) - Math.sin(b) * s * 1.5, y - 1.5 - q * 1.9, Math.sin(b) * (3.4 + q * 0.7) + Math.cos(b) * s * 1.5], done = ripe * 1.4 - t > q * 0.06;
        if (ripe < 0.18) k.ball("blossom", 0.8, p, 1, 6, 4); else k.ball(done ? "tomato" : "tomatoGreen", (1.2 + ripe * 1.2) * (1 - q * 0.05), p, 1, 9, 7);
      }
      k.rod("stemTomato", [0, y, 0], [Math.cos(b) * (3.4 + n * 0.7), y - n * 1.8, Math.sin(b) * (3.4 + n * 0.7)], 0.25, 0.15, 4);
    }
  }
}

function lettuce(k: Kit, H: number, spread: number, rnd: () => number, low: boolean): void {
  const h = Math.min(H, 32), R = Math.min(spread, h * 0.75), n = low ? 14 : 24;
  for (let i = 0; i < n; i++) {
    const t = i / n, a = i * 2.39996, up = 0.25 + t * 1.05, len = R * (1.1 - 0.45 * t);
    k.add("leafLettuce", blade(k.T, len, len * 0.8, low ? 3 : 5, -0.12 + rnd() * 0.1), leafAt(k, [Math.cos(a) * 0.6, 0.4 + t * 1.5, Math.sin(a) * 0.6], a, up));
  }
}
function seedling(k: Kit, H: number, rnd: () => number): void {
  const h = Math.min(H, 14);
  k.rod("stem", [0, 0, 0], [0, h * 0.7, 0], 0.25, 0.2, 5);
  for (let i = 0; i < 4; i++) k.add("leaf2", blade(k.T, h * (i < 2 ? 0.45 : 0.3), h * 0.18, 3, 0.2), leafAt(k, [0, h * (i < 2 ? 0.7 : 0.45), 0], i * 1.57 + rnd() * 0.3 + (i > 1 ? 1.57 : 0), 0.45));
}

const VARIANTS = 3;
/** Plants by shape: geometry is shared between pots and freed with the cache. */
export class PlantCache {
  private readonly made = new Map<string, THREE.Group>();
  private readonly users = new Map<string, number>();
  constructor(private readonly T: Three, private readonly M: Materials) {}

  take(p: PotSpec, low: boolean): { key: string; group: THREE.Group } | null {
    if (p.plant === "none") return null;
    const key = [p.plant, p.flat, Math.round(p.height), p.spread, p.ripe, low, p.n % VARIANTS].join("|");
    let g = this.made.get(key);
    if (!g) {
      const k = new Kit(this.T, this.M), rnd = seeded((p.n % VARIANTS) * 31 + 7), H = p.height;
      if (p.plant === "tomato") tomato(k, H, p.spread, p.ripe, rnd, low);
      else if (p.plant === "lettuce") lettuce(k, H, p.spread, rnd, low);
      else if (p.plant === "seedling") seedling(k, H, rnd);
      else bush(k, H, p.spread, p.flat, p.plant === "flower", p.ripe, rnd, low);
      g = k.build();
      this.made.set(key, g);
    }
    this.users.set(key, (this.users.get(key) ?? 0) + 1);
    const copy = g.clone(true); // meshes are new, geometry and materials shared
    copy.traverse((o) => { o.userData.shared = true; });
    return { key, group: copy };
  }
  drop(key: string): void {
    const n = (this.users.get(key) ?? 1) - 1;
    if (n > 0) { this.users.set(key, n); return; }
    this.users.delete(key);
    this.made.get(key)?.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    this.made.delete(key);
  }
}

const SOILS = new Map([["Clay soil", "soilClay"], ["Coco coir", "soilCoco"], ["Peat soil", "soilPeat"]]);

export function buildPot(c: BuildCtx, plants: PlantCache): Part {
  const p = c.item.pot!, k = c.kit(), { r, h } = p, soilY = p.pot === "block" ? h : h * 0.9;
  const soil = SOILS.get(p.soil) ?? "soil";
  const seg = c.low ? 18 : 30;
  if (p.tray) valveTray(k, r, p.tray);
  const hydro: Vessel | null = p.site === "bucket" ? bucketVessel(c, k, p) : p.site === "cup" ? cupVessel(c, k, p) : null;
  if (hydro) { /* drawn */ } else if (p.pot === "square") {
    const s = r * 1.62;
    for (const [x, z, sx, sz] of [[0, -s / 2, s, 0.8], [0, s / 2, s, 0.8], [-s / 2, 0, 0.8, s], [s / 2, 0, 0.8, s]]) k.box("plastic", [sx, h, sz], [x, h / 2, z]);
    k.box("plastic", [s, 0.6, s], [0, 0.3, 0]).box(soil, [s - 0.8, 0.6, s - 0.8], [0, soilY - 0.3, 0]);
  } else if (p.pot === "block") {
    k.box("foil", [r * 1.6, h, r * 1.6], [0, h / 2, 0]).box("wool", [r * 1.55, 0.8, r * 1.55], [0, h, 0]);
  } else {
    const mat = p.pot === "fabric" ? "fabric" : p.pot === "bucket" ? "bucket" : "plastic", foot = p.pot === "fabric" ? r * 0.94 : r * 0.8;
    k.cyl(mat, foot, r, h, [0, h / 2, 0], [0, 0, 0], seg, true).disc(mat, foot, [0, 0.4, 0], [-Math.PI / 2, 0, 0], seg);
    k.ring(mat, r, Math.min(0.8, r * 0.06), [0, h, 0], [Math.PI / 2, 0, 0], seg);
    if (p.pot === "bucket") {
      k.cyl("bucket", r * 1.02, r * 1.02, 1.6, [0, h + 0.4, 0], [0, 0, 0], seg).cyl("black", r * 0.5, r * 0.5, 0.6, [0, h + 1.4, 0], [0, 0, 0], seg);
    } else k.disc(soil, r * 0.97, [0, soilY, 0], [-Math.PI / 2, 0, 0], seg);
    if (p.pot === "fabric" && !c.low) for (const s of [-1, 1]) k.ring("fabric", r * 0.22, 0.5, [s * r * 0.99, h - 1, 0], [0, Math.PI / 2, 0], 12, Math.PI);
  }
  // One spike per soil probe in this pot, near the front edge, with its cable.
  const y0 = hydro ? hydro.y : p.pot === "bucket" ? h + 1.6 : soilY;
  for (let i = 0; i < (p.site === "cup" ? 0 : Math.min(4, p.probes)); i++) {
    const a = 1.25 + i * 0.6, x = Math.cos(a) * r * 0.62, z = Math.sin(a) * r * 0.62;
    k.box("white", [3, 5.6, 1.8], [x, y0 + 3.4, z]).box("black", [2, 0.7, 0.2], [x, y0 + 5, z + 1]);
    for (const q of [-0.9, 0, 0.9]) k.rod("alu", [x + q, y0 + 0.6, z], [x + q, y0 - 2, z], 0.15, 0.15, 4);
    k.tube("cable", [[x, y0 + 6, z], [x * 1.3, y0 + 7.5, z * 1.3], [Math.cos(a) * r * 1.12, y0, Math.sin(a) * r * 1.12], [Math.cos(a) * r * 1.16, 1, Math.sin(a) * r * 1.16]], 0.22, 14, 5);
  }
  const drip = c.M.own({ color: 0x27414f, emissive: 0x30c8ff, emissiveIntensity: 0, roughness: 0.4 });
  const group = k.build();
  const plant = plants.take(p, c.low), sway = new c.T.Group();
  sway.position.y = y0;
  if (plant) sway.add(plant.group);
  group.add(sway);
  // Drip ring: lit while its pump runs (set by the engine through userData.wet).
  const ring = new c.T.Mesh(new c.T.TorusGeometry(r * 0.55, 0.45, 6, 24), drip);
  ring.rotation.x = Math.PI / 2; ring.position.y = y0 + 0.9; ring.visible = false;
  group.add(ring);
  hydro?.add?.(group);
  const wet = new Eased();
  let blow = 0, ax = 0, az = 0;
  const phase = p.n * 1.37;
  return {
    group, hang: sway, top: h * 0.35, // the label sits on the pot, not on the plant
    set() {
      ring.visible = group.userData.hosed === true;
      wet.to = group.userData.wet === true ? 1 : 0;
      const wind = group.userData.wind as [number, number] | undefined;
      ax = wind?.[1] ?? 0; az = -(wind?.[0] ?? 0); blow = Math.hypot(ax, az);
      hydro?.set?.(group);
    },
    tick(f: Frame) {
      drip.emissiveIntensity = wet.step(f.dt) * 1.4;
      hydro?.tick?.(f);
      const g = 0.55 + 0.3 * Math.sin(f.t * 2.1 + phase) + 0.15 * Math.sin(f.t * 5.3 + phase * 2);
      const e = Math.min(1, f.dt * 3);
      sway.rotation.x += (ax * g * 0.09 - sway.rotation.x) * e;
      sway.rotation.z += (az * g * 0.09 - sway.rotation.z) * e;
    },
    busy: () => blow > 0.01 || wet.moving || hydro?.busy?.() === true,
    level: hydro?.level,
    dispose() { if (plant) { sway.remove(plant.group); plants.drop(plant.key); } },
  };
}
