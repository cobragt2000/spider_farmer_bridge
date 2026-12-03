// Tent card: Overview tab (parameter tiles, colours/targets, graphs + history
// requests, soil modes, Energy Usage, Climate AI tile, rearrange, cleaning).
// Most use a panel without devices/outlets (their tiles belong to other modules).
import { vi } from "vitest";
import type { Driver } from "../../harness/driver";
import { panelHass } from "../../harness/fixtures";
import { sensorPanelHass, st, stationOverviewHass } from "../../harness/fixtures-overview";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1" };
const ALARM = "sensor.sf_dp1_alarm_settings";
const OFFLINE_ORDER = JSON.stringify({ params: ["co2", "temperature", "humidity"], devices: [], outlets: [], all: [] });

const attrs = (d: Driver, sel: string, name: string) => d.all(sel).map((e) => e.getAttribute(name));
/** What a tile grid shows: tile labels, values and target lines. */
const tiles = (d: Driver) => ({
  labels: d.texts(".tile .tile-label"),
  vals: d.texts(".tile .tile-val"),
  targets: d.texts(".tile .tile-target"),
  sections: d.texts(".section-label"),
});
const graph = (d: Driver) => ({
  head: d.texts(".param-graph .pg-head"),
  note: d.texts(".param-graph .pg-note"),
  stats: d.texts(".param-graph .pg-stats"),
  yax: d.texts(".param-graph .pg-yax"),
  xax: d.texts(".param-graph .pg-xax"),
  legend: d.texts(".param-graph .pg-leg"),
  paths: attrs(d, ".param-graph svg path", "d"),
});
const tile = (d: Driver, label: string) => d.find(".tile", label, { prefix: true });
const TEMP_HISTORY = { "sensor.sf_dp1_temperature": [22.8, 23.4, 24.1, 25.6, 24.9, 24.2] };

/** Snapshot runs share one fake clock; restart it so history request times do not depend on test order. */
const T0 = new Date("2026-11-20T12:00:00Z");
const atT0 = (f: (d: Driver) => Promise<void>) => async (d: Driver) => {
  vi.setSystemTime(T0);
  await f(d);
};

