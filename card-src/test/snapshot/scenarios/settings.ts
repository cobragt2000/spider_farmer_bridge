// Tent card: Settings tab, title tap, embedded time-lapse tab options.
import { panelHass, stationHass } from "../../harness/fixtures";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const ALARM = "sensor.sf_dp1_alarm_settings";
/** Settings that change what the card shows (tabs, layout, tiles). */
const OFFLINE_SAVED = {
  colors: "tile", show_trend: "1", outlets_log: "1", device_log: "1", vpd_graph: "1", timelapse_tab: "1",
  ai_tab: "1", layout_mode: "unified", hidden_tiles: "co2", custom_layout: "1", card_scale: "110", tile_cols: "4",
  tile_radius: "6",
};

const TAGS = ["spider-farmer-card", "spider-farmer-card-editor", "spider-light-card", "spider-light-card-editor",
  "ppfd-3d-card", "spider-ppfd-card-editor", "spider-timelapse-card", "spider-timelapse-card-editor",
  "spider-ai-card", "spider-ai-card-editor", "spider-tent-3d-card", "spider-tent-3d-card-editor"];
type CardCtor = CustomElementConstructor & { getStubConfig?: (h?: unknown) => unknown; getConfigElement?: () => HTMLElement };

const scenarios: Scenario[] = [
  {
    name: "registration-tags-picker-stubs",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async () => {},
    result: (d) => ({
      defined: TAGS.filter((t) => !!customElements.get(t)),
      picker: (window as unknown as { customCards: unknown[] }).customCards,
      tentStub: (customElements.get(TENT) as CardCtor).getStubConfig?.(d.hass),
      tentEditor: (customElements.get(TENT) as CardCtor).getConfigElement?.().tagName.toLowerCase(),
      cardSize: (d.el as unknown as { getCardSize(): number }).getCardSize(),
    }),
  },
  {
    name: "tent-tabs-visible",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async () => {},
    result: (d) => d.texts(".tab"),
  },
  {
    name: "tent-tabs-visible-all-features",
    tag: TENT, config: cfg,
    hass: () => panelHass({ outlets_log: "1", device_log: "1", vpd_graph: "1", timelapse_tab: "1", ppfd_tab: "1", ai_tab: "1" }),
    run: async () => {},
    result: (d) => d.texts(".tab"),
  },
  {
    name: "tent-tabs-visible-3d",
    tag: TENT, config: cfg, hass: () => panelHass({ ppfd_tab: "1", tent3d_tab: "1", ai_tab: "1" }),
    run: async () => {},
    result: (d) => d.texts(".tab"),
  },
  {
    name: "tent-tabs-outlet-only-station",
    tag: TENT, config: { type: "custom:spider-farmer-card", panel: "st1" }, hass: () => stationHass(),
    run: async () => {},
    result: (d) => ({ tabs: d.texts(".tab"), active: d.texts(".tab.active") }),
  },
  {
    name: "tent-settings-sections",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => { await d.tab("Settings"); },
    result: (d) => d.texts(".set-collapse-h"),
  },
  {
    name: "tent-title-tap-hides-tabs",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => { await d.click(d.root.querySelector(".header .title")!); },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab").length }),
  },
  {
    name: "tent-settings-apply-extras",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Tile extras");
      await d.toggle("Trend arrows");
      await d.toggle("Dead-zone band");
      await d.toggle("Target / range line");
      await d.toggle("12-hour time (AM/PM)");
      await d.apply();
    },
  },
  {
    name: "tent-settings-apply-colours",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Colours & tile appearance");
      await d.seg("Targets");
      await d.seg("Tile color", 1);
      await d.seg("Text color", 2);
      await d.toggle("Device tiles");
      await d.apply();
    },
  },
  {
    name: "tent-settings-apply-many-sections",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Devices");
      await d.toggle("Show Device Log tab");
      await d.toggle("Show PPFD tab");
      await d.toggle("Quick-toggle devices row");
      await d.toggle("Remember device settings on toggle");
      await d.section("Outlets");
      await d.toggle("Custom outlet names");
      await d.toggle("Show Outlets Log tab");
      await d.section("VPD graph");
      await d.toggle("Enable VPD graph");
      await d.toggle("Enable Leaf VPD");
      await d.section("Layout");
      await d.toggle("Custom layout");
      await d.seg("4");
      await d.toggle("Free-move panel");
      await d.section("Header connection info");
      await d.toggle("Show connection info");
      await d.section("Dehumidifier cooldown timer");
      await d.toggle("Show cooldown timer");
      await d.toggle("On outlet tiles");
      await d.section("Soil sensors");
      await d.seg("Per sensor");
      await d.seg("Keep");
      await d.section("Overview");
      await d.toggle("Show outlets on Overview");
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab") }),
  },
  {
    name: "tent-settings-discard",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Tile extras");
      await d.toggle("Trend arrows");
      await d.click(d.all(".discard-btn").at(-1)!);
      await d.tab("Overview");
    },
    result: (d) => ({ calls: d.hass.calls }),
  },
  {
    name: "tent-settings-leave-tab-drops-draft",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Tile extras");
      await d.toggle("Trend arrows");
      await d.tab("Log");
      await d.tab("Settings");
    },
    result: (d) => ({ calls: d.hass.calls, applyEnabled: d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled) }),
  },
  {
    name: "tent-settings-smart-control",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Smart control");
      await d.toggle("Enable smart humidity control");
      await d.apply();
    },
  },
  {
    name: "tent-settings-temp-source-strip",
    tag: TENT, config: { type: "custom:spider-farmer-card", panel: "st1" }, hass: () => stationHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Temperature source");
      await d.seg("External sensor");
      const selects = d.all("select");
      await d.change(selects[0], "sensor.room_temperature", ["change"]);
      await d.change(d.all("select")[1], "sensor.room_humidity", ["change"]);
      await d.apply();
    },
  },
  {
    name: "tent-settings-from-server-options",
    tag: TENT, config: cfg,
    hass: () => panelHass({ show_trend: "1", hide_tabs: "0", colors: "tile", card_scale: "120", custom_layout: "1", tile_cols: "4" }),
    run: async (d) => { await d.tab("Settings"); await d.section("Tile extras"); await d.section("Layout"); },
    result: (d) => ({
      trend: d.toggleIn("Trend arrows").classList.contains("on"),
      layout: d.toggleIn("Custom layout").classList.contains("on"),
      style: d.root.querySelector("ha-card")?.getAttribute("style"),
    }),
  },
  {
    name: "tent-settings-german-texts",
    tag: TENT, config: cfg, hass: () => panelHass({ custom_layout: "1", show_conn: "1", vpd_graph: "1", cooldown_show: "1", device_quick: "1", outlet_quick: "1" }, "de"),
    run: async (d) => {
      await d.tab("Einstellungen");
      for (const label of d.texts(".set-collapse-h")) await d.section(label);
      await d.seg("Je Sensor");
    },
    result: (d) => ({
      headers: d.texts(".set-collapse-h"),
      labels: d.texts(".section-label:not(.set-collapse-h)"),
      notes: d.texts(".set-note"),
      rows: d.texts(".toggle-row > span:first-child"),
      segs: d.texts(".seg"),
      buttons: d.texts(".save-bar button"),
    }),
  },
  {
    name: "tent-editor-config-changed",
    tag: "spider-farmer-card-editor", config: { type: "custom:spider-farmer-card", panel: "dp1" },
    hass: () => panelHass({ outlets_log: "1", vpd_graph: "1" }),
    run: async (d) => {
      const events: unknown[] = [];
      (d as unknown as { events: unknown[] }).events = events;
      d.el.addEventListener("config-changed", (e) => events.push((e as CustomEvent).detail.config));
      const opts = d.texts("option");
      events.push({ options: opts });
      const [panel, tab] = d.all("select");
      await d.change(d.all("input[type=text]")[0], "My Tent", ["change"]);
      await d.change(tab, "outlets_log", ["change"]);
      await d.click(d.all("input[type=checkbox]")[0]);
      await d.change(panel, "ac5", ["change"]);
    },
    result: (d) => (d as unknown as { events: unknown[] }).events,
  },
  {
    name: "tent-embedded-card-configs",
    tag: TENT, config: { ...cfg, title: "Bench" },
    hass: () => panelHass({ timelapse_tab: "1", ppfd_tab: "1", ai_tab: "1", tl_cam: "camera.tent_cam", tl_interval: "86400", tl_daily_at: "07:30" }),
    run: async (d) => {
      const seen: unknown[] = [];
      (d as unknown as { seen: unknown[] }).seen = seen;
      for (const tag of ["ppfd-3d-card", "spider-ai-card", "spider-timelapse-card"]) {
        const proto = (customElements.get(tag) as CustomElementConstructor).prototype as { setConfig?: (c: unknown) => void };
        const orig = proto.setConfig;
        proto.setConfig = function (this: unknown, c: unknown) {
          seen.push({ tag, config: JSON.parse(JSON.stringify(c)) });
          return orig?.call(this, c);
        };
      }
      await d.tab("PPFD");
      await d.tab("Climate AI");
      await d.tab("Time-lapse");
      const tl = d.root.querySelector("spider-timelapse-card") as unknown as { config?: unknown } | null;
      // The time-lapse card may receive `.config` instead of setConfig: record what it got either way.
      if (tl && !seen.some((x) => (x as { tag: string }).tag === "spider-timelapse-card")) {
        seen.push({ tag: "spider-timelapse-card", config: JSON.parse(JSON.stringify(tl.config)) });
      }
    },
    result: (d) => ({ configs: (d as unknown as { seen: unknown[] }).seen, calls: d.hass.calls }),
  },
  {
    name: "tent-timelapse-tab-pick-camera",
    tag: TENT, config: cfg, hass: () => panelHass({ timelapse_tab: "1" }),
    run: async (d) => {
      await d.tab("Time-lapse");
      await d.change(d.all("select")[0], "camera.tent_cam", ["change"]);
      await d.change(d.all("select")[1], "600", ["change"]);
    },
  },
  // ── Controller offline: sensor.sf_dp1_alarm_settings unavailable, card_options dropped ──
  {
    name: "tent-offline-keeps-settings",
    tag: TENT, config: cfg, hass: () => panelHass(OFFLINE_SAVED),
    run: async (d) => { await d.unavailable(ALARM); },
    result: (d) => ({
      tabs: d.texts(".tab"),
      style: d.root.querySelector("ha-card")?.getAttribute("style"),
      tiles: d.texts(".tile .tile-label"),
    }),
  },
  {
    name: "tent-offline-and-back",
    tag: TENT, config: cfg, hass: () => panelHass(OFFLINE_SAVED),
    run: async (d) => {
      await d.unavailable(ALARM);
      await d.available(ALARM);
    },
    result: (d) => ({ tabs: d.texts(".tab"), style: d.root.querySelector("ha-card")?.getAttribute("style"), calls: d.hass.calls }),
  },
  {
    name: "tent-offline-title-tap",
    tag: TENT, config: cfg, hass: () => panelHass({ hide_tabs: "1", outlets_log: "1" }),
    run: async (d) => {
      await d.unavailable(ALARM);
      await d.click(d.root.querySelector(".header .title")!);
    },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab") }),
  },
  {
    name: "settings-offline-apply",
    tag: TENT, config: cfg, hass: () => panelHass({ show_trend: "1", colors: "tile", tile_summary: "1", custom_layout: "1" }),
    run: async (d) => {
      await d.unavailable(ALARM);
      await d.tab("Settings");
      await d.section("Tile extras");
      await d.toggle("Dead-zone band");
      await d.apply();
    },
  },
  // ── Card detached and attached again (HA view switch and back) ──
  {
    name: "tent-reattach-keeps-tab-and-draft",
    tag: TENT, config: { ...cfg, default_tab: "outlets" }, hass: () => panelHass({ outlets_log: "1" }),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Tile extras");
      await d.toggle("Trend arrows");
      await d.reattach(60_000);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, active: d.texts(".tab.active") }),
  },
];
export default scenarios;
