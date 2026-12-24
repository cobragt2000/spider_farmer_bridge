// YAML config of <spider-tent-3d-card>. Everything about the picture itself (tent size,
// plants, positions …) is edited in the card and kept with the panel's card options.
import { EntityIndex } from "../../core/discovery";
import type { HomeAssistant } from "../../core/hass";
import { tag } from "../../core/variant";

export interface Tent3dConfig {
  type: string;
  title?: string;
  /** Keeps two cards of one panel apart. */
  card_id?: string;
  /** Display panel (or strip) this tent belongs to; default: the first one found. */
  panel?: string;
  /** Exactly these controllers; default: the panel and everything nested under it. */
  slots?: string[];
  /** Strips to add to the automatic choice (the tent card's `outlets`). */
  outlets?: string[];
  /** Height of the 3D view in px (default: by width). */
  height?: number;
  unit_system?: string;
  /** Starting values (same shape as the saved settings). */
  defaults?: unknown;
}

export const newCardId = (): string => "tent3d_" + Math.random().toString(36).slice(2, 8);

export function stubConfig(hass?: HomeAssistant): Tent3dConfig {
  const panel = hass ? EntityIndex.for(hass).panelSlots().sort((a, b) => Number(b.startsWith("dp")) - Number(a.startsWith("dp")))[0] : undefined;
  return { type: `custom:${tag("spider-tent-3d-card")}`, card_id: newCardId(), ...(panel ? { panel } : {}) };
}
