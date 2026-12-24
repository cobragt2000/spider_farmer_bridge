// <spider-tent-3d-card> with the real three.js and a renderer that draws nothing.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import { basisOf, project, type Orbit, type Screen } from "../../../src/cards/ppfd/camera";
import { REVIVE_MS, SAVE_MS, SCENE_MS, SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { SpiderTent3dCardEditor } from "../../../src/cards/tent3d/editor";
import { ductHome } from "../../../src/cards/tent3d/layout";
import { defaultSettings, FAN_KINDS, sanitize, type Settings } from "../../../src/cards/tent3d/settings";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st, type FakeHass } from "../../harness/fake-hass";
import { hassOf, SETUPS, slot } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree, type Gpu } from "../../harness/real-three";

const TAG = "spider-tent-3d-card", ALARM = "sensor.sf_dp1_alarm_settings";
let gpu: Gpu;
let errors: unknown[];

beforeAll(() => {
  if (!customElements.get(TAG)) customElements.define(TAG, SpiderTent3dCard);
  if (!customElements.get(`${TAG}-editor`)) customElements.define(`${TAG}-editor`, SpiderTent3dCardEditor);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  localStorage.clear();
  gpu = installThree();
  errors = [];
  vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
  vi.spyOn(console, "warn").mockImplementation((...a) => { errors.push(a); });
});
afterEach(() => {
  unmountAll();
  restoreThree();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const card = (d: Driver) => d.el as unknown as SpiderTent3dCard;
const up = async (name: string, cfg: Record<string, unknown> = {}, lang?: string): Promise<Driver> => {
  const s = SETUPS[name](lang), d = await mount(TAG, { ...s.config, ...cfg }, s.hass);
  await d.settle(); gpu.run(3);
  return d;
};
const writes = (h: FakeHass) => h.calls.filter((c) => c[1] === "set_card_option");
const saved = (h: FakeHass): Settings => JSON.parse(String(writes(h).at(-1)![2].value));

describe("spider-tent-3d-card", () => {
  for (const name of Object.keys(SETUPS)) it(`draws "${name}" without errors`, async () => {
    const d = await up(name);
    expect(card(d).engine.attached).toBe(true);
    expect(gpu.renders).toBeGreaterThan(0);
    gpu.run(40);
    expect(errors).toEqual([]);
    if (name !== "empty") expect(d.texts(".lb").length).toBeGreaterThan(0);
  });

  it("a slider being dragged reaches the models a few times a second, and its last value always does", async () => {
    const d = await up("watering"), spy = vi.spyOn(card(d).engine, "update");
    for (let i = 0; i < 40; i++) { card(d).change((s) => { s.tent.w = 100 + i; }); await d.settle(5); }
    expect(spy.mock.calls.length).toBeLessThan(5);
    await d.settle(SCENE_MS + 5);
    expect(spy.mock.calls.at(-1)![0].tent.w).toBe(139);
  });

  it("never switches anything: looking around makes no service calls", async () => {
    const d = await up("full");
    for (const b of d.all(".vb")) await d.click(b);
    await d.tab("Settings"); await d.tab("View");
    await d.settle(5000);
    expect(d.hass.calls).toEqual([]);
  });

  it("goes quiet when nothing moves, and runs only while visible", async () => {
    const d = await up("panel");
    gpu.run(60);
    expect(gpu.frames).toHaveLength(0);
    const busy = await up("watering");
    gpu.run(5);
    expect(gpu.frames.length).toBeGreaterThan(0);
    const seen = (v: "hidden" | "visible") => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
    seen("hidden");
    expect(gpu.frames).toHaveLength(0);
    await busy.setHass(busy.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off") }));
    expect(gpu.frames).toHaveLength(0);
    seen("visible");
    expect(gpu.frames.length).toBeGreaterThan(0);
    delete (document as { visibilityState?: string }).visibilityState;
    void d;
  });

  it("skips hass updates that touch nothing it shows", async () => {
    const d = await up("watering", {});
    const spy = vi.spyOn(card(d).engine, "update");
    await d.setHass(d.hass.with({ "sensor.sf_dp1_uptime": st("sensor.sf_dp1_uptime", "1") }));
    spy.mockClear();
    await d.setHass(d.hass.with({ "sensor.sf_dp1_uptime": st("sensor.sf_dp1_uptime", "2") }));
    expect(spy).not.toHaveBeenCalled();
    await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off") }));
    expect(spy).toHaveBeenCalled();
    expect(card(d).devices.find((x) => x.id === "fan:dp1")!.on).toBe(false);
  });

  it("a label stays on show when its value, its state or the card's width changes", async () => {
    const d = await up("watering"), shown = () => d.texts(".lb.in");
    card(d).engine.resize(1400, 1000); gpu.run(3); // room for all of them
    const n = shown().length;
    expect(n).toBeGreaterThan(8);
    expect(d.texts(".lb.on.in").join()).toContain("Exhaust fan");
    await d.setHass(d.hass.with({ "fan.sf_dp1_blower": st("fan.sf_dp1_blower", "off", { percentage: 0 }) })); gpu.run(3);
    expect(d.texts(".lb.off.in").join()).toContain("Exhaust fan");
    card(d).engine.resize(340, 320); gpu.run(3);
    expect(d.all(".lb.sm.in").length).toBeGreaterThan(4);
    expect(d.texts(".lb.sm.in").join()).toContain("Pump 1");
    card(d).engine.resize(1400, 1000); gpu.run(3);
    expect(shown()).toHaveLength(n);
  });

  it("three pumps or more share one label; one that was moved away gets its own", async () => {
    const d = await up("watering"), c = card(d); c.engine.resize(1400, 1000); gpu.run(3);
    const pumps = () => d.texts(".lb").filter((t) => /pump/i.test(t));
    expect(pumps()).toEqual(["Water pumpsPump 11 of 4 on"]);
    const on = (n: number, v: boolean) => { const id = `switch.sf_ac5_outlet_${n}`; return { [id]: { ...d.hass.states[id], state: v ? "on" : "off" } }; };
    await d.setHass(d.hass.with({ ...on(3, true), ...on(4, true), ...on(5, true) })); gpu.run(2);
    expect(pumps()).toEqual(["Water pumpsPump 1 · Pump 2 +24 of 4 on"]);
    await d.setHass(d.hass.with({ ...on(2, false), ...on(3, false), ...on(4, false), ...on(5, false) })); gpu.run(2);
    expect(pumps()).toEqual(["Water pumpsOff"]);
    c.change((s) => { s.pos["load:ac5:5"] = { x: -150, y: 0, z: 0, ry: 0 }; }); await d.settle(SCENE_MS + 5); gpu.run(2);
    expect(pumps().sort()).toEqual(["Pump 4Off", "Water pumpsOff"]);
  });

  it("live updates keep the models: nothing is rebuilt, nothing leaks", async () => {
    const d = await up("full");
    gpu.run(5);
    const n = [gpu.geometries.size, gpu.materials.size, gpu.textures.size];
    for (let i = 0; i < 60; i++) {
      await d.setHass(d.hass.with({
        "light.sf_dp1_light_1": st("light.sf_dp1_light_1", i % 2 ? "on" : "off", { brightness: i * 4 }), "sensor.sf_dp1_temperature": st("sensor.sf_dp1_temperature", String(20 + i / 10), { unit_of_measurement: "°C" }),
        "switch.sf_ac10_outlet_1": { ...d.hass.states["switch.sf_ac10_outlet_1"], state: i % 3 ? "on" : "off" },
      }));
      gpu.run(2);
    }
    expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size]).toEqual(n);
    expect(gpu.renderers).toBe(1);
  });

  it("changing settings over and over frees what it replaces", async () => {
    const d = await up("full"), c = card(d);
    const round = async (k: number) => {
      c.change((s) => { s.plants.count = 1 + (k % 9); s.plants.kind = (["flower", "tomato", "lettuce", "veg"] as const)[k % 4]; s.tent.w = 100 + k * 7; s.tank.kind = (["box", "ibc", "drum"] as const)[k % 3]; s.plants.net = k % 2 === 0; });
      await d.settle(SCENE_MS + 5); gpu.run(2);
    };
    // Materials are shared and kept for reuse: go round once so all of them exist.
    for (let i = 0; i < 12; i++) await round(i);
    await round(0); gpu.run(3);
    const n = [gpu.geometries.size, gpu.materials.size];
    for (let i = 1; i <= 24; i++) await round(i % 12);
    await round(0); gpu.run(3);
    expect([gpu.geometries.size, gpu.materials.size]).toEqual(n);
    expect(errors).toEqual([]);
  }, 30000);

  it("detaching frees everything; coming back builds it again", async () => {
    const d = await up("full");
    for (let i = 0; i < 6; i++) {
      d.el.remove();
      expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size, gpu.live, gpu.frames.length]).toEqual([0, 0, 0, 0, 0]);
      expect(d.all("canvas")).toHaveLength(0);
      document.body.appendChild(d.el);
      await d.settle(); gpu.run(2);
      expect(card(d).engine.attached).toBe(true);
      expect(d.all("canvas")).toHaveLength(1);
    }
    expect(gpu.live).toBe(1);
  });

  it("without WebGL it says so and stays usable", async () => {
    gpu.failContext = true;
    const d = await up("full");
    expect(d.texts(".msg").join()).toContain("WebGL");
    expect(d.all("canvas")).toHaveLength(0);
    await d.tab("Settings");
    expect(d.all(".set select").length).toBeGreaterThan(5);
    await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off") }));
    d.el.remove(); // no throw
    expect(gpu.live).toBe(0);
  });

  it("a lost WebGL context stops the drawing and comes back", async () => {
    const d = await up("watering"), cv = d.all("canvas")[0];
    cv.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    const n = gpu.renders;
    gpu.run(10); await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off") })); gpu.run(10);
    expect(gpu.renders).toBe(n);
    cv.dispatchEvent(new Event("webglcontextrestored"));
    gpu.run(2);
    expect(gpu.renders).toBeGreaterThan(n);
  });

  it("a WebGL context that never comes back is replaced, but only while the card is on screen", async () => {
    const d = await up("watering"), lose = () => d.all("canvas")[0].dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    lose(); await d.settle(REVIVE_MS + 50); gpu.run(2);
    expect([gpu.renderers, gpu.live, d.all("canvas").length, card(d).engine.lost]).toEqual([2, 1, 1, false]);
    const n = gpu.renders; await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off") })); gpu.run(2);
    expect(gpu.renders).toBeGreaterThan(n);
    const seen = (v: string) => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
    seen("hidden"); lose(); await d.settle(REVIVE_MS + 50);
    expect(gpu.renderers).toBe(2);
    seen("visible"); await d.settle(REVIVE_MS + 50);
    expect([gpu.renderers, gpu.live]).toEqual([3, 1]);
    delete (document as { visibilityState?: string }).visibilityState;
    lose(); d.el.remove(); await d.settle(REVIVE_MS + 50);
    expect([gpu.renderers, gpu.live]).toEqual([3, 0]);
    expect(errors).toEqual([]);
  });

  it("devices may appear, vanish and go offline at any time", async () => {
    const d = await up("panel");
    await d.setHass(SETUPS.full().hass); gpu.run(3);
    expect(card(d).devices.length).toBeGreaterThan(20);
    await d.setHass(SETUPS.offline().hass); gpu.run(3);
    await d.setHass(SETUPS.empty().hass); gpu.run(3);
    expect(card(d).devices).toEqual([]);
    expect(d.texts(".msg").join()).toContain("No Spider Farmer devices");
    await d.setHass(SETUPS.watering().hass); gpu.run(3);
    expect(errors).toEqual([]);
  });
});

