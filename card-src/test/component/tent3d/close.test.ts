// Plants have two drawings: a simple one for the usual view, which also casts the shadow,
// and the full one for when the camera comes close. The change must not be noticed by
// anything else: picking, memory, slow devices.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import type { Orbit } from "../../../src/cards/ppfd/camera";
import { SCENE_MS, SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { SHADE_LAYER } from "../../../src/cards/tent3d/models/plants";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { SETUPS } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree, type Gpu } from "../../harness/real-three";

const TAG = "spider-tent-3d-card";
let gpu: Gpu;
let errors: unknown[];
beforeAll(() => { if (!customElements.get(TAG)) customElements.define(TAG, SpiderTent3dCard); });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }); localStorage.clear(); gpu = installThree(); errors = [];
  for (const k of ["error", "warn"] as const) vi.spyOn(console, k).mockImplementation((...a) => { errors.push(a); });
});
afterEach(() => { unmountAll(); restoreThree(); vi.useRealTimers(); vi.restoreAllMocks(); });

interface Eng {
  orbit: Orbit; touched: boolean; move: unknown; draw(t?: number): void; pick(x: number, y: number, reach?: number): { id: string } | null;
  built: Map<string, { item: { kind: string; place: { x: number; y: number; z: number } }; part: { group: THREE.Group; close?: { from: number; to: number } } }>;
}
const engine = (d: Driver): Eng => (d.el as unknown as SpiderTent3dCard).engine as unknown as Eng;
const up = async (name: string, quality = "high"): Promise<Driver> => { const s = SETUPS[name](), d = await mount(TAG, { ...s.config, defaults: { ...(s.config.defaults as object), quality } }, s.hass); await d.settle(SCENE_MS + 5); gpu.run(3); return d; };
/** The two drawings of a pot's plant, and which of them the camera and the sun see. */
const drawings = (e: Eng, id: string) => {
  const meshes: THREE.Mesh[][] = [[], []];
  e.built.get(id)!.part.group.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    let p: THREE.Object3D | null = m, full = false, plant = false; for (; p; p = p.parent) { if (p.userData.shared) plant = true; if (p.userData.nopick) full = true; }
    if (plant) meshes[full ? 1 : 0].push(m);
  });
  const on = (m: THREE.Mesh, layer: number) => ((m.layers as unknown as { mask: number }).mask & (1 << layer)) !== 0;
  const shown = (m: THREE.Mesh) => { let p: THREE.Object3D | null = m; for (; p; p = p.parent) if (!p.visible) return false; return true; };
  const seen = (l: THREE.Mesh[]) => l.length > 0 && l.every((m) => shown(m) && on(m, 0)), hidden = (l: THREE.Mesh[]) => l.every((m) => !shown(m) || !on(m, 0));
  const cast = (l: THREE.Mesh[]) => l.filter((m) => m.castShadow && shown(m) && (on(m, 0) || on(m, SHADE_LAYER))).length;
  return { simple: { seen: seen(meshes[0]), hidden: hidden(meshes[0]), cast: cast(meshes[0]) }, full: { made: meshes[1].length > 0, seen: seen(meshes[1]), hidden: hidden(meshes[1]), cast: cast(meshes[1]) } };
};
const pots = (e: Eng) => [...e.built].filter(([, b]) => b.item.kind === "pot").map(([id]) => id);
/** Puts the camera `dist` metres from a pot's plant. */
const go = (e: Eng, id: string, dist: number) => {
  const { item: { place: p }, part: { close: c } } = e.built.get(id)!; e.touched = true; e.move = null;
  e.orbit = { ...e.orbit, dist, target: [p.x / 100, (p.y + (c!.from + c!.to) / 2) / 100, p.z / 100] }; e.draw(gpu.now += 33); gpu.run(20);
};

describe("a plant seen from near and from far", () => {
  it("the usual view draws every plant simply; close by, that plant and not the others in full", async () => {
    const d = await up("big"), e = engine(d), ids = pots(e); expect(ids.length).toBeGreaterThan(20);
    for (const id of ids) expect(drawings(e, id)).toMatchObject({ simple: { seen: true }, full: { made: false } });
    go(e, ids[0], 0.7);
    const at = drawings(e, ids[0]);
    expect(at.full.seen).toBe(true); expect(at.simple.hidden).toBe(true);
    // Its shadow is still that of the simple one.
    expect(at.full.cast).toBe(0); expect(at.simple.cast).toBeGreaterThan(1);
    expect(ids.filter((id) => drawings(e, id).simple.seen).length).toBeGreaterThan(ids.length / 3);
    go(e, ids[0], 12);
    for (const id of ids) { const q = drawings(e, id); expect(q.simple.seen).toBe(true); expect(q.full.hidden).toBe(true); }
    expect(errors).toEqual([]);
  });

  it("is picked in either drawing, by its pot's name", async () => {
    const d = await up("watering"), e = engine(d), id = pots(e)[0];
    for (const dist of [6, 0.9]) {
      go(e, id, dist); const hits = new Map<string, number>();
      for (let x = 20; x < 620; x += 12) for (let y = 60; y < 400; y += 12) { const h = e.pick(x, y); if (h) hits.set(h.id, (hits.get(h.id) ?? 0) + 1); }
      expect(drawings(e, id).full.seen).toBe(dist < 1); expect(hits.get(id) ?? 0, `${dist} m`).toBeGreaterThan(dist < 1 ? 40 : 4);
    }
  });

  it("going near again and again makes nothing twice, and everything goes with the card", async () => {
    const d = await up("tomato"), e = engine(d), ids = pots(e), memory = () => [gpu.geometries.size, gpu.materials.size, gpu.textures.size];
    const round = () => { for (const id of ids) { go(e, id, 0.8); go(e, id, 9); } };
    round(); const n = memory(); round(); round(); expect(memory()).toEqual(n);
    d.el.remove(); await d.settle(); expect(memory()).toEqual([0, 0, 0]);
    expect(errors).toEqual([]);
  });

  it("also in the simple quality, and with dozens of plants", async () => {
    for (const [name, quality] of [["watering", "low"], ["big", "high"]]) {
      const d = await up(name, quality), e = engine(d), ids = pots(e), id = ids[0];
      expect(ids.every((i) => drawings(e, i).simple.seen)).toBe(true); go(e, id, 0.7); expect(drawings(e, id)).toMatchObject({ simple: { hidden: true }, full: { seen: true, cast: 0 } });
      d.el.remove(); await d.settle();
    }
    expect(errors).toEqual([]);
  });
});
