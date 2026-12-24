// Holiday decorations: the right one on the right day in the right country, and a place for each piece.
import { describe, expect, it } from "vitest";
import { DECORS, decorNext, decorOn, easter, HOLIDAYS, PIECES, seasons, type Holiday } from "../../../src/cards/tent3d/decor";
import { EquipmentReader } from "../../../src/cards/tent3d/equipment";
import { buildSpec, type Item, type Spec } from "../../../src/cards/tent3d/layout";
import { sanitize, SYSTEMS, TENT_PRESETS } from "../../../src/cards/tent3d/settings";
import { SETUPS } from "../../harness/fixtures-tent3d";

const on = (y: number, m: number, d: number, country = "", h = 12): string => decorOn("auto", new Date(y, m - 1, d, h), country);
const iso = (n: number): string => new Date(n * 864e5).toISOString().slice(0, 10);

describe("which holiday", () => {
  it("Easter, western and orthodox, matches the published dates", () => {
    expect([2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036, 2037, 2038].map((y) => iso(easter(y)))).toEqual([
      "2026-04-05", "2027-03-28", "2028-04-16", "2029-04-01", "2030-04-21", "2031-04-13", "2032-03-28", "2033-04-17", "2034-04-09", "2035-03-25", "2036-04-13", "2037-04-05", "2038-04-25"]);
    expect([2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036, 2037, 2038].map((y) => iso(easter(y, true)))).toEqual([
      "2026-04-12", "2027-05-02", "2028-04-16", "2029-04-08", "2030-04-28", "2031-04-13", "2032-05-02", "2033-04-24", "2034-04-09", "2035-04-29", "2036-04-20", "2037-04-05", "2038-04-25"]);
    for (let y = 1990; y < 2099; y++) for (const o of [false, true]) expect(new Date(easter(y, o) * 864e5).getUTCDay(), `${y}`).toBe(0);
  });
  it("the year in Spain", () => {
    const at: [number, number, number, string][] = [
      [2026, 11, 30, ""], [2026, 12, 1, "christmas"], [2026, 12, 23, "christmas"], [2026, 12, 30, "christmas"], [2026, 12, 31, "newyear"], [2027, 1, 1, "newyear"], [2027, 1, 2, "christmas"], [2027, 1, 6, "christmas"], [2027, 1, 7, ""],
      [2027, 2, 2, ""], [2027, 2, 6, "lunar"], [2027, 2, 8, "valentine"], [2027, 2, 14, "valentine"], [2027, 2, 15, "lunar"], [2027, 2, 21, ""], [2027, 3, 17, "patrick"], [2027, 3, 18, ""],
      [2027, 3, 28, "easter"], [2027, 3, 29, "easter"], [2027, 3, 30, ""], [2027, 10, 17, ""], [2027, 10, 31, "halloween"], [2027, 11, 1, ""],
    ];
    for (const [y, m, d, want] of at) expect(on(y, m, d, "ES"), `${y}-${m}-${d}`).toBe(want);
  });
  it("follows the country Home Assistant is set to", () => {
    expect([on(2026, 11, 1, "MX"), on(2026, 11, 1, "ES")]).toEqual(["dead", ""]);
    expect([on(2026, 11, 8, "IN"), on(2026, 11, 8, "ES")]).toEqual(["diwali", ""]);
    expect([on(2027, 3, 9, "TR"), on(2027, 3, 9, "ES")]).toEqual(["eid", ""]);
    expect([on(2027, 12, 25, "SA"), on(2027, 12, 25, "TR"), on(2027, 12, 25)]).toEqual(["", "christmas", "christmas"]);
    expect([on(2027, 2, 14, "CN"), on(2027, 2, 14, "DE")]).toEqual(["lunar", "valentine"]);
    expect([on(2027, 5, 2, "GR"), on(2027, 3, 28, "GR"), on(2027, 1, 7, "RS")]).toEqual(["easter", "", "christmas"]);
    expect([on(2027, 5, 2, "gr"), on(2027, 12, 25, "??")]).toEqual(["easter", "christmas"]);
  });
  it("counts whole local days", () => {
    for (const h of [0, 1, 12, 23]) expect([on(2026, 12, 1, "ES", h), on(2026, 11, 30, "ES", h), on(2027, 1, 6, "ES", h), on(2027, 1, 7, "ES", h)]).toEqual(["christmas", "", "christmas", ""]);
  });
  it("a chosen holiday ignores the date, off is off", () => {
    for (const h of HOLIDAYS) expect(decorOn(h, new Date(2027, 6, 1))).toBe(h);
    expect(decorOn("none", new Date(2026, 11, 25))).toBe("");
  });
  it("says what comes next and when, from any day, in any country, long after the lists end", () => {
    const next = decorNext(new Date(2026, 10, 5), "ES")!;
    expect([next.name, next.date.getFullYear(), next.date.getMonth(), next.date.getDate()]).toEqual(["christmas", 2026, 11, 1]);
    for (const c of ["", "ES", "SA", "MX", "IN", "CN", "GR"]) for (let i = 0; i < 366; i += 7) for (const y of [2026, 2038, 2060]) {
      const from = new Date(y, 0, 1 + i), n = decorNext(from, c);
      // Past the lists only New Year is left in some countries: nothing else to announce on that very day.
      if (!n) { expect(decorOn("auto", from, c), `${c} ${from}`).toBe("newyear"); continue; }
      expect(n.date > from && decorOn("auto", n.date, c) === n.name).toBe(true);
    }
  });
  it("every season is a sane span", () => {
    for (let y = 2024; y < 2045; y++) for (const c of ["", "MX", "IN", "SA", "MY"]) for (const s of seasons(y, c)) { expect(s.to - s.from).toBeGreaterThanOrEqual(1); expect(s.to - s.from).toBeLessThanOrEqual(38); }
  });
  it("only known values are kept in the settings", () => {
    for (const d of DECORS) expect(sanitize({ decor: d }).decor).toBe(d);
    for (const d of ["carnival", 5, null, {}, "constructor", undefined]) expect(sanitize({ decor: d }).decor).toBe("none");
  });
});