describe("spider-tent-3d-card growing in water", () => {
  type Part = { group: { traverse(f: (o: { isPoints?: boolean; visible: boolean }) => void): void; userData: Record<string, unknown> } };
  const part = (d: Driver, id: string): Part => (card(d).engine["built" as never] as Map<string, { part: Part }>).get(id)!.part;
  const clouds = (d: Driver, id: string): boolean[] => { const o: boolean[] = []; part(d, id).group.traverse((x) => { if (x.isPoints) o.push(x.visible); }); return o; };
  const outlet = (d: Driver, n: number, on: boolean) => { const id = `switch.sf_ac5_outlet_${n}`; return d.setHass(d.hass.with({ [id]: { ...d.hass.states[id], state: on ? "on" : "off" } })); };

  it("bubbles rise only while the air pump runs", async () => {
    const d = await up("dwc"); gpu.run(30, 60);
    expect(clouds(d, "pot:1")).toEqual([true]);
    await outlet(d, 1, false); gpu.run(60, 100);
    expect(clouds(d, "pot:1")).toEqual([false]);
    await d.setHass(d.hass.with({ "switch.sf_ac5_outlet_1": st("switch.sf_ac5_outlet_1", "unavailable", { friendly_name: "Air pump" }) })); gpu.run(30, 100);
    expect(clouds(d, "pot:1")).toEqual([false]);
    await outlet(d, 1, true); gpu.run(30, 60);
    expect(clouds(d, "pot:1")).toEqual([true]);
    expect(errors).toEqual([]);
  });
  it("mist only while its pump runs; the tank bubbles with the air pump", async () => {
    const d = await up("aero"); gpu.run(30, 60);
    expect(clouds(d, "bed")).toEqual([true]);
    await outlet(d, 1, false); gpu.run(60, 100);
    expect(clouds(d, "bed")).toEqual([false]);
    const n = await up("nft"); gpu.run(30, 60);
    expect(clouds(n, "tank")).toEqual([true]);
    await outlet(n, 3, false); gpu.run(60, 100);
    expect(clouds(n, "tank")).toEqual([false]);
  });
  it("goes quiet when neither water nor air moves", async () => {
    for (const k of ["dwc", "rdwc", "nft", "flood", "raft", "aero", "valve"]) {
      const d = await up(k), off = Object.fromEntries(Object.values(d.hass.states).filter((e) => /^(switch|fan)\./.test(e.entity_id)).map((e) => [e.entity_id, { ...e, state: "off", attributes: { ...e.attributes, percentage: 0 } }]));
      await d.setHass(d.hass.with(off)); gpu.run(90, 100);
      expect(gpu.frames, k).toHaveLength(0);
      unmountAll();
    }
  });
  it("shows the readings on the water and opens each one in Home Assistant", async () => {
    const d = await up("rdwc"), seen: string[] = [];
    expect(d.texts(".lb").join()).toContain("Water tankpH 5.9 · 1.8 mS/cm19.5 °C · Level 76 %");
    d.el.addEventListener("hass-more-info", (e) => seen.push((e as CustomEvent).detail.entityId));
    (card(d) as unknown as { sel: string }).sel = "tank"; card(d).requestUpdate(); await d.settle();
    expect(d.texts(".rows span")).toEqual(["pH", "5.9", "EC", "1.8 mS/cm", "Water temperature", "19.5 °C", "Level", "76 %"]);
    for (const b of d.all(".info .act .btn")) await d.click(b);
    expect(seen).toEqual(["sensor.tank_ph", "sensor.tank_ec", "sensor.tank_temperature", "sensor.tank_level"]);
    await d.setHass(d.hass.with({ "sensor.tank_ph": st("sensor.tank_ph", "6.4", { device_class: "ph" }) }));
    expect(d.texts(".lb").join()).toContain("pH 6.4");
    expect(d.hass.calls).toEqual([]);
  });
  it("every system can be chosen one after the other, with what belongs to it on the form, and frees the last one", async () => {
    const d = await up("rdwc"), c = card(d);
    await d.tab("Settings");
    const label = (t: string) => d.all(".set .f").find((f) => f.querySelector("span")?.textContent === t), choose = async (v: string) => { await d.change(label("Growing system")!.querySelector("select")!, v, ["change"]); await d.settle(SCENE_MS + 5); gpu.run(3); };
    const form = () => ["Pot", "Pot size", "Bucket size", "Channels", "Standing", "Table height", "Stand height", "Waters plant"].filter((t) => label(t));
    const want: Record<string, string[]> = {
      pots: ["Pot", "Pot size", "Standing", "Waters plant"], valve: ["Pot", "Pot size", "Standing", "Waters plant"], dwc: ["Bucket size", "Standing", "Waters plant"], rdwc: ["Bucket size", "Standing"],
      nft: ["Channels", "Stand height"], flood: ["Pot", "Pot size", "Table height"], raft: ["Standing"], aero: ["Standing"],
    };
    const round = async (check: boolean) => { for (const k of Object.keys(want)) { await choose(k); expect(c.settings.plants.system).toBe(k); if (check) expect(form(), k).toEqual(want[k]); } };
    await round(true); await round(false); await choose("rdwc");
    const n = [gpu.geometries.size, gpu.materials.size, gpu.textures.size];
    await round(false); await choose("rdwc");
    expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size]).toEqual(n);
    expect(errors).toEqual([]);
  });
  it("offers the right sensors for each reading", async () => {
    const d = await up("rdwc"), c = card(d), add = (id: string, a: Record<string, unknown> = {}) => ({ [id]: st(id, "5", a) });
    await d.setHass(d.hass.with({
      ...add("sensor.pool_ph"), ...add("number.ph_target"), ...add("input_number.res_ec"), ...add("sensor.photo_count"), ...add("sensor.graph"), ...add("sensor.tds_meter", { unit_of_measurement: "ppm" }),
      ...add("sensor.room_co2", { unit_of_measurement: "ppm", device_class: "carbon_dioxide" }), ...add("sensor.co2_plain", { unit_of_measurement: "ppm" }), ...add("sensor.phone_battery", { unit_of_measurement: "%", device_class: "battery" }), ...add("switch.ph_pump"), ...add("sensor.tech_status"),
    }));
    const ids = (k: "ph" | "ec" | "temp" | "level") => c.entities(k).map((e) => e.id).filter((id) => !id.includes(".sf_")).sort();
    expect(ids("ph")).toEqual(["number.ph_target", "sensor.pool_ph", "sensor.tank_ph"]);
    expect(ids("ec")).toEqual(["input_number.res_ec", "sensor.tank_ec", "sensor.tds_meter"]);
    expect(ids("temp")).toEqual(["sensor.tank_temperature"]);
    expect(ids("level")).toEqual(["sensor.tank_level"]);
  });
  it("arranging: what follows the system says so and cannot be dragged away", async () => {
    const d = await up("nft"), c = card(d);
    await d.click(d.find(".vb", "Arrange"));
    const pick = () => d.all("select.pick")[0] as HTMLSelectElement;
    for (const id of ["bed", "pot:3"]) {
      await d.change(pick(), id, ["change"]);
      expect(d.texts(".info .note").join()).toContain("follows the growing system");
      expect(d.texts(".info .btn").join()).not.toContain("Hide");
      await d.click(d.all(".ih button")[0]);
    }
    expect(c.settings.pos).toEqual({});
  });
  it("dragging a bucket takes its pipes along", async () => {
    const d = await up("rdwc"), e = card(d).engine, len = () => { const g = (e["links" as never] as { l: { group: { traverse(f: (o: { geometry?: { attributes: { position: { array: ArrayLike<number> } } } }) => void): void } } }).l.group; let t = 0; g.traverse((o) => { const a = o.geometry?.attributes.position.array; if (a) for (let i = 0; i < a.length; i += 3) t += a[i]; }); return Math.round(t); };
    gpu.run(2); const a = len();
    e.place("pot:2", { x: 5, y: 0, z: 40, ry: 0 }); gpu.run(3);
    expect(len()).not.toBe(a);
    expect(errors).toEqual([]);
  });
});

