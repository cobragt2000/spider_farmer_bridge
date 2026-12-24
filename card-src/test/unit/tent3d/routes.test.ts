// Hoses, pipes and cables lie in order: right angles, side by side, along walls and
// aisles, never under a plant that is not theirs — for any tent and any equipment.
import { describe, expect, it } from "vitest";
import { EquipmentReader } from "../../../src/cards/tent3d/equipment";
import { seeded } from "../../../src/cards/tent3d/kit";
import { buildSpec, type Item, type P3, type Spec } from "../../../src/cards/tent3d/layout";
import { footOf, routes, square, tidy, type Route } from "../../../src/cards/tent3d/routes";
import { LOAD_KINDS, sanitize, SYSTEMS, TENT_PRESETS } from "../../../src/cards/tent3d/settings";
import { SETUPS } from "../../harness/fixtures-tent3d";

const specOf = (name: string, patch: unknown = {}): Spec => {
  const s = SETUPS[name](), set = sanitize({ ...(s.config.defaults as object), ...(patch as object) });
  return buildSpec(set, new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, set));
};
const legs = (r: Route): [P3, P3][] => r.pts.slice(1).map((p, i) => [r.pts[i], p]);
const straight = ([a, b]: [P3, P3]): boolean => [0, 1, 2].filter((k) => Math.abs(a[k] - b[k]) > 0.06).length <= 1;
const chain = (r: Route): boolean => r.link.from.startsWith("pot:") && r.link.to.startsWith("pot:");
/** Do two floor runs cross in plan (touching ends do not count)? */
const cross = ([a, b]: [P3, P3], [c, d]: [P3, P3]): boolean => {
  const h = (p: P3, q: P3) => Math.abs(p[2] - q[2]) < 0.02, v = (p: P3, q: P3) => Math.abs(p[0] - q[0]) < 0.02;
  const over = (x: [P3, P3], z: [P3, P3]) => h(...x) && !v(...x) && v(...z) && !h(...z)
    && z[0][0] > Math.min(x[0][0], x[1][0]) + 0.05 && z[0][0] < Math.max(x[0][0], x[1][0]) - 0.05 && x[0][2] > Math.min(z[0][2], z[1][2]) + 0.05 && x[0][2] < Math.max(z[0][2], z[1][2]) - 0.05;
  return over([a, b], [c, d]) || over([c, d], [a, b]);
};
const low = ([a, b]: [P3, P3]): boolean => a[1] < 5 && b[1] < 5;
const ordered = (s: Spec, what: string): Route[] => {
  const all = routes(s);
  for (const r of all) {
    for (const p of r.pts) for (const v of p) expect(Number.isFinite(v), what).toBe(true);
    if (!chain(r)) for (const l of legs(r)) expect(straight(l), `${what} ${r.link.from}>${r.link.to} ${JSON.stringify(l)}`).toBe(true);
  }
  return all;
};

