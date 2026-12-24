// Every look of every device and every plant: whole (finite, faces outwards), not too heavy,
// where the layout expects it, and gone for good when it is taken away.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import { CATALOG, EXHAUST_LOOKS, LIGHT_LOOKS, lookInfo, looksOf, PUMP_LOOKS } from "../../../src/cards/tent3d/catalog";
import { Kit, Materials, type Three } from "../../../src/cards/tent3d/kit";
import type { Item, PotSpec, Spec } from "../../../src/cards/tent3d/layout";
import { buildBlower } from "../../../src/cards/tent3d/models/air";
import { buildGas, buildRing, gasSize } from "../../../src/cards/tent3d/models/co2";
import { buildDevice } from "../../../src/cards/tent3d/models/devices";
import { PlantCache } from "../../../src/cards/tent3d/models/plants";
import { SPECIES } from "../../../src/cards/tent3d/models/species";
import type { BuildCtx, Part } from "../../../src/cards/tent3d/part";
import { CYLINDER_KG, PLANT_KINDS, STRAIN_KINDS, type PlantKind, type StrainKind } from "../../../src/cards/tent3d/settings";
import { installThree, restoreThree } from "../../harness/real-three";

const room: Spec["tent"] = { w: 120, d: 120, h: 200, style: "dark" };
let T: Three;
beforeAll(() => { installThree(); T = (window as unknown as { THREE: Three }).THREE; });
afterAll(() => restoreThree());

const ctx = (item: Partial<Item>, low = false): { c: BuildCtx; M: Materials } => {
  const M = new Materials(T);
  return { M, c: { T, M, kit: () => new Kit(T, M, low), item: { id: "x", devices: [], place: { x: 0, y: 0, z: 0, ry: 0 }, ...item } as Item, tent: room, low } };
};
interface Found { triangles: number; bad: number; inside: number; meshes: number; box: THREE.Box3 }
/** Triangles, wrong values, the share of single-sided faces that look the wrong way, and what it takes up. */
function inspect(group: THREE.Object3D, only: (m: THREE.Mesh) => boolean = () => true): Found {
  let triangles = 0, bad = 0, inside = 0, solid = 0, meshes = 0;
  const [a, b, c, n, s] = Array.from({ length: 5 }, () => new T.Vector3()), box = new T.Box3();
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || !only(m)) return;
    meshes++; box.expandByObject(m);
    const P = m.geometry.attributes.position as THREE.BufferAttribute, N = m.geometry.attributes.normal as THREE.BufferAttribute, I = m.geometry.index;
    for (const x of [P, N]) for (const v of (x?.array ?? []) as Float32Array) if (!Number.isFinite(v)) bad++;
    const count = I ? I.count : P.count, at = (i: number) => (I ? I.getX(i) : i);
    triangles += count / 3;
    if (!N || (m.material as THREE.Material).side === T.DoubleSide) return;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(P, at(i)); b.fromBufferAttribute(P, at(i + 1)).sub(a); c.fromBufferAttribute(P, at(i + 2)).sub(a);
      n.crossVectors(b, c); if (n.length() < 1e-5) continue;
      s.set(0, 0, 0); for (let k = 0; k < 3; k++) s.add(a.fromBufferAttribute(N, at(i + k)));
      solid++; if (n.dot(s) < 0) inside++;
    }
  });
  return { triangles, bad, inside: solid ? inside / solid : 0, meshes, box };
}
const run = (p: Part): void => {
  p.set?.([{ on: true, level: 0.8, swing: 1, offline: false, standby: false, alert: "" } as never]);
  for (let i = 0; i < 6; i++) p.tick?.({ t: i * 0.3, dt: 0.3, air: true, draught: 0 });
};

const ALL: [string, string][] = [
  ...Object.keys(CATALOG).flatMap((k) => looksOf(k).map((l): [string, string] => [k, l])),
  ...PUMP_LOOKS.map((l): [string, string] => ["pump", l]), ...Object.keys(LIGHT_LOOKS).map((l): [string, string] => ["light", l]), ["other", ""],
];