describe("spider-tent-3d-card: the duct of the exhaust fan", () => {
  type V = { x: number; y: number; z: number };
  type Mesh = { isMesh?: boolean; geometry: { attributes: { position: { array: ArrayLike<number>; count: number } }; index: unknown; type: string } };
  const FAN = "blower:dp1", DUCT = "duct:blower:dp1";
  const built = (d: Driver, id: string) => (card(d).engine["built" as never] as Map<string, { item: { place: V & { ry: number }; tied?: boolean }; part: { group: { position: V; children: Mesh[] } } }>).get(id);
  /** Middle of the first and of the last ring of the tube, in the tent. */
  const ends = (d: Driver): [number[], number[]] => {
    const { group } = built(d, DUCT)!.part, p = group.children[0].geometry.attributes.position, per = 23, at = (from: number): number[] => {
      const o = [0, 0, 0];
      for (let i = 0; i < per - 1; i++) for (let k = 0; k < 3; k++) o[k] += p.array[(from + i) * 3 + k] / (per - 1);
      return [o[0] + group.position.x, o[1] + group.position.y, o[2] + group.position.z];
    };
    return [at(0), at(p.count - per)];
  };
  const near = (a: number[], b: number[], by = 0.6): void => { for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k])).toBeLessThan(by); };
  const place = (d: Driver, id: string): number[] => { const { x, y, z } = built(d, id)!.item.place; return [x, y, z]; };
  const slider = async (d: Driver, label: string, v: number): Promise<void> => { const f = d.all(".info .f.sl").find((x) => x.querySelector("span")!.textContent === label)!; await d.change(f.querySelector("input")!, String(v), ["input"]); gpu.run(2); };

  it("reaches from the fan to where its end is put, and back to its place", async () => {
    const d = await up("watering", { defaults: { tent: { w: 100, d: 100, h: 200 } } }), c = card(d), home = place(d, DUCT);
    expect(home[1]).toBe(214);
    near(ends(d)[1], home);
    await d.click(d.find(".vb", "Arrange"));
    await d.change(d.all("select.pick")[0], DUCT, ["change"]);
    expect(d.texts(".info .ih span").join()).toContain("Duct");
    expect(d.texts(".info .f.sl span")).toEqual(["Left / right", "Back / front", "Height"]);
    expect(d.texts(".info .note").join()).toContain("stretches and bends");
    await slider(d, "Height", 150); await slider(d, "Left / right", -70);
    near(place(d, DUCT), [-70, 150, home[2]], 0.01);
    near(ends(d)[1], place(d, DUCT));
    const fan = built(d, FAN)!.item.place;
    near(ends(d)[0], [fan.x + 9.2, fan.y, fan.z]);
    await d.settle(SAVE_MS + 50);
    expect(c.settings.pos[DUCT]).toEqual({ x: -70, y: 150, z: Math.round(home[2]), ry: 0 });
    await d.click(d.find(".info .btn", "Back to its place")); await d.settle(SCENE_MS + 5); gpu.run(2);
    near(place(d, DUCT), home, 0.01); near(ends(d)[1], home);
    expect(errors).toEqual([]);
  });
  it("goes along with its fan until it is placed, then stays and stretches", async () => {
    const d = await up("watering"), e = card(d).engine, a = place(d, DUCT), f = built(d, FAN)!.item.place;
    e.place(FAN, { ...f, x: f.x - 12, z: f.z + 20 }); gpu.run(2);
    const home = ductHome({ ...f, x: f.x - 12, z: f.z + 20 }, card(d).settings.tent);
    near(place(d, DUCT), [home.x, home.y, home.z]); near(ends(d)[1], place(d, DUCT)); expect(place(d, DUCT)).not.toEqual(a);
    card(d).change((s) => { s.pos[DUCT] = { x: -90, y: 100, z: 10, ry: 0 }; }); await d.settle(SCENE_MS + 5); gpu.run(2);
    e.place(FAN, { ...f, y: f.y - 30 }); gpu.run(2);
    expect(place(d, DUCT)).toEqual([-90, 100, 10]); near(ends(d)[1], [-90, 100, 10]); near(ends(d)[0], [f.x + 9.2, f.y - 30, f.z]);
    expect(errors).toEqual([]);
  });
  it("without it the fan stands alone; there is no label of its own", async () => {
    const d = await up("watering"), c = card(d);
    expect(d.texts(".lb").filter((t) => /exhaust/i.test(t))).toHaveLength(1);
    await d.tab("Settings");
    const box = () => d.all(".set .chk").find((x) => x.textContent!.includes("Duct on the exhaust fan"))!.querySelector("input") as HTMLInputElement;
    const looks = () => d.all(".set .f").some((x) => x.querySelector("span")?.textContent === "Duct");
    expect([box().checked, looks()]).toEqual([true, true]);
    box().checked = false; box().dispatchEvent(new Event("change")); await d.settle(SCENE_MS + 5); gpu.run(2);
    expect(c.settings.hidden).toEqual([DUCT]); expect(built(d, DUCT)).toBeUndefined(); expect(built(d, FAN)).toBeTruthy(); expect(looks()).toBe(false);
    box().checked = true; box().dispatchEvent(new Event("change")); await d.settle(SCENE_MS + 5); gpu.run(2);
    expect(c.settings.hidden).toEqual([]); expect(built(d, DUCT)).toBeTruthy();
    expect(errors).toEqual([]);
  });
  it("every look and every pot color can be chosen, and frees the last one", async () => {
    const d = await up("watering"), c = card(d);
    const round = async () => {
      for (const [duct, color, pot] of [["quiet", "beige", "plastic"], ["alu", "white", "square"], ["quiet", "beige", "fabric"], ["black", "white", "fabric"], ["black", "black", "fabric"]] as const) {
        c.change((s) => { s.duct = duct; s.plants.color = color; s.plants.pot = pot; }); await d.settle(SCENE_MS + 5); gpu.run(2);
      }
    };
    await round();
    const n = [gpu.geometries.size, gpu.materials.size, gpu.textures.size];
    await round();
    expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size]).toEqual(n);
    expect(errors).toEqual([]);
  });
});