const scenarios: Scenario[] = [
  {
    name: "overview-tiles",
    tag: TENT, config: cfg, hass: () => sensorPanelHass(),
    run: atT0(async () => {}),
    result: (d) => ({ head: d.texts(".params-head"), ...tiles(d) }),
  },
  {
    name: "overview-colours-both-band",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      alarms: true,
      cardOptions: { colors: "tile", colors_in: "text", color_source: "both", show_band: "1", color_hi: "#aa0000" },
    }),
    run: atT0(async () => {}),
    result: (d) => ({
      ...tiles(d),
      tileStyles: attrs(d, ".grid > .tile", "style"),
      valStyles: attrs(d, ".tile .tile-val", "style"),
      bands: attrs(d, ".tile-band > div", "style"),
    }),
  },
  {
    name: "overview-colours-alarms-range",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({ alarms: true, cardOptions: { colors: "text", color_source: "alarms" } }),
    run: atT0(async () => {}),
    result: (d) => ({ targets: d.texts(".tile .tile-target"), valStyles: attrs(d, ".tile .tile-val", "style") }),
  },
  {
    name: "overview-colours-targets-no-target-line",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({ cardOptions: { colors: "tile", color_source: "targets", show_targets: "0", leaf_vpd_tile: "0" } }),
    run: atT0(async () => {}),
    result: (d) => ({ ...tiles(d), tileStyles: attrs(d, ".grid > .tile", "style") }),
  },
  {
    name: "overview-trend-arrows",
    tag: TENT, config: cfg, hass: () => sensorPanelHass({ cardOptions: { show_trend: "1" } }),
    run: atT0(async (d) => {
      for (const v of ["24.9", "25.3"]) {
        await d.setHass(d.hass.with({ "sensor.sf_dp1_temperature": st("sensor.sf_dp1_temperature", v, { unit_of_measurement: "°C" }) }));
      }
      for (const v of ["57.0", "55.1"]) {
        await d.setHass(d.hass.with({ "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", v, { unit_of_measurement: "%" }) }));
      }
    }),
    result: (d) => d.all(".tile").map((t) => t.querySelector(".tile-trend")?.getAttribute("icon") ?? null),
  },
  {
    name: "overview-graph-open-range",
    tag: TENT, config: cfg, hass: () => sensorPanelHass(),
    run: atT0(async (d) => {
      await d.click(tile(d, "Air Temp"));
      await d.change(d.root.querySelector(".pg-range")!, "24");
    }),
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, ...graph(d), active: d.texts(".tile.active .tile-label") }),
  },
  {
    name: "overview-graph-data",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({ alarms: true, history: TEMP_HISTORY, cardOptions: { color_source: "targets", time_12h: "1" } }),
    run: atT0(async (d) => { await d.click(tile(d, "Air Temp")); }),
    result: (d) => ({ ws: d.hass.ws, ...graph(d), circles: attrs(d, ".param-graph circle", "cy") }),
  },
  {
    name: "overview-graph-7d-close",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({ history: { "sensor.sf_dp1_humidity": [61, 59, 58.5, 58.2] }, stepMs: 86400_000, cardOptions: { graph_range: "168" } }),
    run: atT0(async (d) => {
      await d.click(tile(d, "Air Humi"));
      const r1 = graph(d);
      await d.click(d.root.querySelector(".param-graph ha-icon[icon='mdi:close']")!);
      (d as unknown as { r1: unknown }).r1 = r1;
    }),
    result: (d) => ({ open: (d as unknown as { r1: unknown }).r1, after: d.all(".param-graph").length, ws: d.hass.ws }),
  },
  {
    name: "overview-soil-breakdown",
    tag: TENT, config: cfg, hass: () => sensorPanelHass({ alarms: true, cardOptions: { colors: "text" } }),
    run: atT0(async (d) => {
      await d.click(tile(d, "Moisture"));
      await d.click(tile(d, "All Soil Stats"));
    }),
    result: (d) => ({
      pop: d.texts(".soil-pop-row"),
      popStyles: attrs(d, ".soil-pop-row .spv", "style"),
      table: d.texts(".soil-all-row"),
      tableStyles: attrs(d, ".soil-all-row .sa-v", "style"),
      active: d.texts(".tile.active .tile-label"),
    }),
  },
  {
    name: "overview-soil-graph",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      history: {
        "sensor.sf_dp1_soil1_temperature": [20.8, 21.0, 21.2],
        "sensor.sf_dp1_soil2_temperature": [21.9, 21.7, 21.6],
        "sensor.sf_dp1_soil_avg_temperature": [21.3, 21.35, 21.4],
      },
    }),
    run: atT0(async (d) => { await d.click(d.find(".tile", "Soil Temp", { prefix: true }).querySelector(".soil-graph-btn")!); }),
    result: (d) => ({ ws: d.hass.ws, ...graph(d) }),
  },
  {
    name: "overview-soil-sensor-mode",
    tag: TENT, config: cfg, hass: () => sensorPanelHass({ cardOptions: { soil_mode: "sensor" } }),
    run: atT0(async (d) => {
      await d.click(tile(d, "Front Left"));
      const sels = d.all(".param-graph select.pg-range");
      await d.change(sels[0], "moisture");
    }),
    result: (d) => ({ ...tiles(d), rows: d.texts(".soil-rows .sr"), ws: d.hass.ws, ...graph(d) }),
  },
  {
    name: "overview-soil-split-stats",
    tag: TENT, config: cfg, hass: () => sensorPanelHass({ cardOptions: { soil_mode: "split", soil_keep: "stats" } }),
    run: atT0(async (d) => { await d.click(tile(d, "Soil 2 EC")); }),
    result: (d) => ({ ...tiles(d), ws: d.hass.ws, head: d.texts(".param-graph .pg-head") }),
  },
  {
    name: "overview-soil-offline",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      patch: {
        "sensor.sf_dp1_soil_avg_moisture": st("sensor.sf_dp1_soil_avg_moisture", "unavailable", { unit_of_measurement: "%" }),
        "sensor.sf_dp1_soil2_temperature": st("sensor.sf_dp1_soil2_temperature", "unavailable", { unit_of_measurement: "°C" }),
        "sensor.sf_dp1_soil2_moisture": st("sensor.sf_dp1_soil2_moisture", "unavailable", { unit_of_measurement: "%" }),
        "sensor.sf_dp1_soil2_ec": st("sensor.sf_dp1_soil2_ec", "unavailable", { unit_of_measurement: "mS/cm" }),
      },
    }),
    run: atT0(async (d) => { await d.click(tile(d, "All Soil Stats")); }),
    result: (d) => ({ ...tiles(d), tileStyles: attrs(d, ".grid > .tile", "style"), table: d.texts(".soil-all-row") }),
  },
  {
    name: "overview-energy-metric",
    tag: TENT, config: { type: "custom:spider-farmer-card", panel: "st1" },
    hass: () => stationOverviewHass({ history: { "sensor.sf_st1_power": [30, 34, 36, 35], "sensor.sf_st1_voltage": [229, 231, 230] } }),
    run: atT0(async (d) => {
      await d.tab("Overview");
      await d.click(tile(d, "Power"));
      await d.change(d.all(".param-graph select.pg-range")[0], "voltage");
    }),
    result: (d) => ({ calls: d.hass.calls, ws: d.hass.ws, ...tiles(d), ...graph(d) }),
  },
  {
    name: "overview-energy-hidden",
    tag: TENT, config: { type: "custom:spider-farmer-card", panel: "st1" },
    hass: () => stationOverviewHass({ cardOptions: { hide_energy_tile: "1" } }),
    run: atT0(async (d) => { await d.tab("Overview"); }),
    result: (d) => tiles(d),
  },
  {
    name: "overview-ai-tile",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      cardOptions: { ai_tile: "1", ai_tab: "1" },
      patch: {
        "sensor.sf_dp1_ai_confidence": st("sensor.sf_dp1_ai_confidence", "57.6", {
          models: {
            temperature: { confidence: 0.72, n: 140, r2: 0.61, drift: 0.012, forecast: { status: "passed" } },
            humidity: { confidence: 0.41, n: 90, r2: 0.33, drift: -0.2, forecast: { status: "failed" } },
            vpd: { confidence: 0.12, n: 12, r2: 0.05, drift: 0 },
          },
          day: { models: { temperature: { confidence: 0.8 }, humidity: { confidence: 0.5 } } },
          night: { models: { temperature: { confidence: 0.3 } } },
        }),
      },
    }),
    run: atT0(async (d) => {
      await d.click(tile(d, "Learning"));
      const exp = { grid: d.texts(".ai-grid > div"), more: d.texts(".ai-more") };
      (d as unknown as { exp: unknown }).exp = exp;
      await d.click(d.find(".ai-more", "Open Climate AI →"));
    }),
    result: (d) => ({
      exp: (d as unknown as { exp: unknown }).exp,
      active: d.texts(".tab.active"),
    }),
  },
  {
    name: "overview-ai-tile-face",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      cardOptions: { ai_tile: "1" },
      patch: { "sensor.sf_dp1_ai_confidence": st("sensor.sf_dp1_ai_confidence", "8", {}) },
    }),
    run: atT0(async (d) => { await d.click(tile(d, "Learning")); }),
    result: (d) => ({ ...tiles(d), exp: d.texts(".ai-exp") }),
  },
  {
    name: "overview-rearrange-apply",
    tag: TENT, config: cfg, hass: () => sensorPanelHass({ cardOptions: { custom_layout: "1", hidden_tiles: "co2" } }),
    run: atT0(async (d) => {
      await d.tab("Settings");
      await d.section("Layout");
      await d.click(d.find("button.seg", "Rearrange / Hide Tiles"));
      await d.click(d.all(".rwrap")[1].querySelector(".rhide")!);
      await d.click(d.all(".hidden-tray .rhide")[1]);
      await d.apply();
    }),
    result: (d) => ({ calls: d.hass.calls, active: d.texts(".tab.active"), rwraps: d.all(".rwrap").length }),
  },
  {
    name: "overview-rearrange-tray-reset",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({ cardOptions: { custom_layout: "1", tile_order: JSON.stringify({ params: ["ppfd", "temperature"], devices: [], outlets: [], all: [] }) } }),
    run: atT0(async (d) => {
      await d.tab("Settings");
      await d.section("Layout");
      await d.click(d.find("button.seg", "Rearrange / Hide Tiles"));
      await d.click(d.all(".rwrap")[2].querySelector(".rhide")!);
      await d.click(d.find(".reorder-reset", "Reset order"));
    }),
    result: (d) => ({
      bar: d.texts(".reorder-note"),
      order: d.all(".rwrap[data-tid]").map((w) => w.getAttribute("data-tid")),
      tray: d.texts(".hidden-tray .tile-label"),
      applyEnabled: d.all(".reorder-bar .save-btn").map((b) => !(b as HTMLButtonElement).disabled),
      calls: d.hass.calls,
    }),
  },
  {
    name: "overview-rearrange-discard",
    tag: TENT, config: cfg, hass: () => sensorPanelHass({ cardOptions: { custom_layout: "1" } }),
    run: atT0(async (d) => {
      await d.tab("Settings");
      await d.section("Layout");
      await d.click(d.find("button.seg", "Rearrange / Hide Tiles"));
      await d.click(d.all(".rwrap")[0].querySelector(".rhide")!);
      await d.click(d.find(".discard-btn", "Discard"));
    }),
    result: (d) => ({ calls: d.hass.calls, rwraps: d.all(".rwrap").length, labels: d.texts(".tile .tile-label") }),
  },
  {
    name: "overview-saved-order-hidden",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      cardOptions: {
        tile_order: JSON.stringify({ params: ["co2", "soil_stats", "temperature"], devices: [], outlets: [], all: [] }),
        hidden_tiles: "vpd,soil_avg_ec",
      },
    }),
    run: atT0(async () => {}),
    result: (d) => tiles(d),
  },
  {
    name: "overview-unified",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      cardOptions: {
        layout_mode: "unified", ai_tile: "1",
        tile_order: JSON.stringify({ params: [], devices: [], outlets: [], all: ["ppfd", "humidity", "temperature"] }),
        hidden_tiles: "leaf_vpd",
      },
      patch: { "sensor.sf_dp1_ai_confidence": st("sensor.sf_dp1_ai_confidence", "33", {}) },
    }),
    run: atT0(async (d) => { await d.click(tile(d, "Air Humi")); }),
    result: (d) => ({
      ...tiles(d), head: d.texts(".params-head"),
      grids: attrs(d, ".grid", "class"), exp: d.all(".ugrid > .tile-exp").length, ws: d.hass.ws,
    }),
  },
  {
    name: "overview-cleaning",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      cardOptions: { show_band: "1", colors: "tile" },
      patch: {
        "binary_sensor.sf_dp1_sensor_cleaning": st("binary_sensor.sf_dp1_sensor_cleaning", "on"),
        "sensor.sf_dp1_sensor_cleaning_time": st("sensor.sf_dp1_sensor_cleaning_time", "5460"),
        "sensor.sf_dp1_sensor_cleaning_phase": st("sensor.sf_dp1_sensor_cleaning_phase", "1"),
      },
    }),
    run: atT0(async () => {}),
    result: (d) => ({ ...tiles(d), broom: d.all(".tile ha-icon[icon='mdi:broom']").length }),
  },
  {
    name: "overview-cleaning-cooling",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      patch: {
        "binary_sensor.sf_dp1_sensor_cleaning": st("binary_sensor.sf_dp1_sensor_cleaning", "on"),
        "sensor.sf_dp1_sensor_cleaning_time": st("sensor.sf_dp1_sensor_cleaning_time", "240"),
        "sensor.sf_dp1_sensor_cleaning_phase": st("sensor.sf_dp1_sensor_cleaning_phase", "2"),
      },
    }),
    run: atT0(async () => {}),
    result: (d) => d.texts(".tile .tile-target"),
  },
  {
    name: "overview-night-light-leak",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      patch: { "binary_sensor.sf_dp1_daytime_schedule": st("binary_sensor.sf_dp1_daytime_schedule", "off") },
    }),
    run: atT0(async () => {}),
    result: (d) => ({ head: d.texts(".params-head"), targets: d.texts(".tile .tile-target") }),
  },
  {
    name: "overview-ppfd-plan-target",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({
      patch: {
        "sensor.sf_dp1_plan": st("sensor.sf_dp1_plan", "active", {
          active: true, progress: { stageId: 2 },
          stages: [{ stageId: 1, temp_day: 24, temp_night: 20 }, { stageId: 2, temp_day: 27, temp_night: 22, temp_dz: 1.5, humi_day: 55 }],
        }),
        "select.sf_dp1_light_1_mode": st("select.sf_dp1_light_1_mode", "PPFD - Plan", { options: ["Manual", "PPFD - Plan"] }),
        "number.sf_dp1_light_1_ppfd_target": st("number.sf_dp1_light_1_ppfd_target", "650.4", { min: 0, max: 1500 }),
      },
    }),
    run: atT0(async () => {}),
    result: (d) => d.texts(".tile .tile-target"),
  },
  // ── Controller offline (alarm_settings unavailable): the stored layout stays ──
  {
    name: "overview-offline-tiles",
    tag: TENT, config: cfg,
    hass: () => sensorPanelHass({ cardOptions: { hidden_tiles: "humidity", tile_order: OFFLINE_ORDER, colors: "tile", show_targets: "0" } }),
    run: atT0(async (d) => { await d.unavailable(ALARM); }),
    result: tiles,
  },
  {
    name: "overview-offline-rearrange-apply",
    tag: TENT, config: { ...cfg, outlets: ["ac5"] },
    hass: () => panelHass({ custom_layout: "1", tile_order: OFFLINE_ORDER, hidden_tiles: "ppfd" }),
    run: atT0(async (d) => {
      await d.unavailable(ALARM);
      await d.tab("Settings");
      await d.section("Layout");
      await d.click(d.find("button.seg", "Rearrange / Hide Tiles"));
      const wrap = d.all(".rwrap").find((w) => (w.querySelector(".tile-label")?.textContent ?? "").trim().startsWith("Soil EC"));
      if (!wrap) throw new Error("no Soil EC tile in rearrange mode");
      await d.click(wrap.querySelector(".rhide")!);
      await d.apply();
    }),
  },
];
export default scenarios;
