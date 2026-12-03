// Alerts tab: pure helpers over the controller's alarm block
// (sensor.<panel>_alarm_settings → attributes.settings =
// { climate: Metric[], substrate: Metric[], other: Flag[] }, see the backend's
// decode_alarm_settings). Baseline.

import type { AlarmSettings } from "../../targets";

export type AlarmGroup = "climate" | "substrate" | "other";

/** One threshold row as the backend publishes it. */
export interface AlarmRow {
  key?: string;
  label?: string;
  unit?: string;
  /** "range" = min + max, "max" = max only, "bool" = on/off only. */
  kind?: string;
  step?: number | string;
  min?: number;
  max?: number;
  enabled?: number | boolean;
  [k: string]: unknown;
}

/** Rows of one group (missing / malformed group = none). */
export function groupRows(s: AlarmSettings, grp: AlarmGroup): AlarmRow[] {
  const v = s[grp];
  return Array.isArray(v) ? (v as AlarmRow[]) : [];
}

/** Dropdown bounds per metric (the alarm block carries values, not their valid range). */
export function alertBounds(key: string | undefined, celsius: boolean): [number, number] {
  switch (key) {
    case "temp": case "tempSoil": return celsius ? [0, 50] : [32, 122];
    case "humi": case "humiSoil": return [0, 100];
    case "vpd": return [0, 6];
    case "co2": return [0, 5000];
    case "ppfd": return [0, 4000]; // app PPFD alarm max tops out at 4000
    case "ECSoil": return [0, 10];
    default: return [0, 100];
  }
}

/** Upper end of the Min picker: the app keeps PPFD's Min 100 below the Max ceiling. */
export function minPickerTop(key: string | undefined, lo: number, hi: number): number {
  return key === "ppfd" ? Math.max(lo, hi - 100) : hi;
}

/** HA's temperature unit; the backend decodes alarm temperatures into it. */
export function tempUnit(hass: { config?: { unit_system?: { temperature?: string } } } | undefined): string {
  return hass?.config?.unit_system?.temperature || "°F";
}

/** Deep copy of the settings with one edit applied (the draft is always a fresh object). */
export function editSettings(base: AlarmSettings, fn: (s: AlarmSettings) => void): AlarmSettings {
  const copy = JSON.parse(JSON.stringify(base)) as AlarmSettings;
  fn(copy);
  return copy;
}

/** Flip a row's enabled flag the way the backend expects it (1 / 0). */
export function toggleEnabled(row: AlarmRow): void {
  row.enabled = row.enabled ? 0 : 1;
}