describe("spider-tent-3d-card: circulation fans", () => {
  const FAN = "fan:dp1";
  const built = (d: Driver, id: string) => (card(d).engine["built" as never] as Map<string, { item: { place: { x: number; y: number; z: number; ry: number }; fan?: string }; part: { group: THREE.Group } }>).get(id);
  const parts = (d: Driver): THREE.Object3D => built(d, FAN)!.part.group;
  it("every model can be chosen, runs, swings and frees the last one", async () => {
    const d = await up("watering"), c = card(d);
    const round = async () => {
      for (const k of [...FAN_KINDS.slice(1), FAN_KINDS[0]]) {
        c.change((s) => { s.fans[FAN] = k; delete s.pos[FAN]; }); await d.settle(SCENE_MS + 5); gpu.run(3);
        expect(built(d, FAN)!.item.fan).toBe(k);
        const rotor = parts(d).getObjectByName("rotor")!, was = [rotor.rotation.z, rotor.rotation.y];
        gpu.run(8);
        expect([rotor.rotation.z, rotor.rotation.y], k).not.toEqual(was);
      }
    };
    await round();
    const n = [gpu.geometries.size, gpu.materials.size, gpu.textures.size];
    await round();
    expect([gpu.geometries.size, gpu.materials.size, gpu.textures.size]).toEqual(n);
    expect(errors).toEqual([]);
  }, 20_000);
  it("a clip fan lets go of one pole and takes the next as it is moved, without leaving anything behind", async () => {
    const d = await up("watering"), e = card(d).engine, at = built(d, FAN)!.item.place, { w, d: deep } = card(d).settings.tent;
    gpu.run(2);
    const n = gpu.geometries.size;
    for (let i = 0; i < 60; i++) { const a = i * 0.7; e.place(FAN, { x: Math.cos(a) * w * 0.45, y: 60 + (i % 9) * 10, z: Math.sin(a) * deep * 0.45, ry: a }); gpu.run(1); }
    e.place(FAN, { ...at }); gpu.run(2);
    expect(gpu.geometries.size).toBe(n);
    expect(errors).toEqual([]);
  });
});

