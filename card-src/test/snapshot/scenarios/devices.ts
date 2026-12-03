// Device tiles on Overview: tile states, summary, colours, the pops' Apply call
// sequences (light / fan / blower / heater / humidifier / dehumidifier), the
// quick-toggle row with and without "remember", the dehumidifier cooldown.
//
// These run on the real card (Overview renders ctx.devices); the
// same steps also run against the devices module alone in a minimal host
// (test/component/devices/devices.test.ts), which isolates device regressions.
import { vi } from "vitest";
import type { Driver } from "../../harness/driver";
import { panelHass } from "../../harness/fixtures";
import { alarmSettings, devicesHass, modeSel, st } from "../../harness/fixtures-devices";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const P = "sf_dp1_";
const MODES = ["Manual", "Time Slot", "Cycle", "Environment"];

const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function tile(d: Driver, label: string): HTMLElement {
  const t = d.all(".tile-device").find((x) => norm(x.querySelector(".tl-name")) === label);
  if (!t) throw new Error(`no device tile "${label}" (have: ${d.texts(".tile-device .tl-name").join(" | ")})`);
  return t as HTMLElement;
}
function row(d: Driver, label: string): Element {
  const r = d.all(".soil-pop .dev-row").find((x) => norm(x.querySelector(".dev-lbl")) === label);
  if (!r) throw new Error(`no pop row "${label}" (have: ${d.texts(".soil-pop .dev-lbl").join(" | ")})`);
  return r;
}
const open = (d: Driver, label: string) => d.click(tile(d, label));
const pick = (d: Driver, label: string, value: string) => d.change(row(d, label).querySelector("select")!, value);
const flip = (d: Driver, label: string) => d.click(row(d, label).querySelector("button.toggle")!);
const setTime = (d: Driver, label: string, i: number, v: string) =>
  d.change(row(d, label).querySelectorAll("input")[i], v, ["change"]);
const setDur = (d: Driver, label: string, i: number, v: string) =>
  d.change(row(d, label).querySelectorAll("input")[i], v, ["input"]);
const quick = (d: Driver, label: string) => d.click(d.find(".oq-btn", label));
const classes = (d: Driver, sel: string) =>
  d.all(sel).map((e) => e.className.split(/\s+/).filter(Boolean).join(" "));

// The snapshot runs share one fake clock that every scenario advances; pin it so the
// cooldown countdown and the history window do not depend on the scenarios run before.
const T0 = new Date("2026-11-20T12:00:00Z");
const atT0 = (h: Scenario["hass"]): Scenario["hass"] => () => {
  if (vi.isFakeTimers()) vi.setSystemTime(T0);
  return h();
};

const base = (name: string, hass: Scenario["hass"], run: Scenario["run"], result?: Scenario["result"]): Scenario => ({
  name, tag: TENT, config: cfg, hass: atT0(hass), run, ...(result ? { result } : {}),
});

