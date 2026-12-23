// Holiday decorations on the card: every one draws on every installation, costs nothing
// when it is off, leaves nothing behind and never takes the picture with it.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import { SCENE_MS, SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { HOLIDAYS, PIECES, type Decor } from "../../../src/cards/tent3d/decor";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { SETUPS } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree, type Gpu } from "../../harness/real-three";

const TAG = "spider-tent-3d-card";
let gpu: Gpu, errors: unknown[];
beforeAll(() => { if (!customElements.get(TAG)) customElements.define(TAG, SpiderTent3dCard); });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"], now: new Date(2026, 11, 23, 12) });
  localStorage.clear(); gpu = installThree(); errors = [];
  vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
  vi.spyOn(console, "warn").mockImplementation((...a) => { errors.push(a); });
});
afterEach(() => { unmountAll(); restoreThree(); vi.useRealTimers(); vi.restoreAllMocks(); });

interface Inside { built: Map<string, { item: { kind: string }; part: { group: THREE.Group }; worn?: { key: string; group: THREE.Group | null } }>; decor: { part: { group: THREE.Group; falls: boolean } } | null }
const card = (d: Driver) => d.el as unknown as SpiderTent3dCard;
const inside = (d: Driver) => card(d).engine as unknown as Inside;
const up = async (name: string, decor?: Decor, more: object = {}, lang?: string): Promise<Driver> => {
  const s = SETUPS[name](lang), d = await mount(TAG, { ...s.config, defaults: { ...(s.config.defaults as object), ...(decor ? { decor } : {}), ...more } }, s.hass);
  await d.settle(); gpu.run(3);
  return d;
};
const choose = async (d: Driver, decor: Decor): Promise<void> => { card(d).change((s) => { s.decor = decor; }); await d.settle(SCENE_MS + 5); gpu.run(3); };
/** Frames drawn in so many seconds. */
const drawn = (d: Driver, s: number): number => { const e = card(d).engine, spy = vi.spyOn(e, "draw"); gpu.run(s * 60, 1000 / 60); const n = spy.mock.calls.length; spy.mockRestore(); return n; };

