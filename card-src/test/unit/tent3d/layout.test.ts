// The scene plan holds for any tent, any number of devices, any settings.
import { describe, expect, it } from "vitest";
import { EquipmentReader } from "../../../src/cards/tent3d/equipment";
import { seeded } from "../../../src/cards/tent3d/kit";
import { placeLabels } from "../../../src/cards/tent3d/labels";
import { autoLight, buildSpec, gridFor, gridPoints, type Item, type Spec } from "../../../src/cards/tent3d/layout";
import { hoseRoute } from "../../../src/cards/tent3d/models/water";
import { presetView } from "../../../src/cards/tent3d/orbit";
import { basisOf, project, VIEW_MODES } from "../../../src/cards/ppfd/camera";
import { LOAD_KINDS, PLANT_KINDS, POT_KINDS, sanitize, TENT_PRESETS, type Settings } from "../../../src/cards/tent3d/settings";
import { hassOf, SETUPS, slot } from "../../harness/fixtures-tent3d";

const specOf = (name: string, patch: unknown = {}): Spec => {
  const s = SETUPS[name](), set = sanitize({ ...(s.config.defaults as object), ...(patch as object) });
  return buildSpec(set, new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, set));
};
const check = (spec: Spec): void => {
  const ids = spec.items.map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const i of spec.items) for (const v of Object.values(i.place)) expect(Number.isFinite(v), `${i.id} ${JSON.stringify(i.place)}`).toBe(true);
  for (const l of spec.links) { if (l.to.startsWith("pot:")) expect(ids).toContain(l.to); expect(ids).toContain(l.from); }
};
const pots = (s: Spec): Item[] => s.items.filter((i) => i.kind === "pot");

