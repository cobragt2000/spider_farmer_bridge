// The duct leaves the fan in line, bends no tighter than a real one, ends where the
// user put it and leaves the tent square to the wall or roof it crosses.
import { describe, expect, it } from "vitest";
import { lookInfo } from "../../../src/cards/tent3d/catalog";
import { crossing, ductAim, ductEnd, ductPath, outlet, pathLength, ribbed } from "../../../src/cards/tent3d/duct";
import { seeded } from "../../../src/cards/tent3d/kit";
import { ductHome, type P3 } from "../../../src/cards/tent3d/layout";
import { roofBars } from "../../../src/cards/tent3d/models/light";
import { sanitize, type Place } from "../../../src/cards/tent3d/settings";

const ROOM = { w: 90, d: 90, h: 180 };
const FAN: Place = { x: 12, y: 162, z: -30, ry: 0 };
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: P3): number => Math.hypot(...a);
const run = (fan: Place, to: P3, room = ROOM, n = 48): { path: P3[]; from: P3; out: P3; aim: P3 } => {
  const { from, out } = outlet(fan), aim = ductAim(from, out, to, room);
  return { path: ductPath(from, out, to, aim, n), from, out, aim };
};
/** Radius of the tightest bend (circle through three neighbours). */
const tightest = (p: P3[]): number => {
  let r = Infinity;
  for (let i = 1; i < p.length - 1; i++) {
    const a = size(sub(p[i], p[i - 1])), b = size(sub(p[i + 1], p[i])), c = size(sub(p[i + 1], p[i - 1])), s = (a + b + c) / 2, area = Math.sqrt(Math.max(0, s * (s - a) * (s - b) * (s - c)));
    if (area > 1e-6) r = Math.min(r, (a * b * c) / (4 * area));
  }
  return r;
};

