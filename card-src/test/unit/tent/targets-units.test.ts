// Targets and alarm limits are in Home Assistant's unit; a sensor can be given its own unit there.
import { describe, expect, it } from "vitest";
import { inUnit } from "../../../src/cards/tent/tabs/calibration/leaf";
import { Targets } from "../../../src/cards/tent/targets";
import type { TentContext } from "../../../src/cards/tent/context";
import { toInches } from "../../../src/cards/ppfd/state";

type Ents = Record<string, [state: string, unit?: string]>;
const SETTINGS = (min: number, max: number) => ({ climate: [{ key: "temp", enabled: 1, min, max }] });

function targets(ents: Ents, ha: string | undefined, limits: [number, number], colorSource = "both"): Targets {
  return new Targets({
    panel: "dp1",
    hass: ha ? { config: { unit_system: { temperature: ha } } } : {},
    options: { get: (k: string) => (k === "colorSource" ? colorSource : "") },
    model: { planInfo: () => ({ active: false, stages: [] }) },
    r: { get: (id: string) => (id === "sensor.sf_dp1_alarm_settings" ? { state: "1 on", attributes: { settings: SETTINGS(...limits) } }
      : ents[id] && { state: ents[id][0], attributes: { unit_of_measurement: ents[id][1] } }) },
  } as unknown as TentContext);
}
const env = (temp: string, dead: string, unit: string): Ents => ({
  "binary_sensor.sf_dp1_daytime_schedule": ["on"],
  "number.sf_dp1_env_temp_day": [temp, unit], "number.sf_dp1_env_temp_deadband": [dead, unit],
  "number.sf_dp1_env_humi_day": ["60", "%"], "number.sf_dp1_env_humi_deadband": ["5", "%"],
});

describe("a temperature sensor with its own unit", () => {
  const f = { ...env("77", "1.8", "°F") }, c = { ...env("25", "1", "°C") };
  it("the same unit: nothing is converted", () => {
    const t = targets({ ...f, "sensor.sf_dp1_temperature": ["77", "°F"] }, "°F", [59, 86]);
    expect(t.targetInfo("temperature")).toEqual({ target: 77, dead: 1.8 });
    expect(t.alarmRange("temperature")).toEqual({ lo: 59, hi: 86 });
    expect(t.toLimitUnit("temperature", 77)).toBe(77);
  });
  it("sensor in °C, Home Assistant in °F", () => {
    const t = targets({ ...f, "sensor.sf_dp1_temperature": ["25", "°C"] }, "°F", [59, 86]);
    expect(t.targetInfo("temperature")).toEqual({ target: 25, dead: 1 });
    expect(t.alarmRange("temperature")).toEqual({ lo: 15, hi: 30 });
    expect(t.targetOutOfRange("temperature", 25)).toBeNull();
    expect(t.outOfRange("temp", t.toLimitUnit("temperature", 25))).toBeNull();
    expect(t.outOfRange("temp", t.toLimitUnit("temperature", 31))).toBe("above");
  });
  it("sensor in °F, Home Assistant in °C", () => {
    const t = targets({ ...c, "sensor.sf_dp1_temperature": ["77", "°F"] }, "°C", [15, 30]);
    expect(t.targetInfo("temperature")).toEqual({ target: 77, dead: 1.8 });
    expect(t.alarmRange("temperature")).toEqual({ lo: 59, hi: 86 });
    expect(t.targetOutOfRange("temperature", 77)).toBeNull();
  });
  it("the VPD range stays the same whatever the sensor shows", () => {
    const own = targets({ ...c, "sensor.sf_dp1_temperature": ["77", "°F"] }, "°C", [15, 30]).airVpdRange();
    expect(own).toEqual(targets({ ...c, "sensor.sf_dp1_temperature": ["25", "°C"] }, "°C", [15, 30]).airVpdRange());
    expect(own!.lo).toBeGreaterThan(0.5);
    expect(own!.hi).toBeLessThan(2);
  });
});

it("without target numbers the plan follows Home Assistant's unit", () => {
  expect(targets({}, "°F", [0, 1]).fmtTemp(25)).toBe("77°");
  expect(targets({}, "°C", [0, 1]).fmtTemp(25)).toBe("25°");
});

it("leaf calibration: air temperature in the offset's unit", () => {
  expect(inUnit(25, "°C", "°F")).toBe(77);
  expect(inUnit(77, "°F", "°C")).toBe(25);
  expect(inUnit(77, "°F", "°F")).toBe(77);
});

it("PPFD card: a height sensor in any length unit", () => {
  expect(toInches(45.72, "cm")).toBe(18);
  expect(toInches(0.4572, "m")).toBe(18);
  expect(toInches(457.2, "mm")).toBe(18);
  expect(toInches(1.5, "ft")).toBe(18);
  expect(toInches(18, "in")).toBe(18);
  expect(toInches(18, undefined)).toBe(18);
});
