// Calibration tab: the staged id list (Apply order) and the leaf calibrator maths.
import { describe, expect, it } from "vitest";
import { CalibrationTab } from "../../../src/cards/tent/tabs/calibration/index";
import { leafAverage, offsetValue } from "../../../src/cards/tent/tabs/calibration/leaf";
import type { HassEntity } from "../../../src/core/hass";
import { makeHass, st, type FakeHass } from "../../harness/fake-hass";
import { panelHass, panelStates } from "../../harness/fixtures";
import { fakeTentContext } from "../../harness/fixtures-vpd-cali";

async function caliIds(hass: FakeHass, panel = "dp1"): Promise<string[]> {
  const ctx = await fakeTentContext(hass, panel);
  return new CalibrationTab(ctx).caliIds();
}

const extraProbes = (): HassEntity[] => [
  st("number.sf_dp1_soil10_cal_temp", "0"), st("number.sf_dp1_soil10_cal_ec", "0"),
  st("number.sf_dp1_soil2_cal_temp", "0"), st("number.sf_dp1_soil2_cal_moisture", "0"),
  st("select.sf_dp1_soil2_substrate", "Coco"),
  st("number.sf_dp1_soil3_cal_moisture", "0"), // no cal_temp: not a calibration probe
  st("number.sf_dp2_cal_air_temp", "0"),
];

describe("Calibration staged ids", () => {
  it("full panel", async () => {
    const h = panelHass();
    expect(await caliIds(h)).toMatchSnapshot();
    expect(await caliIds(h)).toContain("number.sf_dp1_leaf_offset_night");
  });
  it("more probes, numeric order, partial entities", async () => {
    const h = makeHass({ states: [...panelStates(), ...extraProbes()] });
    const ids = await caliIds(h);
    expect(ids).toMatchSnapshot();
    expect(ids.indexOf("number.sf_dp1_soil10_cal_temp")).toBeGreaterThan(ids.indexOf("number.sf_dp1_soil2_cal_temp"));
  });
  it("no air calibration, no leaf offsets", async () => {
    const drop = /_(cal_air_temp|cal_co2|leaf_offset|leaf_offset_night)$/;
    const h = makeHass({ states: panelStates().filter((e) => !drop.test(e.entity_id)) });
    expect(await caliIds(h)).toMatchSnapshot();
  });
  it("another panel", async () => {
    const h = makeHass({ states: [...panelStates(), ...extraProbes()] });
    expect(await caliIds(h, "dp2")).toMatchSnapshot();
  });
});

describe("leaf calibrator maths", () => {
  // Reference average of the finite spot readings.
  const refAvg = (spots: number[]) => {
    const valid = spots.filter((v) => Number.isFinite(v));
    return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
  };
  it("averages only the finite readings", () => {
    for (const spots of [[22, 22.4, 22.8, 23, 23.3], [22, NaN, 23, NaN, NaN], [NaN, NaN, NaN, NaN, NaN], [0, 0, 0, 0, 0]]) {
      expect(leafAverage(spots)).toBe(refAvg(spots));
    }
  });
  it("stages offsets rounded to 0.1 (float edges)", () => {
    expect(offsetValue(22.55 - 24.6)).toBe(String(Math.round((22.55 - 24.6) * 10) / 10));
    expect(offsetValue(-1.54)).toBe("-1.5");
    expect(offsetValue(0.05)).toBe("0.1");
    expect(offsetValue(-0.04)).toBe("0");
  });
});
