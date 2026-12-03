// A TentContext over a fake hass, used to exercise the device helpers.
import { TentContext, type TentHost } from "../../../src/cards/tent/context";
import type { HassEntity } from "../../../src/core/hass";
import type { FakeHass } from "../../harness/fake-hass";
import { devicesHass } from "../../harness/fixtures-devices";

export interface Pair {
  ctx: TentContext;
  /** Replace hass (as HA does on every state change). */
  setHass(h: FakeHass): void;
  hass: FakeHass;
}

export interface PairOpts {
  cardOptions?: Record<string, string>;
  patch?: Record<string, HassEntity | null>;
}

export function pair(o: PairOpts = {}): Pair {
  const hass = devicesHass(o.cardOptions ?? {}, o.patch ?? {});
  const host = {
    hass,
    addController() {}, removeController() {}, requestUpdate() {},
    dispatchEvent() { return true; },
    isConnected: true,
    updateComplete: Promise.resolve(true),
  };
  const ctx = new TentContext(host as unknown as TentHost);
  ctx.config = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
  const p: Pair = {
    ctx, hass,
    setHass(h: FakeHass) {
      host.hass = h;
      p.hass = h;
    },
  };
  return p;
}

export const DEVICES = [
  { domain: "light", suffix: "light_1", id: "light.sf_dp1_light_1", label: "Light 1", icon: "mdi:lightbulb" },
  { domain: "light", suffix: "light_2", id: "light.sf_dp1_light_2", label: "Light 2", icon: "mdi:lightbulb" },
  { domain: "fan", suffix: "fan", id: "fan.sf_dp1_fan", label: "Fan", icon: "mdi:fan" },
  { domain: "fan", suffix: "blower", id: "fan.sf_dp1_blower", label: "Blower", icon: "mdi:weather-windy" },
  { domain: "switch", suffix: "heater", id: "switch.sf_dp1_heater", label: "Heater", icon: "mdi:radiator" },
  { domain: "switch", suffix: "humidifier", id: "switch.sf_dp1_humidifier", label: "Humidifier", icon: "mdi:air-humidifier" },
  { domain: "switch", suffix: "dehumidifier", id: "switch.sf_dp1_dehumidifier", label: "Dehumidifier", icon: "mdi:air-humidifier-off" },
];
