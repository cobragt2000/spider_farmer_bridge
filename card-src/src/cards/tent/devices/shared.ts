// What the device tile / pop renderers share: the feature's state seen through a
// narrow interface, the "domain:suffix" key and small id helpers.

import { objectId, slotPrefix } from "../../../core/ids";
import type { TentContext } from "../context";
import type { Device } from "../model";
import type { DehumCooldown } from "./cooldown";
import type { QuickToggles } from "./quick";

export type Dev = Device;

/** The DevicesFeature as the renderers see it. */
export interface DevHost {
  readonly ctx: TentContext;
  readonly cooldown: DehumCooldown;
  readonly quick: QuickToggles;
 /** "domain:suffix" of the device whose controls are open. */
  readonly openKey: string | null;
 /** "domain:suffix" of the device whose level graph is open. */
  readonly graphKey: string | null;
 /** Open/close a device pop; abandons uncommitted edits. */
  toggleDevice(key: string | null): void;
  /** Chart icon: open/close the level history graph. */
  toggleGraph(key: string): void;
}

export const devKey = (d: { domain: string; suffix: string }): string => `${d.domain}:${d.suffix}`;

/** Device suffix of a panel entity id: "fan.sf_dp1_fan" -> "fan". */
export function suffixOf(ctx: TentContext, id: string): string {
  return objectId(id).replace(slotPrefix(ctx.panel), "");
}

/**
 * The numeric level sensor behind a device tile (light brightness %, fan/blower
 * speed, heater/humidifier level), only when it exists — the chart icon hides
 * otherwise. The dehumidifier (Low/High text) has none.
 */
export function deviceLevelSensor(ctx: TentContext, suffix: string): { eid: string; word: string } | null {
  let sub: string;
  let word: string;
  if (suffix.startsWith("light")) { sub = `${suffix}_brightness`; word = "Brightness"; }
  else if (suffix === "fan") { sub = "fan_speed"; word = "Speed"; }
  else if (suffix === "blower") { sub = "blower_speed"; word = "Speed"; }
  else if (suffix === "heater") { sub = "heater_level"; word = "Level"; }
  else if (suffix === "humidifier") { sub = "humidifier_level"; word = "Level"; }
  else return null;
  const eid = ctx.model.eid("sensor", sub);
  return ctx.r.get(eid) ? { eid, word } : null;
}

/** A device's current mode, honouring an optimistic pick; "" without a mode select. */
export function deviceMode(ctx: TentContext, d: { domain: string; suffix: string }): string {
  const id = ctx.model.deviceModeSelectId(d);
  return ctx.r.get(id) ? ctx.staging.modeOf(id) : "";
}
