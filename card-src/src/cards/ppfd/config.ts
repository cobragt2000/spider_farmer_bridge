// YAML config of <ppfd-3d-card> (plus the undocumented
// defaults it read at). Keys are the external contract.
import type { HomeAssistant } from "../../core/hass";
import { EntityIndex } from "../../core/discovery";
import { tag } from "../../core/variant";

export interface PpfdDefaults {
  height_inches?: number;
  plant_height_inches?: number;
  num_plants?: number;
  dimmer_percent?: number;
  photoperiod_hours?: number;
  auto_brightness?: boolean;
  brightness_source?: string;
 // Undocumented, also read:
  plant_layout?: string;
  plant_rows?: number;
  plant_cols?: number;
  plant_margin?: number;
  ppfd_cal?: number;
  ppfd_cal_ref?: unknown;
  plant_positions?: unknown;
}

export interface PpfdCardConfig {
  type: string;
  title?: string;
  card_id?: string;
  panel?: string;
  light_model?: string;
  /** "auto" (follow HA) | "metric" | "imperial". */
  unit_system?: string;
  entities?: { dimmer_percent?: string; height_inches?: string };
  defaults?: PpfdDefaults;
  tent?: { width_ft?: number; length_ft?: number; height_ft?: number };
}

/** A new card id: two PPFD cards never share saved settings. */
export const newCardId = (): string => "ppfd_" + Math.random().toString(36).slice(2, 8);

/** The card-picker stub. */
export function stubConfig(hass?: HomeAssistant): PpfdCardConfig {
  const panel = hass ? EntityIndex.for(hass).alarmPanels()[0] : undefined;
  return {
    type: `custom:${tag("ppfd-3d-card")}`, title: "PPFD Visualizer",
    card_id: newCardId(),
    light_model: "SE4500", unit_system: "auto",
    ...(panel ? { panel } : {}),
    defaults: {
      height_inches: 18, plant_height_inches: 12, num_plants: 2,
      dimmer_percent: 100, photoperiod_hours: 18,
    },
    tent: { width_ft: 2, length_ft: 4, height_ft: 6.5 },
  };
}

/** Metric display? unit_system metric/imperial, else HA's length unit (anything but "mi"). */
export function resolveMetric(unitSystem: string | undefined, hass: HomeAssistant | undefined): boolean {
  const u = String(unitSystem || "auto").toLowerCase();
  if (u === "metric") return true;
  if (u === "imperial") return false;
  const us = hass?.config?.unit_system;
  if (us && us.length) return us.length !== "mi";
  return false;
}
