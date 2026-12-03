// The dp1 panel of fixtures.ts plus the device entities the device pops edit
// (schedules, cycles, gears, run modes, PPFD settings, level sensors …).
// `patch` replaces or removes entities by id.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";
import { panelRegistry, panelStates } from "./fixtures";

const p = "sf_dp1_";
const num = (id: string, state: string, min: number, max: number, step = 1, unit = "") =>
  st(id, state, { min, max, step, unit_of_measurement: unit });
const sel = (id: string, state: string, options: string[]) => st(id, state, { options });
export const RUN_MODES = ["Prioritize Temperature", "Prioritize Humidity", "Temperature only", "Humidity only", "Temperature & Humidity"];
const levels = (n: number) => ["Automatic", ...Array.from({ length: n }, (_, i) => String(i + 1))];

function extras(): HassEntity[] {
  return [
    // Light 1: level sensor, PPFD mode settings, temperature thresholds
    st(`sensor.${p}light_1_brightness`, "75", { unit_of_measurement: "%" }),
    st(`text.${p}light_1_ppfd_start`, "06:00"),
    st(`text.${p}light_1_ppfd_stop`, "00:00"),
    num(`number.${p}light_1_ppfd_fade`, "15", 0, 60, 1, "min"),
    num(`number.${p}light_1_ppfd_min`, "30", 11, 100, 1, "%"),
    num(`number.${p}light_1_ppfd_max`, "100", 11, 100, 1, "%"),
    num(`number.${p}light_1_go_dark`, "0", 0, 50, 1, "°C"),
    num(`number.${p}light_1_turn_off`, "0", 0, 50, 1, "°C"),
    // Fan
    st(`sensor.${p}fan_speed`, "40", { unit_of_measurement: "%" }),
    num(`number.${p}fan_oscillation`, "3", 0, 10),
    num(`number.${p}fan_schedule_gear`, "4", 0, 10),
    num(`number.${p}fan_standby_speed`, "2", 0, 10),
    st(`switch.${p}fan_natural_wind`, "off"),
    sel(`select.${p}fan_run_mode`, "Temperature only", RUN_MODES),
    st(`text.${p}fan_schedule_start`, "08:00"),
    st(`text.${p}fan_schedule_stop`, "20:00"),
    st(`text.${p}fan_cycle_start`, "08:00"),
    st(`text.${p}fan_cycle_run`, "00:15:00"),
    st(`text.${p}fan_cycle_off`, "00:45:00"),
    num(`number.${p}fan_cycle_times`, "0", 0, 99),
    // Blower
    st(`sensor.${p}blower_speed`, "60", { unit_of_measurement: "%" }),
    sel(`select.${p}blower_run_mode`, "Prioritize Humidity", RUN_MODES),
    st(`switch.${p}blower_close_co2`, "off"),
    st(`text.${p}blower_schedule_start`, "07:00"),
    st(`text.${p}blower_schedule_stop`, "21:30"),
    // Heater
    num(`number.${p}heater_level`, "3", 1, 10),
    sel(`select.${p}heater_gear`, "Automatic", levels(10)),
    st(`sensor.${p}heater_status`, "OK"),
    st(`text.${p}heater_schedule_start`, "05:00"),
    st(`text.${p}heater_schedule_stop`, "09:00"),
    st(`text.${p}heater_cycle_start`, "00:00"),
    st(`text.${p}heater_cycle_run`, "00:10:00"),
    st(`text.${p}heater_cycle_off`, "00:20:00"),
    num(`number.${p}heater_cycle_times`, "0", 0, 99),
    // Humidifier
    num(`number.${p}humidifier_level`, "2", 1, 4),
    st(`sensor.${p}humidifier_level`, "0"),
    sel(`select.${p}humidifier_gear`, "2", levels(4)),
    // Dehumidifier (real mode set: Humidity is its auto mode)
    sel(`select.${p}dehumidifier_mode_set`, "Humidity", ["Manual", "Time Slot", "Cycle", "Humidity"]),
    sel(`select.${p}dehumidifier_level`, "High", ["Low", "High"]),
    sel(`select.${p}dehumidifier_gear`, "High", ["Low", "High"]),
    st(`sensor.${p}dehumidifier_tank`, "OK"),
    st(`text.${p}dehumidifier_schedule_start`, "10:00"),
    st(`text.${p}dehumidifier_schedule_stop`, "18:00"),
  ];
}

export function devicesStates(cardOptions: Record<string, string> = {}, patch: Record<string, HassEntity | null> = {}): HassEntity[] {
  const map = new Map<string, HassEntity>();
  for (const e of [...panelStates(cardOptions), ...extras()]) map.set(e.entity_id, e);
  for (const [id, e] of Object.entries(patch)) {
    if (e === null) map.delete(id);
    else map.set(id, e);
  }
  return [...map.values()];
}

export function devicesHass(
  cardOptions: Record<string, string> = {}, patch: Record<string, HassEntity | null> = {}, language = "en",
): FakeHass {
  return makeHass({ states: devicesStates(cardOptions, patch), ...panelRegistry(), language });
}

/** The panel's alarm_settings sensor with the given card_options (to echo a written option). */
export function alarmSettings(cardOptions: Record<string, string>): HassEntity {
  const base = panelStates(cardOptions).find((e) => e.entity_id === `sensor.${p}alarm_settings`);
  return base as HassEntity;
}

/** A mode select of dp1 with the usual options. */
export function modeSel(suffix: string, state: string, options: string[]): HassEntity {
  return sel(`select.${p}${suffix}`, state, options);
}
export { st };
