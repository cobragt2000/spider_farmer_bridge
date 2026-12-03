// Tent card: VPD, Calibration, Alerts and Log tabs.
import type { Driver } from "../../harness/driver";
import { panelHass } from "../../harness/fixtures";
import { alertsHass, logHass, noAlarmSettingsHass, vpdHass } from "../../harness/fixtures-vpd-cali";
import { st } from "../../harness/fake-hass";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const cfg = (tab: string) => ({ type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: tab });
const VPD_ON = { vpd_graph: "1" };

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const text = (el: Element | null | undefined) => norm(el?.textContent);

/** Text of the tab body (card minus header, tab bar and dropdown options). */
function bodyText(d: Driver): string {
  const card = d.root.querySelector("ha-card");
  if (!card) return "";
  const c = card.cloneNode(true) as Element;
  // .cali-live is a live sensor readout (like the controls in `select`), not structural text.
  for (const el of c.querySelectorAll(".header, .tabs, select, style, .cali-live")) el.remove();
  return text(c);
}

/** Snapshots taken during a run (result() only sees the end state). */
const snaps = new WeakMap<Driver, unknown[]>();
const snap = (d: Driver, v: unknown) => {
  const list = snaps.get(d) ?? [];
  list.push(v);
  snaps.set(d, list);
};
const snapsOf = (d: Driver) => snaps.get(d) ?? [];

/**
 * Websocket messages with the history window made relative: snapshot runs share one
 * fake clock, so absolute times depend on how many scenarios ran before.
 */
const wsView = (d: Driver) => d.hass.ws.map((m) => {
  const { start_time, end_time, ...rest } = m;
  const start = Date.parse(String(start_time)), end = Date.parse(String(end_time));
  return { ...rest, window_h: (end - start) / 3_600_000, ended_within_5s: Date.now() - end >= 0 && Date.now() - end < 5000 };
});

const applyEnabled = (d: Driver) => d.all(".save-btn").map((b) => !(b as HTMLButtonElement).disabled);

// ── VPD helpers ──
const btn = (d: Driver, label: string) => d.find("button", label);
const stepper = (d: Driver, sign: "−" | "+", which: 0 | 1) => d.all("b").filter((b) => text(b) === sign)[which] as HTMLElement;

// ── Calibration helpers ──
function ctlSelect(d: Driver, label: string, root: ParentNode = d.root): HTMLSelectElement {
  const ctl = d.all(".ctl", root).find((c) => text(c.querySelector(".ctl-label")) === label);
  const sel = ctl?.querySelector("select");
  if (!sel) throw new Error(`no .ctl select "${label}"`);
  return sel;
}
function probeRow(d: Driver, name: string): Element {
  const row = d.all(".env-row").find((r) => text(r.querySelector(".env-row-head")) === name);
  if (!row) throw new Error(`no probe "${name}"`);
  return row;
}
function offsetInput(d: Driver, label: string): HTMLInputElement {
  const row = d.all(".toggle-row").find((r) => text(r.querySelector("span")) === label);
  const inp = row?.querySelector("input");
  if (!inp) throw new Error(`no offset row "${label}"`);
  return inp;
}

// ── Alerts helpers ──
function alertRow(d: Driver, name: string): Element {
  const row = d.all(".alert-row, .alert-bool").find((r) => {
    const t = text(r.querySelector(".alert-name"));
    return t === name || t.startsWith(`${name} `);
  });
  if (!row) throw new Error(`no alert row "${name}"`);
  return row;
}
function alertSelect(d: Driver, name: string, field: "Min" | "Max"): HTMLSelectElement {
  const av = [...alertRow(d, name).querySelectorAll(".av")].find((a) => text(a.querySelector(".av-lbl")) === field);
  const sel = av?.querySelector("select");
  if (!sel) throw new Error(`no ${field} on "${name}"`);
  return sel;
}
const alertToggle = (d: Driver, name: string) => alertRow(d, name).querySelector("button.toggle") as HTMLElement;

