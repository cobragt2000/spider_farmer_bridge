// EntityIndex slot discovery over representative fixtures.
import { describe, expect, it } from "vitest";
import { EntityIndex } from "../../../src/core/discovery";
import { makeHass, st } from "../../harness/fake-hass";
import { panelHass, stationHass } from "../../harness/fixtures";

function variants() {
  const base = panelHass();
  const extra = base.with({
    "switch.sf_ac10_outlet_1": st("switch.sf_ac10_outlet_1", "on"),
    "select.sf_ac10_outlet_1_mode": st("select.sf_ac10_outlet_1_mode", "Manual"),
    "sensor.sf_dp2_soil_avg_temperature": st("sensor.sf_dp2_soil_avg_temperature", "20"),
    "light.sf_se2_light": st("light.sf_se2_light", "on"),
    "light.sf_se10_light": st("light.sf_se10_light", "off"),
    "light.sf_se1_light": st("light.sf_se1_light", "on"),
    "sensor.sf_st3_power": st("sensor.sf_st3_power", "1", { friendly_name: "SF S-Station 12AB Power" }),
  });
  const noRegistry = makeHass({ states: panelHass().states });
  return [base, extra, noRegistry, stationHass(), makeHass({ states: [] })];
}

describe("EntityIndex discovery", () => {
  it.each(variants().map((h, i) => [i, h]))("fixture %i", (_i, hass) => {
    const idx = EntityIndex.for(hass);
    expect(idx.slots()).toMatchSnapshot();
    expect(idx.panelSlots()).toMatchSnapshot();
    expect(idx.outletSlots()).toMatchSnapshot();
    expect(idx.seLightSlots()).toMatchSnapshot();
    for (const s of [...idx.slots(), "nope", undefined]) {
      expect(idx.nestedOutletSlots(s)).toMatchSnapshot();
      expect(idx.slotDeviceName(s)).toMatchSnapshot();
      if (s) expect(idx.coreEntityForSlot(s)).toMatchSnapshot();
    }
  });

  it("is cached per states object and rebuilt when it changes", () => {
    const h = panelHass();
    expect(EntityIndex.for(h)).toBe(EntityIndex.for(h));
    const h2 = h.with({ "sensor.sf_dp9_temperature": st("sensor.sf_dp9_temperature", "1") });
    expect(EntityIndex.for(h2)).not.toBe(EntityIndex.for(h));
    expect(EntityIndex.for(h2).panelSlots()).toContain("dp9");
  });

  it("soil probes sort numerically and include calibration probes", () => {
    const h = panelHass().with({
      "sensor.sf_dp1_soil10_temperature": st("sensor.sf_dp1_soil10_temperature", "20"),
      "sensor.sf_dp1_soil3_ec": st("sensor.sf_dp1_soil3_ec", "1"),
    });
    const idx = EntityIndex.for(h);
    expect(idx.soilProbeSlots("dp1")).toEqual(["soil1", "soil2", "soil3", "soil10"]);
    expect(idx.caliSoilSlots("dp1")).toEqual(["soil1"]);
    expect(idx.soilProbeRows("dp1", "temperature").map((r) => r.slot)).toEqual(["soil1", "soil2", "soil10"]);
    expect(idx.hasSoilCalibration("dp1")).toBe(true);
    expect(idx.alarmPanels()).toEqual(["dp1"]);
    expect(idx.temperaturePanels()).toEqual(["dp1"]);
  });
});