describe("tent3d routes", () => {
  it("only straight runs and right angles, in every sample installation", () => {
    for (const k of Object.keys(SETUPS)) ordered(specOf(k), k);
  });
  it("every hose, pipe and cable is laid", () => {
    for (const k of Object.keys(SETUPS)) {
      const s = specOf(k), laid = new Set(routes(s).map((r) => r.link));
      for (const l of s.links) expect(laid.has(l), `${k} ${l.from}>${l.to}`).toBe(true);
    }
  });
  it("four pumps, four plants: no hose crosses another on its way to the plants", () => {
    for (const pots of [[1, 2, 3, 4], [4, 3, 2, 1], [2, 4, 1, 3], [3, 1, 4, 2]]) for (const [w, d] of [[80, 80], [90, 90], [120, 60], [120, 120], [240, 120]]) {
      const s = specOf("watering", { tent: { w, d, h: 180 }, plants: { count: 4, litres: 8 }, outlets: { "ac5:1": { kind: "none", pots: [] }, ...Object.fromEntries(pots.map((n, i) => [`ac5:${i + 2}`, { kind: "pump", pots: [n] }])) } });
      const lines = ordered(s, "pumps").filter((r) => r.link.to.startsWith("pot:"));
      expect(lines).toHaveLength(4);
      lines.forEach((a, i) => { for (const b of lines.slice(i + 1)) for (const x of legs(a).filter(low)) for (const y of legs(b).filter(low)) expect(cross(x, y), `${pots} ${w}x${d}: ${a.link.to} ${b.link.to}`).toBe(false); });
    }
  });
  it("no hose runs under a plant that is not its own", () => {
    for (const system of ["pots", "dwc", "rdwc", "valve"]) for (const [w, d, h] of TENT_PRESETS) for (const n of [1, 2, 4, 6, 9, 12, 20, 36]) {
      const cell = Math.sqrt(((w - 6) * (d - 6)) / n), litres = Math.min(25, Math.max(0.5, (cell * 0.3) ** 3 * 6.2832 / 1000));
      const s = specOf("rdwc", { tent: { w, d, h }, plants: { system, count: n, litres } }), pots = s.items.filter((i) => i.pot);
      for (const r of ordered(s, system)) {
        if (chain(r) || r.link.kind === "cable") continue;
        for (const l of legs(r)) if (low(l)) for (const p of pots) {
          if (p.id === r.link.to || p.id === r.link.from) continue;
          const R = p.pot!.r * 0.92, x0 = Math.min(l[0][0], l[1][0]), x1 = Math.max(l[0][0], l[1][0]), z0 = Math.min(l[0][2], l[1][2]), z1 = Math.max(l[0][2], l[1][2]);
          const dx = Math.max(x0 - p.place.x, 0, p.place.x - x1), dz = Math.max(z0 - p.place.z, 0, p.place.z - z1);
          expect(Math.hypot(dx, dz), `${system} ${w}x${d} n=${n}: ${r.link.from}>${r.link.to} under ${p.id}`).toBeGreaterThan(R);
        }
      }
    }
  }, 30000);
  it("cables go round the tent, not across its floor; inside they keep to the edges", () => {
    for (const k of Object.keys(SETUPS)) {
      const s = specOf(k), W = s.tent.w / 2, D = s.tent.d / 2, at = new Map(s.items.map((i) => [i.id, i]));
      for (const r of ordered(s, k).filter((x) => x.link.kind === "cable")) {
        const to = at.get(r.link.to)!, outside = Math.abs(to.place.x) > W || Math.abs(to.place.z) > D, floor = legs(r).filter(low);
        floor.forEach(([a, b], i) => {
          const last = i === floor.length - 1, mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, within = Math.abs(mx) < W - 0.5 && Math.abs(mz) < D - 0.5;
          if (outside) expect(within, `${k} ${r.link.to}`).toBe(false);
          else if (within && !last) expect(Math.min(W - Math.abs(mx), D - Math.abs(mz)), `${k} ${r.link.to}`).toBeLessThan(13);
        });
      }
    }
  });
  it("hoses start at their pump and end in their pot", () => {
    for (const k of ["watering", "full", "dwc", "rdwc", "valve", "drain"]) {
      const s = specOf(k), at = new Map<string, Item>(s.items.map((i) => [i.id, i]));
      // A chiller has two hoses, there and back.
      for (const r of routes(s).filter((q) => at.get(q.link.from)?.model !== "chiller")) for (const [id, p] of [[r.link.from, r.pts[0]], [r.link.to, r.pts[r.pts.length - 1]]] as [string, P3][]) {
        const i = at.get(id); if (!i || i.kind === "bed") continue;
        // The gas goes into the ring at its near edge, not at its middle.
        if (i.ring) { expect(Math.abs(p[0] - i.place.x)).toBeLessThanOrEqual(i.ring.w / 2 + 1); expect(Math.abs(p[2] - i.place.z)).toBeLessThanOrEqual(i.ring.d / 2 + 1); expect(Math.abs(p[1] - i.place.y)).toBeLessThan(6); continue; }
        const f = footOf(i);
        if (f) { expect(Math.abs(p[0] - f.x), `${k} ${r.link.from}>${r.link.to}`).toBeLessThanOrEqual(f.w / 2 + 2.5); expect(Math.abs(p[2] - f.z), `${k} ${r.link.from}>${r.link.to}`).toBeLessThanOrEqual(f.d / 2 + 2.5); }
      }
    }
  });
  it("things the user put anywhere are still reached in straight runs", () => {
    const r = seeded(21), n = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
    for (let i = 0; i < 150; i++) {
      const pos: Record<string, unknown> = {}, extras = Array.from({ length: n(0, 9) }, (_, k) => ({ id: `x${k}`, kind: LOAD_KINDS[n(0, LOAD_KINDS.length - 1)], entity: "" }));
      for (const id of ["tank", "strip:ac5", "strip:ac10", "load:ac5:1", "load:ac5:2", "load:ac5:3", "load:ac10:1", "load:ac10:5", "pot:1", "pot:2", "fan:dp1", ...extras.map((x) => `extra:${x.id}`)]) if (r() < 0.5) pos[id] = { x: n(-300, 300), y: r() < 0.7 ? 0 : n(0, 150), z: n(-250, 250), ry: [0, Math.PI / 2, Math.PI, -Math.PI / 2][n(0, 3)] };
      const s = specOf(["rdwc", "watering", "full", "flood", "dwc"][i % 5], { tent: { w: n(40, 400), d: n(40, 300), h: n(80, 300), style: r() < 0.3 ? "room" : "dark" }, plants: { system: SYSTEMS[n(0, 7)], count: n(0, 20), base: ["none", "tray", "table"][n(0, 2)] }, extras, pos });
      ordered(s, String(i));
    }
  });
  it("tidy() drops doubled and needless points only", () => {
    expect(tidy([[0, 0, 0], [0, 0, 0], [5, 0, 0], [9, 0, 0], [9, 4, 0]])).toEqual([[0, 0, 0], [9, 0, 0], [9, 4, 0]]);
    expect(tidy([[0, 0, 0], [5, 0, 0], [2, 0, 0]])).toEqual([[0, 0, 0], [5, 0, 0], [2, 0, 0]]);
    expect(square([[0, 0, 0], [5, 3, 7]])).toEqual([[0, 0, 0], [5, 0, 0], [5, 0, 7], [5, 3, 7]]);
    expect(square([[0, 0, 0], [0, 3, 0]])).toEqual([[0, 0, 0], [0, 3, 0]]);
  });
});
