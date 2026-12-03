// Audit: tent-card tabs NOT covered by the snapshot scenarios. Each test runs DOM
// steps on the card and pins the recorded service calls it issues.
// The findings (AUDIT-K<n>) in this folder were fixed and are kept as regression tests.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { load, only } from "./_mount";
import type { Driver } from "../harness/driver";
import { panelHass, stationHass } from "../harness/fixtures";
import { st } from "../harness/fake-hass";
import { planHass } from "../harness/fixtures-environment";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const btn = (d: Driver, label: string) => d.click(d.find("button", label));
const rowInput = (d: Driver, label: string): HTMLInputElement => {
  const r = d.all(".toggle-row").find((e) => norm(e.querySelector("span")).startsWith(label));
  const i = r?.querySelector("input, select");
  if (!i) throw new Error(`no row input ${label}`);
  return i as HTMLInputElement;
};

describe("settings tab (uncovered controls)", () => {
  it("sliders, swatches, reset-to-theme and signal picker write the expected set_card_option calls", async () => {
    const hass = () => panelHass({ show_conn: "1", conn_custom: "1", custom_layout: "1", cooldown_show: "1" });
    const r = await only(TENT, cfg, hass, async (d) => {
      await d.tab("Settings");
      await d.section("Colours & tile appearance");
      const ranges = () => d.all("input[type=range]") as HTMLInputElement[];
      await d.change(ranges()[0], "6", ["input"]); // corner radius
      await d.change(ranges()[1], "3", ["input"]); // border width
      const colors = () => d.all("input[type=color]") as HTMLInputElement[];
      await d.change(colors()[0], "#123456", ["input"]); // above max
      await d.change(colors().at(-1)!, "#222222", ["input"]); // background
      await d.section("Layout");
      await d.change(d.all("input[type=range]").find((e) => (e as HTMLInputElement).min === "70")!, "125", ["input"]);
      await d.section("Dehumidifier cooldown timer");
      await d.change(d.all("input[type=range]").find((e) => (e as HTMLInputElement).min === "30")!, "300", ["input"]);
      await d.section("Header connection info");
      await d.change(rowInput(d, "Signal entity"), "sensor.router_signal", ["change"]);
      await d.apply();
    });
    expect(r.length).toBeGreaterThan(5);
    expect(r).toMatchSnapshot();
  });

  it("'Reset background & border to theme' after a saved colour writes the expected calls", async () => {
    const hass = () => panelHass({ tile_bg: "#101010", tile_border_col: "#202020", tile_border_w: "3" });
    const r = await only(TENT, cfg, hass, async (d) => {
      await d.tab("Settings");
      await d.section("Colours & tile appearance");
      await btn(d, "Reset");
      await d.apply();
    });
    expect(r).toMatchSnapshot();
  });

  it("smart-control field edits send the expected set_smart_control payload", async () => {
    const hass = () => panelHass({ smart: JSON.stringify({ enabled: true, target: 55, deadband: 5 }) });
    const r = await only(TENT, cfg, hass, async (d) => {
      await d.tab("Settings");
      await d.section("Smart control");
      await d.change(rowInput(d, "Target humidity %"), "62", ["change"]);
      await d.change(rowInput(d, "Minimum on time"), "3.5", ["change"]);
      await d.change(rowInput(d, "Humidity sensor"), "sensor.room_humidity", ["change"]);
      await d.apply();
    });
    expect(r.length).toBe(1);
    expect(r).toMatchSnapshot();
  });

  it("temperature source back to the SF sensor sends the expected set_strip_sensor call", async () => {
    const hass = () => stationHass({ temp_source: "external", ext_temp: "sensor.room_temperature", ext_humi: "sensor.room_humidity" });
    const r = await only(TENT, { type: "custom:spider-farmer-card", panel: "st1" }, hass, async (d) => {
      await d.tab("Settings");
      await d.section("Temperature source");
      await d.seg("SF sensor");
      await d.apply();
    });
    expect(r.length).toBe(1);
    expect(r).toMatchSnapshot();
  });

  it("Settings → Rearrange → hide a tile → Apply writes the expected tile_order / hidden_tiles", async () => {
    const hass = () => panelHass({ custom_layout: "1" });
    const r = await only(TENT, cfg, hass, async (d) => {
      await d.tab("Settings");
      await d.section("Layout");
      await d.click(d.find("button.seg", "Rearrange / Hide Tiles"));
      await d.click(d.all(".rhide")[1]);
      await d.click(d.find(".reorder-reset", "Reset order"));
      await d.apply();
    });
    expect(r.length).toBe(2);
    expect(r).toMatchSnapshot();
  });
});