describe("spider-tent-3d-card settings", () => {
  it("saves once after the last change, to the panel, and survives a reload", async () => {
    const d = await up("watering", { defaults: undefined }), c = card(d);
    for (const v of [100, 110, 120]) c.change((s) => { s.tent.w = v; });
    expect(writes(d.hass)).toHaveLength(0);
    await d.settle(SAVE_MS + 50);
    expect(writes(d.hass)).toHaveLength(1);
    expect(writes(d.hass)[0][2]).toMatchObject({ entity_id: ALARM, key: "tent3d:t" });
    expect(saved(d.hass).tent.w).toBe(120);
    await d.echoCardOptions();
    const h = d.hass; unmountAll(); localStorage.clear();
    const e = await mount(TAG, { type: TAG, card_id: "t" }, h);
    expect(card(e).settings.tent.w).toBe(120);
  });
  it("a change still waiting is written when the card goes away", async () => {
    const d = await up("panel");
    card(d).change((s) => { s.tent.h = 222; });
    d.el.remove();
    expect(saved(d.hass).tent.h).toBe(222);
  });
  it("never overwrites stored settings it could not read yet", async () => {
    const s = SETUPS.offline(), d = await mount(TAG, s.config, s.hass), toasts: unknown[] = [];
    d.el.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent).detail));
    card(d).change((x) => { x.tent.w = 77; });
    await d.settle(SAVE_MS + 50);
    expect(writes(d.hass)).toHaveLength(0);
    expect(toasts).toHaveLength(1);
    // The controller is back with what was stored: that wins.
    await d.setHass(d.hass.with({ [ALARM]: st(ALARM, "0 on", { card_options: { "tent3d:t": JSON.stringify({ tent: { w: 60, d: 60, h: 160 } }) } }) }));
    expect(card(d).settings.tent).toMatchObject({ w: 60, d: 60, h: 160 });
  });
  it("damaged stored settings fall back to the defaults", async () => {
    for (const bad of ["{", "null", "[]", '"x"', '{"tent":5,"pos":[],"extras":{},"plants":null}']) {
      const h = hassOf(slot("dp1", { options: { "tent3d:t": bad } })), d = await mount(TAG, { type: TAG, card_id: "t" }, h);
      gpu.run(2);
      expect(card(d).settings, bad).toEqual(defaultSettings());
      unmountAll();
    }
    expect(errors).toEqual([]);
  });
  it("starts from the PPFD card's tent the first time only", async () => {
    const opt = { "ppfd:ppfd_tab_dp1": JSON.stringify({ tW: 0.9, tL: 0.9, tH: 1.8, model: "SE3000", hin: 60 }), "ppfd:zz": JSON.stringify({ tW: 3, tL: 3, tH: 2 }) };
    const a = await mount(TAG, { type: TAG, card_id: "n" }, hassOf(slot("dp1", { options: opt })));
    expect(card(a).settings.tent).toMatchObject({ w: 90, d: 90, h: 180 });
    const b = await mount(TAG, { type: TAG, card_id: "m" }, hassOf(slot("dp1", { options: { ...opt, "tent3d:m": JSON.stringify({ tent: { w: 240, d: 120, h: 200 } }) } })));
    expect(card(b).settings.tent).toMatchObject({ w: 240, d: 120, h: 200 });
  });
  it("without a panel (a lone SE light) it keeps them in the browser", async () => {
    const d = await up("light");
    card(d).change((s) => { s.tent.w = 88; });
    await d.settle(SAVE_MS + 50);
    expect(d.hass.calls).toEqual([]);
    const h = d.hass; unmountAll();
    const e = await mount(TAG, { type: TAG, card_id: "t" }, h);
    expect(card(e).settings.tent.w).toBe(88);
  });
  it("works when the browser blocks storage", async () => {
    const boom = () => { throw new Error("denied"); };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(boom); vi.spyOn(Storage.prototype, "setItem").mockImplementation(boom);
    const d = await up("watering");
    card(d).change((s) => { s.tent.w = 88; });
    await d.settle(SAVE_MS + 50);
    expect(saved(d.hass).tent.w).toBe(88);
  });

  it("every control on the Settings tab can be used without an error", async () => {
    for (const name of ["full", "tiny", "empty", "rdwc", "nft"]) {
      const d = await up(name);
      card(d).change((s) => { s.plants.base = "table"; s.plants.net = true; s.plants.stage = 40; s.light.height = 120; s.tank.show = "yes"; s.extras = [{ id: "a", kind: "ac", entity: "", name: "" }]; });
      await d.settle(); await d.tab("Settings");
      for (const kind of ["select", "input[type=range]", "input[type=checkbox]", "input[type=text]", ".chip"]) {
        const n = d.all(`.set ${kind}`).length;
        for (let i = 0; i < n; i++) {
          const el = d.all(`.set ${kind}`)[i] as HTMLInputElement & HTMLSelectElement;
          if (!el) continue;
          if (kind === "select") for (const v of [...el.options].map((o) => o.value).slice(0, 5)) { const again = d.all(`.set ${kind}`)[i] as HTMLSelectElement; if (again) await d.change(again, v, ["change"]); }
          else if (kind === ".chip") await d.click(el);
          else if (kind.includes("checkbox")) { el.checked = !el.checked; await d.change(el, el.value, ["change"]); }
          else if (kind.includes("range")) for (const v of [el.min, el.max]) await d.change(d.all(`.set ${kind}`)[i] ?? el, v, ["input"]);
          else await d.change(el, "<img src=x onerror=alert(1)>", ["change"]);
        }
      }
      expect(sanitize(card(d).settings)).toEqual(card(d).settings);
      await d.tab("View"); gpu.run(4);
      expect(d.all(".ov img, .info img")).toHaveLength(0);
      unmountAll();
    }
    expect(errors).toEqual([]);
  }, 60000);

  it("reset asks first", async () => {
    const d = await up("panel", { defaults: undefined });
    card(d).change((s) => { s.tent.w = 200; }); await d.settle();
    await d.tab("Settings");
    await d.click(d.find(".btn", "Reset all settings"));
    expect(card(d).settings.tent.w).toBe(200);
    expect(d.texts("[role=alert]")).toHaveLength(1);
    await d.click(d.find(".btn", "Reset all settings"));
    expect(card(d).settings).toEqual(defaultSettings());
  });
});