// ── Log helpers ──
function logView(d: Driver): unknown {
  return {
    count: d.texts(".log-count"),
    rows: d.all(".log-row").map((r) => ({
      cls: r.className.split(/\s+/).filter(Boolean).sort(),
      title: text(r.querySelector(".log-title")),
      time: text(r.querySelector(".log-time")),
    })),
    empty: d.texts(".cali-empty"),
    filters: d.texts(".log-filters .ctl-label"),
    options: d.all(".log-filters select").map((s) => [...(s as HTMLSelectElement).options].map((o) => [o.value, norm(o.text)])),
    date: d.all(".log-filters input[type=date]").map((i) => (i as HTMLInputElement).value),
  };
}
const logSelect = (d: Driver, label: string) => ctlSelect(d, label, d.root.querySelector(".log-filters") ?? d.root);

const scenarios: Scenario[] = [
  // ── VPD ──
  {
    name: "vpd-controls-persist",
    tag: TENT, config: cfg("vpd"), hass: () => vpdHass(VPD_ON),
    run: async (d) => {
      await d.click(btn(d, "Trend"));
      await d.click(btn(d, "Grid"));
      await d.click(btn(d, "Grid"));
      await d.click(btn(d, "🌸 Flowering"));
      await d.click(btn(d, "⚙ Custom"));
      await d.click(stepper(d, "+", 1));
      await d.click(stepper(d, "+", 1));
      await d.click(stepper(d, "−", 0));
      await d.click(stepper(d, "+", 0));
      await d.click(stepper(d, "+", 0));
      await d.click(d.root.querySelector("button.toggle") as HTMLElement);
      await d.click(d.root.querySelector("button.toggle") as HTMLElement);
      snap(d, bodyText(d));
    },
    result: (d) => ({ calls: d.hass.calls, ws: wsView(d), text: snapsOf(d) }),
  },
  {
    name: "vpd-trend-initial-history",
    tag: TENT, config: cfg("vpd"), hass: () => vpdHass({ ...VPD_ON, vpd_view: "trend", vpd_highlight: "1" }),
    run: async (d) => { await d.settle(500); },
    result: (d) => ({ calls: d.hass.calls, ws: wsView(d), text: bodyText(d) }),
  },
  {
    name: "vpd-plan-source",
    tag: TENT, config: cfg("vpd"), hass: () => vpdHass(VPD_ON, { plan: true }),
    run: async (d) => {
      snap(d, bodyText(d));
      await d.click(d.find("span", "use planting plan instead →"));
      snap(d, bodyText(d));
      await d.click(btn(d, "🌱 Propagation"));
      await d.click(btn(d, "⚙ Custom"));
      await d.click(d.find("span", "use stage buttons instead →"));
      snap(d, bodyText(d));
      await d.click(btn(d, "⚙ Custom"));
      snap(d, bodyText(d));
    },
    result: (d) => ({ calls: d.hass.calls, text: snapsOf(d) }),
  },
  {
    name: "vpd-readings-leaf",
    tag: TENT, config: cfg("vpd"), hass: () => vpdHass({ ...VPD_ON, vpd_leaf: "1", vpd_stage: "prop" }),
    run: async () => {},
    result: (d) => bodyText(d),
  },
  {
    name: "vpd-fahrenheit-custom-band-no-leaf-sensor",
    tag: TENT, config: cfg("vpd"),
    hass: () => vpdHass({ ...VPD_ON, vpd_leaf: "1", vpd_stage: "custom", vpd_custom: "[0.9,1.3]" }, { fahrenheit: true, noLeafSensor: true }),
    run: async () => {},
    result: (d) => bodyText(d),
  },
  {
    name: "vpd-waiting-for-readings",
    tag: TENT, config: cfg("vpd"), hass: () => vpdHass(VPD_ON, { noTemp: true }),
    run: async () => {},
    result: (d) => bodyText(d),
  },

  // ── Calibration ──
  {
    name: "cali-render",
    tag: TENT, config: cfg("calibration"), hass: () => panelHass(),
    run: async () => {},
    result: (d) => ({
      sections: d.texts(".section-label"),
      ctl: d.texts(".ctl-label"),
      probes: d.texts(".env-row-head"),
      rows: d.texts(".toggle-row > span:first-child"),
      offsets: d.all(".toggle-row input").map((i) => (i as HTMLInputElement).value),
      spots: d.all(".leaf-spots input").map((i) => (i as HTMLInputElement).value),
      foot: d.texts(".leaf-cal-foot > span"),
      useBtn: d.texts(".leaf-apply"),
      selected: d.all(".ctl select").map((s) => (s as HTMLSelectElement).value),
      apply: applyEnabled(d),
    }),
  },
  {
    name: "cali-stage-apply",
    tag: TENT, config: cfg("calibration"), hass: () => panelHass(),
    run: async (d) => {
      await d.change(ctlSelect(d, "Air Temp"), "0.5");
      await d.change(ctlSelect(d, "CO2"), "-30");
      await d.change(ctlSelect(d, "Moisture", probeRow(d, "Front Left")), "2");
      await d.change(ctlSelect(d, "Substrate", probeRow(d, "Front Left")), "Coco");
      await d.change(offsetInput(d, "Leaf offset (day)"), "-1.54", ["change"]);
      const spots = d.all(".leaf-spots input");
      const vals = ["22", "22.4", "22.8", "23", "23.3"];
      for (let i = 0; i < 5; i++) await d.change(spots[i], vals[i], ["input"]);
      snap(d, d.texts(".leaf-cal-foot > span"));
      await d.click(d.find(".leaf-apply", "Use for day"));
      await d.seg("Night");
      snap(d, d.texts(".leaf-apply"));
      await d.change(d.all(".leaf-spots input")[4], "", ["input"]);
      snap(d, d.texts(".leaf-cal-foot > span"));
      await d.click(d.find(".leaf-apply", "Use for night"));
      snap(d, d.all(".toggle-row input").map((i) => (i as HTMLInputElement).value));
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, snaps: snapsOf(d) }),
  },
  {
    name: "cali-discard-and-leave",
    tag: TENT, config: cfg("calibration"), hass: () => panelHass(),
    run: async (d) => {
      await d.change(ctlSelect(d, "Air Humidity"), "3");
      await d.click(d.all(".discard-btn").at(-1)!);
      await d.change(ctlSelect(d, "EC", probeRow(d, "Front Left")), "0.5");
      await d.tab("Log");
      await d.tab("Calibration");
    },
    result: (d) => ({ calls: d.hass.calls, apply: applyEnabled(d), selected: d.all(".ctl select").map((s) => (s as HTMLSelectElement).value) }),
  },
  {
    name: "cali-sensor-cleaning",
    tag: TENT, config: cfg("calibration"), hass: () => panelHass(),
    run: async (d) => {
      await d.click(btn(d, "Start cleaning"));
      await d.setHass(d.hass.with({
        "binary_sensor.sf_dp1_sensor_cleaning": st("binary_sensor.sf_dp1_sensor_cleaning", "on"),
        "sensor.sf_dp1_sensor_cleaning_time": st("sensor.sf_dp1_sensor_cleaning_time", "3900"),
        "sensor.sf_dp1_sensor_cleaning_phase": st("sensor.sf_dp1_sensor_cleaning_phase", "1"),
      }));
      snap(d, bodyText(d));
      await d.click(btn(d, "Stop cleaning"));
    },
    result: (d) => ({ calls: d.hass.calls, text: snapsOf(d) }),
  },
  {
    name: "cali-leaf-vpd-hidden",
    tag: TENT, config: cfg("calibration"), hass: () => panelHass({ leaf_vpd_tile: "0" }),
    run: async () => {},
    result: (d) => ({ sections: d.texts(".section-label"), spots: d.all(".leaf-spots input").length }),
  },

  // ── Alerts ──
  {
    name: "alerts-render",
    tag: TENT, config: cfg("alerts"), hass: () => alertsHass(),
    run: async () => {},
    result: (d) => ({
      note: d.texts(".alert-note"),
      sections: d.texts(".section-label"),
      rows: d.all(".alert-row").map((r) => ({
        name: text(r.querySelector(".alert-name")),
        off: r.classList.contains("off"),
        fields: [...r.querySelectorAll(".av")].map((a) => {
          const s = a.querySelector("select") as HTMLSelectElement;
          return { label: text(a.querySelector(".av-lbl")), value: s.value, n: s.options.length, first: s.options[0]?.value, last: s.options[s.options.length - 1]?.value, unit: text(a.querySelector(".unit")) };
        }),
      })),
      other: d.all(".alert-bool").map((r) => ({ name: text(r.querySelector(".alert-name")), on: r.querySelector(".toggle")?.classList.contains("on") })),
      apply: applyEnabled(d),
    }),
  },
  {
    name: "alerts-edit-apply",
    tag: TENT, config: cfg("alerts"), hass: () => alertsHass(),
    run: async (d) => {
      await d.change(alertSelect(d, "Air Temp", "Min"), "17");
      await d.change(alertSelect(d, "PPFD", "Max"), "1200");
      await d.change(alertSelect(d, "PPFD", "Min"), "200");
      await d.click(alertToggle(d, "VPD"));
      await d.click(alertToggle(d, "Air Humi"));
      await d.change(alertSelect(d, "Soil EC", "Max"), "2.5");
      await d.click(alertToggle(d, "Device Offline"));
      await d.click(alertToggle(d, "Dehumidifier Water Full"));
      snap(d, d.all(".alert-row").map((r) => r.classList.contains("off")));
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, snaps: snapsOf(d), apply: applyEnabled(d) }),
  },
  {
    name: "alerts-discard-and-leave",
    tag: TENT, config: cfg("alerts"), hass: () => alertsHass(),
    run: async (d) => {
      await d.click(alertToggle(d, "CO2"));
      snap(d, applyEnabled(d));
      await d.click(d.all(".discard-btn").at(-1)!);
      snap(d, applyEnabled(d));
      await d.change(alertSelect(d, "Air Humi", "Max"), "75");
      await d.tab("Log");
      await d.tab("Alerts");
    },
    result: (d) => ({ calls: d.hass.calls, snaps: snapsOf(d), apply: applyEnabled(d), humiMax: alertSelect(d, "Air Humi", "Max").value }),
  },
  {
    name: "alerts-not-reported",
    tag: TENT, config: cfg("alerts"), hass: () => noAlarmSettingsHass(),
    run: async () => {},
    result: (d) => bodyText(d),
  },

  // ── Log ──
  {
    name: "log-filters",
    tag: TENT, config: cfg("log"), hass: () => logHass(),
    run: async (d) => {
      snap(d, logView(d));
      await d.change(logSelect(d, "Type"), "VPD", ["change"]);
      snap(d, logView(d));
      await d.change(logSelect(d, "Device"), "ac5", ["change"]);
      snap(d, logView(d));
      await d.change(logSelect(d, "Type"), "all", ["change"]);
      snap(d, logView(d));
      await d.change(logSelect(d, "Device"), "dp1", ["change"]);
      await d.change(d.root.querySelector(".log-filters input[type=date]")!, "2026-11-19", ["change"]);
      snap(d, logView(d));
      await d.change(d.root.querySelector(".log-filters input[type=date]")!, "", ["change"]);
      snap(d, logView(d));
    },
    result: (d) => ({ calls: d.hass.calls, views: snapsOf(d) }),
  },
  {
    name: "log-empty",
    tag: TENT, config: cfg("log"), hass: () => panelHass(),
    run: async () => {},
    result: (d) => ({ view: logView(d), text: bodyText(d) }),
  },
  // ── Controller offline (alarm_settings unavailable): the stored band and stage stay ──
  {
    name: "vpd-offline-custom-band-step",
    tag: TENT, config: cfg("vpd"), hass: () => vpdHass({ ...VPD_ON, vpd_stage: "custom", vpd_custom: "[0.6,0.9]" }),
    run: async (d) => {
      await d.unavailable("sensor.sf_dp1_alarm_settings");
      snap(d, { stage: d.texts("button.on"), text: bodyText(d) });
      const plus = d.all("b").filter((e) => text(e) === "+");
      await d.click(plus[1]);
    },
    result: (d) => ({ calls: d.hass.calls, snaps: snapsOf(d) }),
  },
];
export default scenarios;
