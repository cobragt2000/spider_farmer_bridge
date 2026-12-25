// Fan, Heating Pad / Substrate Heating and Auto Refill: offered by what the
// mode select lists, both heating temperatures in one write, target above trigger.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { HassEntity } from "../../../src/core/hass";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { makeHass, st, type FakeHass } from "../../harness/fake-hass";
import { panelRegistry, panelStates, stationStates } from "../../harness/fixtures";

beforeAll(async () => {
  await import("../../../src/index");
});
afterEach(() => { unmountAll(); localStorage.clear(); });

const TENT = "spider-farmer-card";
const NEW = ["Fan (Temperature Priority)", "Fan (Temperature & Humidity)", "Substrate Heating"];
const MODE = "select.sf_st1_outlet_1_mode";

function station(mode: string, options: string[], extra: HassEntity[] = []): FakeHass {
  const states = stationStates().filter((e) => e.entity_id !== MODE);
  return inF(makeHass({ states: [...states, st(MODE, mode, { options: ["Manual", "Cycle", mode, ...options] }), ...extra] }));
}
const inF = (h: FakeHass): FakeHass => {
  (h as unknown as { config: object }).config = { unit_system: { temperature: "°F" } };
  return h;
};
const open = async (h: FakeHass): Promise<Driver> => {
  const d = await mount(TENT, { type: `custom:${TENT}`, panel: "st1" }, h);
  await d.click(d.all(".tile-outlet")[0]);
  return d;
};
const types = (d: Driver) => [...d.all(".soil-pop select")[0].querySelectorAll("option")].map((o) => o.value);
const chosen = (d: Driver) => d.all(".soil-pop select").map((s) => s.querySelector("option[selected]")?.getAttribute("value"));
const input = (d: Driver, label: string) => d.all(".soil-pop input").find((i) => i.getAttribute("aria-label") === label) as HTMLInputElement;
const canApply = (d: Driver) => d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled);

describe("S-Station", () => {
  it("offers Fan and Heating Pad only when the firmware has them", async () => {
    expect(types(await open(station("Manual", [])))).not.toEqual(expect.arrayContaining(["Fan"]));
    unmountAll();
    const now = types(await open(station("Manual", NEW)));
    expect(now).toEqual(expect.arrayContaining(["Fan", "Heating Pad"]));
    expect(now).not.toContain("Auto Refill");
    expect(now).not.toContain("Drip Irrigation");
  });

  it("writes the chosen fan mode", async () => {
    const h = station("Manual", NEW);
    const d = await open(h);
    await d.change(d.all(".soil-pop select")[0], "Fan", ["change"]);
    expect([...d.all(".soil-pop select")[1].querySelectorAll("option")].map((o) => o.value)).toEqual([
      "Temperature Priority", "Humidity Priority", "Temperature Only", "Humidity Only", "Temperature & Humidity"]);
    await d.change(d.all(".soil-pop select")[1], "Temperature & Humidity", ["change"]);
    await d.apply();
    expect(h.calls).toEqual([["sf", "set_outlet_config", { entity_id: MODE, mode: "Fan (Temperature & Humidity)", config: { dev_type: "12" } }]]);
  });

  it("shows the running fan mode", async () => {
    const d = await open(station("Fan (Temperature & Humidity)", NEW));
    expect(chosen(d)).toEqual(["Fan", "Temperature & Humidity"]);
    expect(canApply(d)).toBe(false);
  });

  it("writes both heating temperatures, and not a target at or below the trigger", async () => {
    const h = station("Manual", NEW);
    const d = await open(h);
    await d.change(d.all(".soil-pop select")[0], "Heating Pad", ["change"]);
    expect([input(d, "Turns on below").value, input(d, "Turns off at").value]).toEqual(["64", "72"]);
    await d.change(input(d, "Turns off at"), "64", ["change"]);
    expect(canApply(d)).toBe(false);
    expect(d.all(".soil-pop [role=alert]")).toHaveLength(1);
    await d.change(input(d, "Turns off at"), "110", ["change"]);
    expect(canApply(d)).toBe(false);
    await d.change(input(d, "Turns off at"), "75", ["change"]);
    await d.apply();
    expect(h.calls).toEqual([["sf", "set_outlet_config", {
      entity_id: MODE, mode: "Substrate Heating", config: { dev_type: "14", heat_target: "75", heat_trigger: "64" } }]]);
  });

  it("keeps showing the saved type while and after the write lands", async () => {
    const picker = (d: Driver) => d.all(".soil-pop select")[0] as HTMLSelectElement;
    const d = await open(station("Manual", NEW));
    await d.change(picker(d), "Heating Pad", ["change"]);
    await d.apply();
    await d.setHass(station("Substrate Heating", NEW, [
      st("number.sf_st1_outlet_1_heat_target", "72"), st("number.sf_st1_outlet_1_heat_trigger", "64")]));
    expect(picker(d).value).toBe("Heating Pad");
  });

  it("shows Auto Refill with only its time limit to change", async () => {
    const refill = "number.sf_st1_outlet_1_refill_max";
    const h = station("Auto Refill", NEW, [st(refill, "5", { min: 1, max: 60, step: 1, unit_of_measurement: "min" })]);
    const d = await open(h);
    expect(chosen(d)).toEqual(["Auto Refill"]);
    expect(d.texts(".tile-outlet .tile-sub2")).toEqual(["max 5 min"]);
    expect(d.texts(".soil-pop .ctl-label")).toEqual(["Longest refill"]);
    expect(canApply(d)).toBe(false);
  });
});

describe("AC strip", () => {
  const ac = (mode: string, extra: HassEntity[] = []) => {
    const id = "select.sf_ac5_outlet_1_mode";
    return inF(makeHass({
      states: [...panelStates().filter((e) => e.entity_id !== id),
        st(id, mode, { options: ["Manual", "Cycle", "Substrate Heating"] }), ...extra], ...panelRegistry() }));
  };
  const show = async (h: FakeHass) => {
    const d = await mount(TENT, { type: `custom:${TENT}`, panel: "dp1", outlets: ["ac5"] }, h);
    await d.tab("Outlets");
    await d.click(d.all(".tile-outlet")[0]);
    return d;
  };

  it("lowers both temperatures of a running outlet in one write", async () => {
    const h = ac("Substrate Heating", [st("number.sf_ac5_outlet_1_heat_target", "90"), st("number.sf_ac5_outlet_1_heat_trigger", "80")]);
    const d = await show(h);
    expect(d.texts(".tile-outlet .tile-sub2")).toContain("80° → 90°");
    expect(canApply(d)).toBe(false);
    await d.change(input(d, "Turns on below"), "64", ["change"]);
    await d.change(input(d, "Turns off at"), "72", ["change"]);
    await d.apply();
    expect(h.calls).toEqual([["sf", "set_outlet_config", {
      entity_id: "select.sf_ac5_outlet_1_mode", mode: "Substrate Heating", config: { heat_target: "72", heat_trigger: "64" } }]]);
  });

  it("picks Substrate Heating with its temperatures", async () => {
    const h = ac("Manual");
    const d = await show(h);
    await d.change(d.all(".soil-pop select")[0], "Substrate Heating", ["change"]);
    await d.apply();
    expect(h.calls).toEqual([["sf", "set_outlet_config", {
      entity_id: "select.sf_ac5_outlet_1_mode", mode: "Substrate Heating", config: { heat_target: "72", heat_trigger: "64" } }]]);
  });
});
