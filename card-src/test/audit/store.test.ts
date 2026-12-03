// Audit: core/settings/store.ts (OptionsStore) handling of card_options
// (live read from the alarm_settings sensor + localStorage first-paint cache).
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { load, only } from "./_mount";
import { st } from "../harness/fake-hass";
import { panelHass } from "../harness/fixtures";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; localStorage.clear(); });

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const SAVED = {
  colors: "tile", show_trend: "1", outlets_log: "1", device_log: "1", vpd_graph: "1",
  timelapse_tab: "1", ai_tab: "1", layout_mode: "unified", hidden_tiles: "co2",
};

describe("card_options store", () => {
  // AUDIT-K5: the first-paint blob sf-colors-<panel> is refreshed from the server's
  // card_options when they are adopted, so a browser that just loaded the panel gets a
  // cache reflecting the stored settings (mode, trend arrows, outlets log …).
  it("refreshes the localStorage first-paint cache from the server values (AUDIT-K5)", async () => {
    const r = await only(TENT, cfg, () => panelHass(SAVED), async () => {},
      () => JSON.parse(localStorage.getItem("sf-colors-dp1") ?? "null"));
    expect(r).toMatchObject({ mode: "tile", showTrend: true, showOutletsLog: true });
  });

  // AUDIT-K1: card_options is read live from the alarm_settings sensor. When the
  // controller goes offline that sensor becomes "unavailable" and HA drops its extra
  // attributes, but the card keeps the values it last knew, so the tabs built from
  // card_options (Outlets Log, Device Log, Time-lapse, VPD, Climate AI) stay put until
  // the device returns.
  it("keeps the user's settings while the panel is offline (AUDIT-K1)", async () => {
    const r = await only(TENT, cfg, () => panelHass(SAVED), async (d) => {
      await d.setHass(d.hass.with({
        "sensor.sf_dp1_alarm_settings": st("sensor.sf_dp1_alarm_settings", "unavailable",
          { friendly_name: "SF Display Panel 4E01 Alarm Settings" }),
      }));
    }, (d) => d.texts(".tab"));
    expect(r).toContain("Time-lapse");
  });
});