describe("devices", () => {
  it("there are looks to choose from", () => { expect(ALL.length).toBeGreaterThan(75); expect(new Set(ALL.map(String)).size).toBe(ALL.length); });
  it.each(ALL)("%s %s: whole, light enough, on its spot, and simpler for slow devices", (model, look) => {
    const info = lookInfo(model, look), hangs = ["hang", "roof", "wall", "pole", "rim", "pot"].includes(info?.spot ?? ""), y = info?.spot === "wall" ? info.y ?? 0 : hangs ? 100 : 0, weight: number[] = [];
    for (const low of [false, true]) {
      const { c, M } = ctx({ kind: "device", model: model as never, look, place: { x: 0, y, z: 0, ry: 0 } }, low), p = buildDevice(c);
      p.moved?.({ x: 0, y, z: 0, ry: 0 }); run(p);
      const all = inspect(p.group), own = inspect(p.group, (m) => { for (let o: THREE.Object3D | null = m; o; o = o.parent) if (o.userData.nopick) return false; return true; });
      expect(all.bad).toBe(0); expect(all.inside).toBeLessThan(0.03); expect(all.triangles).toBeLessThan(low ? 9000 : 16000); expect(all.meshes).toBeLessThan(40);
      weight.push(all.triangles);
      if (info && info.spot !== "wall" && info.spot !== "pot") {
        // (A portable air conditioner blows its warm air out through a hose behind it.)
        const [w, d] = info.foot, { min, max } = own.box, behind = model === "ac" && look === "portable" ? 26 : 14;
        // Its body keeps to the floor the layout gives it; a cable may lie a little over the edge.
        expect(max.x - min.x).toBeLessThan(w + 14); expect(max.z - min.z).toBeLessThan(d + behind);
        if (!hangs) { expect(min.y).toBeGreaterThan(-1); expect(max.y).toBeGreaterThan(2); }
      }
      expect(p.top ?? 0).toBeLessThan(260);
      p.dispose?.(); M.dispose();
    }
    expect(weight[1]).toBeLessThanOrEqual(weight[0]);
  });
  it.each(EXHAUST_LOOKS)("exhaust fan %s: whole, with and without its filter", (look) => {
    for (const low of [false, true]) for (const filter of [0, 40]) {
      const { c, M } = ctx({ kind: "blower", look, filter, place: { x: 0, y: 160, z: 0, ry: 0 } } as Partial<Item>, low), p = buildBlower(c); run(p);
      const q = inspect(p.group); expect(q.bad).toBe(0); expect(q.inside).toBeLessThan(0.03); expect(q.triangles).toBeLessThan(20000);
      p.dispose?.(); M.dispose();
    }
  });
  it("the CO₂ supply takes the floor it says, whatever its cylinders; its ring is whole", () => {
    for (const bottles of [1, 2, 3, 4]) for (const kg of CYLINDER_KG) {
      const { c, M } = ctx({ kind: "device", model: "co2", gas: { bottles, kg } }), p = buildGas(c), { foot, out, top } = gasSize({ bottles, kg }); run(p);
      const q = inspect(p.group), size = q.box.getSize(new T.Vector3());
      expect(q.bad).toBe(0); expect(q.inside).toBeLessThan(0.03); expect(q.triangles).toBeLessThan(26000);
      expect(size.x).toBeLessThan(foot[0] + 14); expect(size.z).toBeLessThan(foot[1] + 14); expect(q.box.min.y).toBeGreaterThan(-1);
      // The hose leaves it at its flow meter.
      expect(q.box.clone().expandByScalar(3).containsPoint(new T.Vector3(...out))).toBe(true); expect(top).toBeGreaterThan(q.box.max.y - 8);
      p.dispose?.(); M.dispose();
    }
    const { c } = ctx({ kind: "ring", ring: { w: 72, d: 72 }, place: { x: 0, y: 120, z: 0, ry: 0 } }), ring = buildRing(c); ring.moved?.({ x: 0, y: 120, z: 0, ry: 0 }); run(ring);
    expect(inspect(ring.group)).toMatchObject({ bad: 0 });
  });
});

