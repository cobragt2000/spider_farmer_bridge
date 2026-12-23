// The 3D tent as a tab of <spider-farmer-card>: off by default, bound to its panel.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_MS, type SpiderTent3dCard } from "../../../src/cards/tent3d/card";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st, type FakeHass } from "../../harness/fake-hass";
import { hassOf, SETUPS, slot } from "../../harness/fixtures-tent3d";
import { installThree, restoreThree, type Gpu } from "../../harness/real-three";

const CARD = "spider-farmer-card", ALARM = "sensor.sf_dp1_alarm_settings";
let gpu: Gpu;
let errors: unknown[];
beforeAll(async () => { await import("../../../src/index"); });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  localStorage.clear(); gpu = installThree(); errors = [];
  vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
});
afterEach(() => { unmountAll(); restoreThree(); vi.useRealTimers(); vi.restoreAllMocks(); });

const withTab = (h: FakeHass, more: Record<string, string> = {}): FakeHass =>
  h.with({ [ALARM]: st(ALARM, "0 on", { settings: {}, card_options: { tent3d_tab: "1", ...more } }) });
const open = (h: FakeHass, cfg: Record<string, unknown> = {}): Promise<Driver> => mount(CARD, { type: `custom:${CARD}`, panel: "dp1", ...cfg }, h);
const inner = (d: Driver): SpiderTent3dCard | null => d.root.querySelector("spider-tent-3d-card");
const ready = async (d: Driver) => { await d.settle(); await inner(d)!.updateComplete; await d.settle(); gpu.run(3); };

describe("3D tab of the main card", () => {
  it("is off until it is switched on under Settings, and costs nothing until opened", async () => {
    const d = await open(SETUPS.full().hass);
    expect(d.texts(".tab")).not.toContain("3D");
    await d.setHass(withTab(d.hass));
    expect(d.texts(".tab")).toContain("3D");
    expect(inner(d)).toBeNull();
    expect(gpu.renderers).toBe(0);
  });
  it("shows this panel, its strips and nothing of another panel", async () => {
    const d = await open(withTab(SETUPS.second().hass));
    await d.tab("3D"); await ready(d);
    const slots = new Set(inner(d)!.devices.map((x) => x.slot));
    expect(slots.has("dp1")).toBe(true);
    expect(slots.has("dp2")).toBe(false);
    expect(errors).toEqual([]);
  });
  it("takes the card's own strips, whatever they are plugged into", async () => {
    const h = hassOf([...slot("dp1", { fan: 40 }), ...slot("dp2"), ...slot("ac10", { outlets: ["Pump"] })]);
    const d = await open(withTab(h), { outlets: ["ac10"] });
    await d.tab("3D"); await ready(d);
    expect(inner(d)!.devices.some((x) => x.id === "strip:ac10")).toBe(true);
  });
  it("receives live values, also those the main card skips", async () => {
    const d = await open(withTab(SETUPS.watering().hass));
    await d.tab("3D"); await ready(d);
    await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off") })); await ready(d);
    expect(inner(d)!.devices.find((x) => x.id === "fan:dp1")!.on).toBe(false);
  });
  it("leaving the tab frees the picture, coming back keeps the settings", async () => {
    const d = await open(withTab(SETUPS.full().hass));
    for (let i = 0; i < 5; i++) {
      await d.tab("3D"); await ready(d);
      expect(gpu.live).toBe(1);
      if (!i) inner(d)!.change((s) => { s.tent.w = 137; });
      expect(inner(d)!.settings.tent.w).toBe(137);
      await d.tab("Overview");
      expect([gpu.live, gpu.geometries.size, gpu.materials.size, gpu.frames.length]).toEqual([0, 0, 0, 0]);
    }
    const w = d.hass.calls.filter((c) => c[1] === "set_card_option" && String(c[2].key).startsWith("tent3d:"));
    expect(w).toHaveLength(1);
    expect(w[0][2]).toMatchObject({ entity_id: ALARM, key: "tent3d:tent3d_tab_dp1" });
    expect(errors).toEqual([]);
  });
  it("switching the tab off while it is open goes back to the overview", async () => {
    const d = await open(withTab(SETUPS.watering().hass));
    await d.tab("3D"); await ready(d);
    await d.setHass(d.hass.with({ [ALARM]: st(ALARM, "0 on", { settings: {}, card_options: {} }) }));
    expect(d.texts(".tab.active")).toEqual(["Overview"]);
    expect(gpu.live).toBe(0);
  });
  it("the controller going offline and back keeps the picture and its settings", async () => {
    const stored = JSON.stringify({ tent: { w: 61, d: 62, h: 163 } });
    const d = await open(withTab(SETUPS.watering().hass, { "tent3d:tent3d_tab_dp1": stored }));
    await d.tab("3D"); await ready(d);
    expect(inner(d)!.settings.tent).toMatchObject({ w: 61, d: 62, h: 163 });
    await d.unavailable(...Object.keys(d.hass.states).filter((id) => id.includes("sf_dp1_"))); gpu.run(3);
    await d.settle(SAVE_MS * 3);
    await d.available(); await d.settle();
    if (!inner(d)) await d.tab("3D");
    await ready(d);
    expect(inner(d)!.settings.tent).toMatchObject({ w: 61, d: 62, h: 163 });
    expect(d.hass.calls).toEqual([]);
    expect(errors).toEqual([]);
  });
  it("can be the tab the card opens on", async () => {
    const d = await open(withTab(SETUPS.watering().hass), { default_tab: "3d" });
    await ready(d);
    expect(d.texts(".tab.active")).toEqual(["3D"]);
    const e = await open(SETUPS.watering().hass, { default_tab: "3d" });
    expect(e.texts(".tab.active")).toEqual(["Overview"]);
  });
  it("follows the card to another panel", async () => {
    const d = await open(withTab(SETUPS.second().hass));
    await d.tab("3D"); await ready(d);
    const h = d.hass.with({ "sensor.sf_dp2_alarm_settings": st("sensor.sf_dp2_alarm_settings", "0 on", { settings: {}, card_options: { tent3d_tab: "1" } }) });
    await d.setHass(h);
    d.el.setConfig({ type: `custom:${CARD}`, panel: "dp2" });
    await d.settle();
    if (!inner(d)) await d.tab("3D");
    await ready(d);
    expect(new Set(inner(d)!.devices.map((x) => x.slot)).has("dp1")).toBe(false);
    expect(gpu.live).toBe(1);
  });
  it("is named after what it shows, not after the card once more", async () => {
    const d = await open(withTab(SETUPS.watering().hass), { title: "Spider Farmer" });
    await d.tab("3D"); await ready(d);
    expect(inner(d)!.shadowRoot!.querySelector(".title")!.textContent).toBe("Tent in 3D");
  });
  it("speaks the user's language", async () => {
    for (const [l, word] of [["de", "Ansicht"], ["es", "Vista"], ["fr", "Vue"], ["it", "Vista"], ["pl", "Widok"]]) {
      const d = await open(withTab(SETUPS.watering(l).hass));
      await d.tab("3D"); await ready(d);
      expect([...inner(d)!.shadowRoot!.querySelectorAll(".tab")].map((x) => x.textContent!.trim()), l).toContain(word);
      unmountAll();
    }
  });
});
