// Plants, and the pot each stands in (pots.ts, hydro.ts). A plant is generated once per shape (a few variants, reused by
// every pot with the same settings) and merged per material, so 36 plants stay
// light. There are two drawings of each: a simple one, which also casts the shadow, and the
// full one, made when the camera first comes close. Heights are cm above the pot's soil.
import type * as THREE from "three";
import { Kit, seeded, type Three, type Vec } from "../kit";
import type { PotSpec } from "../layout";
import type { Materials } from "../kit";
import { Eased, type BuildCtx, type Frame, type Part } from "../part";
import { GOLDEN, Leaves, limb, Spikes, STRAINS, type Detail, type Room, type Strain } from "./foliage";
import { bucketVessel, cupVessel, valveTray, type Vessel } from "./hydro";
import { drawPot } from "./pots";
import { SPECIES } from "./species";

const TAU = Math.PI * 2;

/** What is known of a flowering plant: height and reach, how ripe, and the height of a net it is tied under (0 = none). */
interface Habit { H: number; R: number; room: Room; flowering: boolean; ripe: number; net: number; detail: Detail; rnd: () => number; strain: Strain }

/** Trained plant (topped, tied down, or under a net): limbs lie flat, shoots rise from them to one even height. */
function canopy(k: Kit, { H, room, flowering, ripe, net, detail, rnd, strain }: Habit): void {
  const leaves = new Leaves(k, rnd, detail, room, strain), spikes = flowering ? new Spikes(k, rnd, detail, 0.17 * strain.fat, ripe, 1, undefined, strain) : null, age = Math.max(0, ripe - 0.7);
  // It fills the room it has: with its neighbours, a closed roof of leaves.
  const most = H * 0.85, x0 = Math.max(room[0] + 3, -most), z0 = Math.max(room[2] + 3, -most), W = Math.min(room[1] - 3, most) - x0, D = Math.min(room[3] - 3, most) - z0;
  const fit = (s: number): number => Math.max(2, Math.min(detail > 1 ? (s > 62 ? 6 : 4) : 3, Math.round(s / 10.5))), nx = fit(W), nz = fit(D), gap = Math.sqrt((W * D) / (nx * nz)), size = Math.max(4, Math.min(14, gap * 1.05, H * 0.3));
  const fork = Math.max(H * 0.1, Math.min(H * 0.24, 16)), lie = Math.min(H * 0.78, Math.max(fork + H * 0.06, net > fork ? net - 4 : fork + (H - fork) * 0.36));
  const thick = Math.min(1.15, 0.35 + H * 0.01), steps = [3, 5, 8][detail], sides = [4, 5, 7][detail];
  // The closed roof leaves little light for what is under it.
  const lit = (y: number): number => 0.12 + 0.88 * Math.max(0, Math.min(1, (y - lie * 0.7) / (H * 0.9 - lie * 0.7))) ** 0.75;
  limb(k, [[0, -2, 0], [0.3, fork * 0.5, -0.2], [0, fork, 0]], thick, thick * 0.82, 3, sides);
  for (let i = 0; i < 1 + detail; i++) leaves.put([0, fork * (0.4 + i * 0.24), 0], i * 2.1 + rnd(), 0.2, size * 0.75, size * 0.3, age * 2, 0.15);
  const arms = Array.from({ length: 4 }, (_, i) => {
    const a = (i + 0.5) * (TAU / 4) + (rnd() - 0.5) * 0.35, end: Vec = [x0 + W * (0.5 + Math.cos(a) * 0.31), lie, z0 + D * (0.5 + Math.sin(a) * 0.31)];
    limb(k, [[0, fork - 0.5, 0], [end[0] * 0.32, fork + (lie - fork) * 0.55, end[2] * 0.32], end], thick * 0.68, thick * 0.48, steps, sides);
    // Long bare limbs, under a high net, carry a few leaves on their way up.
    const more = Math.min(7, Math.round((lie - fork) / 15));
    if (more > 2) for (let q = 0; q < more; q++) { const u = (q + 0.5) / more, f = u < 0.55 ? u * 0.58 : 0.32 + (u - 0.55) * 1.51; leaves.put([end[0] * f, fork + (lie - fork) * u, end[2] * f], a + q * GOLDEN, 0.3, size * (0.8 + rnd() * 0.3), size * 0.34, age * 1.6, 0.2 + 0.15 * u); }
    else for (const t of detail ? [0.4, 0.8] : [0.7]) leaves.put([end[0] * t, fork + (lie - fork) * (t < 0.5 ? 0.5 : 0.86), end[2] * t], a + (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.5), 0.35, size * 0.95, size * 0.33, age * 1.6, 0.25);
    return end;
  });
  for (let i = 0; i < nx * nz; i++) {
    const near = (n: number): number => n + 0.5 + (rnd() - 0.5) * 0.42, x = x0 + (near(i % nx) * W) / nx, z = z0 + (near(Math.floor(i / nx)) * D) / nz;
    const from = arms.reduce((p, q) => (Math.hypot(q[0] - x, q[2] - z) < Math.hypot(p[0] - x, p[2] - z) ? q : p)), len = spikes ? Math.max(3, Math.min(24, (H - lie) * 0.56, gap * 2.1)) * Math.min(1.2, strain.long) * (0.42 + 0.62 * ripe) * (0.86 + rnd() * 0.26) : 0;
    const base = H - rnd() * H * 0.045 - (len || size * 0.4), bend = lie + H * 0.02 + rnd() * 2;
    limb(k, [[from[0] * 0.9, lie - 1.2, from[2] * 0.9], [from[0] + (x - from[0]) * 0.78, bend, from[2] + (z - from[2]) * 0.78], [x, lie + (base - lie) * 0.5, z], [x, base + len * 0.3, z]], thick * 0.4, thick * 0.23, steps, Math.min(5, sides));
    const n = Math.max([3, 4, 5][detail], Math.min(13, Math.round((base - lie) / [11, 8, 6][detail]))) + (spikes ? 0 : 1);
    for (let q = 0; q < n; q++) {
      const t = (q + 0.6) / n, y = lie + 2 + (base - lie) * t;
      leaves.put([x, y, z], q * GOLDEN + i + rnd() * 0.6, 0.3 + rnd() * 0.25, size * (1.05 - 0.42 * t) * (0.85 + rnd() * 0.3), size * (0.42 - 0.22 * t), age * (1.4 - t), lit(y));
    }
    tip(leaves, spikes, [x, base, z], len, size * 0.55, i, detail, 0.9);
  }
}
/** End of a shoot: a flower spike with a few small leaves at its foot, or a tuft of young leaves. */
function tip(leaves: Leaves, spikes: Spikes | null, p: Vec, len: number, size: number, turn: number, detail: Detail, lit: number): void {
  spikes?.put(p, len, 1, 0.16, lit);
  const n = spikes ? 1 + detail : 3 + detail;
  for (let q = 0; q < n; q++) leaves.put([p[0], p[1] + len * (0.02 + q * 0.13), p[2]], q * 2.2 + turn * 1.7, spikes ? 0.5 : 0.55 + q * 0.14, size * (1 - q * 0.12), size * 0.26, 0, lit + 0.08);
}
/** Free-growing plant: a leader with a spike on top, branches in pairs that bend up to the light. */
function bush(k: Kit, { H, R: reach, room, flowering, ripe, detail, rnd, strain }: Habit): void {
  const leaves = new Leaves(k, rnd, detail, room, strain), age = Math.max(0, ripe - 0.7), swell = 0.42 + 0.62 * ripe, lone = strain.lone === true;
  // The many small spikes of the branches are made simpler than the one on top.
  const spikes = flowering ? new Spikes(k, rnd, Math.max(0, detail - 1) as Detail, 0.19 * strain.fat, ripe, 1, undefined, strain) : null;
  const leader = flowering ? new Spikes(k, rnd, detail, 0.15 * strain.fat * (lone ? 1.05 : 1), ripe, detail ? (lone ? 0.6 : 0.68) : 1, 1, strain) : null;
  const R = Math.min(Math.min(reach, Math.max(6, H * 0.4)) * strain.reach, within(room) + 2);
  const crown = spikes ? Math.min(lone ? 52 : 34 * strain.long, H * (lone ? 0.46 : 0.3 * strain.long)) * swell : 0, top = H - (crown || Math.min(6, H * 0.08)), size = Math.max(4, Math.min(14, 4 + H * 0.12, 3 + within(room))), thick = Math.min(1.1, 0.3 + H * 0.009);
  const nodes = Math.max(3, Math.min([5, 7, 9][detail], Math.round((H / 8) * strain.branches))), steps = [2, 3, 5][detail], sides = [4, 5, 7][detail];
  // Light: from above and from outside.
  const lit = ([x, y, z]: Vec): number => 0.08 + 0.5 * Math.min(1, Math.hypot(x, z) / (R * Math.max(0.3, 1 - (0.62 * y) / H))) + 0.52 * (y / H) ** 1.4;
  limb(k, [[0, -2, 0], [0.4, H * 0.3, 0.2], [-0.2, H * 0.6, 0], [0, top + crown * 0.4, 0]], thick, 0.32, [3, 5, 8][detail], sides);
  for (let i = 0; i < nodes; i++) {
    const t = (i + 0.7) / (nodes + 0.4), y = top * (0.08 + 0.88 * t), out = R * (1 - 0.62 * t) * (i ? 1 : 0.85);
    for (const s of [0, Math.PI]) {
      const a = i * 1.57 + s + rnd() * 0.5, len = spikes ? Math.min(17 * strain.long, 4 + H * 0.12 * strain.long) * swell * (1 - t * 0.3) * (lone ? 0.62 : 1) : 0;
      const along = (f: number): Vec => [Math.cos(a) * out * f, Math.min(H - 2 - len, y + out * (0.34 * f + 0.66 * f * f)), Math.sin(a) * out * f], end = along(1), node: Vec = [Math.cos(a + 0.8), y, Math.sin(a + 0.8)];
      limb(k, [[0, y, 0], along(0.4), along(0.75), end], thick * 0.36, thick * 0.2, steps, Math.min(5, sides));
      leaves.put(node, a + 0.8, 0.15, size * (1.4 - t * 0.5), size * 0.45, age * (1.6 - t), lit([node[0] * size, y, node[2] * size]));
      for (const f of detail ? [0.42, 0.7, 0.9] : [0.7]) leaves.put(along(f), a + (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.4), 0.25, size * (1.18 - t * 0.4) * (1.1 - f * 0.4), size * 0.28, age, lit(along(f)));
      tip(leaves, spikes, end, len, size * 0.6, i, detail, lit([end[0], end[1] + len / 2, end[2]]));
      if (spikes && detail > 1 && out > 9) spikes.put(along(0.62), len * 0.55, 1.1, 0.4, lit(along(0.62)));
    }
  }
  tip(leaves, leader, [0, top, 0], crown, size * 0.7, 1, detail, 1);
}