describe("tent3d layout", () => {
  it("every sample installation gives a valid plan", () => { for (const k of Object.keys(SETUPS)) check(specOf(k)); });

  it("pots fit the tent and do not overlap, 1 to 36 in every preset", () => {
    for (const [w, d, h] of TENT_PRESETS) for (let n = 1; n <= 36; n++) {
      const s = specOf("panel", { tent: { w, d, h }, plants: { count: n, litres: 30, height: 200 } }), P = pots(s);
      expect(P).toHaveLength(n);
      P.forEach((a, i) => {
        const r = a.pot!.r;
        expect(Math.abs(a.place.x) + r).toBeLessThanOrEqual(w / 2);
        expect(Math.abs(a.place.z) + r).toBeLessThanOrEqual(d / 2);
        expect(a.pot!.h + a.pot!.height).toBeLessThan(h);
        for (const b of P.slice(i + 1)) expect(Math.hypot(a.place.x - b.place.x, a.place.z - b.place.z)).toBeGreaterThan(r * 1.9);
      });
    }
  });
  it("grid keeps n points", () => {
    for (let n = 0; n < 40; n++) expect(gridPoints(n, 100, 60)).toHaveLength(n);
    expect(gridFor(4, 100, 100)).toEqual([2, 2]);
    expect(gridFor(2, 200, 100)).toEqual([2, 1]);
    expect(gridFor(2, 100, 200)).toEqual([1, 2]);
  });
  it("floor devices never stand in a pot or in each other", () => {
    for (const k of ["full", "tiny", "big", "second", "watering"]) {
      const s = specOf(k), floor = s.items.filter((i) => i.kind === "device" && i.model !== "light");
      for (const a of floor) {
        for (const p of pots(s)) expect(Math.max(Math.abs(a.place.x - p.place.x), Math.abs(a.place.z - p.place.z)), `${k} ${a.id} ${p.id}`).toBeGreaterThan(p.pot!.r);
        for (const b of floor) if (a !== b) expect(Math.hypot(a.place.x - b.place.x, a.place.z - b.place.z), `${k} ${a.id} ${b.id}`).toBeGreaterThan(14);
      }
    }
  });
  it("automatic lights fit their part of the tent", () => {
    for (const [w, d] of [[60, 60], [90, 90], [120, 60], [120, 120], [300, 150]]) expect(autoLight(w, d)).toBeTruthy();
    for (const l of specOf("big", { light: {} }).items.filter((i) => i.light)) { expect(l.light!.w).toBeLessThan(150); expect(l.light!.l).toBeLessThan(150); }
  });
  it("the user's position and hidden items win", () => {
    const s = specOf("full", { pos: { "fan:dp1": { x: 5, y: 50, z: 6, ry: 1 }, "pot:1": { x: 1, y: 99, z: 2, ry: 0 } }, hidden: ["tank", "panel:dp1", "load:ac10:1"] });
    expect(s.items.find((i) => i.id === "fan:dp1")!.place).toEqual({ x: 5, y: 50, z: 6, ry: 1 });
    expect(s.items.find((i) => i.id === "pot:1")!.place).toEqual({ x: 1, y: 0, z: 2, ry: 0 });
    for (const id of ["tank", "panel:dp1", "load:ac10:1"]) expect(s.items.some((i) => i.id === id)).toBe(false);
    check(s);
  });
  it("more probes than plants share pots; pumps only reach plants that exist", () => {
    const s = specOf("full", { plants: { count: 3 }, outlets: { "ac10:1": { kind: "pump", pots: [2, 9] } } });
    expect(pots(s).map((p) => p.devices.length)).toEqual([3, 3, 2]);
    expect(s.links.filter((l) => l.from === "load:ac10:1").map((l) => l.to)).toEqual(["pot:2"]);
  });
  it("a hundred random installations and settings", () => {
    const r = seeded(11), n = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), any = <T,>(l: readonly T[]) => l[n(0, l.length - 1)], maybe = <T,>(v: T) => (r() < 0.5 ? v : undefined);
    for (let i = 0; i < 100; i++) {
      const states = [];
      for (let p = 1; p <= n(0, 3); p++) states.push(...slot(`dp${p}`, { co2: maybe(800), ppfd: maybe(500), light1: maybe(n(0, 100)), light2: maybe(n(0, 100)), fan: maybe(n(0, 100)), blower: maybe(n(0, 100)), heater: maybe(true), humidifier: maybe(true), dehumidifier: maybe(true), probes: n(0, 12) }));
      for (const s of ["ac5", "ac5_2", "ac10", "ac10_2", "st1", "st2"]) if (r() < 0.4) states.push(...slot(s, { fan: maybe(40), outlets: Array.from({ length: s.startsWith("st") ? 1 : s.startsWith("ac10") ? 10 : 5 }, () => [any(["", "Pump", "Heater", "Fan", "Light", "CO2", "AC"]), r() < 0.5] as [string, boolean]) }));
      const h = hassOf(states), set: Settings = sanitize({
        tent: { w: n(40, 600), d: n(40, 600), h: n(60, 400), style: any(["dark", "light", "room"]) }, plants: { count: n(0, 36), kind: any(PLANT_KINDS), pot: any(POT_KINDS), litres: n(1, 100), height: n(5, 300), base: any(["none", "tray", "table"]), net: r() < 0.5, netHeight: n(10, 350) },
        extras: Array.from({ length: n(0, 16) }, (_, k) => ({ id: `x${k}`, kind: any(LOAD_KINDS), entity: "" })),
      });
      const eq = new EquipmentReader(h, (id) => h.states[id]).read({ type: "x" }, set), s = buildSpec(set, eq);
      check(s);
      for (const m of VIEW_MODES) {
        const o = presetView(m, s, { w: 420, h: 380, top: 44 });
        for (const v of [o.dist, ...o.target]) expect(Number.isFinite(v)).toBe(true);
      }
    }
  });
  it("the whole tent is in the picture in every view, wide and narrow", () => {
    for (const k of Object.keys(SETUPS)) for (const [w, h] of [[900, 560], [340, 320], [340, 600]]) for (const m of VIEW_MODES) {
      const s = specOf(k), scr = { w, h, top: 44 }, b = basisOf(presetView(m, s, scr));
      for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of m === "top" ? [0] : [0, 1]) {
        const p = project(b, scr, [(x * s.tent.w) / 200, s.tent.style === "room" ? 0 : (y * s.tent.h) / 100, (z * s.tent.d) / 200]);
        expect(p.x, `${k} ${m}`).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(w); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(h);
      }
    }
  });
  it("hoses reach their pot from any side and from inside", () => {
    const s = specOf("panel", { tent: { w: 120, d: 90, h: 180 } }), pot = { x: 20, y: 0, z: -15, r: 13, h: 25 };
    for (const a of [[-120, 8, 10], [130, 8, -20], [0, 8, 140], [10, 8, -130], [-90, 8, 80], [-40, 8, 30], [50, 8, -30]] as [number, number, number][]) for (let lane = 0; lane < 10; lane++) {
      const p = hoseRoute(s, a, pot, lane), e = p[p.length - 1];
      expect(Math.hypot(e[0] - pot.x, e[2] - pot.z), String(a)).toBeLessThan(pot.r);
      for (const q of p) for (const v of q) expect(Number.isFinite(v)).toBe(true);
    }
  });
  it("labels never overlap and stay in the view", () => {
    const r = seeded(3), list = Array.from({ length: 60 }, (_, i) => ({ id: `l${i}`, x: r() * 500, y: r() * 400, w: 50 + r() * 60, h: 32, priority: i % 7 }));
    const out = [...placeLabels(list, { w: 500, h: 400, top: 44 }).values()];
    expect(out.length).toBeGreaterThan(15);
    out.forEach((a, i) => {
      expect(a.x).toBeGreaterThanOrEqual(0); expect(a.x + a.w).toBeLessThanOrEqual(500); expect(a.y).toBeGreaterThanOrEqual(44); expect(a.y + a.h).toBeLessThanOrEqual(400);
      for (const b of out.slice(i + 1)) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    });
  });
});