describe("exhaust duct", () => {
  it("leaves in line with the fan and goes up through the roof beside it by default", () => {
    for (const ry of [0, 1, Math.PI, -2]) {
      const fan = { ...FAN, ry }, end = ductEnd(fan, ROOM), { path, out, aim } = run(fan, [end.x, end.y, end.z]);
      expect(end.y).toBe(ROOM.h + 14);
      expect(Math.hypot(end.x - fan.x, end.z - fan.z)).toBeCloseTo(22, 6);
      expect(dot(sub(path[1], path[0]), out) / size(sub(path[1], path[0]))).toBeGreaterThan(0.99);
      if (ry === 0) expect(aim[1]).toBeGreaterThan(0.9);
    }
  });
  it("stays in line as far as it can, then turns once", () => {
    const { path } = run({ ...FAN, ry: Math.PI }, [-36, 194, -30]);
    // The first half of the way to the corner is dead straight.
    for (const p of path.slice(0, 16)) { expect(p[1]).toBeCloseTo(162, 6); expect(p[2]).toBeCloseTo(-30, 6); }
    expect(tightest(path)).toBeGreaterThan(14);
    expect(pathLength(path)).toBeLessThan(75);
  });
  it("blows square out of the wall it crosses", () => {
    const { from, out } = outlet({ ...FAN, ry: Math.PI });
    const at = (to: P3): P3 => ductAim(from, out, to, ROOM);
    expect(at([-60, 160, -30])[0]).toBeCloseTo(-1, 3);
    expect(at([60, 100, 0])[0]).toBeCloseTo(1, 3);
    expect(at([0, 160, -60])[2]).toBeCloseTo(-1, 3);
    expect(at([0, 60, 60])[2]).toBeCloseTo(1, 3);
    expect(at([-20, 195, 0])[1]).toBeCloseTo(1, 3);
    const p = run({ ...FAN, ry: Math.PI }, [-60, 160, -30]).path, hole = crossing(p, ROOM)!;
    expect(hole.at[0]).toBeLessThanOrEqual(-45); expect(hole.at[0]).toBeGreaterThan(-48); expect(hole.way[0]).toBeLessThan(-0.99);
    expect(crossing(run({ ...FAN, ry: Math.PI }, [-10, 120, 10]).path, ROOM)).toBeNull();
  });
  it("reaches any end from any fan without a kink", () => {
    const r = seeded(3);
    let kinks = 0, through = 0;
    const N = 6000;
    for (let i = 0; i < N; i++) {
      const room = { w: 40 + r() * 500, d: 40 + r() * 300, h: 60 + r() * 300 };
      const fan = { x: (r() - 0.5) * room.w, y: r() * room.h, z: (r() - 0.5) * room.d, ry: (r() - 0.5) * 14 };
      const to: P3 = [(r() - 0.5) * (room.w + 200), r() * (room.h + 60), (r() - 0.5) * (room.d + 200)], { path, from, out } = run(fan, to, room);
      expect(path).toHaveLength(49);
      expect(path.flat().every(Number.isFinite)).toBe(true);
      expect(size(sub(path[48], to))).toBeLessThan(1e-9);
      expect(size(sub(path[0], from))).toBeLessThan(0.2);
      if (tightest(path) < 6) kinks++;
      if (path.slice(6).some((p) => { const v = sub(p, from), x = dot(v, out); return x < -2 && x > -21 && Math.sqrt(Math.max(0, dot(v, v) - x * x)) < 11; })) through++;
    }
    // Only with the end right at the fan's mouth.
    expect(kinks / N).toBeLessThan(0.005);
    expect(through / N).toBeLessThan(0.005);
  });
  it("follows the end smoothly while it is dragged", () => {
    const r = seeded(8);
    let steps = 0, jumps = 0;
    for (let i = 0; i < 60; i++) {
      const a: P3 = [(r() - 0.5) * 240, r() * 230, (r() - 0.5) * 240], b: P3 = [(r() - 0.5) * 240, r() * 230, (r() - 0.5) * 240], n = Math.ceil(size(sub(b, a)));
      let was: P3[] | null = null;
      for (let q = 0; q <= n; q++) {
        const p = run({ ...FAN, ry: Math.PI }, [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * q) / n) as P3).path;
        if (was) { steps++; if (Math.max(...p.map((x, k) => size(sub(x, was![k])))) > 6) jumps++; }
        was = p;
      }
    }
    expect(jumps / steps).toBeLessThan(0.002);
  });
  it("goes up between the bars and inside the frame in a tent of any size", () => {
    for (let w = 40; w <= 400; w += 20) for (let d = 40; d <= 400; d += 15) {
      const tent = { ...sanitize({}).tent, w, d, h: 200 }, off = Math.min(w / 2 - 32, w * 0.24);
      for (const [x, ry] of [[off, 0], [-off, Math.PI]]) {
        const fan = { x, y: 182, z: -d / 2 + Math.min(15, d / 4), ry }, end = ductHome(fan, tent), { path } = run(fan, [end.x, end.y, end.z], tent);
        if (d >= 60) for (const b of roofBars(d)) expect(Math.abs(end.z - b), `${w}x${d}`).toBeGreaterThan(8.3);
        expect(Math.hypot(end.x - fan.x, end.z - fan.z)).toBeCloseTo(22, 6);
        if (w >= 60 && d >= 60) { expect(Math.abs(end.x)).toBeLessThanOrEqual(w / 2 - 9.98); expect(Math.abs(end.z)).toBeLessThanOrEqual(d / 2 - 9.98); }
        expect(path.every((p) => p.every(Number.isFinite))).toBe(true);
      }
    }
  });
  it("makes a sound tube, narrow where it sits on the fan", () => {
    for (const [end, sides, rings] of [[[-36, 194, -30], 22, 4], [[60, 20, 60], 22, 8], [[7, 162, -30], 10, 4]] as [P3, number, number][]) {
      const path = run({ ...FAN, ry: Math.PI }, end, ROOM, 20 * rings).path, { pos, nor, idx } = ribbed(path, 6.9, 3, 0.3, sides, rings, 5.75), verts = pos.length / 3;
      expect(verts).toBe(path.length * (sides + 1));
      expect(pos.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < nor.length; i += 3) expect(Math.hypot(nor[i], nor[i + 1], nor[i + 2])).toBeCloseTo(1, 4);
      expect(Math.max(...idx)).toBe(verts - 1);
      const radius = (i: number): number => size(sub([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], path[Math.floor(i / (sides + 1))]));
      expect(radius(0)).toBeCloseTo(5.45, 1);
      // Its faces look outwards: the light falls on the right side.
      const at = (i: number, a: Float32Array): P3 => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      let wrong = 0;
      for (let i = 0; i < idx.length; i += 3) { const [p, q, r] = [0, 1, 2].map((e) => at(idx[i + e], pos)), n = cross(sub(q, p), sub(r, p)), o = at(idx[i], nor); if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < -1e-6) wrong++; }
      if (sides > 10) expect(wrong / (idx.length / 3)).toBeLessThan(0.01);
      expect(radius(verts - 1)).toBeGreaterThan(size(sub(path[path.length - 1], path[0])) > 12 ? 6.5 : 5);
    }
  });
});

