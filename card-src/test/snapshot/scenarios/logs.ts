// Tent card: Outlets Log and Device Log tabs (range buttons, history requests,
// timeline rendering). Result: {calls, ws} or rendered timeline facts.
import { vi } from "vitest";
import type { Driver } from "../../harness/driver";
import type { FakeHass } from "../../harness/fake-hass";
import { panelHass } from "../../harness/fixtures";
import { panelHistoryHass } from "../../harness/fixtures-outlets";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const olog = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "outlets_log" };
const dlog = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "device_log" };

/** Timestamps in these snapshots are absolute: pin the clock before the card mounts
 * (otherwise they depend on how much fake time earlier scenarios advanced). */
const at0 = (make: () => FakeHass) => () => {
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
  return make();
};

const calls = (d: Driver) => ({ calls: d.hass.calls, ws: d.hass.ws });
const timeline = (d: Driver) => ({
  ranges: d.texts(".olog-rb"),
  on: d.texts(".olog-rb.on"),
  names: d.texts(".olog-nm"),
  cur: d.texts(".olog-cur"),
  segs: d.all(".olog-seg").map((s) => s.getAttribute("style")),
  axis: d.texts(".olog-axis span"),
  tick: d.root.querySelector(".olog-tl")?.getAttribute("style"),
  events: d.texts(".olog-exp .olog-ev"),
});

const scenarios: Scenario[] = [
  {
    name: "logs-outlets-initial",
    tag: TENT, config: olog, hass: at0(() => panelHass({ outlets_log: "1" })),
    run: async () => {},
    result: calls,
  },
  {
    name: "logs-outlets-range-7d",
    tag: TENT, config: olog, hass: at0(() => panelHass({ outlets_log: "1" })),
    run: async (d) => { await d.click(d.find(".olog-rb", "7d")); },
    result: (d) => ({ ...calls(d), on: d.texts(".olog-rb.on"), axis: d.texts(".olog-axis span") }),
  },
  {
    name: "logs-outlets-server-range",
    tag: TENT, config: olog, hass: at0(() => panelHass({ outlets_log: "1", olog_range: "6" })),
    run: async (d) => { await d.click(d.find(".olog-rb", "12h")); },
    result: (d) => ({ ...calls(d), on: d.texts(".olog-rb.on"), axis: d.texts(".olog-axis span") }),
  },
  {
    name: "logs-outlets-from-tab",
    tag: TENT, config: { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] },
    hass: at0(() => panelHass({ outlets_log: "1" })),
    run: async (d) => { await d.tab("Outlets Log"); },
    result: (d) => ({ ws: d.hass.ws, names: d.texts(".olog-nm") }),
  },
  {
    name: "logs-outlets-timeline",
    tag: TENT, config: olog, hass: at0(() => panelHistoryHass({ outlets_log: "1" })),
    run: async (d) => {
      await d.settle();
      await d.click(d.all(".olog-row")[1]);
    },
    result: timeline,
  },
  {
    name: "logs-outlets-timeline-1h",
    tag: TENT, config: olog, hass: at0(() => panelHistoryHass({ outlets_log: "1", olog_range: "1" })),
    run: async (d) => {
      await d.settle();
      await d.click(d.all(".olog-row")[0]);
    },
    result: timeline,
  },
  {
    name: "logs-outlets-row-toggle",
    tag: TENT, config: olog, hass: at0(() => panelHistoryHass({ outlets_log: "1" })),
    run: async (d) => {
      await d.settle();
      await d.click(d.all(".olog-row")[0]);
      await d.click(d.all(".olog-row")[1]);
      await d.click(d.all(".olog-row")[1]);
    },
    result: (d) => ({ open: d.all(".olog-exp").length, expanded: d.all(".olog-row").map((r) => r.getAttribute("aria-expanded")) }),
  },
  {
    name: "logs-device-initial",
    tag: TENT, config: dlog, hass: at0(() => panelHass({ device_log: "1" })),
    run: async () => {},
    result: (d) => ({ ...calls(d), names: d.texts(".olog-nm") }),
  },
  {
    name: "logs-device-range-7d",
    tag: TENT, config: dlog, hass: at0(() => panelHass({ device_log: "1", time_12h: "1" })),
    run: async (d) => { await d.click(d.find(".olog-rb", "7d")); },
    result: calls,
  },
  {
    name: "logs-device-timeline",
    tag: TENT, config: dlog, hass: at0(() => panelHistoryHass({ device_log: "1", time_12h: "1" })),
    run: async (d) => {
      await d.settle();
      await d.click(d.all(".olog-row")[2]);
    },
    result: timeline,
  },
  // ── Controller offline / card re-attached while the log is open ──
  {
    name: "logs-outlets-offline-range",
    tag: TENT, config: olog, hass: at0(() => panelHass({ outlets_log: "1", olog_range: "6" })),
    run: async (d) => { await d.unavailable("sensor.sf_dp1_alarm_settings"); },
    result: (d) => ({ tabs: d.texts(".tab"), on: d.texts(".olog-rb.on"), axis: d.texts(".olog-axis span") }),
  },
  {
    // Left open for minutes: the card's tail refreshes must not invent switch
    // events (AUDIT-K3: "Off · 3h ago" must not become "Off · 1m ago").
    name: "logs-outlets-open-minutes",
    tag: TENT, config: olog, hass: at0(() => panelHistoryHass({ outlets_log: "1" })),
    run: async (d) => {
      await d.settle();
      await d.click(d.all(".olog-row")[1]);
      await d.settle(5 * 60_000);
    },
    // The oldest entry is the window start, which slides with the 60 s re-render (CHANGES.md).
    result: (d) => ({ cur: d.texts(".olog-cur"), events: d.texts(".olog-exp .olog-ev").slice(0, -1), calls: d.hass.calls }),
  },
  {
    // Left open for minutes and re-attached: the refreshes must not
    // invent switch events (AUDIT-K3).
    name: "logs-outlets-reattach-stays-true",
    tag: TENT, config: olog, hass: at0(() => panelHistoryHass({ outlets_log: "1" })),
    run: async (d) => {
      await d.settle();
      await d.click(d.all(".olog-row")[1]);
      await d.reattach(60_000);
      await d.settle(5 * 60_000);
    },
    // The oldest entry is the window start, which slides with the card's
    // documented 60 s re-render (CHANGES.md); the real switch events must match.
    result: (d) => ({ cur: d.texts(".olog-cur"), events: d.texts(".olog-exp .olog-ev").slice(0, -1), calls: d.hass.calls }),
  },
];
export default scenarios;
