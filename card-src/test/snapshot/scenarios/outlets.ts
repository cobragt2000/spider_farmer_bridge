// Tent card: Outlets tab (tiles, pop, mode config, schedule, names, quick row,
// copy panels, strip pills, S-Station device type). Default result = service calls.
import type { Driver } from "../../harness/driver";
import { acStripHass, panelOutletsHass, stationHassLang } from "../../harness/fixtures-outlets";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const stCfg = { type: "custom:spider-farmer-card", panel: "st1" };

const txt = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Open the Outlets tab (panel cards start on Overview). */
async function outletsTab(d: Driver): Promise<void> {
  if (d.has(".tab", "Outlets")) await d.tab("Outlets");
}
/** Click the n-th outlet tile (0-based). */
async function openTile(d: Driver, i: number): Promise<void> {
  await d.click(d.all(".tile-outlet")[i]);
}
/** The input/select of a ".ctl" row by its label. */
function ctlInput(d: Driver, label: string, sel = "select, input, button.toggle"): HTMLElement {
  const ctl = d.all(".ctl").find((c) => txt(c.querySelector(".ctl-label")) === label);
  if (!ctl) throw new Error(`no .ctl "${label}" (have: ${d.all(".ctl .ctl-label").map(txt).join(" | ")})`);
  return ctl.querySelector(sel) as HTMLElement;
}
/** The input/select of a ".dev-row" by its label. */
function rowInput(d: Driver, label: string, sel = "select, input"): HTMLElement {
  const row = d.all(".dev-row").find((r) => txt(r.querySelector(".dev-lbl")) === label);
  if (!row) throw new Error(`no .dev-row "${label}" (have: ${d.all(".dev-row .dev-lbl").map(txt).join(" | ")})`);
  return row.querySelector(sel) as HTMLElement;
}
/** Selects inside the open outlet pop, in order. */
const popSelects = (d: Driver) => d.all(".soil-pop select");

const tileFacts = (d: Driver) => ({
  labels: d.texts(".tile-outlet .tile-label"),
  vals: d.texts(".tile-outlet .tile-val"),
  subs: d.texts(".tile-outlet .tile-sub"),
  sub2: d.texts(".tile-outlet .tile-sub2"),
  qta: d.all(".tile-outlet .tile-qta").length,
});

/** S-Station: pick a device type (by value) and optionally a blower sub-mode, then Apply. */
function stationType(name: string, language: string, type: string, blower?: string): Scenario {
  return {
    name, tag: TENT, config: stCfg, hass: () => stationHassLang({}, language),
    run: async (d) => {
      await openTile(d, 0);
      await d.change(popSelects(d)[0], type, ["change"]);
      if (blower) await d.change(popSelects(d)[1], blower, ["change"]);
      await d.apply();
    },
  };
}

