// SE light installations for <spider-light-card> (entity ids from analyse/entity_contract.tsv, "se").
import type { HassEntity, HomeAssistant } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";

export interface SeOpts {
  /** light state */
  on?: boolean;
  /** 0-255 */
  brightness?: number;
  /** select.sf_se1_mode state */
  mode?: string;
  /** sensor.sf_se1_mode state (Linked detection) */
  modeSensor?: string;
  /** multi-period schedule sensor; false = none (legacy fallback) */
  periods?: unknown[] | false;
  /** legacy single-period entities */
  legacy?: boolean;
  /** a second light se2 */
  second?: boolean;
}

export const SE_PERIODS = [
  { enabled: 1, days: [1, 2, 3, 4, 5], start: "06:00", end: "18:00", brightness: 80, fade: 10 },
  { enabled: 1, days: [0, 6], start: "08:00", end: "16:00", brightness: 40, fade: 0 },
];

export function seStates(o: SeOpts = {}): HassEntity[] {
  const on = o.on ?? true;
  const out: HassEntity[] = [
    st("light.sf_se1_light", on ? "on" : "off", { brightness: on ? o.brightness ?? 191 : null, friendly_name: "SF SE5000 7B21 Light" }),
    st("select.sf_se1_mode", o.mode ?? "Manual", { options: ["Manual", "Automatic"] }),
    st("sensor.sf_se1_mode", o.modeSensor ?? o.mode ?? "Manual"),
    st("sensor.sf_se1_brightness", on ? "75" : "0", { unit_of_measurement: "%" }),
    st("sensor.sf_se1_alarm_settings", "0 on", { settings: {}, card_options: {} }),
  ];
  if (o.periods !== false) {
    const periods = o.periods ?? SE_PERIODS;
    out.push(st("sensor.sf_se1_schedule", `${periods.length} period(s)`, { periods }));
  }
  if (o.legacy) {
    out.push(
      st("text.sf_se1_schedule_start", "06:00"),
      st("text.sf_se1_schedule_stop", "unknown"),
      st("number.sf_se1_schedule_brightness", "70", { min: 11, max: 100, step: 1, unit_of_measurement: "%" }),
      st("number.sf_se1_sunrise_sunset_fade", "15", { min: 0, max: 30, step: 1, unit_of_measurement: "min" }),
    );
  }
  if (o.second) {
    out.push(
      st("light.sf_se2_light", "off", { brightness: null }),
      st("select.sf_se2_mode", "Automatic", { options: ["Manual", "Automatic"] }),
    );
  }
  out.push(st("light.kitchen", "on", { brightness: 255 }));
  return out;
}

export function seRegistry(): { entities: HomeAssistant["entities"]; devices: HomeAssistant["devices"] } {
  const entities: NonNullable<HomeAssistant["entities"]> = {};
  for (const e of seStates({ legacy: true, second: true })) {
    const o = e.entity_id.split(".")[1];
    if (o.startsWith("sf_se1_")) entities[e.entity_id] = { entity_id: e.entity_id, device_id: "dev_se1", platform: "sf" };
    if (o.startsWith("sf_se2_")) entities[e.entity_id] = { entity_id: e.entity_id, device_id: "dev_se2", platform: "sf" };
  }
  return {
    entities,
    devices: {
      dev_se1: { id: "dev_se1", name: "SF SE5000 7B21", name_by_user: null, via_device_id: null },
      dev_se2: { id: "dev_se2", name: "SF SE4500 11C0", name_by_user: "Veg light", via_device_id: null },
    },
  };
}

export function seHass(o: SeOpts = {}, language = "en"): FakeHass {
  return makeHass({ states: seStates(o), ...seRegistry(), language });
}