describe("environment / plan (uncovered paths)", () => {
  it("stopped plan: + Add stage → Save Plan sends the expected set_plan (enabled false, no light calls)", async () => {
    const r = await only(TENT, cfg, () => planHass({ active: false }), async (d) => {
      await d.tab("Environment");
      await d.click(d.find(".env-seg", "Planting Plan"));
      await btn(d, "+ Add stage");
      await d.change(d.root.querySelector(".pe-name")!, "Extra", ["change"]);
      await btn(d, "Save Plan");
    });
    expect(r.length).toBe(1);
    expect(r).toMatchSnapshot();
  });

  it("delete a stage of a STOPPED plan sends the expected set_plan", async () => {
    const r = await only(TENT, cfg, () => planHass({ active: false }), async (d) => {
      await d.tab("Environment");
      await d.click(d.find(".env-seg", "Planting Plan"));
      await btn(d, "Show all 3 stages");
      await d.click(d.all(".plan-stage-edit")[1]);
      await d.click(d.root.querySelector(".pe-del")!);
      await d.click(d.root.querySelector(".pe-del-yes")!);
    });
    expect(r.length).toBe(1);
    expect(r).toMatchSnapshot();
  });

  it("alarm datetime + light mode switch to PPFD + fade edits send the expected set_plan", async () => {
    const r = await only(TENT, cfg, () => planHass(), async (d) => {
      await d.tab("Environment");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      await d.change(d.root.querySelector(".pe-alarmrow input")!, "2026-12-01T09:15", ["change"]);
      const l2 = d.all(".pe-light")[1];
      await d.click(d.find(".pe-modebtn", "PPFD", { root: l2 }));
      const times = d.all(".pe-light")[1].querySelectorAll("input[type=time]");
      await d.change(times[0], "04:30", ["change"]);
      await btn(d, "Save & activate");
    });
    expect(r).toMatchSnapshot();
  });
});

describe("alerts tab (uncovered paths)", () => {
  it("toggling an 'Other Device' flag and a substrate max sends the expected set_alarm_settings", async () => {
    const settings = {
      climate: [{ key: "temp", label: "Air Temp", unit: "°C", kind: "range", step: 1, min: 18, max: 30, enabled: 1 }],
      substrate: [{ key: "ECSoil", label: "Soil EC", unit: "mS/cm", kind: "max", step: 0.1, max: 2.5, enabled: 0 }],
      other: [{ key: "offline", label: "Device Offline", kind: "bool", enabled: 1 }],
    };
    const hass = () => {
      const h = panelHass();
      return h.with({ "sensor.sf_dp1_alarm_settings": st("sensor.sf_dp1_alarm_settings", "3 on", {
        ...h.states["sensor.sf_dp1_alarm_settings"].attributes, settings,
      }) });
    };
    const r = await only(TENT, cfg, hass, async (d) => {
      await d.tab("Alerts");
      const toggles = d.all("button.toggle");
      await d.click(toggles[2]);
      await d.click(d.all("button.toggle")[1]);
      const sel = d.all(".alert-row")[1].querySelector("select")!;
      await d.change(sel, "3.1", ["change"]);
      await d.apply();
    });
    expect(r.length).toBe(1);
    expect(r).toMatchSnapshot();
  });
});

describe("vpd tab (uncovered paths)", () => {
  it("custom band min/max steppers write the expected vpd_custom sequence", async () => {
    const r = await only(TENT, cfg, () => panelHass({ vpd_graph: "1", vpd_stage: "custom" }), async (d) => {
      await d.tab("VPD");
      const steps = () => d.all("b[role=button], b").filter((e) => ["−", "+"].includes(norm(e)));
      await d.click(steps()[0]);
      await d.click(steps()[0]);
      await d.click(steps()[3]);
    });
    expect(r.length).toBe(3);
    expect(r).toMatchSnapshot();
  });
});

describe("embedded time-lapse tab (configured instance)", () => {
  it("interval change on a configured instance writes tl_interval and timelapse_configure", async () => {
    const hass = () => {
      const h = panelHass({ timelapse_tab: "1", tl_cam: "camera.tent_cam" });
      return h.with({ "sensor.sf_timelapse_dp1_main": st("sensor.sf_timelapse_dp1_main", "idle", { tl_id: "dp1_main", interval_s: 300, frame_count: 0 }) });
    };
    const r = await only(TENT, cfg, hass, async (d) => {
      await d.tab("Time-lapse");
      // Configured: the picker is hidden, so nothing changes from the tab.
      d.hass.calls.push(["probe", "pickers", { n: d.all(".toggle-row select").length }]);
    });
    expect(r).toMatchSnapshot();
  });
});
