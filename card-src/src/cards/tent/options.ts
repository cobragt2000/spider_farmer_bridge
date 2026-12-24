// card_options of the tent card (spider-farmer-card), one entry per key.
//
// ORDER MATTERS: the Settings tab's Apply writes changed keys in this order,
// which is a fixed order — the snapshot tests compare the
// service-call sequence. Keys that the Settings draft never touches follow.
// `cache` = field name in the legacy localStorage blob "sf-colors-<panel>".

import {
  ALARM_HI, ALARM_IN, ALARM_LO, ALARM_WARN, COLOR_MODES, COLOR_SOURCES,
  DC_AUTO, DC_MANUAL, DC_SCHED, OC_DRIP, OC_ENV, OC_MANUAL, OC_SCHED,
} from "../../core/constants";
import {
  bool01, csvSet, emptyTileOrder, hex6, hex6OrEmpty, intRange, json, nonEmptyStr, numLoose,
  numOr, numPair, oneOf, str, strAny, tileOrder,
} from "../../core/settings/codecs";
import { OptionsStore, spec, type StoreDeps, type Values } from "../../core/settings/store";

const mode = oneOf(COLOR_MODES);

export const TENT_OPTIONS = {
 // ── Settings-tab draft keys, in the fixed Apply order ──
  colorMode: spec("colors", mode, "off" as (typeof COLOR_MODES)[number], { cache: "mode" }),
  colorModeIn: spec("colors_in", mode, "off" as (typeof COLOR_MODES)[number], { cache: "modeIn" }),
  colorSource: spec("color_source", oneOf(COLOR_SOURCES), "alarms" as (typeof COLOR_SOURCES)[number], { cache: "source" }),
  colWarn: spec("color_warn", hex6, ALARM_WARN, { cache: "warn" }),
  showTrend: spec("show_trend", bool01, false, { cache: "showTrend" }),
  showBand: spec("show_band", bool01, false, { cache: "showBand" }),
  showTargets: spec("show_targets", bool01, true, { cache: "showTargets" }),
  tileSummary: spec("tile_summary", bool01, false, { cache: "tileSummary" }),
  showConn: spec("show_conn", bool01, false, { cache: "showConn" }),
  connCustom: spec("conn_custom", bool01, false, { cache: "connCustom" }),
  connSignal: spec("conn_signal", str, "", { cache: "connSignal" }),
  showOutletsLog: spec("outlets_log", bool01, false, { cache: "showOutletsLog" }),
  showOutletQuick: spec("outlet_quick", bool01, false, { cache: "showOutletQuick" }),
  outletQuickRemember: spec("outlet_quick_remember", bool01, false, { cache: "outletQuickRemember" }),
  outletQuickNames: spec("outlet_quick_names", bool01, false, { cache: "outletQuickNames" }),
  showVpd: spec("vpd_graph", bool01, false, { cache: "showVpd" }),
  vpdLeaf: spec("vpd_leaf", bool01, false, { cache: "vpdLeaf" }),
  showLeafVpd: spec("leaf_vpd_tile", bool01, true, { cache: "showLeafVpd" }),
  showDeviceLog: spec("device_log", bool01, false, { cache: "showDeviceLog" }),
  hideTabs: spec("hide_tabs", bool01, false, { cache: "hideTabs" }),
  soilMode: spec("soil_mode", oneOf(["avg", "sensor", "split"] as const), "avg" as "avg" | "sensor" | "split", { cache: "soilMode" }),
  soilKeep: spec("soil_keep", oneOf(["replace", "keep", "stats"] as const), "replace" as "replace" | "keep" | "stats", { cache: "soilKeep" }),
  showTimelapseTab: spec("timelapse_tab", bool01, false),
  showPpfdTab: spec("ppfd_tab", bool01, false, { cache: "showPpfdTab" }),
  showTent3dTab: spec("tent3d_tab", bool01, false),
  showAiTab: spec("ai_tab", bool01, false, { cache: "showAiTab" }),
  showAiTile: spec("ai_tile", bool01, false, { cache: "showAiTile" }),
  showDeviceQuick: spec("device_quick", bool01, false, { cache: "showDeviceQuick" }),
  deviceQuickRemember: spec("device_quick_remember", bool01, false, { cache: "deviceQuickRemember" }),
  hour12: spec("time_12h", bool01, false, { cache: "hour12" }),
  colHi: spec("color_hi", hex6, ALARM_HI, { cache: "hi" }),
  colLo: spec("color_lo", hex6, ALARM_LO, { cache: "lo" }),
  colIn: spec("color_in", hex6, ALARM_IN, { cache: "in" }),
  hideLight2: spec("hide_light2", bool01, false, { cache: "hide2" }),
  customOutletNames: spec("custom_outlet_names", bool01, false, { cache: "customNames" }),
  customLayout: spec("custom_layout", bool01, false, { cache: "customLayout" }),
  cardScale: spec("card_scale", intRange(70, 150), 100, { cache: "scale" }),
  tileCols: spec("tile_cols", intRange(2, 5), 3, { cache: "cols" }),
  layoutMode: spec("layout_mode", oneOf(["sections", "unified"] as const), "sections" as "sections" | "unified"),
  unifiedDeviceQuick: spec("unified_dev_quick", bool01, false),
  unifiedOutletQuick: spec("unified_outlet_quick", bool01, false),
  tileRadius: spec("tile_radius", numLoose, 12),
  tileBorderW: spec("tile_border_w", numLoose, 1),
  tileBorderCol: spec("tile_border_col", hex6OrEmpty, ""),
  tileBg: spec("tile_bg", hex6OrEmpty, ""),
  taTiles: spec("ta_tiles", bool01, true),
  taDevices: spec("ta_devices", bool01, true),
  taOutlets: spec("ta_outlets", bool01, true),
  cooldownShow: spec("cooldown_show", bool01, false),
  cooldownDevice: spec("cooldown_device", bool01, true),
  cooldownOutlet: spec("cooldown_outlet", bool01, false),
  cooldownSecs: spec("cooldown_secs", numLoose, 180),
  outletsOnOverview: spec("overview_outlets", bool01, false),
  outletQuickOverview: spec("overview_quick", bool01, false),
  hideEnergyTile: spec("hide_energy_tile", bool01, false),
  outletColorMode: spec("outlet_colors", mode, "off" as (typeof COLOR_MODES)[number], { cache: "omode" }),
  ocManual: spec("oc_manual", hex6, OC_MANUAL, { cache: "ocManual" }),
  ocSched: spec("oc_sched", hex6, OC_SCHED, { cache: "ocSched" }),
  ocEnv: spec("oc_env", hex6, OC_ENV, { cache: "ocEnv" }),
  ocDrip: spec("oc_drip", hex6, OC_DRIP, { cache: "ocDrip" }),
  deviceColorMode: spec("device_colors", mode, "off" as (typeof COLOR_MODES)[number], { cache: "dmode" }),
  dcManual: spec("dc_manual", hex6, DC_MANUAL, { cache: "dcManual" }),
  dcSched: spec("dc_sched", hex6, DC_SCHED, { cache: "dcSched" }),
  dcAuto: spec("dc_auto", hex6, DC_AUTO, { cache: "dcAuto" }),

 // ── Written by the backend (sf.set_strip_sensor / sf.set_smart_control) ──
  tempSource: spec("temp_source", oneOf(["sf", "external"] as const), "sf" as "sf" | "external", { readOnly: true }),
  extTemp: spec("ext_temp", str, "", { readOnly: true }),
  extHumi: spec("ext_humi", str, "", { readOnly: true }),
  smart: spec("smart", json<Record<string, unknown>>(), {} as Record<string, unknown>, { readOnly: true }),

 // ── Persisted immediately by their own controls ──
  vpdStage: spec("vpd_stage", oneOf(["prop", "veg", "flower", "custom"] as const), "veg" as "prop" | "veg" | "flower" | "custom"),
  vpdView: spec("vpd_view", oneOf(["grid", "trend"] as const), "grid" as "grid" | "trend"),
  vpdHighlight: spec("vpd_highlight", bool01, false),
  vpdPlanSource: spec("vpd_plan_src", bool01, false),
  vpdCustom: spec("vpd_custom", numPair, [1.0, 1.4] as [number, number]),
  tlCam: spec("tl_cam", strAny, ""),
  tlInterval: spec("tl_interval", numOr(300, false), 300),
  tlDailyAt: spec("tl_daily_at", strAny, "00:00"),
  graphRange: spec("graph_range", numOr(6, true), 6),
  ologRange: spec("olog_range", numOr(24, true), 24),
  powerMetric: spec("power_metric", nonEmptyStr, "power"),
  hiddenTiles: spec("hidden_tiles", csvSet, {} as Record<string, boolean>),
  tileOrder: spec("tile_order", tileOrder, emptyTileOrder()),
};

