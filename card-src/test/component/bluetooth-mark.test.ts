// The Bluetooth mark: shown by every card of a device while it is connected over Bluetooth.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mount, unmountAll, type Driver } from "../harness/driver";
import { st, type FakeHass } from "../harness/fake-hass";
import { panelHass } from "../harness/fixtures";
import { aiHass } from "../harness/fixtures-ai";
import { seHass } from "../harness/fixtures-light";

beforeAll(async () => {
  await import("../../src/index");
});
afterEach(() => { unmountAll(); localStorage.clear(); });

const ALARM = "sensor.sf_dp1_alarm_settings";
/** dp1 as the integration reports it: over Bluetooth the device itself says its Wi-Fi is off. */
const link = (h: FakeHass, bluetooth: boolean, opts: Record<string, string> = {}) => h.with({
  [ALARM]: st(ALARM, "3 on", {
    ...h.states[ALARM]?.attributes, wifi_online: !bluetooth, bluetooth_online: bluetooth,
    card_options: { ...(h.states[ALARM]?.attributes.card_options as object), ...opts },
  }),
});
const marks = (d: Driver) => d.all(".bt-mark").map((e) => e.getAttribute("title"));
const TEXT = ["Connected over Bluetooth, no Wi-Fi"];

describe("Bluetooth mark", () => {
  it("tent card: shown and gone again, also without the connection info", async () => {
    const d = await mount("spider-farmer-card", { type: "custom:spider-farmer-card", panel: "dp1" }, link(panelHass(), false));
    expect(marks(d)).toEqual([]);
    await d.setHass(link(d.hass, true));
    expect(marks(d)).toEqual(TEXT);
    expect(d.all(".conn-st")).toHaveLength(0);
    await d.setHass(link(d.hass, false));
    expect(marks(d)).toEqual([]);
  });

  it("tent card: online with the mark instead of the Wi-Fi bars", async () => {
    const d = await mount("spider-farmer-card", { type: "custom:spider-farmer-card", panel: "dp1" }, link(panelHass(), true, { show_conn: "1" }));
    expect(d.texts(".conn-st")).toEqual(["Online"]);
    expect(marks(d)).toEqual(TEXT);
    expect(d.all(".conn svg")).toHaveLength(0);
    for (const [rssi, bars] of [[-60, 4], [-70, 3], [-80, 2], [-89, 1]]) {
      const on = d.hass.states[ALARM];
      await d.setHass(d.hass.with({ [ALARM]: st(ALARM, "3 on", { ...on.attributes, bluetooth_rssi: rssi }) }));
      expect(marks(d)).toEqual(TEXT);
      expect(d.all(".conn > *").map((e) => e.classList[0])).toEqual(["conn-st", "bt-mark", "bt-bars"]);
      expect(d.all(".bt-bars rect").filter((r) => r.getAttribute("fill") === "#4a9eff"), String(rssi)).toHaveLength(bars);
      expect(d.root.querySelector(".bt-bars")!.getAttribute("aria-label")).toContain(`${rssi} dBm`);
    }
    await d.setHass(link(d.hass, false, { show_conn: "1" }));
    expect(d.all(".bt-bars")).toHaveLength(0);
    expect(marks(d)).toEqual([]);
    expect(d.all(".conn svg")).toHaveLength(1);
  });

  it("light card", async () => {
    const h = seHass(), id = "light.sf_se1_light", light = h.states[id];
    const d = await mount("spider-light-card", { type: "custom:spider-light-card", light: "se1" }, h);
    expect(marks(d)).toEqual([]);
    await d.setHass(h.with({ [id]: st(id, light.state, { ...light.attributes, bluetooth_online: true }) }));
    expect(marks(d)).toEqual(TEXT);
  });

  it("AI and 3D card", async () => {
    for (const [name, hass] of [["spider-ai-card", aiHass()], ["spider-tent-3d-card", panelHass()]] as const) {
      const d = await mount(name, { type: `custom:${name}`, panel: "dp1" }, link(hass, false));
      expect(marks(d), name).toEqual([]);
      await d.setHass(link(d.hass, true));
      expect(marks(d), name).toEqual(TEXT);
    }
  });
});