const scenarios: Scenario[] = [
  // ── tiles ──
  base("devices-tile-values", () => panelHass(), async () => {}, (d) => ({
    names: d.texts(".tile-device .tl-name"),
    vals: d.texts(".tile-device .tile-val"),
    graphs: d.all(".tile-device .device-graph-btn").length,
  })),
  base("devices-tile-summary", () => devicesHass({ tile_summary: "1", time_12h: "1" }, {
    [`select.${P}light_1_mode`]: modeSel("light_1_mode", "Time Slot", ["Manual", "Time Slot", "PPFD", "PPFD - Plan"]),
    [`select.${P}light_2_mode`]: modeSel("light_2_mode", "PPFD", ["Manual", "Time Slot", "PPFD", "PPFD - Plan"]),
    [`select.${P}fan_mode_set`]: modeSel("fan_mode_set", "Time Slot", MODES),
    [`select.${P}blower_mode_set`]: modeSel("blower_mode_set", "Cycle", MODES),
    [`text.${P}blower_cycle_run`]: st(`text.${P}blower_cycle_run`, "01:30:00"),
    [`text.${P}blower_cycle_off`]: st(`text.${P}blower_cycle_off`, "00:00:45"),
    [`select.${P}heater_mode_set`]: modeSel("heater_mode_set", "Temperature", ["Manual", "Time Slot", "Cycle", "Temperature"]),
    [`select.${P}humidifier_mode_set`]: modeSel("humidifier_mode_set", "Humidity", ["Manual", "Time Slot", "Cycle", "Humidity"]),
  }), async () => {}, (d) => d.texts(".tile-summary")),
  base("devices-tile-colours", () => devicesHass({ device_colors: "tile" }, {
    [`sensor.${P}humidifier_tank`]: st(`sensor.${P}humidifier_tank`, "Empty"),
    [`light.${P}light_2`]: st(`light.${P}light_2`, "unavailable"),
    [`switch.${P}heater`]: st(`switch.${P}heater`, "on", { offline: true }),
    [`fan.${P}fan`]: st(`fan.${P}fan`, "off", { offline: true }),
    [`select.${P}blower_mode_set`]: modeSel("blower_mode_set", "Time Slot", MODES),
  }), async () => {}, (d) => ({
    styles: d.all(".tile-device").map((t) => t.getAttribute("style")),
    vals: d.texts(".tile-device .tile-val"),
    valStyles: d.all(".tile-device .tile-val").map((t) => t.getAttribute("style")),
  })),
  base("devices-level-graph", () => devicesHass(), async (d) => {
    await d.click(tile(d, "Heater").querySelector(".device-graph-btn")!);
  }, (d) => ({ ws: d.hass.ws, active: classes(d, ".tile-device.active").length })),

  // ── light ──
  base("devices-light-brightness", () => panelHass(), async (d) => {
    await open(d, "Light 1");
    await pick(d, "Brightness", "50");
    await d.apply();
  }),
  base("devices-light-timeslot", () => devicesHass(), async (d) => {
    await open(d, "Light 1");
    await pick(d, "Mode", "Time Slot");
    await setTime(d, "Lighting period", 0, "07:00");
    await pick(d, "Target Brightness", "80");
    await pick(d, "Simulate Sunrise/Sunset", "15");
    await d.apply();
  }),
  base("devices-light-ppfd", () => devicesHass(), async (d) => {
    await open(d, "Light 1");
    await pick(d, "Mode", "PPFD");
    await pick(d, "Target PPFD", "700");
    await pick(d, "Dimming Range Min", "40");
    await pick(d, "Go dark", "30");
    await d.apply();
  }),
  base("devices-light-ppfd-view", () => devicesHass({}, {
    [`select.${P}light_1_mode`]: modeSel("light_1_mode", "PPFD", ["Manual", "Time Slot", "PPFD", "PPFD - Plan"]),
  }), async (d) => { await open(d, "Light 1"); }, (d) => ({
    rows: d.texts(".soil-pop .dev-lbl"),
    vals: d.texts(".soil-pop .dev-val"),
    dli: d.texts(".tile-dli"),
  })),
  base("devices-light-ppfd-plan", () => devicesHass({ tile_summary: "1" }, {
    [`sensor.${P}plan`]: st(`sensor.${P}plan`, "active", {
      active: true, progress: { stageId: "s1" },
      stages: [{ stageId: "s1", light1: { ppfd_target: 10, ppfd_start: "05:00", ppfd_stop: "23:00" } }],
    }),
    [`select.${P}light_1_mode`]: modeSel("light_1_mode", "PPFD - Plan", ["Manual", "Time Slot", "PPFD", "PPFD - Plan"]),
    [`number.${P}light_1_ppfd_target`]: st(`number.${P}light_1_ppfd_target`, "unknown", { min: 0, max: 1500, step: 10 }),
  }), async (d) => { await open(d, "Light 1"); }, (d) => ({
    dli: d.texts(".tile-dli"),
    summary: d.texts(".tile-summary"),
    modes: [...row(d, "Mode").querySelectorAll("option")].map((o) => o.getAttribute("value")),
  })),

  // ── fan / blower ──
  base("devices-fan-manual", () => devicesHass(), async (d) => {
    await open(d, "Fan");
    await pick(d, "Speed", "70");
    await pick(d, "Oscillation", "5");
    await flip(d, "Natural Wind");
    await flip(d, "Power");
    await d.apply();
  }),
  base("devices-fan-cycle", () => devicesHass(), async (d) => {
    await open(d, "Fan");
    await pick(d, "Mode", "Cycle");
    await setTime(d, "Start Time", 0, "09:30");
    await setDur(d, "Run Duration", 0, "1");
    await pick(d, "Execution Times", "5");
    await pick(d, "Gear", "6");
    await pick(d, "Standby Speed", "3");
    await d.apply();
  }),
  base("devices-fan-environment", () => devicesHass(), async (d) => {
    await open(d, "Fan");
    await pick(d, "Mode", "Environment");
    await pick(d, "Run Mode", "Prioritize Humidity");
    await pick(d, "Gear", "0");
    await pick(d, "Standby Speed", "8");
    await d.apply();
  }),
  base("devices-blower-environment", () => devicesHass(), async (d) => {
    await open(d, "Blower");
    await pick(d, "Running Speed", "0");
    await pick(d, "Standby Speed", "39");
    await flip(d, "Close CO2 Device");
    await d.apply();
  }),
  base("devices-blower-manual", () => devicesHass(), async (d) => {
    await open(d, "Blower");
    await pick(d, "Mode", "Manual");
    await pick(d, "Speed", "80");
    await d.apply();
  }),
  base("devices-discard", () => devicesHass(), async (d) => {
    await open(d, "Fan");
    await pick(d, "Speed", "70");
    await d.click(d.root.querySelector(".soil-pop .discard-btn")!);
  }, (d) => ({ calls: d.hass.calls, staged: d.all(".soil-pop .dev-row.staged").length })),

  // ── climate ──
  base("devices-heater-manual", () => devicesHass(), async (d) => {
    await open(d, "Heater");
    await flip(d, "Power");
    await pick(d, "Gear", "5");
    await d.apply();
  }),
  base("devices-heater-to-manual", () => devicesHass({}, {
    [`select.${P}heater_mode_set`]: modeSel("heater_mode_set", "Time Slot", MODES),
  }), async (d) => {
    await open(d, "Heater");
    await pick(d, "Mode", "Manual");
    await d.apply();
  }),
  base("devices-heater-cycle", () => devicesHass({}, {
    [`select.${P}heater_mode_set`]: modeSel("heater_mode_set", "Cycle", MODES),
  }), async (d) => {
    await open(d, "Heater");
    await setDur(d, "Closing Time", 1, "30");
    await pick(d, "Execution Times", "3");
    await pick(d, "Gear", "8");
    await d.apply();
  }),
  base("devices-heater-temperature", () => devicesHass({}, {
    [`select.${P}heater_mode_set`]: modeSel("heater_mode_set", "Temperature", ["Manual", "Time Slot", "Cycle", "Temperature"]),
  }), async (d) => {
    await open(d, "Heater");
    await pick(d, "Gear", "7");
    await d.apply();
  }),
  base("devices-humidifier-humidity", () => devicesHass({}, {
    [`select.${P}humidifier_mode_set`]: modeSel("humidifier_mode_set", "Humidity", ["Manual", "Time Slot", "Cycle", "Humidity"]),
  }), async (d) => {
    await open(d, "Humidifier");
    await pick(d, "Gear", "Automatic");
    await d.apply();
  }),
  base("devices-dehumidifier-level", () => devicesHass(), async (d) => {
    await open(d, "Dehumidifier");
    await pick(d, "Wind Speed", "Low");
    await d.apply();
  }),
  base("devices-dehumidifier-manual", () => devicesHass(), async (d) => {
    await open(d, "Dehumidifier");
    await pick(d, "Mode", "Manual");
    await pick(d, "Wind Speed", "Low");
    await d.apply();
  }),

  // ── quick-toggle row ──
  base("devices-quick-row", () => devicesHass({ device_quick: "1" }), async (d) => {
    await quick(d, "Fan");
    await quick(d, "Blower");
    await quick(d, "Heater");
  }, (d) => ({ calls: d.hass.calls, cls: classes(d, ".oq-btn") })),
  base("devices-quick-remember-off", () => devicesHass({ device_quick: "1", device_quick_remember: "1" }), async (d) => {
    await quick(d, "Blower");
    await d.setHass(d.hass.with({
      [`fan.${P}blower`]: st(`fan.${P}blower`, "off", { percentage: 0 }),
      [`select.${P}blower_mode_set`]: modeSel("blower_mode_set", "Manual", MODES),
      [`sensor.${P}alarm_settings`]: alarmSettings({
        device_quick: "1", device_quick_remember: "1", dlq_blower: JSON.stringify({ mode: "Environment" }),
      }),
    }));
  }, (d) => ({ calls: d.hass.calls, qta: d.texts(".tile-qta"), cls: classes(d, ".oq-btn") })),
  base("devices-quick-remember-on", () => devicesHass(
    { device_quick: "1", device_quick_remember: "1", dlq_blower: JSON.stringify({ mode: "Environment" }) },
    {
      [`fan.${P}blower`]: st(`fan.${P}blower`, "off", { percentage: 0 }),
      [`select.${P}blower_mode_set`]: modeSel("blower_mode_set", "Manual", MODES),
    }), async (d) => {
    await quick(d, "Blower");
    // HA echoes the cleared profile (the card drops it at once, before the echo).
    await d.setHass(d.hass.with({
      [`sensor.${P}alarm_settings`]: alarmSettings({ device_quick: "1", device_quick_remember: "1", dlq_blower: "" }),
    }));
  }, (d) => ({ calls: d.hass.calls, cls: classes(d, ".oq-btn"), qta: d.texts(".tile-qta") })),
  base("devices-apply-clears-quick-profile", () => devicesHass(
    { dlq_fan: JSON.stringify({ mode: "Cycle" }) },
    { [`fan.${P}fan`]: st(`fan.${P}fan`, "off", { percentage: 0 }) }), async (d) => {
    await open(d, "Fan");
    await pick(d, "Speed", "70");
    await d.apply();
  }),

  // ── dehumidifier cooldown ──
  base("devices-cooldown-witnessed", () => devicesHass({ cooldown_show: "1" }), async (d) => {
    await d.setHass(d.hass.with({ [`switch.${P}dehumidifier`]: st(`switch.${P}dehumidifier`, "off") }));
    await d.settle(1500); // two 1 Hz ticks by the end of the scenario
  }, (d) => ({ pill: d.texts(".tile-device .cd-pill .cd-txt"), vals: d.texts(".tile-device .tile-val") })),
  base("devices-cooldown-demand", () => devicesHass({ cooldown_show: "1" }, {
    [`switch.${P}dehumidifier`]: { ...st(`switch.${P}dehumidifier`, "off"), last_changed: "2026-11-20T11:58:30+00:00" },
    [`sensor.${P}humidity`]: st(`sensor.${P}humidity`, "70", { unit_of_measurement: "%" }),
  }), async (d) => { await d.settle(1500); }, (d) => ({ pill: d.texts(".tile-device .cd-pill .cd-txt") })),
  // ── Card re-attached while "Saving…" / controller offline ──
  base("devices-saving-after-reattach", () => devicesHass(), async (d) => {
    await open(d, "Fan");
    await pick(d, "Speed", "70");
    await d.apply();
    await d.reattach();
    await d.settle(13_000);
  }, (d) => ({ calls: d.hass.calls, bar: d.texts(".soil-pop .save-btn") })),
  base("devices-offline-summary-quick", () => devicesHass({ tile_summary: "1", device_quick: "1" }), async (d) => {
    await d.unavailable(`sensor.${P}alarm_settings`);
  }, (d) => ({ summary: d.texts(".tile-summary"), quick: d.texts(".oq-btn") })),
];
export default scenarios;
