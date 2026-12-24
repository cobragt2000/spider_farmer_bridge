// The fans: clip fans find the nearest pole, cables start at the fan, every model is
// sound (finite, faces outwards, not too heavy) and stands where it should.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type * as THREE from "three";
import { Kit, Materials, seeded, type Three } from "../../../src/cards/tent3d/kit";
import { buildSpec, FOOT, type Item, type Spec } from "../../../src/cards/tent3d/layout";
import { buildDevice } from "../../../src/cards/tent3d/models/devices";
import { buildFan, FANS, isStanding, plugOf, POLE, poleNear, REACH } from "../../../src/cards/tent3d/models/fans";
import { buildLight, hooksOn, roofBars } from "../../../src/cards/tent3d/models/light";
import { buildTank } from "../../../src/cards/tent3d/models/water";
import type { BuildCtx, Part } from "../../../src/cards/tent3d/part";
import { FAN_KINDS, sanitize, TANK_KINDS, type FanKind, type Place } from "../../../src/cards/tent3d/settings";
import { EquipmentReader } from "../../../src/cards/tent3d/equipment";
import { SETUPS } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree } from "../../harness/real-three";

const tent = (w: number, d: number, h = 200, style: Spec["tent"]["style"] = "dark"): Spec["tent"] => ({ w, d, h, style });
let T: Three;
beforeAll(() => { installThree(); T = (window as unknown as { THREE: Three }).THREE; });
afterAll(() => restoreThree());
const ctx = (item: Partial<Item>, room = tent(120, 120), low = false): { c: BuildCtx; M: Materials } => {
  const M = new Materials(T);
  return { M, c: { T, M, kit: () => new Kit(T, M, low), item: { id: "x", devices: [], place: { x: 0, y: 0, z: 0, ry: 0 }, ...item } as Item, tent: room, low } };
};
/** Triangles, wrong values, and the share of single-sided faces that look the wrong way. */
const inspect = (part: Part): { triangles: number; bad: number; inside: number } => {
  let triangles = 0, bad = 0, inside = 0, solid = 0;
  const [a, b, c, n, s] = Array.from({ length: 5 }, () => new T.Vector3());
  part.group.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal, I = m.geometry.index;
    for (const v of P.array as Float32Array) if (!Number.isFinite(v)) bad++;
    for (const v of (N?.array ?? []) as Float32Array) if (!Number.isFinite(v)) bad++;
    const count = I ? I.count : P.count, at = (i: number) => (I ? I.getX(i) : i);
    triangles += count / 3;
    if (!N || (m.material as THREE.Material).side === T.DoubleSide) return;
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(P as THREE.BufferAttribute, at(i)); b.fromBufferAttribute(P as THREE.BufferAttribute, at(i + 1)).sub(a); c.fromBufferAttribute(P as THREE.BufferAttribute, at(i + 2)).sub(a);
      n.crossVectors(b, c); if (n.length() < 1e-5) continue;
      s.set(0, 0, 0); for (let k = 0; k < 3; k++) s.add(a.fromBufferAttribute(N as THREE.BufferAttribute, at(i + k)));
      solid++; if (n.dot(s) < 0) inside++;
    }
  });
  return { triangles, bad, inside: solid ? inside / solid : 0 };
};

