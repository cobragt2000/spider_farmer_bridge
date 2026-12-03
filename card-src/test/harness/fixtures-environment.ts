// Environment / Planting Plan fixtures: the dp1 panel of fixtures.ts with a
// planting plan (three stages, progress) running or stopped, optionally in °F.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates } from "./fixtures";

/** Stage date code as the controller sends it: ((y*12+m+494344) << 8) | d. */
export const planCode = (y: number, m: number, d: number): number => ((y * 12 + m + 494344) << 8) | d;
const epoch = (y: number, m: number, d: number, h: number, mi: number) => Date.UTC(y, m - 1, d, h, mi) / 1000;

/** Three stages in °C as the plan sensor publishes them (stage 2 is running). */
export function planStages(): Record<string, unknown>[] {
  return [
    {
      stageId: 11, label: "Seedling", start: planCode(2026, 10, 1), end: planCode(2026, 10, 20),
      temp_day: 24, temp_night: 22, temp_dz: 2, humi_day: 70, humi_night: 65, humi_dz: 5,
      co2_day: 600, co2_night: 400, co2_dz: 100, alarm: epoch(2026, 10, 1, 8, 30),
      light1: {
        mode: "Time Slot", go_dark: 0, turn_off: 0, ts_start: "06:00", ts_stop: "00:00", ts_bri: 60, ts_fade: 10,
        ppfd_target: 300, ppfd_start: "06:00", ppfd_stop: "00:00", ppfd_fade: 0, ppfd_min: 11, ppfd_max: 100,
      },
      light2: null,
    },
    {
      stageId: 12, label: "Veg", start: planCode(2026, 10, 21), end: planCode(2026, 12, 10),
      temp_day: 26.5, temp_night: 21, temp_dz: 1.5, humi_day: 60, humi_night: 55, humi_dz: 5,
      co2_day: 900, co2_night: 500, co2_dz: 100, alarm: epoch(2026, 10, 21, 12, 0),
      light1: {
        mode: "PPFD", go_dark: 35, turn_off: 40, ts_start: "05:00", ts_stop: "23:00", ts_bri: 100, ts_fade: 0,
        ppfd_target: 650, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 30, ppfd_min: 20, ppfd_max: 100,
      },
      light2: {
        mode: "Time Slot", go_dark: 0, turn_off: 0, ts_start: "05:00", ts_stop: "23:00", ts_bri: 80, ts_fade: 15,
        ppfd_target: 300, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 0, ppfd_min: 11, ppfd_max: 100,
      },
    },
    {
      stageId: 13, label: "Flower", start: planCode(2026, 12, 11), end: planCode(2027, 2, 15),
      temp_day: 25, temp_night: 20, temp_dz: 2, humi_day: 50, humi_night: 45, humi_dz: 5,
      co2_day: 1000, co2_night: 400, co2_dz: 200, alarm: null,
      light1: {
        mode: "Manual", go_dark: 0, turn_off: 0, ts_start: "05:00", ts_stop: "17:00", ts_bri: 0, ts_fade: 0,
        ppfd_target: 0, ppfd_start: "05:00", ppfd_stop: "17:00", ppfd_fade: 0, ppfd_min: 0, ppfd_max: 0,
      },
      light2: null,
    },
  ];
}

export interface PlanFixture {
  /** Plan running (sensor active, switch on). Default true. */
  active?: boolean;
  /** Stages on the sensor (default planStages()). */
  stages?: Record<string, unknown>[];
  /** Temperature targets in °F (number units, ranges). */
  fahrenheit?: boolean;
  cardOptions?: Record<string, string>;
}

/** The plan sensor + switch for a given state (use with hass.with()). */
export function planEntities(active: boolean, stages = planStages()): Record<string, HassEntity> {
  return {
    "sensor.sf_dp1_plan": st("sensor.sf_dp1_plan", active ? "active" : "inactive", {
      active, stages,
      progress: active ? { running: true, stageId: 12, totalDays: 138, planted: 51, remain: 87, progress: 37 } : {},
    }),
    "switch.sf_dp1_plan_enabled": st("switch.sf_dp1_plan_enabled", active ? "on" : "off"),
  };
}

export function planStates(f: PlanFixture = {}): HassEntity[] {
  const out = [...panelStates(f.cardOptions), ...Object.values(planEntities(f.active ?? true, f.stages))];
  if (f.fahrenheit) {
    const n = (id: string, state: string, min: number, max: number, step: number) =>
      st(id, state, { min, max, step, unit_of_measurement: "°F" });
    out.push(
      st("sensor.sf_dp1_temperature", "76.3", { unit_of_measurement: "°F", device_class: "temperature" }),
      n("number.sf_dp1_env_temp_day", "79", 50, 104, 1),
      n("number.sf_dp1_env_temp_night", "70", 50, 104, 1),
      n("number.sf_dp1_env_temp_deadband", "2", 0, 9, 1),
    );
  }
  return out;
}

export function planHass(f: PlanFixture = {}): FakeHass {
  return makeHass({ states: planStates(f), ...panelRegistry() });
}

/** "My templates" as stored in card_options (one two-stage template). */
export function storedTemplates(): string {
  const light = {
    mode: "Time Slot", ts_start: "05:00", ts_stop: "23:00", ts_bri: 100, ts_fade: 0,
    ppfd_target: 300, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 0,
    ppfd_min: 11, ppfd_max: 100, go_dark: "0", turn_off: "0",
  };
  const stage = (label: string, start: string, end: string, tDay: number | string) => ({
    stageId: null, label, start, end, alarm: "",
    temp_day: tDay, temp_night: 20, temp_dz: 1, humi_day: 65, humi_night: "60", humi_dz: 5,
    co2_day: "", co2_night: "", co2_dz: "", light1: light, light2: null,
  });
  return JSON.stringify([
    { name: "Autoflower", stages: [stage("Early", "2026-12-01", "2026-12-20", 25), stage("Late", "2026-12-21", "2027-01-31", "24")] },
    { name: "Quick", stages: [stage("Only", "", "", 26)] },
  ]);
}