export type TentOptions = typeof TENT_OPTIONS;
export type TentValues = Values<TentOptions>;
export type TentStore = OptionsStore<TentOptions>;

/**
 * Dynamic keys (not in the registry, read with store.rawEntries / written with setRaw):
 * outlet_name_<slot>_<n> custom outlet name ("" clears)
 * oletdir_<slot>_<n> Light Env outlet direction "Day" | "Night"
 * olq_<slot>_<n> outlet quick-toggle snapshot (JSON)
 * dlq_<suffix> device quick-toggle snapshot (JSON {mode})
 * plan_templates planting-plan "My templates" (JSON)
 * tent3d:<card_id> 3D tent card settings (JSON; tent3d_tab_<panel> for the tab)
 * ppfd:<card_id> embedded/standalone PPFD card settings (JSON; ppfd_tab_<panel> for the tab)
 */
export const DYNAMIC_PREFIXES = ["outlet_name_", "oletdir_", "olq_", "dlq_"] as const;

export function createTentStore(deps: Omit<StoreDeps, "cachePrefixes">): TentStore {
  return new OptionsStore(TENT_OPTIONS, { ...deps, cachePrefixes: { outlet_name_: "outletNames" } });
}

/** Legacy `alarm_colors:` YAML default for the out-of-range mode. */
export function yamlColorMode(v: unknown): "off" | "tile" | "text" {
  return v === "tile" || v === "text" ? v : "off";
}
