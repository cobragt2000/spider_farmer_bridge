// VPD tab helpers: readings, plan/stage bands, the custom-band stepper and the chip verdict.
import { describe, expect, it } from "vitest";
import {
  bandVerdict, computeReadings, effectiveBand, planBand, planStageName, stageBand, stepCustom,
  type Band, type VpdStage,
} from "../../../src/cards/tent/tabs/vpd/model";
import { st } from "../../harness/fake-hass";
import type { HassEntity } from "../../../src/core/hass";

function readings(states: HassEntity[]): unknown {
  const map = Object.fromEntries(states.map((e) => [e.entity_id, e]));
  const air = map["sensor.sf_dp1_temperature"];
  return computeReadings(
    air ? { state: air.state, unit: air.attributes.unit_of_measurement } : undefined,
    map["sensor.sf_dp1_humidity"],
    map["sensor.sf_dp1_leaf_vpd"]?.state,
  );
}

describe("VPD readings", () => {
  const T = (s: string, unit?: string) => st("sensor.sf_dp1_temperature", s, unit ? { unit_of_measurement: unit } : {});
  const H = (s: string) => st("sensor.sf_dp1_humidity", s);
  const L = (s: string) => st("sensor.sf_dp1_leaf_vpd", s);
  const cases: [string, HassEntity[]][] = [
    ["°C with leaf sensor", [T("24.6", "°C"), H("58.2"), L("1.05")]],
    ["°C without leaf sensor", [T("24.6", "°C"), H("58.2")]],
    ["leaf sensor unavailable", [T("24.6", "°C"), H("58.2"), L("unavailable")]],
    ["°F with leaf sensor", [T("77", "°F"), H("62"), L("0.9")]],
    ["°F without leaf sensor", [T("80.5", "°F"), H("45")]],
    ["no unit (defaults to °C)", [T("22"), H("70"), L("0.4")]],
    ["negative leaf VPD", [T("18", "°C"), H("95"), L("-0.3")]],
    ["very dry", [T("35", "°C"), H("10"), L("4.1")]],
    ["temperature unavailable", [T("unavailable", "°C"), H("58")]],
    ["humidity missing", [T("24", "°C")]],
    ["temperature missing", [H("58")]],
  ];
  for (const [name, states] of cases) {
    it(name, () => {
      expect(readings(states)).toMatchSnapshot();
    });
  }
});

describe("VPD bands", () => {
  const stages: VpdStage[] = ["prop", "veg", "flower", "custom"];
  const plans: (Record<string, unknown> | null)[] = [
    null, {}, { name: "Seedling" }, { name: "Clone" }, { name: "Germination" }, { name: "Propagation" },
    { name: "Veg week 2" }, { name: "Flowering" }, { name: "Late bloom" }, { name: "Fruiting" }, { name: "Drying" },
    { name: "Something else" }, { stageName: "VEGETATIVE" }, { stageName: "flush" }, { name: 3 },
  ];
  const custom: Band = [0.95, 1.35];
  for (const plan of plans) {
    for (const planSource of [false, true]) {
      for (const stage of stages) {
        it(`${JSON.stringify(plan)} planSource=${planSource} stage=${stage}`, () => {
          expect(effectiveBand(planSource, planBand(plan), stage, custom)).toMatchSnapshot();
          expect(planBand(plan)).toMatchSnapshot();
          expect(planStageName(plan)).toMatchSnapshot();
        });
      }
    }
  }
  it("no plan means no plan band, and a known stage has a fixed band", () => {
    expect(planBand(null)).toBeNull();
    expect(stageBand("veg", [1, 2])).toEqual([0.8, 1.2]);
  });
});

describe("custom band stepper", () => {
  // Reference formula for the stepper: 0.05 steps, clamped to 0.2–2.0, the two
  // edges kept ≥ 0.1 apart, rounded to 2 decimals.
  const ref = (c: Band, dir: -1 | 1, idx: 0 | 1): Band => {
    const n: Band = [c[0], c[1]];
    if (idx === 0) n[0] = Math.min(n[1] - 0.1, Math.max(0.2, n[0] + dir * 0.05));
    else n[1] = Math.max(n[0] + 0.1, Math.min(2.0, n[1] + dir * 0.05));
    return [Math.round(n[0] * 100) / 100, Math.round(n[1] * 100) / 100];
  };
  it("walks every edge against the reference formula", () => {
    let c: Band = [1.0, 1.4];
    const seq: [-1 | 1, 0 | 1][] = [];
    for (let i = 0; i < 30; i++) seq.push([1, 0]);
    for (let i = 0; i < 30; i++) seq.push([-1, 1]);
    for (let i = 0; i < 40; i++) seq.push([-1, 0]);
    for (let i = 0; i < 50; i++) seq.push([1, 1]);
    for (const [dir, idx] of seq) {
      const next = stepCustom(c, dir, idx);
      expect(next).toEqual(ref(c, dir, idx));
      c = next;
    }
    expect(c[0]).toBeGreaterThanOrEqual(0.2);
    expect(c[1]).toBeLessThanOrEqual(2.0);
  });
  it("serialises as JSON of the rounded pair", () => {
    expect(JSON.stringify(stepCustom([1, 1.4], 1, 1))).toBe("[1,1.45]");
  });
});

describe("chip verdict", () => {
  it("in-range at the edges, above / below outside them", () => {
    const band: Band = [0.8, 1.2];
    expect(bandVerdict(0.8, band)).toBe("in");
    expect(bandVerdict(1.2, band)).toBe("in");
    expect(bandVerdict(1.21, band)).toBe("above");
    expect(bandVerdict(0.79, band)).toBe("below");
  });
});