describe("the pole a clip fan holds on to", () => {
  it("is the nearest corner, seen from the fan", () => {
    const at = poleNear({ x: 45, y: 100, z: 45, ry: 0 }, tent(120, 120))!;
    expect(at[0]).toBeCloseTo(60 - POLE - 45); expect(at[1]).toBeCloseTo(60 - POLE - 45);
    // Facing the middle, the pole is straight behind.
    const back = poleNear({ x: -45, y: 100, z: -45, ry: Math.PI / 4 }, tent(120, 120))!;
    expect(back[0]).toBeCloseTo(0); expect(back[1]).toBeCloseTo(-(60 - POLE - 45) * Math.SQRT2);
    expect(poleNear({ x: 0, y: 100, z: 0, ry: 0 }, tent(120, 120))).toBeNull();
    expect(poleNear({ x: 45, y: 230, z: 45, ry: 0 }, tent(120, 120))).toBeNull();
    expect(poleNear({ x: 45, y: 100, z: 45, ry: 0 }, tent(120, 120, 200, "room"))).toBeNull();
  });
  it("is always really there, whichever way the fan is turned", () => {
    const r = seeded(7);
    for (let i = 0; i < 4000; i++) {
      const room = tent(60 + r() * 240, 60 + r() * 240), p: Place = { x: (r() - 0.5) * room.w, y: r() * 190, z: (r() - 0.5) * room.d, ry: (r() - 0.5) * 9 }, near = poleNear(p, room);
      const far = Math.hypot(room.w / 2 - POLE - Math.abs(p.x), room.d / 2 - POLE - Math.abs(p.z));
      if (!near) { expect(far).toBeGreaterThan(REACH - 1e-6); continue; }
      const x = p.x + near[0] * Math.cos(p.ry) + near[1] * Math.sin(p.ry), z = p.z - near[0] * Math.sin(p.ry) + near[1] * Math.cos(p.ry);
      expect(Math.abs(x)).toBeCloseTo(room.w / 2 - POLE, 6); expect(Math.abs(z)).toBeCloseTo(room.d / 2 - POLE, 6);
    }
  });
});

describe("where fans go by themselves", () => {
  const place = (fan: FanKind, w: number, d: number, h = 200) => {
    const s = SETUPS.watering(), set = sanitize({ ...(s.config.defaults as object), tent: { w, d, h }, fans: { "fan:dp1": fan, "fan:ac5": fan } });
    const spec = buildSpec(set, new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, set));
    return { spec, fans: spec.items.filter((i) => i.kind === "fan"), light: spec.items.find((i) => i.kind === "light")! };
  };
  it.each(FAN_KINDS)("%s: in reach of a pole, flat on a wall or on the floor", (kind) => {
    for (const [w, d] of [[60, 60], [90, 90], [120, 60], [150, 150], [300, 200]]) {
      const { fans, light } = place(kind, w, d);
      expect(fans).toHaveLength(2);
      for (const { place: p } of fans) {
        if (isStanding(kind)) { expect(p.y).toBe(kind === "pedestal" ? 110 : 0); continue; }
        expect(Math.abs(p.x)).toBeLessThanOrEqual(w / 2); expect(Math.abs(p.z)).toBeLessThanOrEqual(d / 2);
        expect(p.y + FANS[kind].r).toBeLessThan(light.place.y);
        if (kind === "wall") expect(Math.abs(Math.sin(p.ry))).toBeCloseTo(1); else expect(poleNear(p, tent(w, d))).not.toBeNull();
      }
    }
  });
  it("those that stand on the floor block the space they need", () => {
    for (const kind of FAN_KINDS.filter(isStanding)) {
      const { fans } = place(kind, 90, 90), [a, b] = fans.map((f) => f.place);
      expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z))).toBeGreaterThanOrEqual(Math.min(...FOOT[kind]));
    }
  });
});