const spec = (name: string, decor: Holiday | "", patch: unknown = {}): Spec => {
  const s = SETUPS[name](), set = sanitize({ ...(s.config.defaults as object), ...(patch as object) });
  return buildSpec(set, new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, set), decor);
};
const festive = (s: Spec): Item[] => s.items.filter((i) => i.kind === "decor");

describe("where the pieces stand", () => {
  it("without decorations the plan is the same as ever, with them nothing else moves", () => {
    for (const k of Object.keys(SETUPS)) {
      const plain = spec(k, "");
      expect(festive(plain)).toEqual([]);
      for (const h of HOLIDAYS) {
        const s = spec(k, h);
        expect(s.items.filter((i) => i.kind !== "decor"), `${k} ${h}`).toEqual(plain.items);
        expect(s.links).toEqual(plain.links);
      }
    }
  });
  it("outside the tent, never in each other or in a device, in any size of tent", () => {
    const hits = (a: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }): boolean => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1;
    for (const k of ["full", "tiny", "big", "watering", "empty", "rdwc", "nft", "tomato"]) for (const h of HOLIDAYS) for (const [w, d, hh] of [...TENT_PRESETS, [40, 40, 60], [600, 600, 400], [600, 40, 200]] as const) {
      const s = spec(k, h, { tent: { w, d, h: hh } }), P = festive(s), box = (i: Item) => ({ x: i.place.x, z: i.place.z, w: i.decor!.w, d: i.decor!.d });
      expect(P).toHaveLength(PIECES[h].length);
      P.forEach((p, n) => {
        const what = `${k} ${h} ${n + 1} ${w}x${d}`;
        for (const v of Object.values(p.place)) expect(Number.isFinite(v), what).toBe(true);
        expect(hits(box(p), { x: 0, z: 0, w, d }), what).toBe(false);
        for (const q of P.slice(n + 1)) expect(hits(box(p), box(q)), `${what} ${q.id}`).toBe(false);
        for (const q of s.items) if (q.kind === "tank") expect(Math.hypot(p.place.x - q.place.x, p.place.z - q.place.z), what).toBeGreaterThan(20);
      });
    }
  });
  it("can be moved and hidden one by one, and both survive the stored settings", () => {
    const s = sanitize(JSON.parse(JSON.stringify({ decor: "christmas", pos: { "decor:christmas:1": { x: 150, y: 9, z: -20, ry: 1 } }, hidden: ["decor:christmas:3"] })));
    const P = festive(spec("full", "christmas", s));
    expect(P.map((i) => i.id)).toEqual(["decor:christmas:1", "decor:christmas:2"]);
    expect(P[0].place).toEqual({ x: 150, y: 0, z: -20, ry: 1 });
    expect(festive(spec("full", "easter", s))).toHaveLength(3);
  });
  it("goes with every growing system", () => {
    for (const system of SYSTEMS) for (const h of HOLIDAYS) expect(festive(spec("full", h, { plants: { system, count: 8 } }))).toHaveLength(PIECES[h].length);
  });
});