/** How far it is from the foot of a plant to the nearest side of its room. */
const within = (r: Room): number => Math.max(6, Math.min(-r[0], r[1], -r[2], r[3]));
/** Faces looked at in one go. */
const STRETCH = 240;
/**
 * Finding what is under a finger tests every face of a mesh, and a plant has tens of thousands.
 * Its faces lie next to each other leaf by leaf: here only the stretches whose box the ray meets are looked at.
 */
function quickPick(T: Three, mesh: THREE.Mesh): void {
  const g = mesh.geometry, faces = g.index ? g.index.count / 3 : 0;
  if (faces < STRETCH * 4) return;
  const usual = T.Mesh.prototype.raycast, back = new T.Matrix4(), ray = new T.Ray(), box = new T.Box3(), hit = new T.Vector3();
  mesh.raycast = (caster, hits) => {
    let boxes = g.userData.boxes as Float32Array | undefined;
    if (!boxes) {
      const P = g.attributes.position.array, I = g.index!.array; boxes = g.userData.boxes = new Float32Array(Math.ceil(faces / STRETCH) * 6);
      for (let q = 0; q < boxes.length; q += 6) {
        for (let e = 0; e < 3; e++) { boxes[q + e] = Infinity; boxes[q + 3 + e] = -Infinity; }
        for (let i = (q / 6) * STRETCH * 3, end = Math.min(I.length, i + STRETCH * 3); i < end; i++) for (let e = 0; e < 3; e++) { const v = P[I[i] * 3 + e]; if (v < boxes[q + e]) boxes[q + e] = v; if (v > boxes[q + 3 + e]) boxes[q + 3 + e] = v; }
      }
    }
    ray.copy(caster.ray).applyMatrix4(back.copy(mesh.matrixWorld).invert());
    for (let q = 0; q < boxes.length; q += 6) {
      box.min.set(boxes[q], boxes[q + 1], boxes[q + 2]); box.max.set(boxes[q + 3], boxes[q + 4], boxes[q + 5]);
      if (!ray.intersectBox(box, hit)) continue;
      g.setDrawRange((q / 6) * STRETCH * 3, STRETCH * 3); usual.call(mesh, caster, hits);
    }
    g.setDrawRange(0, Infinity);
  };
}

