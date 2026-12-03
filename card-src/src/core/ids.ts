// The ONE place that builds Spider Farmer entity ids.
//
// The cards find entities by the entity_id patterns the integration creates
// (`<domain>.sf_<slot>_<suffix>`). Every other
// module calls these helpers instead of writing "sensor.sf_…" strings, so a later
// switch to registry-based lookup only has to change this file.
// (test/unit/ids-guard.test.ts fails if an id template appears anywhere else.)
//
// Why not hass.entities: HA's display registry does not carry unique_id, and the
// "entity exists" is decided from hass.states. Registry lookups are used
// only where needed (device_id / via_device for nesting and
// device names, see discovery.ts).
//
// The object-id prefix "sf_" is ENTITY_PREFIX + "_" (core/variant.ts): a
// parallel-test variant's entities are "<prefix>_<slot>_<suffix>".

import { ENTITY_PREFIX } from "./variant";

/** Object-id prefix of every entity of the integration ("sf_"). */
export const OBJECT_PREFIX = `${ENTITY_PREFIX}_`;
const P = OBJECT_PREFIX;

export type Domain =
  | "sensor" | "binary_sensor" | "switch" | "number" | "select" | "text"
  | "light" | "fan" | "button";

/** Object id ("sf_dp1_temperature") of an entity id. */
export function objectId(entityId: string): string {
  return entityId.split(".")[1] ?? "";
}
export function domainOf(entityId: string): string {
  return entityId.split(".")[0] ?? "";
}

/** Device slots of panels / strips: dp1…, ac5, ac10, st1… (/^sf_(dp\d+|ac5|ac10|st\d+)_/) */
export const SLOT_RE = new RegExp(`^${P}(dp\\d+|ac5|ac10|st\\d+)_`);
/** SE light slots: light.sf_se1_light (/^sf_(se\d+)_light$/) */
export const SE_LIGHT_RE = new RegExp(`^${P}(se\\d+)_light$`);

/** `<domain>.sf_<slot>_<suffix>` — the generic builder. */
export function sfId(domain: Domain, slot: string, suffix: string): string {
  return `${domain}.${P}${slot}_${suffix}`;
}

/** Object-id prefix of a slot ("sf_dp1_"). */
export function slotPrefix(slot: string): string {
  return `${P}${slot}_`;
}

export const ids = {
 // Panel-level sensors the cards rely on.
  alarmSettings: (p: string) => sfId("sensor", p, "alarm_settings"),
  alarms: (p: string) => sfId("sensor", p, "alarms"),
  plan: (p: string) => sfId("sensor", p, "plan"),
  planEnabled: (p: string) => sfId("switch", p, "plan_enabled"),
  aiConfidence: (p: string) => sfId("sensor", p, "ai_confidence"),
  temperature: (p: string) => sfId("sensor", p, "temperature"),
  humidity: (p: string) => sfId("sensor", p, "humidity"),
  vpd: (p: string) => sfId("sensor", p, "vpd"),
  leafVpd: (p: string) => sfId("sensor", p, "leaf_vpd"),
  ppfd: (p: string) => sfId("sensor", p, "ppfd"),
  power: (p: string) => sfId("sensor", p, "power"),
  indicatorLight: (p: string) => sfId("switch", p, "indicator_light"),
  dehumidifier: (p: string) => sfId("switch", p, "dehumidifier"),
  envTempDay: (p: string) => sfId("number", p, "env_temp_day"),
  calAirTemp: (p: string) => sfId("number", p, "cal_air_temp"),
  sensorCleaning: (p: string) => sfId("binary_sensor", p, "sensor_cleaning"),
  sensorCleaningTime: (p: string) => sfId("sensor", p, "sensor_cleaning_time"),
  sensorCleaningPhase: (p: string) => sfId("sensor", p, "sensor_cleaning_phase"),
  isDayEnvTarget: (p: string) => sfId("sensor", p, "is_day_env_target"),
  light1: (p: string) => sfId("light", p, "light_1"),

 // Outlets (on the strip's own slot).
  outletSwitch: (slot: string, n: number) => sfId("switch", slot, `outlet_${n}`),
  outletMode: (slot: string, n: number) => sfId("select", slot, `outlet_${n}_mode`),
  outletField: (domain: Domain, slot: string, n: number, field: string) =>
    sfId(domain, slot, `outlet_${n}_${field}`),

 // Soil probes: sensor.sf_<panel>_<soilN>_<metric>, calibration numbers, substrate.
  soil: (p: string, probe: string, metric: string) => sfId("sensor", p, `${probe}_${metric}`),
  soilCal: (p: string, probe: string, field: string) => sfId("number", p, `${probe}_${field}`),
  soilSubstrate: (p: string, probe: string) => sfId("select", p, `${probe}_substrate`),

 // SE light (spider-light-card): light.sf_<se>_light and its schedule siblings.
  seLight: (se: string) => sfId("light", se, "light"),

 // Time-lapse instances: sensor.sf_timelapse_<slug>; the bare legacy sensor.
  timelapseSensor: (slug: string) => `sensor.${P}timelapse_${slug}`,
  timelapseLegacy: () => `sensor.${P}timelapse`,
} as const;

/** True for any Spider Farmer entity id of the given domain ("number.sf_…"). */
export function isSfEntity(entityId: string, domain?: Domain): boolean {
  const [d, o] = entityId.split(".");
  return (!domain || d === domain) && !!o && o.startsWith(P);
}

/** True for a time-lapse instance sensor id. */
export function isTimelapseSensor(entityId: string): boolean {
  return entityId.startsWith(`sensor.${P}timelapse_`) || entityId === `sensor.${P}timelapse`;
}

/** Regex over object ids: sf_<panel>_<soilN>_<metric> (metric alternation allowed). */
export function soilObjectRe(panel: string, metric: string): RegExp {
  return new RegExp(`^${P}${panel}_(soil\\d+)_${metric}$`);
}

/** A panel light: light.sf_<panel>_light_<n> (PPFD card photoperiod source). */
export const PANEL_LIGHT_RE = new RegExp(`^light\\.${P}(.+)_(light_\\d+)$`);

/** Outlet switch id: switch.sf_<slot>_outlet_<n> (used to recognise outlet toggles). */
export const OUTLET_SWITCH_RE = new RegExp(`^switch\\.${P}(.+)_outlet_(\\d+)$`);
