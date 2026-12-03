// Which sensor.sf_timelapse_* reports this card's instance: the first one whose tl_id attribute matches, else the legacy
// `entity:` override, else (no tl_id) the bare pre-multi-instance sensor.
//
// Scanning every state on every render is avoided; here the tl_id -> entity map
// is built once per EntityIndex (= once per hass.states object) for all cards.
import { EntityIndex } from "../../core/discovery";
import type { HomeAssistant } from "../../core/hass";
import { ids, isTimelapseSensor } from "../../core/ids";
import type { TimelapseConfig } from "./types";

interface SensorIndex {
  /** tl_id attribute -> first sensor (states order) carrying it. */
  byTlId: Map<unknown, string>;
  /** Every time-lapse sensor id. */
  all: string[];
}

const cache = new WeakMap<EntityIndex, SensorIndex>();

export function timelapseSensors(hass: HomeAssistant): SensorIndex {
  const idx = EntityIndex.for(hass);
  const hit = cache.get(idx);
  if (hit) return hit;
  const byTlId = new Map<unknown, string>();
  const all: string[] = [];
  for (const eid of idx.entityIds) {
    if (!isTimelapseSensor(eid)) continue;
    all.push(eid);
    const tl = hass.states[eid]?.attributes?.tl_id;
    if (tl !== undefined && !byTlId.has(tl)) byTlId.set(tl, eid);
  }
  const out = { byTlId, all };
  cache.set(idx, out);
  return out;
}

/** Entity id of the card's status sensor, or undefined (card not set up yet). */
export function statusEntityId(hass: HomeAssistant | undefined, config: TimelapseConfig): string | undefined {
  if (!hass) return undefined;
  const id = config.tl_id;
  if (id) {
    const eid = timelapseSensors(hass).byTlId.get(id);
    if (eid) return eid;
  }
  if (config.entity && hass.states[config.entity]) return config.entity;
  if (!id && hass.states[ids.timelapseLegacy()]) return ids.timelapseLegacy();
  return undefined;
}