/** What still sticks out of a crowded tent is pressed flat against its wall (cm past the plant's room). */
const EDGE = 4.5;
function press(g: THREE.Group, [x0, x1, z0, z1]: Room): void {
  g.traverse((o) => {
    const p = (o as THREE.Mesh).geometry?.attributes.position;
    if (!p) return;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      if (x < x0 - EDGE) p.setX(i, x0 - EDGE); else if (x > x1 + EDGE) p.setX(i, x1 + EDGE);
      if (z < z0 - EDGE) p.setZ(i, z0 - EDGE); else if (z > z1 + EDGE) p.setZ(i, z1 + EDGE);
    }
  });
}
/** Different plants of the same size; more of them where they are seen close. */
const VARIANTS = [3, 3, 5];
/** What only the sun sees: the simple drawing of a plant that is shown in full. */
export const SHADE_LAYER = 1;
interface Made { group: THREE.Group; full: THREE.Group | null; draw: () => THREE.Group }
export interface Plant {
  key: string;
  /** Holds its drawings. */
  group: THREE.Group;
  /** Shows it in full or simply. Not done (false) when the full drawing has yet to be made and `make` is false. */
  close(on: boolean, make: boolean): boolean;
}
/** Plants by shape: geometry is shared between pots and freed with the cache. */
export class PlantCache {
  private readonly made = new Map<string, Made>();
  private readonly users = new Map<string, number>();
  constructor(private readonly T: Three, private readonly M: Materials) {}