describe("holiday decorations", () => {
  for (const h of HOLIDAYS) it(`${h} draws on every installation`, async () => {
    for (const name of Object.keys(SETUPS)) for (const quality of ["high", "low"]) {
      const d = await up(name, h, { quality }), e = inside(d);
      expect(e.decor, name).not.toBeNull();
      expect([...e.built.values()].filter((b) => b.item.kind === "decor"), name).toHaveLength(PIECES[h].length);
      // Nothing may be drawn at a place that is not a number.
      e.decor!.part.group.traverse((o) => { const a = (o as THREE.Mesh).geometry?.attributes.position?.array as ArrayLike<number> | undefined; if (a) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) throw new Error(`${name} ${h} ${o.name}`); });
      for (const b of e.built.values()) b.part.group.traverse((o) => { const a = (o as THREE.Mesh).geometry?.attributes.position?.array as ArrayLike<number> | undefined; if (a) for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) throw new Error(`${name} ${h} ${b.item.kind}`); });
      gpu.run(20); unmountAll();
    }
    expect(errors).toEqual([]);
  }, 60000);

  it("off by default: nothing extra is built", async () => {
    const d = await up("full"), e = inside(d);
    expect(card(d).settings.decor).toBe("none");
    expect(e.decor).toBeNull();
    for (const b of e.built.values()) { expect(b.item.kind).not.toBe("decor"); expect(b.worn).toBeUndefined(); }
  });

  it("changing from one to the next, over and over, frees what it replaces", async () => {
    const d = await up("full"), bare = [gpu.geometries.size, gpu.textures.size];
    for (const h of HOLIDAYS) await choose(d, h);
    await choose(d, "none");
    expect([gpu.geometries.size, gpu.textures.size]).toEqual(bare);
    const n = [gpu.geometries.size, gpu.materials.size, gpu.textures.size];
    for (let i = 0; i < 3; i++) for (const h of HOLIDAYS) await choose(d, h);
    await choose(d, "none");
    expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size]).toEqual(n);
    d.el.remove();
    expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size]).toEqual([0, 0, 0]);
    expect(errors).toEqual([]);
  }, 60000);

  it("blinking lamps alone draw a few frames a second; without decorations a still picture stays still", async () => {
    const still = await up("panel");
    gpu.run(60);
    expect(drawn(still, 4)).toBe(0);
    unmountAll();
    const eid = await up("panel", "eid");
    gpu.run(120);
    const n = drawn(eid, 4);
    expect(n).toBeGreaterThan(20); expect(n).toBeLessThan(40);
  });

  it("snow falls while «Moving air» is on, and lies still when it is off", async () => {
    const d = await up("panel", "christmas");
    gpu.run(120);
    expect(drawn(d, 4)).toBeGreaterThan(80);
    card(d).change((s) => { s.air = false; }); await d.settle(SCENE_MS + 5); gpu.run(120);
    expect(drawn(d, 4)).toBeLessThan(40);
  });

  it("automatic: follows the date and the country, says so on the Settings tab, in the user's language", async () => {
    const d = await up("panel", "auto", {}, "es");
    expect(inside(d).decor).not.toBeNull();
    await d.tab("Configuración");
    expect(d.texts(".note").join("|")).toContain("Hoy: Navidad");
    vi.setSystemTime(new Date(2027, 0, 20, 12));
    await d.setHass(d.hass.with({})); card(d).requestUpdate(); await d.settle(SCENE_MS + 5);
    expect(d.texts(".note").join("|")).toMatch(/Hoy no hay nada\. Lo siguiente: Año Nuevo lunar, desde el 3 de febrero/);
    await d.tab("Vista"); gpu.run(3);
    expect(inside(d).decor).toBeNull();
    expect([...inside(d).built.values()].some((b) => b.item.kind === "decor")).toBe(false);
    expect(errors).toEqual([]);
  });

  it("is chosen on the Settings tab and stored", async () => {
    const d = await up("panel");
    await d.tab("Settings");
    const sel = (d.all(".set select") as HTMLSelectElement[]).find((x) => [...x.options].some((o) => o.value === "christmas"))!;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Off", "Automatic (by date)", "New Year", "Lunar New Year", "Valentine's Day", "St. Patrick's Day", "Easter", "Eid al-Fitr", "Halloween", "Day of the Dead", "Diwali", "Christmas"]);
    await d.change(sel, "easter", ["change"]); await d.settle(SCENE_MS + 5);
    expect(card(d).settings.decor).toBe("easter");
    await d.tab("View"); gpu.run(3);
    expect(inside(d).decor).not.toBeNull();
  });

  it("a piece can be picked, moved, hidden and shown again", async () => {
    const d = await up("watering", "christmas"), c = card(d);
    await d.click(d.find(".vb", "Arrange"));
    const pick = () => d.all("select.pick")[0] as HTMLSelectElement;
    expect([...pick().options].map((o) => o.textContent?.trim())).toEqual(expect.arrayContaining(["Christmas 1", "Christmas 2", "Christmas 3"]));
    await d.change(pick(), "decor:christmas:1", ["change"]);
    const r = d.all(".info input[type=range]")[0] as HTMLInputElement;
    await d.change(r, r.min, ["input"]);
    expect(Object.keys(c.settings.pos)).toEqual(["decor:christmas:1"]);
    await d.click(d.find(".info .btn", "Hide"));
    expect(c.settings.hidden).toEqual(["decor:christmas:1"]);
    await d.settle(SCENE_MS + 5); gpu.run(2);
    expect([...inside(d).built.values()].filter((b) => b.item.kind === "decor")).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it("dresses the plants and the tank, 16 plants at most, and a new plant gets its own", async () => {
    const d = await up("full", "halloween"), e = inside(d);
    const dressed = () => [...e.built.values()].filter((b) => b.worn?.group);
    expect(dressed().some((b) => b.item.kind === "tank")).toBe(true);
    card(d).change((s) => { s.plants.count = 30; }); await d.settle(SCENE_MS + 5); gpu.run(2);
    expect(dressed().filter((b) => b.item.kind === "pot")).toHaveLength(16);
    card(d).change((s) => { s.plants.count = 3; s.plants.kind = "tomato"; }); await d.settle(SCENE_MS + 5); gpu.run(2);
    expect(dressed().filter((b) => b.item.kind === "pot")).toHaveLength(3);
    expect(errors).toEqual([]);
  });
});
