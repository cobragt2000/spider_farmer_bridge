// AI card (<spider-ai-card>, its editor, and the tent card's Climate AI tab).
// DOM steps on the card; results are texts,
// a few attributes, and the recorded service calls.
import { Driver, type CardEl } from "../../harness/driver";
import { panelHass } from "../../harness/fixtures";
import { aiHass, aiSensor } from "../../harness/fixtures-ai";
import type { Scenario } from "../scenario";

const AI = "spider-ai-card";
const cfg = { type: "custom:spider-ai-card", panel: "dp1" };
const auto = { type: "custom:spider-ai-card" };
const TENT = "spider-farmer-card";
const tentCfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };

const attrs = (d: Driver, sel: string, name: string) => d.all(sel).map((e) => e.getAttribute(name));

/** The Overview as text (plus the attributes that carry meaning). */
const overview = (d: Driver) => ({
  title: d.texts(".title"),
  tabs: d.texts(".tab"),
  active: d.texts(".tab.active"),
  regime: d.texts(".reg"),
  regimeOn: d.texts(".reg.on"),
  stats: d.texts(".ms"),
  gauge: attrs(d, ".gauge path", "d"),
  gaugeLabel: attrs(d, ".gauge", "aria-label"),
  zone: d.texts(".zone-badge"),
  intake: d.texts(".ic-row"),
  live: d.texts(".countdown"),
  secs: d.texts(".sec-h"),
  notes: d.texts(".note"),
  empty: d.texts(".empty"),
  heads: d.texts(".model-h"),
  closed: d.all(".model.closed").length,
  chips: attrs(d, ".chip", "title"),
  gains: d.texts(".gain-row"),
  gainTitles: attrs(d, ".gain-row", "title"),
  fills: attrs(d, ".gb-fill", "style"),
  fc: d.texts(".fc-note"),
  steps: d.texts(".sr-row"),
  grid: d.texts(".gc"),
  gridStyle: attrs(d, ".gc-cell", "style"),
  gridTitle: attrs(d, ".gc-cell", "title"),
});

/** The Settings tab as text. */
const settings = (d: Driver) => ({
  tabs: d.texts(".tab"),
  secs: d.texts(".sec-h"),
  rows: d.texts(".toggle-row"),
  notes: d.texts(".note"),
  empty: d.texts(".empty"),
  store: d.texts(".ss-row"),
  msg: d.texts(".msg"),
  profiles: d.texts(".prof-row"),
  profileTitles: attrs(d, ".prof-n", "title"),
  // happy-dom's select.value ignores options marked with the selected attribute
  // (how both versions mark the current choice), so read the attribute.
  selected: d.all("select").map((s) => [...s.querySelectorAll("option")]
    .filter((o) => o.hasAttribute("selected")).map((o) => (o as HTMLOptionElement).value).join("|")),
  badges: d.texts(".auto-badge"),
  count: d.texts(".count"),
  days: d.all(".daybox input").map((i) => (i as HTMLInputElement).value),
  profName: d.all(".prof-save input").map((i) => (i as HTMLInputElement).value),
  saveDisabled: d.all(".prof-btn").map((b) => (b as HTMLButtonElement).disabled),
  applyEnabled: d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled),
  hideToggleOn: d.all(".toggle-row .toggle.on").length,
});

/** The toggle-row whose label starts with `label`, and its <select>. */
const selectIn = (d: Driver, label: string): HTMLSelectElement => {
  const row = d.find(".toggle-row", label, { prefix: true });
  const sel = row.querySelector("select");
  if (!sel) throw new Error(`row "${label}" has no select`);
  return sel as HTMLSelectElement;
};

/** Fire HA's entity picker value-changed on the n-th intake picker. */
async function pickEntity(d: Driver, index: number, value: string): Promise<void> {
  const picker = d.all("ha-entity-picker")[index];
  if (!picker) throw new Error(`no entity picker #${index}`);
  picker.dispatchEvent(new CustomEvent("value-changed", { detail: { value }, bubbles: true, composed: true }));
  await d.settle();
}

/** Driver for the AI card embedded in the tent card's Climate AI tab. */
function embedded(d: Driver): Driver {
  const el = d.root.querySelector("spider-ai-card") as CardEl | null;
  if (!el) throw new Error("no embedded spider-ai-card");
  return new Driver(el, d.hass);
}

const profileRow = (d: Driver, name: string) => d.find(".prof-row", name, { prefix: true });

