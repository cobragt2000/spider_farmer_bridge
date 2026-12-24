// The scene plan holds for any tent, any number of devices, any settings.
import { describe, expect, it } from "vitest";
import { EquipmentReader } from "../../../src/cards/tent3d/equipment";
import { seeded } from "../../../src/cards/tent3d/kit";
import { placeLabels } from "../../../src/cards/tent3d/labels";
import { autoLight, bedPorts, buildSpec, gridFor, gridPoints, inCups, PUMPS, sizeOf, snake, type Item, type Link, type Spec } from "../../../src/cards/tent3d/layout";
import { gasSize } from "../../../src/cards/tent3d/models/co2";
import { presetView } from "../../../src/cards/tent3d/orbit";
import { basisOf, project, VIEW_MODES } from "../../../src/cards/ppfd/camera";
import { BASES, LOAD_KINDS, PLANT_KINDS, POT_KINDS, sanitize, SYSTEMS, TENT_PRESETS, type Settings } from "../../../src/cards/tent3d/settings";
import { hassOf, SETUPS, slot } from "../../harness/fixtures-tent3d";

const specOf = (name: string, patch: unknown = {}): Spec => {
  const s = SETUPS[name](), set = sanitize({ ...(s.config.defaults as object), ...(patch as object) });
  return buildSpec(set, new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, set));
};
const check = (spec: Spec): void => {
  const ids = spec.items.map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const i of spec.items) for (const v of Object.values(i.place)) expect(Number.isFinite(v), `${i.id} ${JSON.stringify(i.place)}`).toBe(true);
  for (const l of spec.links) { if (l.to.startsWith("pot:")) expect(ids).toContain(l.to); if (l.from !== "tray") expect(ids).toContain(l.from); }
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
  it("each exhaust fan has its duct, placed by its end", () => {
    const at = (patch: unknown) => { const s = specOf("watering", patch), get = (k: string) => s.items.find((i) => i.kind === k); return { fan: get("blower")!, duct: get("duct") }; };
    const { fan, duct } = at({}), id = duct!.id, { h } = specOf("watering").tent;
    expect([id, duct!.of, duct!.tied, fan.ducted]).toEqual([`duct:${fan.id}`, fan.id, true, true]);
    expect(duct!.place.y).toBe(h + 14); expect(Math.abs(duct!.place.z - fan.place.z)).toBeLessThan(2);
    // It follows a fan that was moved, stays where it was put, and never ends far above the tent.
    expect(at({ pos: { [fan.id]: { x: -10, y: 90, z: 5, ry: 0 } } }).duct!.place).toMatchObject({ x: 12, z: 5 });
    const put = at({ pos: { [id]: { x: -80, y: 120, z: 3, ry: 0 } } }).duct!;
    expect([put.place, put.tied]).toEqual([{ x: -80, y: 120, z: 3, ry: 0 }, false]);
    expect(at({ pos: { [id]: { x: 0, y: 9999, z: 0, ry: 0 } } }).duct!.place.y).toBe(h + 60);
    // The model does not change when only its place does.
    expect(put.build).toBe(duct!.build);
    const bare = at({ hidden: [id] });
    expect([bare.duct, bare.fan.ducted]).toEqual([undefined, false]);
    expect(at({ hidden: [fan.id] }).duct).toBeUndefined();
  });
  it("a dehumidifier with two ducts stands along the tent; each duct is placed by its end", () => {
    const at = (patch: object = {}) => specOf("full", { looks: { "dehumidifier:dp1": "duct" }, ...patch }), s = at(), box = s.items.find((i) => i.id === "dehumidifier:dp1")!, ducts = s.items.filter((i) => i.of === box.id);
    check(s); expect(ducts.map((i) => [i.id, i.mouth!.sucks, i.tied])).toEqual([["duct:dehumidifier:dp1:in", true, true], ["duct:dehumidifier:dp1:out", false, true]]);
    expect(Math.abs(box.place.ry)).toBeCloseTo(Math.PI / 2, 6); expect(Math.abs(box.place.x)).toBeGreaterThan(s.tent.w / 2 + 23);
    for (const i of ducts) expect(Math.abs(i.place.x) < s.tent.w / 2 && Math.abs(i.place.z) < s.tent.d / 2 && i.place.y < s.tent.h).toBe(true);
    const put = at({ pos: { "duct:dehumidifier:dp1:out": { x: 10, y: 150, z: -20, ry: 0 } } }).items.find((i) => i.id === "duct:dehumidifier:dp1:out")!;
    expect([put.place, put.tied, put.build === ducts[1].build]).toEqual([{ x: 10, y: 150, z: -20, ry: 0 }, false, true]);
    // The household kind has none.
    expect(specOf("full").items.some((i) => i.of === box.id)).toBe(false);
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
        tent: { w: n(40, 600), d: n(40, 600), h: n(60, 400), style: any(["dark", "light", "room"]) }, plants: { count: n(0, 36), kind: any(PLANT_KINDS), pot: any(POT_KINDS), litres: n(1, 100), height: n(5, 300), base: any(BASES), system: any(SYSTEMS), channels: n(0, 12), baseHeight: n(10, 150), net: r() < 0.5, netHeight: n(10, 350) },
        tank: { show: any(["auto", "yes", "no"]), back: r() < 0.5, ph: r() < 0.5 ? "sensor.x_ph" : "" },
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
  it("so is all of what stands beside it, wide things too", () => {
    const kinds = [["fishtank", "round"], ["ac", "split"], ["dehumidifier", "duct"], ["heater", "tube"], ["co2", ""]] as const;
    for (const [kind, look] of kinds) for (const bottles of [1, 4]) for (const [w, h] of [[900, 560], [340, 320], [340, 600]]) for (const m of VIEW_MODES) {
      const s = specOf("watering", { extras: [{ id: "a", kind }], looks: look ? { "extra:a": look } : {}, co2: { bottles, kg: 20 } }), it = s.items.find((i) => i.id === "extra:a")!, scr = { w, h, top: 44 }, b = basisOf(presetView(m, s, scr));
      const [fw, fd] = it.gas ? gasSize(it.gas).foot : sizeOf(kind, look), c = Math.cos(it.place.ry), n = Math.sin(it.place.ry);
      for (const x of [-fw / 2, fw / 2]) for (const z of [-fd / 2, fd / 2]) {
        const p = project(b, scr, [(it.place.x + x * c + z * n) / 100, it.place.y / 100, (it.place.z + z * c - x * n) / 100]);
        expect(p.x, `${kind} ${m}`).toBeGreaterThanOrEqual(0); expect(p.x, `${kind} ${m}`).toBeLessThanOrEqual(w);
      }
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

describe("tent3d layout: growing in water", () => {
  const WATER = ["dwc", "rdwc", "nft", "flood", "raft", "aero", "valve"] as const;
  const at = (s: Spec, id: string): Item => s.items.find((i) => i.id === id)!;
  const links = (s: Spec, kind: Link["kind"]): Link[] => s.links.filter((l) => l.kind === kind);

  it("soil stays as it was: nothing of the water systems appears by itself", () => {
    for (const k of ["watering", "full", "tomato", "big", "tiny", "ports"]) {
      const s = specOf(k);
      expect(s.items.some((i) => i.bed)).toBe(false);
      expect(pots(s).every((p) => p.pot!.site === "pot" && !p.pot!.tray && !p.pot!.roots)).toBe(true);
      expect(s.links.every((l) => l.kind !== "pipe" && l.low === undefined)).toBe(true);
    }
  });
  it("plants fit their system in every tent, 1 to 36", () => {
    for (const system of WATER) for (const [w, d, h] of [...TENT_PRESETS, [40, 40, 60], [600, 40, 400], [60, 600, 100]] as [number, number, number][]) for (const n of [1, 2, 3, 5, 8, 13, 25, 36]) for (const channels of system === "nft" ? [0, 1, 7, 12] : [0]) {
      const s = specOf("rdwc", { tent: { w, d, h }, plants: { system, channels, count: n, litres: 40, height: 200, baseHeight: 60, base: "table" } }), P = pots(s), what = `${system} ${w}x${d}x${h} ${n}/${channels}`;
      expect(P, what).toHaveLength(n);
      const bed = s.items.find((i) => i.bed)?.bed;
      P.forEach((a, i) => {
        const q = a.pot!;
        expect(Math.abs(a.place.x) + q.r, what).toBeLessThanOrEqual(w / 2); expect(Math.abs(a.place.z) + q.r, what).toBeLessThanOrEqual(d / 2);
        expect(q.r).toBeGreaterThan(0.2);
        if (h >= 100) expect(a.place.y + q.h + q.height, what).toBeLessThan(h);
        if (bed) expect(a.place.y, what).toBeGreaterThanOrEqual(bed.y);
        for (const b of P.slice(i + 1)) expect(Math.hypot(a.place.x - b.place.x, a.place.z - b.place.z), what).toBeGreaterThan(q.r * 1.9);
      });
      if (system === "nft") {
        const x = bed!.along === "x";
        for (const p of P) expect(Math.min(...bed!.lanes.map((v) => Math.abs((x ? p.place.z : -p.place.x) - v))), what).toBeLessThan(0.01);
        for (const p of P) expect(p.pot!.r * 2, what).toBeLessThan(bed!.wide);
      }
      check(s);
    }
  });
  it("RDWC: the water passes every bucket once and goes back to the tank", () => {
    for (let n = 1; n <= 36; n++) {
      const s = specOf("rdwc", { plants: { system: "rdwc", count: n } }), chain = links(s, "pipe").filter((l) => l.to !== "tank"), back = links(s, "pipe").filter((l) => l.to === "tank");
      expect(chain).toHaveLength(n - 1); expect(back).toHaveLength(1);
      let now = "pot:1"; const seen = [now];
      while (seen.length < n) { now = chain.find((l) => l.from === now)!.to; seen.push(now); }
      expect(new Set(seen).size).toBe(n);
      expect(back[0].from).toBe(now);
      expect(links(s, "hose").filter((l) => l.to.startsWith("pot:")).map((l) => [l.from, l.to])).toEqual([["load:ac5:1", "pot:1"]]);
      expect([...chain, ...back].every((l) => l.device === PUMPS)).toBe(true);
    }
    expect(snake(5, 2)).toEqual([1, 2, 4, 3, 5]);
    expect(snake(0, 3)).toEqual([]);
  });
  it("neighbours in the chain stand side by side", () => {
    for (const n of [4, 6, 9, 12, 16, 25, 36]) {
      const s = specOf("rdwc", { tent: { w: 240, d: 240, h: 200 }, plants: { system: "rdwc", count: n, litres: 10 } }), [c, r] = gridFor(n, 234, 234), far = Math.max(234 / c, 234 / r) * 1.6;
      for (const l of links(s, "pipe")) if (l.to !== "tank") expect(Math.hypot(at(s, l.from).place.x - at(s, l.to).place.x, at(s, l.from).place.z - at(s, l.to).place.z), `${n} ${l.from} ${l.to}`).toBeLessThan(far);
    }
  });
  it("pump, tank and bed are joined; without a pump the tank feeds them", () => {
    for (const k of ["nft", "flood", "aero"]) {
      const s = specOf(k), ports = bedPorts(at(s, "bed").bed!);
      expect(links(s, "hose").find((l) => l.to === "bed")).toMatchObject({ from: "load:ac5:1", at: ports.in });
      expect(links(s, "pipe")).toEqual([{ from: "bed", to: "tank", kind: "pipe", device: PUMPS, at: ports.out }]);
      const none = specOf(k, { outlets: { "ac5:1": { kind: "none", pots: [] } } });
      expect(links(none, "hose").find((l) => l.to === "bed")).toMatchObject({ from: "tank", device: "" });
    }
    expect(links(specOf("valve"), "hose").map((l) => [l.from, l.to, l.low! > 0])).toEqual([1, 2, 3, 4].map((n) => ["tank", `pot:${n}`, true]));
    expect(specOf("valve").items.every((i) => i.model !== "pump")).toBe(true);
  });
  it("air reaches the water: every bucket, the raft, else the tank; two air pumps share the buckets", () => {
    expect(links(specOf("dwc"), "air").map((l) => l.to)).toEqual(["pot:1", "pot:2", "pot:3", "pot:4"]);
    expect(links(specOf("raft"), "air").map((l) => l.to)).toEqual(["bed"]);
    expect(links(specOf("nft"), "air").map((l) => l.to)).toEqual(["tank"]);
    expect(links(specOf("rdwc"), "air").map((l) => l.to)).toEqual(["tank", "pot:1", "pot:2", "pot:3", "pot:4"]);
    const two = links(specOf("dwc", { extras: [{ id: "a", kind: "airpump", entity: "" }] }), "air");
    expect(two).toHaveLength(4);
    expect(new Set(two.map((l) => l.from)).size).toBe(2);
    expect(new Set(two.map((l) => l.to)).size).toBe(4);
  });
  it("the readings show where the water is: tank, tub or first bucket", () => {
    const water = (s: Spec) => s.items.filter((i) => i.devices.some((d) => d.kind === "water")).map((i) => i.id);
    expect(water(specOf("rdwc"))).toEqual(["tank"]);
    expect(water(specOf("dwc"))).toEqual(["pot:1"]);
    expect(water(specOf("raft"))).toEqual(["bed"]);
    expect(water(specOf("rdwc", { hidden: ["tank"] }))).toEqual(["pot:1"]);
    expect(water(specOf("nft", { hidden: ["tank"] }))).toEqual(["bed"]);
    expect(water(specOf("drain"))).toEqual(["tank"]);
    expect(water(specOf("light", { tank: { ph: "sensor.gone" } }))).toEqual(["tank"]);
  });
  it("drain water of pots goes back only when asked, and only from a tray or table", () => {
    const back = (p: unknown) => links(specOf("drain", p), "pipe").length;
    expect(back({})).toBe(1);
    expect(back({ plants: { base: "none" } })).toBe(0);
    expect(back({ tank: { back: false } })).toBe(0);
    expect(back({ hidden: ["tank"] })).toBe(0);
  });
  it("plants in cups keep to their holes; buckets can be dragged", () => {
    const pos = { "pot:1": { x: 7, y: 0, z: 3, ry: 0 }, bed: { x: 90, y: 9, z: 9, ry: 1 } };
    for (const k of ["nft", "raft", "aero"]) {
      const s = specOf(k, { pos });
      expect(at(s, "pot:1").place).toEqual(at(specOf(k), "pot:1").place);
      expect(at(s, "pot:1").moves.xz).toBe(false);
      expect(at(s, "bed").place).toEqual({ x: 0, y: 0, z: 0, ry: 0 });
    }
    for (const k of ["dwc", "rdwc"]) expect(at(specOf(k, { pos }), "pot:1").place).toMatchObject({ x: 7, z: 3 });
    expect(inCups("flood")).toBe(false);
  });
  it("what stands beside the tent does not overlap, whatever is plugged in", () => {
    const foot: Record<string, [number, number]> = { tank: [30, 28], pump: [7, 9], airpump: [8, 6], chiller: [15, 19], doser: [12, 7] };
    for (const system of WATER) for (const [w, d] of [[40, 40], [60, 60], [120, 60], [150, 150], [300, 300]]) {
      const extras = ["pump", "airpump", "chiller", "doser", "pump", "airpump", "pump", "doser", "chiller"].map((kind, i) => ({ id: `e${i}`, kind, entity: "" }));
      const s = specOf("rdwc", { tent: { w, d, h: 180 }, plants: { system, count: 2 }, extras }), out = s.items.filter((i) => foot[i.model ?? i.kind]);
      expect(out.length).toBeGreaterThan(9);
      out.forEach((a, i) => {
        const [aw, ad] = foot[a.model ?? a.kind];
        expect(a.place.x + aw, `${system} ${a.id}`).toBeLessThanOrEqual(-w / 2);
        for (const b of out.slice(i + 1)) { const [bw, bd] = foot[b.model ?? b.kind]; expect(Math.abs(a.place.x - b.place.x) >= aw + bw || Math.abs(a.place.z - b.place.z) >= ad + bd, `${system} ${w}: ${a.id} ${b.id}`).toBe(true); }
      });
    }
  });
  it("pumps and what else serves the tank stand in one row before it, in the order of their plants", () => {
    const row = (s: Spec) => s.items.filter((i) => i.model === "pump" || i.model === "airpump" || i.model === "doser").sort((a, b) => a.place.x - b.place.x);
    const s = specOf("watering"), tank = at(s, "tank").place;
    expect(row(s).map((i) => i.id)).toEqual(["load:ac5:2", "load:ac5:3", "load:ac5:4", "load:ac5:5"]);
    // Whatever outlet feeds which plant: the pump of plant 1 stands first.
    const mixed = specOf("watering", { outlets: { "ac5:1": { kind: "none", pots: [] }, "ac5:2": { kind: "pump", pots: [4] }, "ac5:3": { kind: "pump", pots: [1] }, "ac5:4": { kind: "pump", pots: [3] }, "ac5:5": { kind: "pump", pots: [2] } } });
    expect(row(mixed).map((i) => i.id)).toEqual(["load:ac5:3", "load:ac5:5", "load:ac5:4", "load:ac5:2"]);
    for (const q of [s, mixed, specOf("nft"), specOf("rdwc"), specOf("full")]) for (const i of row(q)) expect(i.place.z).toBeGreaterThan(at(q, "tank").place.z + 27);
    expect(tank.x).toBeLessThan(-45);
  });
});