const scenarios: Scenario[] = [
  {
    name: "outlets-tab-render",
    tag: TENT, config: cfg, hass: () => panelOutletsHass({ outlet_colors: "tile" }),
    run: async (d) => { await outletsTab(d); },
    result: (d) => ({
      sections: d.texts(".section-label"),
      ...tileFacts(d),
      styles: d.all(".tile-outlet").map((t) => t.getAttribute("style")),
    }),
  },
  {
    name: "outlets-power-apply",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.click(ctlInput(d, "Power"));
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, vals: d.texts(".tile-outlet .tile-val") }),
  },
  {
    name: "outlets-power-discard",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.click(ctlInput(d, "Power"));
      await d.click(d.all(".discard-btn").at(-1)!);
    },
    result: (d) => ({
      calls: d.hass.calls,
      on: ctlInput(d, "Power").classList.contains("on"),
      applyEnabled: d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled),
    }),
  },
  {
    name: "outlets-mode-cycle-config",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.change(ctlInput(d, "Mode"), "Cycle", ["change"]);
      await d.change(rowInput(d, "Start"), "07:30", ["change"]);
      await d.change(rowInput(d, "Run Duration"), "15", ["change"]);
      await d.change(rowInput(d, "Off Duration"), "45", ["change"]);
      await d.change(rowInput(d, "Execution Times"), "3", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, ...tileFacts(d) }),
  },
  {
    name: "outlets-mode-humidity-direction",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.change(ctlInput(d, "Mode"), "Humidity", ["change"]);
      await d.change(rowInput(d, "Device"), "Dehumidifying", ["change"]);
      await d.apply();
    },
  },
  {
    name: "outlets-mode-timeslot",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.change(ctlInput(d, "Mode"), "Time Slot", ["change"]);
      await d.click(d.find(".sched-actions .add", "+ Add slot"));
      await d.click(d.all(".ts-editor .day")[0]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, ...tileFacts(d) }),
  },
  {
    name: "outlets-schedule-edit",
    tag: TENT, config: cfg, hass: () => panelOutletsHass({ time_12h: "1" }),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 1);
      await d.click(d.all(".ts-editor .day")[6]);
      await d.change(d.all(".ts-editor input[type=time]")[0], "07:15", ["change"]);
      await d.click(d.find(".sched-actions .add", "+ Add slot"));
      await d.change(d.all(".ts-editor input[type=time]")[3], "22:00", ["change"]);
      await d.click(d.all(".ts-editor .period .del")[0]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, sub2: d.texts(".tile-outlet .tile-sub2") }),
  },
  {
    name: "outlets-cycle-extras",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 2);
      const run = d.all(".ctl").find((c) => c.querySelector("input[type=number]"))!.querySelector("input")!;
      await d.change(run, "45", ["input"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, ctls: d.texts(".ctl .ctl-label"), ...tileFacts(d) }),
  },
  {
    name: "outlets-light-env",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 3);
      await d.change(ctlInput(d, "Mode"), "Light Env", ["change"]);
      await d.change(rowInput(d, "Follows"), "Night", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, sub2: d.texts(".tile-outlet .tile-sub2") }),
  },
  {
    name: "outlets-ext-strip-mode",
    tag: TENT, config: { type: "custom:spider-farmer-card", panel: "ac5" }, hass: () => acStripHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.change(ctlInput(d, "Mode"), "Time Slot", ["change"]);
      await d.apply();
      await d.settle(12500);
      await openTile(d, 1);
      await d.change(ctlInput(d, "Mode"), "Temperature", ["change"]);
      await d.change(rowInput(d, "Device"), "Heating", ["change"]);
      await d.apply();
    },
  },
  {
    name: "outlets-rename",
    tag: TENT, config: cfg, hass: () => panelOutletsHass({ custom_outlet_names: "1" }),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.change(d.find(".toggle-row", "Name").querySelector("input")!, "  Exhaust  ", ["input"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, labels: d.texts(".tile-outlet .tile-label"), head: d.texts(".soil-pop-head > span:first-child") }),
  },
  {
    name: "outlets-rename-clear",
    tag: TENT, config: cfg, hass: () => panelOutletsHass({ custom_outlet_names: "1", outlet_name_ac5_1: "Fan", outlet_name_ac5_2: "Light" }),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.change(d.find(".toggle-row", "Name").querySelector("input")!, "", ["input"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, labels: d.texts(".tile-outlet .tile-label") }),
  },
  {
    name: "outlets-quick-plain",
    tag: TENT, config: cfg, hass: () => panelOutletsHass({ outlet_quick: "1" }),
    run: async (d) => {
      await outletsTab(d);
      await d.click(d.all(".oq-row .oq-btn")[0]);
      await d.click(d.all(".oq-row .oq-btn")[1]);
    },
    result: (d) => ({
      calls: d.hass.calls,
      btns: d.all(".oq-row .oq-btn").map((b) => [txt(b), b.className.replace(/\s+/g, " ").trim()]),
    }),
  },
  {
    name: "outlets-quick-remember-off-on",
    tag: TENT, config: cfg,
    hass: () => panelOutletsHass({ outlet_quick: "1", outlet_quick_remember: "1" }, "en", { "switch.sf_ac5_outlet_2": "on" }),
    run: async (d) => {
      await outletsTab(d);
      await d.click(d.all(".oq-row .oq-btn")[1]);
      await d.setHass(d.hass.with({ "switch.sf_ac5_outlet_2": { ...d.hass.states["switch.sf_ac5_outlet_2"], state: "off" } }));
      // HA has echoed the olq_ snapshot long before the quick-on 9 s later.
      await d.echoCardOptions();
      await d.settle(9000);
      await d.click(d.all(".oq-row .oq-btn")[1]);
    },
  },
  {
    name: "outlets-quick-remember-cycle",
    tag: TENT, config: cfg, hass: () => panelOutletsHass({ outlet_quick: "1", outlet_quick_remember: "1" }),
    run: async (d) => {
      await outletsTab(d);
      await d.click(d.all(".oq-row .oq-btn")[2]);
      await d.click(d.all(".oq-row .oq-btn")[0]);
    },
    result: (d) => ({ calls: d.hass.calls, ...tileFacts(d) }),
  },
  {
    name: "outlets-quick-remember-from-server",
    tag: TENT, config: cfg,
    hass: () => panelOutletsHass({
      outlet_quick: "1", outlet_quick_remember: "1",
      olq_ac5_1: JSON.stringify({ mode: "Cycle", config: { cycle_run: "30", cycle_off: "60" } }),
    }, "en", { "switch.sf_ac5_outlet_1": "off" }),
    run: async (d) => {
      await outletsTab(d);
      await d.click(d.all(".oq-row .oq-btn")[0]);
    },
  },
  {
    name: "outlets-quick-badge",
    tag: TENT, config: cfg,
    hass: () => panelOutletsHass({
      outlet_quick: "1", olq_ac5_2: JSON.stringify({ mode: "Time Slot", config: {} }),
    }),
    run: async (d) => { await outletsTab(d); },
    result: (d) => ({
      ...tileFacts(d),
      btns: d.all(".oq-row .oq-btn").map((b) => b.className.replace(/\s+/g, " ").trim()),
    }),
  },
  {
    name: "outlets-quick-names",
    tag: TENT, config: cfg,
    hass: () => panelOutletsHass({ outlet_quick: "1", outlet_quick_names: "1", custom_outlet_names: "1", outlet_name_ac5_2: "Heater" }),
    run: async (d) => { await outletsTab(d); },
    result: (d) => ({ btns: d.texts(".oq-row .oq-btn"), titles: d.all(".oq-row .oq-btn").map((b) => b.getAttribute("title")) }),
  },
  {
    name: "outlets-copy-to",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 1);
      await d.click(d.find(".oc-copybtn", "Copy to…"));
      const boxes = d.all(".oc-ck input") as HTMLInputElement[];
      boxes[0].checked = true;
      boxes[0].dispatchEvent(new Event("change"));
      await d.settle();
      boxes[2].checked = true;
      boxes[2].dispatchEvent(new Event("change"));
      await d.settle();
      await d.click(d.root.querySelector(".oc-apply")!);
    },
    result: (d) => ({ calls: d.hass.calls, panel: d.all(".oc-panel").length }),
  },
  {
    name: "outlets-copy-to-panel",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.click(d.find(".oc-copybtn", "Copy to…"));
      const boxes = d.all(".oc-ck input") as HTMLInputElement[];
      boxes[1].checked = true;
      boxes[1].dispatchEvent(new Event("change"));
      await d.settle();
    },
    result: (d) => ({
      title: d.texts(".oc-title"), cols: d.texts(".oc-colhd"), items: d.texts(".oc-ck"), apply: d.texts(".oc-apply"),
    }),
  },
  {
    name: "outlets-copy-from",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.click(d.find(".oc-copybtn", "Copy from…"));
      await d.click(d.all(".oc-fromitem")[0]);
      await d.click(d.find(".oc-copybtn", "Copy from…"));
      await d.click(d.all(".oc-fromitem")[1]);
    },
    result: (d) => ({ calls: d.hass.calls, from: d.all(".oc-panel").length }),
  },
  {
    name: "outlets-strip-pills",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      const pills = d.all(".section-label .oq-btn");
      await d.click(pills[0]);
      await d.click(pills[1]);
    },
    result: (d) => ({ calls: d.hass.calls, pills: d.texts(".section-label .oq-btn") }),
  },
  {
    name: "outlets-close-pop",
    tag: TENT, config: cfg, hass: () => panelOutletsHass(),
    run: async (d) => {
      await outletsTab(d);
      await openTile(d, 0);
      await d.click(d.root.querySelector(".soil-pop-head ha-icon[icon='mdi:close']")!);
    },
    result: (d) => ({ pops: d.all(".soil-pop").length, open: d.all(".tile-outlet.active").length }),
  },
  // ── S-Station single socket ──
  {
    name: "outlets-station-render",
    tag: TENT, config: stCfg, hass: () => stationHassLang(),
    run: async (d) => { await openTile(d, 0); },
    result: (d) => ({
      ...tileFacts(d),
      options: d.all(".soil-pop select option").map((o) => (o as HTMLOptionElement).value),
      rows: d.texts(".soil-pop .toggle-row > span:first-child"),
    }),
  },
  stationType("outlets-station-dehum", "en", "Dehumidification"),
  stationType("outlets-station-dehum-de", "de", "Dehumidification"),
  stationType("outlets-station-blower", "en", "Blower", "Humidity Priority"),
  stationType("outlets-station-blower-de", "de", "Blower", "Humidity Priority"),
  stationType("outlets-station-heater-de", "de", "Heater"),
  stationType("outlets-station-exhaust", "en", "Exhaust fan"),
  {
    name: "outlets-station-timer-period",
    tag: TENT, config: stCfg, hass: () => stationHassLang(),
    run: async (d) => {
      await openTile(d, 0);
      await d.change(popSelects(d)[0], "Timer period", ["change"]);
      await d.click(d.root.querySelector(".sched-actions .add")!);
      await d.apply();
    },
  },
  {
    name: "outlets-station-timer-loop-de",
    tag: TENT, config: stCfg, hass: () => stationHassLang({}, "de"),
    run: async (d) => {
      await openTile(d, 0);
      await d.change(popSelects(d)[0], "Timer loop", ["change"]);
      const nums = d.all(".soil-pop .dev-row input[type=number]");
      await d.change(nums[0], "45", ["change"]);
      await d.apply();
    },
  },
  {
    name: "outlets-station-light-env",
    tag: TENT, config: stCfg, hass: () => stationHassLang(),
    run: async (d) => {
      await openTile(d, 0);
      await d.change(popSelects(d)[0], "Light Env", ["change"]);
      await d.change(popSelects(d)[1], "Night", ["change"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, sub2: d.texts(".tile-outlet .tile-sub2") }),
  },
  {
    name: "outlets-station-leave-light-env",
    tag: TENT, config: stCfg,
    hass: () => stationHassLang({ oletdir_st1_1: "Night" }, "en", { "select.sf_st1_outlet_1_mode": "Light Env" }),
    run: async (d) => {
      await openTile(d, 0);
      await d.change(popSelects(d)[0], "Heater", ["change"]);
      await d.apply();
    },
  },
  {
    name: "outlets-station-power",
    tag: TENT, config: stCfg, hass: () => stationHassLang(),
    run: async (d) => {
      await openTile(d, 0);
      await d.click(ctlInput(d, "Power"));
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, vals: d.texts(".tile-outlet .tile-val") }),
  },
  {
    name: "outlets-station-rename-de",
    tag: TENT, config: stCfg, hass: () => stationHassLang({ custom_outlet_names: "1" }, "de"),
    run: async (d) => {
      await openTile(d, 0);
      await d.change(d.root.querySelector(".soil-pop .toggle-row input[type=text]")!, "Lampe", ["input"]);
      await d.apply();
    },
  },
  // ── Controller offline (alarm_settings unavailable), strip still online ──
  {
    name: "outlets-offline-rename-light-env",
    tag: TENT, config: cfg,
    hass: () => panelOutletsHass({ custom_outlet_names: "1", oletdir_ac5_4: "Night", outlet_name_ac5_1: "Pump" }, "en",
      { "select.sf_ac5_outlet_4_mode": "Light Env" }),
    run: async (d) => {
      await outletsTab(d);
      await d.unavailable("sensor.sf_dp1_alarm_settings");
      await openTile(d, 3);
      await d.change(d.find(".toggle-row", "Name").querySelector("input")!, "Night light", ["input"]);
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, labels: tileFacts(d).labels }),
  },
];
export default scenarios;