describe("the two ducts of a machine beside the tent", () => {
  const { in: IN, out: OUT } = lookInfo("dehumidifier", "duct")!.ducts!;
  it("leave its collars straight, go square through the nearest wall and end just inside it", () => {
    let tight = 99;
    for (let w = 60; w <= 300; w += 40) for (let d = 60; d <= 300; d += 40) for (const h of [120, 200]) for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const slide of [-0.3, 0, 0.4]) {
      const tent = { ...sanitize({}).tent, w, d, h }, off = 37, box: Place = sx ? { x: sx * (w / 2 + off), y: 0, z: slide * d, ry: (sx * Math.PI) / 2 } : { x: slide * w, y: 0, z: sz * (d / 2 + off), ry: sz < 0 ? Math.PI : 0 };
      const ends = [IN, OUT].map((mouth) => {
        const end = ductHome(box, tent, mouth), { from, out } = outlet(box, mouth), to: P3 = [end.x, end.y, end.z], aim = ductAim(from, out, to, tent), path = ductPath(from, out, to, aim), hole = crossing(path, tent)!, n: P3 = [sx, 0, sz], name = `${w}x${d}x${h} ${sx},${sz} ${slide} ${mouth.sucks}`;
        expect(Math.hypot(from[0] - box.x, from[2] - box.z), name).toBeCloseTo(38, 6);
        expect((sx ? w : d) / 2 - dot(to, n), name).toBeCloseTo(9, 6); expect(Math.abs(end.x), name).toBeLessThan(w / 2); expect(Math.abs(end.z), name).toBeLessThan(d / 2); expect(end.y > 10 && end.y < h - 10, name).toBe(true);
        expect(dot(aim, n), name).toBeLessThan(-0.99); expect(path.flat().every(Number.isFinite), name).toBe(true);
        expect(dot(sub(path[1], path[0]), out) / size(sub(path[1], path[0])), name).toBeGreaterThan(0.95);
        // It leaves the tent's wall where it should, towards the machine.
        expect(dot(hole.at, n) - (sx ? w : d) / 2, name).toBeLessThan(12); expect(dot(hole.way, n), name).toBeGreaterThan(0.7);
        tight = Math.min(tight, tightest(path)); return end;
      });
      expect(ends[1].y).toBeGreaterThan(ends[0].y + 15);
    }
    expect(tight).toBeGreaterThan(5);
  });
  it("deep inside the tent they end the way they arrive; a machine inside keeps its ducts there", () => {
    const tent = { ...sanitize({}).tent, w: 120, d: 120, h: 200 }, box: Place = { x: 97, y: 0, z: 0, ry: Math.PI / 2 }, { from, out } = outlet(box, OUT), aim = ductAim(from, out, [-30, 150, 20], tent);
    expect(size(aim)).toBeCloseTo(1, 6); expect(aim[1]).toBeGreaterThan(0.3);
    const inside = ductHome({ x: 0, y: 0, z: 0, ry: 0 }, tent, OUT); expect([inside.x, inside.z]).toEqual([38, 0]); expect(inside.y).toBeGreaterThan(40);
  });
});
