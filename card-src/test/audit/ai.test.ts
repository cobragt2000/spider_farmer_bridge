// Audit: <spider-ai-card> writes while card_options are reverted (controller offline).
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Driver } from "../harness/driver";
import { st } from "../harness/fake-hass";
import { aiHass } from "../harness/fixtures-ai";
import { load, only } from "./_mount";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

const cfg = { type: "custom:spider-ai-card", panel: "dp1" };
const ALARM = "sensor.sf_dp1_alarm_settings";

/** The controller went offline: HA drops extra_state_attributes, card_options disappears. */
async function goOffline(d: Driver): Promise<void> {
  await d.setHass(d.hass.with({ [ALARM]: st(ALARM, "unavailable", { friendly_name: "SF Display Panel 4E01 Alarm Settings" }) }));
}
const selectIn = (d: Driver, label: string): HTMLSelectElement => {
  const row = d.find(".toggle-row", label, { prefix: true });
  return row.querySelector("select") as HTMLSelectElement;
};
const cardOptionWrites = (d: Driver) => d.hass.calls.filter(([dom, svc]) => dom === "sf" && svc === "set_card_option");

describe("AI card while sensor.sf_<panel>_alarm_settings is unavailable", () => {
  // AUDIT-K2: the store reads ai_outlet_roles live; while the alarm_settings sensor is
  // unavailable (controller offline) the stored roles would read as {} if adopted naively.
  // The card keeps the last known card_options, so an outlet-role Apply writes the full
  // map (the one changed role plus every other stored role), not just the edited one.
  // The backend's learning classifier reads ai_outlet_roles (ai_learn.py).
  it("AUDIT-K2 outlet-role Apply keeps the other stored roles", async () => {
    const roles = { "ac5:outlet_1": "humidifier", "ac10:outlet_3": "heater" };
    const rew = await only("spider-ai-card", cfg,
      () => aiHass({ ai_outlet_roles: JSON.stringify(roles) }),
      async (d) => {
        await goOffline(d);
        await d.tab("Settings");
        await d.click(d.find(".set-collapse-h", "Device roles", { prefix: true }));
        await d.change(selectIn(d, "AC5 · Outlet 1"), "light", ["change"]);
        await d.apply();
      }, cardOptionWrites);
    // The edited role changes; ac10:outlet_3 is preserved.
    expect(JSON.parse(String(rew[0][2].value))).toEqual({ "ac5:outlet_1": "light", "ac10:outlet_3": "heater" });
  });

  // AUDIT-K8: same guarantee for the immediate write of a model collapse: one header
  // tap while offline keeps every other collapsed model of the stored value (a view
  // preference, but it is persisted).
  it("AUDIT-K8 model-collapse tap keeps the other collapsed models", async () => {
    const rew = await only("spider-ai-card", cfg,
      () => aiHass({ ai_closed_models: JSON.stringify({ vpd: true, humidity: true }) }),
      async (d) => {
        await goOffline(d);
        await d.click(d.find(".model-h", "Temperature", { prefix: true }));
      }, cardOptionWrites);
    expect(JSON.parse(String(rew[0][2].value))).toEqual({ vpd: true, humidity: true, temperature: true });
  });
});