describe("plants", () => {
  const spec = (plant: PlantKind, more: Partial<PotSpec> = {}): PotSpec => ({
    n: 1, pot: "fabric", color: "black", r: 14, h: 26, plant, strain: "hybrid", height: 70, flat: false, ripe: 0.8, spread: 25, probes: 0, soil: "", detail: 2, net: 0, room: [-26, 26, -26, 26], site: "pot", roots: 0, tray: 0, ...more,
  });
  const tall = (k: PlantKind): number => (k in SPECIES ? SPECIES[k as keyof typeof SPECIES].tall : 0);
  const KINDS = PLANT_KINDS.filter((k) => k !== "none");
  const cases: [PlantKind, StrainKind, boolean][] = [...STRAIN_KINDS.flatMap((s): [PlantKind, StrainKind, boolean][] => [["flower", s, false], ["flower", s, true], ["veg", s, false]]), ...KINDS.filter((k) => k !== "flower" && k !== "veg").map((k): [PlantKind, StrainKind, boolean] => [k, "hybrid", false])];

  it.each(cases)("%s %s flat=%s: whole at every size, ripeness and detail, and within its room", (plant, strain, flat) => {
    const M = new Materials(T), most = tall(plant), weight: number[][] = [[], [], []], simple: number[][] = [[], [], []];
    for (const detail of [0, 1, 2] as const) for (const [height, ripe] of [[5, 0], [30, 0.3], [90, 0.8], [180, 1]] as const) {
      const H = most ? Math.min(most, height) : height, c = new PlantCache(T, M), one = c.take(spec(plant, { strain, flat, height: H, ripe, detail, net: flat ? H * 0.6 : 0 }), false)!;
      // Its simple drawing, then the full one: the same plant, so both take up the same space.
      expect(one.close(true, false)).toBe(false); expect(one.group.children).toHaveLength(1); expect(one.close(true, true)).toBe(true); expect(one.group.children).toHaveLength(2);
      const both = one.group.children.map((g) => inspect(g));
      for (const q of both) {
        const { min, max } = q.box;
        expect(q.bad).toBe(0); expect(q.inside, `${detail} ${H}`).toBeLessThan(0.04); expect(q.meshes).toBeLessThan(10); expect(q.triangles).toBeGreaterThan(20);
        expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(26 + 4.6); expect(max.y).toBeLessThan(H * 1.2 + 6); expect(max.y).toBeGreaterThan(H * 0.5);
      }
      expect(both[0].box.min.distanceTo(both[1].box.min), `${detail} ${H}`).toBeLessThan(3); expect(both[0].box.max.distanceTo(both[1].box.max), `${detail} ${H}`).toBeLessThan(3);
      simple[detail].push(both[0].triangles); weight[detail].push(both[1].triangles);
    }
    expect(Math.max(...weight[2])).toBeLessThan(135_000); expect(Math.max(...weight[1])).toBeLessThan(36_000); expect(Math.max(...weight[0])).toBeLessThan(11_000);
    expect(Math.max(...simple[2])).toBeLessThan(36_000); expect(Math.max(...simple[1])).toBeLessThan(18_000); for (const d of [0, 1, 2]) simple[d].forEach((n, i) => expect(n).toBeLessThanOrEqual(weight[d][i]));
    M.dispose();
  }, 30_000);

  it("from a distance it takes fewer meshes and one picture for each, and keeps its colours", () => {
    // Pictures need a pen, which there is not here.
    const pen = new Proxy({}, { get: (_, k) => (/Gradient$/.test(String(k)) ? () => ({ addColorStop: () => undefined }) : () => undefined), set: () => true });
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
    const M = new Materials(T), c = new PlantCache(T, M);
    for (const strain of STRAIN_KINDS) for (const flat of [false, true]) for (const detail of [0, 1, 2] as const) {
      const one = c.take(spec("flower", { strain, flat, detail }), false)!; one.close(true, true);
      const [far, near] = one.group.children.map((g) => { const l: THREE.Mesh[] = []; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) l.push(o as THREE.Mesh); }); return l; });
      expect(far.length).toBeLessThan(near.length);
      const leafy = (l: THREE.Mesh[]) => l.map((m) => ({ m, mat: m.material as THREE.MeshStandardMaterial })).filter(({ mat }) => mat.vertexColors);
      expect(leafy(near)).toHaveLength(3); expect(leafy(far)).toHaveLength(2);
      for (const { mat } of leafy(near)) expect([!!mat.map, !!mat.bumpMap, !!mat.emissiveMap]).toEqual([true, true, true]);
      for (const { m, mat } of leafy(far)) {
        // It glows in the colour its leaves have on the whole: neither black nor white.
        const { r, g, b } = mat.emissive; expect([!!mat.map, mat.bumpMap, mat.emissiveMap]).toEqual([true, null, null]);
        expect(r + g + b).toBeGreaterThan(0.1); expect(Math.max(r, g, b)).toBeLessThan(0.8);
        for (const v of (m.geometry.attributes.color.array as Float32Array).filter((_, i) => i % 97 === 0)) { expect(v).toBeGreaterThan(0.2); expect(v).toBeLessThan(14); }
      }
      c.drop(one.key);
    }
    expect(M.shift("foliage", "foliage")).toEqual([1, 1, 1]);
    const [r, g, b] = M.shift("foliage", "sugar-purple"); expect(r).toBeGreaterThan(g); expect(b).toBeGreaterThan(r);
    M.dispose(); canvas.mockRestore();
  }, 30_000);

  it("in a crowded tent nothing goes through the wall", () => {
    const M = new Materials(T), room: [number, number, number, number] = [-7, 9, -8, 7];
    for (const [plant, strain, flat] of cases) for (const detail of [0, 2] as const) {
      const c = new PlantCache(T, M), one = c.take(spec(plant, { strain, flat, height: Math.min(tall(plant) || 110, 110), spread: 9, room, detail }), false)!, { min, max } = (one.close(true, true), inspect(one.group).box);
      expect([min.x > -11.6, max.x < 13.6, min.z > -12.6, max.z < 11.6], `${plant} ${strain}`).toEqual([true, true, true, true]);
    }
    M.dispose();
  }, 30_000);

  it("pots with the same plant share it; the last one takes it along, its pictures too", () => {
    const M = new Materials(T), c = new PlantCache(T, M), gone: string[] = [];
    const a = c.take(spec("orchid"), false)!, b = c.take(spec("orchid", { n: 1 }), false)!, geo = (g: THREE.Object3D) => { const l: THREE.BufferGeometry[] = []; g.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) l.push(m.geometry); }); return l; };
    expect(geo(a.group)).toEqual(geo(b.group)); expect(a.key).toBe(b.key);
    // Shown in full in one pot, it is made once for all of them.
    a.close(true, true); expect(b.close(true, false)).toBe(true); expect(geo(a.group)).toEqual(geo(b.group));
    const count = geo(a.group).length; for (const g of geo(a.group)) g.addEventListener("dispose", () => gone.push(g.uuid));
    c.drop(a.key); expect(gone).toHaveLength(0);
    c.drop(b.key); expect(gone).toHaveLength(count);
    // Taken again it is made anew.
    const again = c.take(spec("orchid"), false)!; expect(geo(again.group)[0]).not.toBe(geo(a.group)[0]);
    expect(c.take(spec("none"), false)).toBeNull();
    M.dispose();
  });
});
