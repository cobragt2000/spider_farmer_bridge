// Choosing what stands in the tent: models of devices, the CO₂ supply, other plants in
// single pots, devices added by hand, and a finger that only wants to scroll.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as THREE from "three";
import { looksOf } from "../../../src/cards/tent3d/catalog";
import { SCENE_MS, SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { LOAD_KINDS, PLANT_KINDS, sanitize, STRAIN_KINDS } from "../../../src/cards/tent3d/settings";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { hassOf, SETUPS, slot } from "../../harness/fixtures-tent3d";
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

type Built = { item: { model?: string; look?: string; kind: string; pot?: { plant: string; strain: string }; gas?: { bottles: number; kg: number } }; part: { group: THREE.Object3D } };
const card = (d: Driver) => d.el as unknown as SpiderTent3dCard;
const built = (d: Driver): Map<string, Built> => card(d).engine["built" as never];
const up = async (name: string, cfg: Record<string, unknown> = {}): Promise<Driver> => { const s = SETUPS[name](), d = await mount(TAG, { ...s.config, ...cfg }, s.hass); await d.settle(); gpu.run(3); return d; };
const wait = async (d: Driver) => { await d.settle(SCENE_MS + 5); gpu.run(3); };
const label = (d: Driver, t: string): Element => { const f = d.all(".set .f").find((x) => x.querySelector("span")?.textContent === t); if (!f) throw new Error(`no field "${t}"`); return f; };
const pick = async (d: Driver, t: string, v: string) => { await d.change(choice(d, t).querySelector("select")!, v, ["change"]); await wait(d); };
/** The field with a choice: a device has a checkbox of the same name. */
const choice = (d: Driver, t: string): Element => { const f = d.all(".set .f").find((x) => x.querySelector("select") && x.querySelector("span")?.textContent === t); if (!f) throw new Error(`nothing to choose at "${t}"`); return f; };
const values = (e: Element) => [...e.querySelectorAll("option")].map((o) => o.value);
const memory = () => [gpu.geometries.size, gpu.materials.size, gpu.textures.size];

describe("models", () => {
  it("a device that was found, an outlet and an exhaust fan each come in several", async () => {
    const d = await up("full"), c = card(d); await d.tab("Settings");
    for (const [name, id, kind] of [["Heater", "heater:dp1", "heater"], ["Humidifier", "humidifier:dp1", "humidifier"], ["Exhaust fan", "blower:dp1", "blower"]]) {
      const all = looksOf(kind); expect(values(choice(d, name))).toEqual(all);
      for (const look of [...all.slice(1), all[0]]) { await pick(d, name, look); expect(c.settings.looks[id]).toBe(look === all[0] ? undefined : look); expect(built(d).get(id)!.item.look).toBe(look); }
    }
    // An outlet whose load changes starts with that kind's first model again.
    const group = () => d.all(".set .grp")[0], rows = () => [...group().querySelectorAll(".f")], of = (t: string) => rows().findIndex((f) => f.querySelector("span")!.textContent === t);
    const i = of("Portable AC"); await d.change(rows()[i + 1].querySelector("select")!, "split", ["change"]); await wait(d);
    expect(c.settings.looks["load:ac10:3"]).toBe("split");
    await d.change(rows()[i].querySelector("select")!, "chiller", ["change"]); await wait(d);
    expect(c.settings.looks["load:ac10:3"]).toBeUndefined(); expect(built(d).get("load:ac10:3")!.item).toMatchObject({ model: "chiller", look: "box" });
    expect(errors).toEqual([]);
  }, 20_000);

  it("every kind can be added in every model, and leaves nothing behind", async () => {
    const d = await up("panel"), c = card(d); await d.tab("Settings");
    const round = async () => { for (const k of LOAD_KINDS) for (const look of looksOf(k).length ? looksOf(k) : [""]) {
      c.change((s) => { s.extras = [{ id: "a", kind: k, entity: "", name: "" }]; s.looks = look ? { "extra:a": look } : {}; }); await wait(d);
      expect(built(d).has("extra:a"), k).toBe(true); expect(d.texts(".gh").at(-1)!.length, k).toBeGreaterThan(0);
    } c.change((s) => { s.extras = []; s.looks = {}; }); await wait(d); };
    await round(); const n = memory(); await round(); expect(memory()).toEqual(n);
    expect(errors).toEqual([]);
  }, 60_000);

  it("adding by hand: under its heading, named after its model, and gone with all that was set for it", async () => {
    const d = await up("panel"), c = card(d); await d.tab("Settings");
    const add = label(d, "Add a device"); expect([...add.querySelectorAll("optgroup")].map((g) => g.getAttribute("label"))).toEqual(["Climate and air", "Water", "Fish (aquaponics)", "Living soil and care", "Seedlings and cuttings", "Control and safety", "Harvest", "Other devices"]);
    await pick(d, "Add a device", "heater"); expect(d.texts(".gh")[0]).toContain("Heater");
    await pick(d, "Model", "mat"); expect(d.texts(".gh")[0]).toContain("Heat mat");
    const id = `extra:${c.settings.extras[0].id}`; expect(c.settings.looks[id]).toBe("mat");
    c.change((s) => { s.pos[id] = { x: 1, y: 0, z: 1, ry: 0 }; s.hidden.push(id, `duct:${id}`); }); await wait(d);
    await d.click(d.find(".btn", "Remove"));
    expect([c.settings.extras, c.settings.looks, c.settings.pos, c.settings.hidden]).toEqual([[], {}, {}, []]);
  });

  it("what always runs is shown running until an entity says otherwise; a sensor shows its reading", async () => {
    const h = hassOf([...slot("dp1"), st("switch.pump", "off", { friendly_name: "Filter pump" }), st("sensor.scale", "7.4", { friendly_name: "Scale", unit_of_measurement: "kg" }), st("binary_sensor.smoke", "off", { device_class: "smoke", friendly_name: "Smoke" }), st("sensor.words", "sunny")]);
    const d = await mount(TAG, { type: TAG, card_id: "t" }, h), c = card(d), of = (id: string) => c.devices.find((x) => x.id === id)!; gpu.run(2);
    c.change((s) => { s.extras = [{ id: "a", kind: "fishtank", entity: "", name: "" }, { id: "b", kind: "fishfilter", entity: "switch.pump", name: "" }, { id: "c", kind: "scale", entity: "sensor.scale", name: "" }, { id: "d", kind: "safety", entity: "binary_sensor.smoke", name: "" }, { id: "e", kind: "heater", entity: "", name: "" }]; }); await wait(d);
    expect([of("extra:a").on, of("extra:b").on, of("extra:e").on]).toEqual([true, false, false]);
    expect(of("extra:c")).toMatchObject({ on: true, value: "7.4 kg", name: "Scale" }); expect(of("extra:d")).toMatchObject({ on: false, value: "No alarm", alert: "" });
    await d.setHass(d.hass.with({ "binary_sensor.smoke": st("binary_sensor.smoke", "on", { device_class: "smoke", friendly_name: "Smoke" }) })); await wait(d);
    expect(of("extra:d")).toMatchObject({ alert: "Alarm" }); expect(d.texts(".lb.alert").join()).toContain("SmokeAlarm");
    const ids = (k: "scale" | "heater" | "safety") => c.entities(k).map((e) => e.id).filter((x) => !x.includes(".sf_"));
    expect(ids("scale")).toContain("sensor.scale"); expect(ids("scale")).not.toContain("sensor.words"); expect(ids("heater")).not.toContain("sensor.scale"); expect(ids("safety")).toContain("binary_sensor.smoke");
    expect(errors).toEqual([]);
  });
});

describe("the CO₂ supply", () => {
  const CO2 = "load:ac10:2", VALVE = "switch.sf_ac10_outlet_2";
  const more = async (d: Driver, id: string) => { (card(d) as unknown as { sel: string }).sel = id; card(d).requestUpdate(); await d.settle(); return d.texts(".rows span"); };
  it("has its section only where there is one, and is built as it is set", async () => {
    const none = await up("watering"); await none.tab("Settings"); expect(none.texts(".set h4")).not.toContain("CO₂ supply"); unmountAll();
    const d = await up("full"), c = card(d); await d.tab("Settings"); expect(d.texts(".set h4")).toContain("CO₂ supply");
    expect(built(d).get(CO2)!.item.gas).toEqual({ bottles: 1, kg: 10 }); expect(built(d).has(`ring:${CO2}`)).toBe(true);
    await d.change(label(d, "Cylinders").querySelector("input")!, "3", ["input"]); await wait(d); await pick(d, "Gas in a full cylinder", "5");
    expect(built(d).get(CO2)!.item.gas).toEqual({ bottles: 3, kg: 5 });
    const box = label(d, "Ring over the plants that spreads the gas").querySelector("input")!; (box as HTMLInputElement).checked = false; await d.change(box, "on", ["change"]); await wait(d);
    expect(c.settings.co2.ring).toBe(false); expect(built(d).has(`ring:${CO2}`)).toBe(false);
    expect(errors).toEqual([]);
  });
  it("shows the valve, the reading and how long the gas lasts", async () => {
    const d = await up("full"), c = card(d), of = () => c.devices.find((x) => x.id === CO2)!;
    expect(of()).toMatchObject({ value: "Valve closed", alert: "" });
    c.change((s) => { s.co2 = { bottles: 2, kg: 10, flow: 5, limit: 2000, ring: true }; }); await wait(d);
    // 20 kg at 1.84 g a litre and 5 L a minute.
    expect(await more(d, CO2)).toEqual(["Valve", "Closed", "CO₂ in the tent", "950 ppm", "Cylinders", "2 × 10 kg", "Flow with the valve open", "5 L/min", "Full cylinders last", "36 h with the valve open"]);
    await d.setHass(d.hass.with({ [VALVE]: { ...d.hass.states[VALVE], state: "on" } })); await wait(d);
    expect(of().value).toBe("Valve open"); expect(d.texts(".lb.on").join()).toContain("Valve open");
    expect(d.hass.calls).toEqual([]);
  });
  it("warns where the reading is too high, and more so where it is dangerous", async () => {
    const d = await up("full"), c = card(d), ppm = async (v: number) => { await d.setHass(d.hass.with({ "sensor.sf_dp1_co2": st("sensor.sf_dp1_co2", String(v), { unit_of_measurement: "ppm" }) })); gpu.run(2); return ["air:dp1", CO2].map((id) => c.devices.find((x) => x.id === id)!.alert); };
    expect(await ppm(1900)).toEqual(["", ""]);
    expect(await ppm(2100)).toEqual(["CO₂ too high", "CO₂ too high"]);
    expect(await ppm(5200)).toEqual(Array(2).fill("CO₂ dangerous: air the room before going in"));
    c.change((s) => { s.co2.limit = 800; }); await wait(d); expect(await ppm(900)).toEqual(["CO₂ too high", "CO₂ too high"]);
    await d.setHass(d.hass.with({ "sensor.sf_dp1_co2": st("sensor.sf_dp1_co2", "unavailable") })); expect(c.devices.every((x) => !/CO₂/.test(x.alert))).toBe(true);
    expect(errors).toEqual([]);
  });
});

describe("plants", () => {
  it("varieties only for the flowering plant; ripeness only for what bears something", async () => {
    const d = await up("watering"), c = card(d); await d.tab("Settings");
    const has = (t: string) => d.all(".set .f").some((x) => x.querySelector("span")?.textContent === t || x.textContent!.trim() === t);
    expect(values(label(d, "Plant"))).toHaveLength(PLANT_KINDS.length); expect(values(label(d, "Variety"))).toEqual([...STRAIN_KINDS]);
    await pick(d, "Variety", "purple"); expect(built(d).get("pot:1")!.item.pot).toMatchObject({ plant: "flower", strain: "purple" });
    await pick(d, "Plant", "kale"); expect([has("Variety"), has("Ripeness follows the planting plan")]).toEqual([false, false]); expect(c.settings.plants.strain).toBe("purple");
    await pick(d, "Plant", "strawberry"); expect(has("Ripeness follows the planting plan")).toBe(true);
    await pick(d, "Plant", "flower"); expect(built(d).get("pot:1")!.item.pot!.strain).toBe("purple");
    expect(errors).toEqual([]);
  });
  it("single pots can hold another plant or variety; all of them, one after the other, free what they replace", async () => {
    const d = await up("watering"), c = card(d); await d.tab("Settings");
    await pick(d, "Plant 2", "tomato"); await pick(d, "Plant 3", "sativa");
    expect(c.settings.plants.mix).toEqual({ 2: "tomato", 3: "sativa" });
    expect([1, 2, 3].map((n) => { const p = built(d).get(`pot:${n}`)!.item.pot!; return [p.plant, p.strain]; })).toEqual([["flower", "hybrid"], ["tomato", "hybrid"], ["flower", "sativa"]]);
    await pick(d, "Plant 2", ""); expect(c.settings.plants.mix).toEqual({ 3: "sativa" });
    const all = [...PLANT_KINDS, ...STRAIN_KINDS], round = async () => { for (let i = 0; i < all.length; i += 4) { c.change((s) => { s.plants.mix = Object.fromEntries([1, 2, 3, 4].map((n) => [n, all[(i + n - 1) % all.length]])); }); await wait(d); } c.change((s) => { s.plants.mix = {}; }); await wait(d); };
    await round(); const n = memory(); await round(); expect(memory()).toEqual(n);
    expect(sanitize(c.settings)).toEqual(c.settings); expect(errors).toEqual([]);
  }, 30_000);
  it("what is stored about them is checked", () => {
    expect(sanitize({ plants: { mix: { 1: "tomato", 2: "indica", 3: "nonsense", 0: "kale", 99: "kale", x: "kale", __proto__: "kale" }, strain: "x", kind: "hemp" } }).plants).toMatchObject({ mix: { 1: "tomato", 2: "indica" }, strain: "hybrid", kind: "flower" });
    expect(sanitize({ looks: { "extra:a": "mat", b: "<img>", c: 5, d: "" } }).looks).toEqual({ "extra:a": "mat" });
    expect(sanitize({ co2: { bottles: 9, kg: 7, flow: -3, limit: 1e9, ring: "no" } }).co2).toEqual({ bottles: 4, kg: 10, flow: 0, limit: 5000, ring: true });
  });
});

describe("a dehumidifier with two ducts", () => {
  it("they follow it until their ends are put somewhere, and go with it", async () => {
    const d = await up("full"), c = card(d), id = "dehumidifier:dp1", OUT = `duct:${id}:out`, IN = `duct:${id}:in`, at = (k: string) => (built(d).get(k) as unknown as { item: { place: { x: number; y: number; z: number; ry: number } } }).item.place, n0 = built(d).size;
    await d.tab("Settings"); await pick(d, "Dehumidifier", "duct"); expect(built(d).size).toBe(n0 + 2);
    await d.tab("View"); await wait(d); await d.click(d.find(".vb", "Arrange"));
    const options = d.texts("select.pick option"); expect(options.some((t) => t.endsWith("Duct, air in"))).toBe(true); expect(options.some((t) => t.endsWith("Duct, air out"))).toBe(true);
    const was = { ...at(OUT) }, box = at(id); c.engine.place(id, { ...box, z: box.z + 20 }); gpu.run(3); expect(at(OUT)).not.toEqual(was);
    await d.change(d.all("select.pick")[0], OUT, ["change"]); expect(d.texts(".info .f.sl span")).toEqual(["Left / right", "Back / front", "Height"]);
    const high = d.all(".info .f.sl").find((x) => x.querySelector("span")!.textContent === "Height")!.querySelector("input")!; await d.change(high, "150", ["input"]); await wait(d);
    expect(at(OUT).y).toBe(150); const put = { ...at(OUT) }, low = { ...at(IN) }; c.engine.place(id, { ...box, z: box.z + 15 }); gpu.run(3); expect(at(OUT)).toEqual(put); expect(at(IN)).not.toEqual(low);
    await d.tab("Settings"); await pick(d, "Dehumidifier", "cabinet"); expect(built(d).size).toBe(n0); expect(built(d).has(OUT)).toBe(false);
    expect(errors).toEqual([]);
  }, 20_000);
});

describe("a finger on the Settings tab", () => {
  it("scrolls past the sliders without moving them; sideways it moves them", async () => {
    const d = await up("watering"), c = card(d); await d.tab("Settings"); await d.settle(1000);
    const slider = label(d, "Width").querySelector("input") as HTMLInputElement, w = c.settings.tent.w;
    const touch = (type: string, x = 0, y = 0) => { const e = new Event(type, { bubbles: true, composed: true }); Object.defineProperty(e, "touches", { value: /end|cancel/.test(type) ? [] : [{ clientX: x, clientY: y }] }); slider.dispatchEvent(e); };
    const jump = (v: string) => { slider.value = v; slider.dispatchEvent(new Event("input", { bubbles: true, composed: true })); };
    touch("touchstart", 50, 50); jump("300"); touch("touchmove", 51, 80); touch("touchcancel"); await d.settle(500);
    expect(c.settings.tent.w).toBe(w); expect(Number(slider.value)).toBe(w);
    touch("touchstart", 50, 50); jump("200"); touch("touchmove", 70, 52); touch("touchend"); await d.settle(500);
    expect(c.settings.tent.w).toBe(200);
  });
});
