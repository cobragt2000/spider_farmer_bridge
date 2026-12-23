// The stored blob is untrusted: whatever it holds, the scene gets valid settings.
import { describe, expect, it } from "vitest";
import { seeded } from "../../../src/cards/tent3d/kit";
import { defaultSettings, fromPpfd, MAX_EXTRAS, MAX_PLANTS, sanitize } from "../../../src/cards/tent3d/settings";

const finite = (v: unknown, path = ""): void => {
  if (typeof v === "number") expect(Number.isFinite(v), path).toBe(true);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) finite(x, `${path}.${k}`);
};

describe("tent3d settings", () => {
  it("defaults survive a round trip", () => {
    expect(sanitize(JSON.parse(JSON.stringify(defaultSettings())))).toEqual(defaultSettings());
  });
  it("anything that is not settings reads as the defaults", () => {
    for (const x of [null, undefined, 0, "x", [], [1], true, NaN, () => 1]) expect(sanitize(x)).toEqual(defaultSettings());
  });
  it("clamps numbers and drops unknown values", () => {
    const s = sanitize({
      tent: { w: -5, d: 1e9, h: "NaN", style: "pink" }, light: { model: "constructor", height: Infinity, models: { a: "SE5000", b: "nope" } },
      plants: { count: 9999, kind: "tree", litres: 0, heights: { 1: 90, x: 5, 2: "z" } }, tank: { level: "javascript:alert(1)" },
      outlets: { "ac5:1": { kind: "bomb", pots: [1, 1, "2", -3, null, 99] } }, fans: { "fan:dp1": "jet" }, pos: { a: { x: 1e12, y: -4, z: null, ry: "1" }, b: 7 },
    });
    expect(s.tent).toEqual({ w: 40, d: 600, h: 200, style: "dark" });
    expect(s.light).toEqual({ model: "", height: 0, models: { a: "SE5000" } });
    expect(s.plants).toMatchObject({ count: MAX_PLANTS, kind: "flower", litres: 0.5, heights: { 1: 90, 2: 60 } });
    expect(s.tank.level).toBe("");
    expect(s.outlets["ac5:1"]).toEqual({ kind: "auto", pots: [1, 2, MAX_PLANTS] });
    expect(s.fans["fan:dp1"]).toBe("clip");
    expect(s.pos.a).toEqual({ x: 900, y: 0, z: 0, ry: 1 });
    finite(s);
  });
  it("keeps the growing system and the readings of the water, and refuses anything else", () => {
    const s = sanitize({ plants: { system: "rdwc", channels: 99 }, tank: { ph: "sensor.tank_ph", ec: "<b>", temp: 5, level: "sensor.l", back: "yes" } });
    expect(s.plants).toMatchObject({ system: "rdwc", channels: 12 });
    expect(s.tank).toMatchObject({ ph: "sensor.tank_ph", ec: "", temp: "", level: "sensor.l", back: false });
    expect(sanitize({ plants: { system: "magic", channels: -3 } }).plants).toMatchObject({ system: "pots", channels: 0 });
    // Settings saved before these fields existed.
    const old = JSON.parse(JSON.stringify(defaultSettings()));
    delete old.plants.system; delete old.plants.channels; for (const k of ["back", "ph", "ec", "temp"]) delete old.tank[k];
    expect(sanitize(old)).toEqual(defaultSettings());
  });
  it("cannot pollute prototypes and caps lists", () => {
    const s = sanitize(JSON.parse('{"pos":{"__proto__":{"x":1}},"outlets":{"constructor":{}},"extras":[{"id":"__proto__","kind":"pump"}]}'));
    expect(Object.keys(s.pos)).toEqual([]);
    expect(Object.keys(s.outlets)).toEqual([]);
    expect(s.extras).toEqual([]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(sanitize({ extras: Array.from({ length: 50 }, (_, i) => ({ id: `e${i}`, kind: "fan" })) }).extras).toHaveLength(MAX_EXTRAS);
    expect(sanitize({ extras: [{ id: "a", kind: "fan" }, { id: "a", kind: "fan" }] }).extras).toHaveLength(1);
  });
  it("random damage never gives an invalid number", () => {
    const r = seeded(4), junk = [null, "", "abc", -1, 1e300, NaN, [], {}, true, "12", { x: {} }];
    for (let i = 0; i < 400; i++) {
      const s = JSON.parse(JSON.stringify(defaultSettings())) as Record<string, Record<string, unknown>>;
      for (let k = 0; k < 6; k++) {
        const keys = Object.keys(s), a = keys[Math.floor(r() * keys.length)], v = junk[Math.floor(r() * junk.length)];
        if (s[a] && typeof s[a] === "object" && r() < 0.7) { const q = Object.keys(s[a]); s[a][q[Math.floor(r() * q.length)] ?? "z"] = v; } else (s as Record<string, unknown>)[a] = v;
      }
      finite(sanitize(s));
    }
  });
  it("starts from the PPFD card's tent when there is one", () => {
    const s = fromPpfd({ tW: 0.9, tL: 0.9, tH: 1.8, model: "SE3000", hin: 60 });
    expect(s.tent).toMatchObject({ w: 90, d: 90, h: 180 });
    expect(s.light).toMatchObject({ model: "SE3000", height: 152 });
    expect(fromPpfd("x")).toEqual(defaultSettings());
    expect(fromPpfd({ tW: 0.9 })).toEqual(defaultSettings());
  });
});
