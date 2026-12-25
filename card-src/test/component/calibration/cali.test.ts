// Calibration tab in the card: German UI and probe names, labelled inputs.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mount, unmountAll } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { panelHass } from "../../harness/fixtures";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "calibration" };

beforeAll(async () => {
  await import("../../../src/index");
});
afterEach(() => unmountAll());

describe("Calibration tab", () => {
  it("shows German texts and strips German probe-name suffixes", async () => {
    // The probe heads take the renamed SOIL SENSOR's friendly name (not the calibration number),
    // so a German sensor name "… Vorne links Temperatur" strips to "Vorne links".
    const h = panelHass({}, "de").with({
      "sensor.sf_dp1_soil1_temperature": st("sensor.sf_dp1_soil1_temperature", "21.2", {
        unit_of_measurement: "°C",
        friendly_name: "SF Display Panel 4E01 Vorne links Temperatur",
      }),
    });
    const d = await mount(TENT, cfg, h);
    expect(d.texts(".env-row-head")).toEqual(["Vorne links"]);
    expect(d.texts(".section-label")).toEqual(["Luft-Kalibrierung", "Boden-Kalibrierung", "Blatt-VPD", "Sensorreinigung"]);
    expect(d.all(".leaf-spots input").map((i) => i.getAttribute("aria-label"))).toEqual(
      ["Blattmessung 1", "Blattmessung 2", "Blattmessung 3", "Blattmessung 4", "Blattmessung 5"]);
    expect(d.texts(".leaf-apply")).toEqual(["Für Tag verwenden"]);
  });

  it("heads each probe by its sensor name and previews base + calibration = actual (air + soil)", async () => {
    const d = await mount(TENT, cfg, panelHass());
    // Name comes from the renamed soil sensor (not the calibration number).
    expect(d.texts(".env-row-head")).toEqual(["Front Left"]);
    // Air: base reading + offset = actual (offsets are 0 in the fixture).
    expect(d.texts(".cali-air .cali-live")).toEqual([
      "24.6 + 0 = 24.6°C", "58.2 + 0 = 58.2%", "640 + 0 = 640µmol/m²/s", "820 + 0 = 820ppm",
    ]);
    // Soil: same, from the soil1 sensors.
    expect(d.texts(".cali-soil-grid .cali-live")).toEqual([
      "21.2 + 0 = 21.2°C", "40 + 0 = 40%", "1.5 + 0 = 1.5mS/cm",
    ]);
  });

  it("strips the already-applied offset so the preview isn't double-counted", async () => {
    // The controller bakes the stored 0.5 offset into the 21.2 reading it reports. The preview must
    // therefore recover the RAW reading (21.2 − 0.5 = 20.7) and show raw + offset = the value the
    // controller actually reports (21.2) — NOT 21.2 + 0.5 = 21.7, which double-counts the offset.
    const d = await mount(TENT, cfg, panelHass().with({
      "number.sf_dp1_soil1_cal_temp": st("number.sf_dp1_soil1_cal_temp", "0.5",
        { min: -5, max: 5, step: 0.1, unit_of_measurement: "°C", friendly_name: "SF Display Panel 4E01 Front Left Temp Calibration" }),
    }));
    expect(d.texts(".cali-soil-grid .cali-live")[0]).toBe("20.7 + 0.5 = 21.2°C");
  });

  it("marks the picked calibrator target and labels the offset inputs", async () => {
    const d = await mount(TENT, cfg, panelHass());
    await d.seg("Night");
    expect(d.find(".seg", "Night").getAttribute("aria-pressed")).toBe("true");
    expect(d.find(".seg", "Day").getAttribute("aria-pressed")).toBe("false");
    expect(d.all(".toggle-row input").map((i) => i.getAttribute("aria-label"))).toEqual(["Leaf offset (day)", "Leaf offset (night)"]);
  });

  it("without a night offset the calibrator always fills the day offset", async () => {
    const d = await mount(TENT, cfg, panelHass().with({ "number.sf_dp1_leaf_offset_night": null }));
    expect(d.all(".seg-row .seg")).toHaveLength(0);
    for (const inp of d.all(".leaf-spots input")) await d.change(inp, "23.6", ["input"]);
    await d.click(d.find(".leaf-apply", "Use for day"));
    await d.apply();
    expect(d.hass.calls).toEqual([["number", "set_value", { entity_id: "number.sf_dp1_leaf_offset", value: -1 }]]);
  });
});