describe("spider-tent-3d-card selecting and arranging", () => {
  /** A viewport pixel on which the item is hit: search outwards from where its middle is drawn. */
  const where = (d: Driver, id: string): [number, number] => {
    const e = card(d).engine as unknown as {
      pick(x: number, y: number): { id: string } | null; orbit: Orbit; screen: Screen; built: Map<string, { item: { place: Record<"x" | "y" | "z", number> }; part: { top: number } }>;
    };
    const { item: { place: p }, part } = e.built.get(id)!, c = project(basisOf(e.orbit), e.screen, [p.x / 100, (p.y + part.top / 3) / 100, p.z / 100]);
    for (let r = 0; r < 60; r += 4) for (let a = 0; a < 6.28; a += r ? 0.5 : 7) {
      const at: [number, number] = [Math.round(c.x + Math.cos(a) * r), Math.round(c.y + Math.sin(a) * r)];
      if (e.pick(...at)?.id === id) return at;
    }
    throw new Error(`${id} is not in the picture`);
  };
  const ev = (type: string, [x, y]: [number, number], o: PointerEventInit = {}) => new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, isPrimary: true, bubbles: true, cancelable: true, pointerType: "mouse", ...o });
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 640, height: 420, right: 640, bottom: 420, x: 0, y: 0, toJSON() {} } as DOMRect);
  });

  it("a click shows the item and opens Home Assistant's dialog from there", async () => {
    const d = await up("watering"), cv = d.all("canvas")[0], at = where(d, "strip:ac5"), seen: string[] = [];
    d.el.addEventListener("hass-more-info", (e) => seen.push((e as CustomEvent).detail.entityId));
    cv.dispatchEvent(ev("pointerdown", at)); cv.dispatchEvent(ev("pointerup", at)); cv.dispatchEvent(new MouseEvent("click", { clientX: at[0], clientY: at[1], bubbles: true }));
    await d.settle();
    expect(d.texts(".ih span")[0]).toContain("AC5");
    expect(d.texts(".rows span")).toContain("Pump 1");
    await d.click(d.all(".info .act .btn")[0]);
    expect(seen).toEqual(["switch.sf_ac5_outlet_1"]);
    expect(d.hass.calls).toEqual([]);
  });

  it("arranging: drag moves the item, hoses follow, the place is saved", async () => {
    const d = await up("watering"), cv = d.all("canvas")[0];
    await d.click(d.find(".vb", "Arrange"));
    const at = where(d, "pot:2"), before = card(d).engine["built" as never] as Map<string, { item: { place: { x: number; z: number } } }>;
    const p0 = { ...before.get("pot:2")!.item.place };
    cv.dispatchEvent(ev("pointerdown", at));
    for (let i = 1; i <= 8; i++) { cv.dispatchEvent(ev("pointermove", [at[0] - i * 4, at[1]])); gpu.run(1); }
    cv.dispatchEvent(ev("pointerup", [at[0] - 32, at[1]]));
    await d.settle(SAVE_MS + 50); gpu.run(3);
    const p1 = saved(d.hass).pos["pot:2"];
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeGreaterThan(4);
    expect(d.all(".info input[type=range]").length).toBeGreaterThanOrEqual(3);
    await d.click(d.find(".info .btn", "Back to its place")); await d.settle(SCENE_MS + 5);
    expect(card(d).settings.pos["pot:2"]).toBeUndefined();
    expect(before.get("pot:2")!.item.place.x).toBeCloseTo(p0.x);
    expect(errors).toEqual([]);
  });
  it("seen from the side a drag follows sideways and never jumps by metres", async () => {
    const d = await up("watering"), cv = d.all("canvas")[0], e = card(d).engine;
    e.setView("side"); gpu.run(60, 40);
    await d.click(d.find(".vb", "Arrange"));
    for (const id of ["strip:ac5", "fan:ac5", "pot:1"]) {
      const at = where(d, id), item = () => (e["built" as never] as Map<string, { item: { place: { x: number; z: number } } }>).get(id)!.item.place, p0 = { ...item() };
      cv.dispatchEvent(ev("pointerdown", at)); cv.dispatchEvent(ev("pointermove", [at[0] + 20, at[1]]));
      cv.dispatchEvent(ev("pointermove", [at[0] + 20, at[1] - 3]));
      const p1 = { ...item() };
      expect(p1.x - p0.x, id).toBeGreaterThan(3); expect(p1.x - p0.x, id).toBeLessThan(40);
      expect(Math.abs(p1.z - p0.z), id).toBeLessThan(30);
      cv.dispatchEvent(ev("pointercancel", at));
    }
    expect(errors).toEqual([]);
  });
  it("a cancelled drag puts it back and saves nothing", async () => {
    const d = await up("watering"), cv = d.all("canvas")[0];
    await d.click(d.find(".vb", "Arrange"));
    const at = where(d, "strip:ac5");
    cv.dispatchEvent(ev("pointerdown", at)); cv.dispatchEvent(ev("pointermove", [at[0] - 40, at[1] - 30])); cv.dispatchEvent(ev("pointercancel", at));
    await d.settle(SAVE_MS + 50);
    expect(card(d).settings.pos).toEqual({});
    expect(d.hass.calls).toEqual([]);
  });
  it("every item can be chosen, moved, turned, hidden and shown again by keyboard-friendly controls", async () => {
    const d = await up("full"), c = card(d);
    await d.click(d.find(".vb", "Arrange"));
    const pick = () => d.all("select.pick")[0] as HTMLSelectElement;
    const ids = [...pick().options].map((o) => o.value).filter(Boolean);
    expect(ids.length).toBeGreaterThan(25);
    for (const id of ids) {
      await d.change(pick(), id, ["change"]);
      expect(d.texts(".ih span")[0].length, id).toBeGreaterThan(0);
      const n = d.all(".info input[type=range]").length;
      for (let i = 0; i < n; i++) for (const k of ["min", "max"] as const) { const el = d.all(".info input[type=range]")[i] as HTMLInputElement; await d.change(el, el[k], ["input"]); }
      gpu.run(1);
      await d.click(d.all(".ih button")[0]);
    }
    await d.change(pick(), "tank", ["change"]);
    await d.click(d.find(".info .btn", "Hide"));
    expect(c.settings.hidden).toEqual(["tank"]);
    expect([...pick().options].some((o) => o.value === "tank")).toBe(false);
    await d.click(d.find(".vb", "Done")); await d.tab("Settings");
    await d.click(d.find(".btn", "Show hidden items (1)"));
    expect(c.settings.hidden).toEqual([]);
    expect(errors).toEqual([]);
  }, 30000);
});

describe("spider-tent-3d-card-editor", () => {
  it("offers the controllers there are and emits a clean config", async () => {
    const s = SETUPS.second(), d = await mount(`${TAG}-editor`, { type: `custom:${TAG}`, card_id: "t" }, s.hass), out: Record<string, unknown>[] = [];
    d.el.addEventListener("config-changed", (e) => out.push((e as CustomEvent).detail.config));
    await d.change(d.all("select")[0], "dp2", ["change"]);
    expect(out.at(-1)).toEqual({ type: `custom:${TAG}`, card_id: "t", panel: "dp2" });
    const boxes = d.all(".check"), ac5 = boxes.find((b) => b.textContent!.includes("AC5"))!.querySelector("input")!;
    ac5.checked = true; await d.change(ac5, "on", ["change"]);
    expect(out.at(-1)!.slots).toEqual(["dp2", "ac5", "ac10"]);
    await d.change(d.all("input[type=number]")[0], "50", ["change"]);
    expect("height" in out.at(-1)!).toBe(false);
  });
});