/** Editor scenarios record the emitted configs. */
function editorScenario(name: string, run: (d: Driver) => Promise<void>): Scenario {
  const emitted: unknown[] = [];
  return {
    name, tag: "spider-ai-card-editor", config: { type: "custom:spider-ai-card", title: "Tent AI" },
    hass: () => aiHass({}, { secondPanel: true }),
    run: async (d) => {
      emitted.length = 0;
      d.el.addEventListener("config-changed", (e) => emitted.push((e as CustomEvent<{ config: unknown }>).detail.config));
      await run(d);
    },
    result: (d) => ({
      notes: d.texts(".ped-note"),
      labels: d.texts(".pf > span"),
      options: d.texts("option"),
      selected: d.all("select").map((s) => (s as HTMLSelectElement).value),
      selectedAttr: d.all("option").filter((o) => o.hasAttribute("selected")).map((o) => (o as HTMLOptionElement).value),
      title: d.all("input").map((i) => (i as HTMLInputElement).value),
      emitted,
    }),
  };
}

const scenarios: Scenario[] = [
  // ── Overview ──
  {
    name: "ai-overview-render",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async () => {},
    result: (d) => ({ ...overview(d), calls: d.hass.calls }),
  },
  {
    name: "ai-overview-auto-panel-no-zone",
    tag: AI, config: auto, hass: () => aiHass({}, { zone: false, dayNight: false, store: false }),
    run: async () => {},
    result: overview,
  },
  {
    name: "ai-overview-regime-day",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => { await d.click(d.find(".reg", "☀ Day")); },
    result: overview,
  },
  {
    name: "ai-overview-regime-night",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => { await d.click(d.find(".reg", "☾ Night")); },
    result: overview,
  },
  {
    name: "ai-overview-collapse-models",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.click(d.find(".model-h", "Humidity", { prefix: true }));
      await d.click(d.find(".model-h", "Temperature", { prefix: true }));
      await d.click(d.find(".model-h", "Humidity", { prefix: true }));
    },
    result: (d) => ({ calls: d.hass.calls, closed: d.all(".model.closed").length, notes: d.texts(".note"), gains: d.texts(".gain-row").length }),
  },
  {
    name: "ai-overview-collapse-all-hides-note",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      for (const m of ["Temperature", "Humidity", "VPD"]) await d.click(d.find(".model-h", m, { prefix: true }));
    },
    result: (d) => ({ calls: d.hass.calls, closed: d.all(".model.closed").length, notes: d.texts(".note") }),
  },
  {
    name: "ai-overview-from-server-options",
    tag: AI, config: cfg,
    hass: () => aiHass({
      ai_ambient_temp: "sensor.room_temperature", ai_ambient_humidity: "sensor.room_humidity",
      ai_closed_models: "{\"vpd\":true,\"humidity\":false}",
      ai_outlet_roles: "{\"ac5:outlet_1\":\"heater\"}",
    }),
    run: async () => {},
    result: overview,
  },
  {
    name: "ai-overview-dev-fallback",
    tag: AI, config: cfg,
    hass: () => aiHass({
      dev_ai_ambient_temp: "sensor.room_temperature", dev_ai_closed_models: "{\"temperature\":true}",
      ai_ambient_humidity: "", dev_ai_ambient_humidity: "sensor.room_humidity",
      dev_ai_learn_level: "FAST", dev_ai_hide_tabs: "0",
    }),
    run: async (d) => { await d.tab("Settings"); },
    result: (d) => ({ settings: settings(d) }),
  },
  {
    name: "ai-overview-no-sensor",
    tag: AI, config: cfg, hass: () => aiHass({}, { noSensor: true }),
    run: async (d) => { await d.tab("Settings"); },
    result: (d) => ({ settings: settings(d) }),
  },
  {
    name: "ai-overview-no-sensor-overview",
    tag: AI, config: cfg, hass: () => aiHass({}, { noSensor: true }),
    run: async () => {},
    result: overview,
  },
  {
    name: "ai-overview-unavailable",
    tag: AI, config: cfg, hass: () => aiHass({}, { state: "unavailable" }),
    run: async () => {},
    result: overview,
  },
  {
    name: "ai-overview-panel-without-sensor",
    tag: AI, config: { type: "custom:spider-ai-card", panel: "dp9", title: "Veg tent" }, hass: () => aiHass(),
    run: async (d) => {},
    result: overview,
  },
  {
    name: "ai-settings-panel-without-sensor",
    tag: AI, config: { type: "custom:spider-ai-card", panel: "dp9" }, hass: () => aiHass(),
    run: async (d) => { await d.tab("Settings"); },
    result: (d) => ({ settings: settings(d), options: d.texts("option") }),
  },
  {
    name: "ai-overview-german",
    tag: AI, config: cfg, hass: () => aiHass({ ai_ambient_temp: "sensor.room_temperature" }, { language: "de" }),
    run: async () => {},
    result: (d) => ({ live: d.texts(".countdown"), notes: d.texts(".note"), fc: d.texts(".fc-note") }),
  },
  {
    name: "ai-settings-german",
    tag: AI, config: cfg, hass: () => aiHass({}, { language: "de" }),
    run: async (d) => {
      await d.click(d.all(".tab")[2]);   // Übersicht, Steuerung, Einstellungen
      await d.click(d.all(".set-collapse-h")[0]);
    },
    result: (d) => ({ notes: d.texts(".note") }),
  },
  {
    name: "ai-empty-german",
    tag: AI, config: cfg, hass: () => aiHass({}, { noSensor: true, language: "de" }),
    run: async () => {},
    result: (d) => ({ empty: d.texts(".empty-s") }),
  },

  // ── Title tap / hide tabs ──
  {
    name: "ai-title-tap",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => { await d.click(d.root.querySelector(".title")!); },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab"), titleAttr: attrs(d, ".title", "title") }),
  },
  {
    name: "ai-title-tap-twice",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.click(d.root.querySelector(".title")!);
      await d.click(d.root.querySelector(".title")!);
    },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab") }),
  },
  {
    name: "ai-hide-tabs-from-server",
    tag: AI, config: cfg, hass: () => aiHass({ ai_hide_tabs: "1" }),
    run: async () => {},
    result: (d) => ({ tabs: d.texts(".tab"), titleAttr: attrs(d, ".title", "title"), heads: d.texts(".model-h").length }),
  },
  {
    name: "ai-hide-tabs-from-server-title-tap",
    tag: AI, config: cfg, hass: () => aiHass({ ai_hide_tabs: "1" }),
    run: async (d) => {
      await d.click(d.root.querySelector(".title")!);
      await d.tab("Settings");
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-hide-tabs-toggle-apply",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.toggle("Hide the tab bar — tap the card title to show it again");
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab"), rows: d.texts(".toggle-row").length }),
  },
  {
    name: "ai-hide-tabs-apply-then-title-tap",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.toggle("Hide the tab bar — tap the card title to show it again");
      await d.apply();
      await d.click(d.root.querySelector(".title")!);
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },

  // ── Settings ──
  {
    name: "ai-settings-render",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => { await d.tab("Settings"); },
    result: (d) => ({ settings: settings(d), options: d.texts("option"), calls: d.hass.calls }),
  },
  {
    name: "ai-settings-render-store-off",
    tag: AI, config: cfg, hass: () => aiHass({}, { store: false, zone: false }),
    run: async (d) => { await d.tab("Settings"); },
    result: (d) => ({ settings: settings(d) }),
  },
  {
    name: "ai-settings-roles-open",
    tag: AI, config: cfg, hass: () => aiHass({ ai_outlet_roles: "{\"ac5:outlet_1\":\"light\",\"ac5:outlet_2\":\"cooler\"}" }),
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.all(".set-collapse-h")[0]);
    },
    result: (d) => ({ settings: settings(d), options: d.texts("option") }),
  },
  {
    name: "ai-settings-learning-speed-apply",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Learning speed"), "fast", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-dev-fallback-apply",
    tag: AI, config: cfg, hass: () => aiHass({ dev_ai_learn_level: "fast", dev_ai_hide_tabs: "0" }),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Learning speed"), "slow", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-outlet-role-apply",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Device roles");
      await d.change(selectIn(d, "AC5 · Outlet 1"), "heater", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-outlet-role-clear-apply",
    tag: AI, config: cfg, hass: () => aiHass({ ai_outlet_roles: "{\"ac5:outlet_1\":\"humidifier\",\"dp1:outlet_9\":\"light\"}" }),
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.all(".set-collapse-h")[0]);
      await d.change(selectIn(d, "AC5 · Outlet 1"), "", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-ambient-apply",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await pickEntity(d, 0, "sensor.room_temperature");
      await pickEntity(d, 1, "sensor.room_humidity");
      await d.apply();
      await d.tab("Overview");
    },
    result: (d) => ({ calls: d.hass.calls, overview: overview(d) }),
  },
  {
    name: "ai-settings-ambient-clear-apply",
    tag: AI, config: cfg, hass: () => aiHass({ ai_ambient_temp: "sensor.room_temperature", ai_ambient_humidity: "sensor.room_humidity" }),
    run: async (d) => {
      await d.tab("Settings");
      await pickEntity(d, 1, "");
      await d.apply();
      await d.tab("Overview");
    },
    result: (d) => ({ calls: d.hass.calls, intake: d.texts(".ic-row") }),
  },
  {
    name: "ai-settings-days-apply",
    tag: AI, config: cfg, hass: () => aiHass({ ai_days: "21" }, { store: false }),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(d.all(".daybox input")[0], "200", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-days-invalid",
    tag: AI, config: cfg, hass: () => aiHass({ ai_days: "0" }, { store: false }),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(d.all(".daybox input")[0], "abc", ["change"]);
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-multi-apply",
    tag: AI, config: cfg, hass: () => aiHass({}, { store: false }),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Learning speed"), "now", ["change"]);
      await pickEntity(d, 1, "sensor.room_humidity");
      await d.section("Device roles");
      await d.change(selectIn(d, "AC5 · Outlet 1"), "dehumidifier", ["change"]);
      await d.change(d.all(".daybox input")[0], "7", ["change"]);
      await d.toggle("Hide the tab bar — tap the card title to show it again");
      await pickEntity(d, 0, "sensor.room_temperature");
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, tabs: d.texts(".tab") }),
  },
  {
    name: "ai-settings-discard",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Learning speed"), "medium", ["change"]);
      await d.toggle("Hide the tab bar — tap the card title to show it again");
      await d.click(d.all(".discard-btn").at(-1)!);
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-draft-survives-tab-switch",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.section("Device roles");
      await d.change(selectIn(d, "AC5 · Outlet 1"), "cooler", ["change"]);
      await d.tab("Overview");
    },
    result: (d) => ({ calls: d.hass.calls, overview: overview(d) }),
  },
  {
    name: "ai-settings-draft-survives-tab-switch-back",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Learning speed"), "fast", ["change"]);
      await d.tab("Overview");
      await d.tab("Settings");
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-panel-picker",
    tag: AI, config: auto, hass: () => aiHass({}, { secondPanel: true, dp2Options: { ai_learn_level: "medium" } }),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Learning speed"), "fast", ["change"]);
      await d.change(selectIn(d, "Panel"), "dp2", ["change"]);
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-settings-panel-picker-apply",
    tag: AI, config: auto, hass: () => aiHass({}, { secondPanel: true }),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(selectIn(d, "Panel"), "dp2", ["change"]);
      await d.change(selectIn(d, "Learning speed"), "now", ["change"]);
      await d.apply();
      await d.tab("Overview");
    },
    result: (d) => ({ calls: d.hass.calls, overview: overview(d) }),
  },

  // ── Profiles and reseed ──
  {
    name: "ai-profile-save",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(d.all(".prof-save input")[0], "  Grow 2  ", ["input"]);
      await d.click(d.find(".prof-btn", "Save"));
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-profile-save-auto-panel",
    tag: AI, config: auto, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.change(d.all(".prof-save input")[0], "Auto grow", ["input"]);
      await d.click(d.find(".prof-btn", "Save"));
    },
    result: (d) => ({ calls: d.hass.calls, msg: d.texts(".msg") }),
  },
  {
    name: "ai-profile-save-failed",
    tag: AI, config: cfg,
    hass: () => { const h = aiHass(); h.failNext.set("sf.ai_save_profile", "store is off"); return h; },
    run: async (d) => {
      await d.tab("Settings");
      await d.change(d.all(".prof-save input")[0], "Grow 3", ["input"]);
      await d.click(d.find(".prof-btn", "Save"));
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-profile-load",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.find("button.pseg", "Load", { root: profileRow(d, "Autumn grow") }));
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls, msg: d.texts(".msg") }),
  },
  {
    name: "ai-profile-load-mismatch",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.find("button.pseg", "Load", { root: profileRow(d, "Old tent") }));
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls, msg: d.texts(".msg") }),
  },
  {
    name: "ai-profile-load-failed",
    tag: AI, config: cfg,
    hass: () => { const h = aiHass(); h.failNext.set("sf.ai_load_profile", "profile 3 not found"); return h; },
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.find("button.pseg", "Load", { root: profileRow(d, "Autumn grow") }));
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls, msg: d.texts(".msg") }),
  },
  {
    name: "ai-profile-delete",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.click(profileRow(d, "Old tent").querySelector(".pdel")!);
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls }),
  },
  {
    name: "ai-reseed",
    tag: AI, config: cfg, hass: () => aiHass(),
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.find(".reseed", "Clean learning data"));
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls, settings: settings(d) }),
  },
  {
    name: "ai-reseed-failed",
    tag: AI, config: cfg,
    hass: () => { const h = aiHass(); h.failNext.set("sf.ai_reseed", "the durable AI store is off"); return h; },
    run: async (d) => {
      await d.tab("Settings");
      await d.click(d.find(".reseed", "Clean learning data"));
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls, msg: d.texts(".msg"), reseedDisabled: d.all(".reseed").map((b) => (b as HTMLButtonElement).disabled) }),
  },

  // ── Embedded in the tent card (Climate AI tab) ──
  {
    name: "ai-embedded-tab",
    tag: TENT, config: tentCfg,
    hass: () => panelHass({ ai_tab: "1" }).with({ "sensor.sf_dp1_ai_confidence": aiSensor() }),
    run: async (d) => {
      await d.tab("Climate AI");
      await embedded(d).settle();
    },
    result: (d) => ({ calls: d.hass.calls, ai: overview(embedded(d)) }),
  },
  {
    name: "ai-embedded-settings-apply",
    tag: TENT, config: tentCfg,
    hass: () => panelHass({ ai_tab: "1" }).with({ "sensor.sf_dp1_ai_confidence": aiSensor() }),
    run: async (d) => {
      await d.tab("Climate AI");
      const ai = embedded(d);
      await ai.settle();
      await ai.tab("Settings");
      await ai.change(selectIn(ai, "Learning speed"), "medium", ["change"]);
      await ai.section("Device roles");
      await ai.change(selectIn(ai, "AC5 · Outlet 1"), "light", ["change"]);
      await ai.apply();
    },
    result: (d) => ({ calls: d.hass.calls, ai: settings(embedded(d)) }),
  },
  {
    name: "ai-embedded-reseed",
    tag: TENT, config: tentCfg,
    hass: () => panelHass({ ai_tab: "1" }).with({ "sensor.sf_dp1_ai_confidence": aiSensor() }),
    run: async (d) => {
      await d.tab("Climate AI");
      const ai = embedded(d);
      await ai.settle();
      await ai.tab("Settings");
      await ai.click(ai.find(".reseed", "Clean learning data"));
      await d.confirmYes();
    },
    result: (d) => ({ calls: d.hass.calls, msg: embedded(d).texts(".msg") }),
  },

  // ── Editor ──
  editorScenario("ai-editor-render", async () => {}),
  editorScenario("ai-editor-pick-panel", async (d) => {
    await d.change(d.all("select")[0], "dp2", ["change"]);
    await d.change(d.all("input")[0], "Flower tent", ["change"]);
    await d.change(d.all("select")[0], "", ["change"]);
  }),
  // ── Controller offline (alarm_settings unavailable): the stored AI options stay ──
  {
    name: "ai-offline-roles-apply",
    tag: AI, config: cfg, hass: () => aiHass({ ai_outlet_roles: JSON.stringify({ "ac5:outlet_1": "humidifier", "ac10:outlet_3": "heater" }) }),
    run: async (d) => {
      await d.unavailable("sensor.sf_dp1_alarm_settings");
      await d.tab("Settings");
      await d.click(d.find(".set-collapse-h", "Device roles", { prefix: true }));
      await d.change(selectIn(d, "AC5 · Outlet 1"), "light", ["change"]);
      await d.apply();
    },
  },
  {
    name: "ai-offline-model-collapse",
    tag: AI, config: cfg, hass: () => aiHass({ ai_closed_models: JSON.stringify({ vpd: true, humidity: true }) }),
    run: async (d) => {
      await d.unavailable("sensor.sf_dp1_alarm_settings");
      await d.click(d.find(".model-h", "Temperature", { prefix: true }));
    },
    result: (d) => ({ calls: d.hass.calls, closed: d.all(".model.closed").length }),
  },
];

export default scenarios;