  take(p: PotSpec, low: boolean): Plant | null {
    if (p.plant === "none") return null;
    const detail = low ? 0 : p.detail, key = [p.plant, p.strain, p.flat, Math.round(p.height), p.spread, p.ripe, p.flat && p.net, p.room, p.r, low, detail, p.n % VARIANTS[detail]].join("|");
    let m = this.made.get(key);
    if (!m) { m = { group: this.draw(p, low, detail, true), full: null, draw: () => this.draw(p, low, detail, false) }; this.made.set(key, m); }
    this.users.set(key, (this.users.get(key) ?? 0) + 1);
    // Meshes are new, geometry and materials shared.
    const one = m, group = new this.T.Group(), simple = one.group.clone(true); let full: THREE.Group | null = null, near = false;
    simple.traverse((o) => { o.userData.shared = true; if ((o as THREE.Mesh).isMesh) quickPick(this.T, o as THREE.Mesh); });
    group.add(simple);
    return { key, group, close: (on, make) => {
      if (on === near) return true;
      if (on && !full) {
        if (!one.full && !make) return false;
        full = (one.full ??= one.draw()).clone(true); full.userData.nopick = true;
        full.traverse((o) => { o.userData.shared = true; o.castShadow = false; });
        group.add(full);
      }
      near = on; full!.visible = on;
      simple.traverse((o) => o.layers.set(on ? SHADE_LAYER : 0));
      return true;
    } };
  }
  private draw(p: PotSpec, low: boolean, detail: Detail, far: boolean): THREE.Group {
    const k = new Kit(this.T, this.M, low, far), rnd = seeded((p.n % VARIANTS[detail]) * 31 + 7), H = p.height;
    if (p.plant === "flower" || p.plant === "veg") (p.flat ? canopy : bush)(k, { H, R: p.spread, room: p.room, flowering: p.plant === "flower", ripe: p.ripe, net: p.net, detail, rnd, strain: STRAINS[p.strain] });
    else if (p.plant !== "none") SPECIES[p.plant].draw({ k, H, R: Math.min(p.spread, within(p.room) + 1), ripe: p.ripe, detail, rnd, room: p.room, pot: p.r });
    const g = k.build();
    press(g, p.room);
    return g;
  }
  drop(key: string): void {
    const n = (this.users.get(key) ?? 1) - 1;
    if (n > 0) { this.users.set(key, n); return; }
    this.users.delete(key);
    const gone = this.made.get(key), of = (list: Iterable<Made>): Set<THREE.Material> => {
      const all = new Set<THREE.Material>();
      for (const { group, full } of list) for (const g of [group, full]) g?.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) all.add(m as THREE.Material); });
      return all;
    };
    for (const g of [gone?.group, gone?.full]) g?.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    this.made.delete(key);
    // Pictures that no other plant uses go with it.
    if (gone) this.M.forget(of([gone]), of(this.made.values()));
  }
}

const SOILS = new Map([["Clay soil", "soilClay"], ["Coco coir", "soilCoco"], ["Peat soil", "soilPeat"]]);

export function buildPot(c: BuildCtx, plants: PlantCache): Part {
  const p = c.item.pot!, k = c.kit(), { r, h } = p, soilY = p.pot === "block" ? h : h * 0.9;
  const soil = SOILS.get(p.soil) ?? "soil";
  const seg = c.low ? 18 : 30;
  if (p.tray) valveTray(k, r, p.tray);
  const hydro: Vessel | null = p.site === "bucket" ? bucketVessel(c, k, p) : p.site === "cup" ? cupVessel(c, k, p) : null;
  if (!hydro) drawPot(k, p, soil, soilY, seg, c.low);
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
    close: plant ? { from: y0, to: y0 + p.height, r: p.spread, show: (on, make) => plant.close(on, make) } : undefined,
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
