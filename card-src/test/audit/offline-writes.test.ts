// Audit: WRITES built from reverted card_options.
// When the controller goes offline, sensor.sf_<panel>_alarm_settings turns
// "unavailable" and HA drops its attributes, so card_options disappears. The card
// follows the server live and falls back to defaults (generic revert pinned in
// store.test.ts as AUDIT-K1/K5). Here: user actions in that state that WRITE
// default-based values over the stored ones, and the values that must survive.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { load, mount, only } from "./_mount";
import type { Driver } from "../harness/driver";
import { st, type Call } from "../harness/fake-hass";
import { panelHass } from "../harness/fixtures";
import { planHass, storedTemplates } from "../harness/fixtures-environment";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const AS = "sensor.sf_dp1_alarm_settings";
const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The controller drops offline: alarm_settings unavailable, attributes gone. */
async function goOffline(d: Driver): Promise<void> {
  await d.setHass(d.hass.with({ [AS]: st(AS, "unavailable", { friendly_name: "SF Display Panel 4E01 Alarm Settings" }) }));
}
const cardOption = (calls: Call[], key: string) =>
  calls.filter((c) => c[1] === "set_card_option" && c[2].key === key).map((c) => c[2].value);

describe("writes based on reverted card_options (controller offline)", () => {
  // AUDIT-K4: rearrange Apply rewrites tile_order / hidden_tiles from defaults.
  it("Rearrange → hide one tile → Apply keeps the stored order and hidden tiles", async () => {
    const order = JSON.stringify({ params: ["co2", "temperature", "humidity"], devices: [], outlets: [], all: [] });
    const hass = () => panelHass({ custom_layout: "1", tile_order: order, hidden_tiles: "ppfd" });
    const r = await only(TENT, cfg, hass, async (d) => {
      await goOffline(d);
      await d.tab("Settings");
      await d.section("Layout");
      if (!d.has("button.seg", "Rearrange / Hide Tiles")) await d.toggle("Custom layout");
      await d.click(d.find("button.seg", "Rearrange / Hide Tiles"));
      // Hide the soil-EC tile (by id-independent label), then Apply.
      const wrap = d.all(".rwrap").find((w) => norm(w.querySelector(".tile-label")).startsWith("Soil EC"))!;
      await d.click(wrap.querySelector(".rhide")!);
      await d.apply();
    });
    // The stored order is kept (co2 first) and "ppfd" stays hidden; the newly hidden
    // soil-EC tile is added to that list rather than replacing it.
    expect(cardOption(r, "hidden_tiles")[0]).toContain("ppfd");
    expect(JSON.parse(String(cardOption(r, "tile_order")[0])).params[0]).toBe("co2");
  });

  // AUDIT-K9: VPD custom band stepped from the default [1.0, 1.4].
  it("VPD custom band step starts from the stored band, not the default", async () => {
    const hass = () => {
      // This browser applied settings before: the first-paint blob knows the VPD tab is on.
      localStorage.setItem("sf-colors-dp1", JSON.stringify({ showVpd: true }));
      return panelHass({ vpd_graph: "1", vpd_stage: "custom", vpd_custom: "[0.6,0.9]" });
    };
    const r = await only(TENT, cfg, hass, async (d) => {
      await goOffline(d);
      await d.tab("VPD");
      if (!d.all("b").some((e) => norm(e) === "+")) await d.click(d.find("button", "⚙ Custom"));
      const plus = d.all("b").filter((e) => norm(e) === "+");
      await d.click(plus[1]); // max +
    });
    // Stepping max + starts from the stored band [0.6,0.9], not the default [1.0,1.4].
    expect(cardOption(r, "vpd_custom")).toEqual(["[0.6,0.95]"]);
  });

  // Offline, the card keeps the last known card_options and appends to the stored
  // My-templates list rather than overwriting it with just the new one.
  it("'Save as template' while offline keeps My templates", async () => {
    const hass = () => planHass({ cardOptions: { plan_templates: storedTemplates() } });
    const r = await only(TENT, cfg, hass, async (d) => {
      await goOffline(d);
      await d.tab("Environment");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      const name = d.all("input.pe-name").find((e) => (e as HTMLInputElement).placeholder === "Template name")!;
      await d.change(name, "New", ["input"]);
      await d.click(d.find("button", "Save as template"));
    });
    const names = (calls: Call[]) =>
      (JSON.parse(String(cardOption(calls, "plan_templates")[0])) as { name: string }[]).map((t) => t.name);
    expect(names(r)).toEqual(["Autoflower", "Quick", "New"]);
  });

  it("title tap writes the value the user sees (no stored value is lost)", async () => {
    const r = await only(TENT, cfg, () => panelHass({ hide_tabs: "1" }), async (d) => {
      await goOffline(d);
      await d.click(d.root.querySelector(".header .title")!);
    });
    // hide_tabs = 1 is kept while offline, so the tap shows the tabs again.
    expect(cardOption(r, "hide_tabs")).toEqual(["0"]);
  });

  it("nothing is written while the card settings were never seen (loaded offline)", async () => {
    const offlineAtLoad = () => {
      const h = panelHass({ hide_tabs: "1", custom_layout: "1", hidden_tiles: "ppfd" });
      return h.with({ [AS]: st(AS, "unavailable", { friendly_name: "SF Display Panel 4E01 Alarm Settings" }) });
    };
    const d = await mount(TENT, cfg, offlineAtLoad());
    const toasts: string[] = [];
    d.el.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    await d.click(d.root.querySelector(".header .title")!);   // hide_tabs
    await d.tab("Settings");
    await d.section("Tile extras");
    await d.toggle("Trend arrows");
    await d.apply();                                         // Settings Apply
    await d.settle();
    expect(d.hass.calls).toEqual([]);
    expect(d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled)).toBe(true); // draft kept
    expect(toasts).toHaveLength(2); // one per action
    expect(toasts[0]).toMatch(/^Not saved: this panel's card settings have not loaded yet/);
    // The controller comes back: the same Apply goes out.
    await d.setHass(d.hass.with({ [AS]: panelHass({ hide_tabs: "1" }).states[AS] }));
    await d.apply();
    expect(d.hass.calls.map((c) => c[2].key)).toEqual(["show_trend"]);
  });
});