describe("models", () => {
  it.each(FAN_KINDS)("%s fan is sound at every place, and its cable starts at it", (kind) => {
    for (const low of [false, true]) {
      const { c, M } = ctx({ kind: "fan", fan: kind }, tent(120, 120), low), fan = buildFan(c);
      for (const p of [{ x: -48, y: 120, z: -48, ry: 0.78 }, { x: 0, y: 90, z: 0, ry: 0 }, { x: 58, y: 60, z: 58, ry: 3 }, { x: 58.8, y: 60, z: 58.8, ry: 0 }]) {
        fan.moved?.(p); fan.set?.([{ on: true, level: 0.7, swing: 1 } as never]);
        for (let i = 0; i < 5; i++) fan.tick?.({ t: i, dt: 0.1, air: true, draught: 0 });
        const q = inspect(fan);
        expect(q).toMatchObject({ bad: 0 }); expect(q.inside, kind).toBeLessThan(0.002); expect(q.triangles).toBeLessThan(low ? 7000 : 18000);
        fan.group.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(fan.group).expandByScalar(4), plug = plugOf(kind, p.y);
        if (kind !== "pedestal") expect(box.containsPoint(new T.Vector3(...plug)), `${kind} ${plug}`).toBe(true); else expect(plug[1]).toBe(2 - p.y);
      }
      fan.dispose?.(); M.dispose();
    }
  });
  it("lights, tanks and devices are sound too", () => {
    const parts: [string, Part][] = [];
    for (const [w, l, bars] of [[60, 45, 0], [61, 61, 4], [100, 100, 8], [110, 60, 6], [200, 60, 6], [30, 30, 0], [120, 30, 1]]) { const { c } = ctx({ kind: "light", light: { model: "x", w, l, bars } }), p = buildLight(c); p.moved?.({ x: 0, y: 150, z: 0, ry: 0 }); p.moved?.({ x: 10, y: 120, z: 5, ry: 0 }); parts.push([`light ${w}x${l}`, p]); }
    for (const kind of TANK_KINDS) for (const litres of [5, 100, 300]) parts.push([kind, buildTank(ctx({ kind: "tank", tank: { kind, litres, air: true } }).c)]);
    for (const model of ["pump", "heater", "humidifier", "dehumidifier", "ac", "co2", "purifier", "airpump", "chiller", "doser", "light", "other"] as const) parts.push([model, buildDevice(ctx({ kind: "device", model }).c)]);
    for (const [name, p] of parts) { const q = inspect(p); expect(q.bad, name).toBe(0); expect(q.inside, name).toBeLessThan(0.03); expect(q.triangles, name).toBeLessThan(12000); }
  });
});

describe("the simple quality", () => {
  it("draws every model with fewer faces, and never in more pieces", () => {
    const meshes = (p: Part): number => { let n = 0; p.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; }); return n; };
    const build: [string, (low: boolean) => Part][] = [
      ...FAN_KINDS.map((fan): [string, (low: boolean) => Part] => [`${fan} fan`, (low) => { const p = buildFan(ctx({ kind: "fan", fan }, tent(120, 120), low).c); p.moved?.({ x: -48, y: 120, z: -48, ry: 0.78 }); return p; }]),
      ...(["pump", "heater", "humidifier", "dehumidifier", "ac", "co2", "purifier", "airpump", "chiller", "doser"] as const).map((model): [string, (low: boolean) => Part] => [model, (low) => buildDevice(ctx({ kind: "device", model }, tent(120, 120), low).c)]),
      ["light", (low) => { const p = buildLight(ctx({ kind: "light", light: { model: "x", w: 100, l: 100, bars: 8 } }, tent(120, 120), low).c); p.moved?.({ x: 0, y: 150, z: 0, ry: 0 }); return p; }],
    ];
    for (const [name, make] of build) {
      const [full, low] = [make(false), make(true)], [a, b] = [inspect(full), inspect(low)];
      expect(b.bad, name).toBe(0); expect(b.inside, name).toBeLessThan(0.03);
      expect(b.triangles, name).toBeLessThan(a.triangles * 0.85); expect(meshes(low), name).toBeLessThanOrEqual(meshes(full));
    }
  });
});

describe("what lights hang on", () => {
  it("two hooks on bars that exist, as straight above the light as they allow", () => {
    expect(roofBars(60)).toEqual([-15, 15]); expect(roofBars(300)).toHaveLength(5);
    const r = seeded(3);
    for (let i = 0; i < 2000; i++) {
      const d = 40 + r() * 360, bars = roofBars(d), z = (r() - 0.5) * d, { hooks, beside } = hooksOn(bars, z, 60, 20 + r() * 90);
      expect(hooks).toHaveLength(2);
      for (const [, at] of hooks) expect(Math.min(...bars.map((b) => Math.abs(b - z - at)))).toBeLessThan(1e-9);
      if (beside) expect(hooks[0][0]).toBe(-hooks[1][0]); else expect(hooks[0][1]).toBeLessThan(hooks[1][1]);
    }
  });
});
