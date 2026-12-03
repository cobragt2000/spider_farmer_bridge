// <spider-light-card>: staged brightness / power / mode, the multi-period schedule
// (exact sf.set_se_schedule payload), the legacy single-period fallback, discard,
// linked (read-only) and the empty states.
import type { Driver } from "../../harness/driver";
import { seHass } from "../../harness/fixtures-light";
import type { Scenario } from "../scenario";

const TAG = "spider-light-card";
const cfg = { type: "custom:spider-light-card", light: "se1" };

const bri = (d: Driver) => d.root.querySelector(".sl-live.bri input") as HTMLInputElement;
const period = (d: Driver, i: number) => d.all(".period")[i] as HTMLElement;
const inPeriod = (d: Driver, i: number, sel: string) => [...period(d, i).querySelectorAll(sel)] as HTMLElement[];
const enabledApply = (d: Driver) => d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled);

const scenarios: Scenario[] = [
  {
    name: "light-render-default",
    tag: TAG, config: cfg, hass: () => seHass(),
    run: async () => {},
    result: (d) => ({
      title: d.texts(".header .title"), device: d.texts(".header .device"), dial: d.texts(".gval"),
      modes: d.texts(".mode"), active: d.texts(".mode.active"), slider: bri(d).value,
      power: d.root.querySelector(".power")?.classList.contains("on"), periods: d.all(".period").length,
      apply: enabledApply(d),
    }),
  },
  {
    name: "light-render-auto-slot-and-title",
    tag: TAG, config: { type: "custom:spider-light-card", title: "Bloom SE" }, hass: () => seHass({ second: true, mode: "Automatic" }),
    run: async () => {},
    result: (d) => ({
      title: d.texts(".header .title"), device: d.texts(".header .device"), dial: d.texts(".gval"),
      periods: d.texts(".period-name"), section: d.texts(".section-label"),
    }),
  },
  {
    name: "light-render-not-found",
    tag: TAG, config: { type: "custom:spider-light-card", light: "se9" }, hass: () => seHass(),
    run: async () => {},
    result: (d) => d.texts(".empty"),
  },
  {
    name: "light-brightness-apply",
    tag: TAG, config: cfg, hass: () => seHass(),
    run: async (d) => {
      await d.change(bri(d), "40");
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, apply: enabledApply(d) }),
  },
  {
    name: "light-brightness-zero-turns-off",
    tag: TAG, config: cfg, hass: () => seHass(),
    run: async (d) => {
      await d.change(bri(d), "0");
      await d.apply();
    },
  },
  {
    name: "light-staged-dial",
    tag: TAG, config: cfg, hass: () => seHass({ on: false }),
    run: async (d) => {
      await d.change(bri(d), "35");
    },
    result: (d) => ({ calls: d.hass.calls, dial: d.texts(".gval"), apply: enabledApply(d) }),
  },
  {
    name: "light-power-off-apply",
    tag: TAG, config: cfg, hass: () => seHass(),
    run: async (d) => {
      await d.click(d.root.querySelector(".power")!);
      await d.apply();
    },
  },
  {
    name: "light-power-on-with-brightness",
    tag: TAG, config: cfg, hass: () => seHass({ on: false }),
    run: async (d) => {
      await d.click(d.root.querySelector(".power")!);
      await d.change(bri(d), "30");
      await d.apply();
    },
  },
  {
    name: "light-mode-apply",
    tag: TAG, config: cfg, hass: () => seHass(),
    run: async (d) => {
      await d.click(d.find(".mode", "Automatic"));
      await d.apply();
    },
  },
  {
    name: "light-schedule-edit-apply",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic" }),
    run: async (d) => {
      await d.click(inPeriod(d, 0, ".day")[0]); // Sunday on
      await d.click(inPeriod(d, 0, ".day")[3]); // Wednesday off
      await d.change(inPeriod(d, 0, "input[type=time]")[0], "07:30");
      await d.change(inPeriod(d, 0, "input[type=time]")[1], "19:15");
      await d.change(inPeriod(d, 1, "input[type=range]")[0], "55");
      await d.change(inPeriod(d, 1, "input[type=range]")[1], "5");
      await d.click(d.find(".add", "+ Add period"));
      await d.click(inPeriod(d, 2, ".day")[6]); // new period: Saturday off
      await d.apply();
    },
  },
  {
    name: "light-schedule-delete-period",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic" }),
    run: async (d) => {
      await d.click(inPeriod(d, 0, ".del")[0]);
      await d.apply();
    },
  },
  {
    name: "light-schedule-from-empty",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic", periods: [] }),
    run: async (d) => {
      await d.click(d.find(".add", "+ Add period"));
      await d.apply();
    },
  },
  {
    name: "light-schedule-discard",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic" }),
    run: async (d) => {
      await d.click(d.find(".add", "+ Add period"));
      await d.change(bri(d), "20");
      await d.click(d.root.querySelector(".discard-btn")!);
    },
    result: (d) => ({ calls: d.hass.calls, periods: d.texts(".period-name"), dial: d.texts(".gval"), apply: enabledApply(d) }),
  },
  {
    name: "light-combined-order",
    tag: TAG, config: cfg, hass: () => seHass(),
    run: async (d) => {
      await d.change(bri(d), "60");
      await d.click(d.find(".mode", "Automatic"));
      await d.click(d.find(".add", "+ Add period"));
      await d.click(d.root.querySelector(".power")!);
      await d.apply();
    },
  },
  {
    name: "light-legacy-schedule-apply",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic", periods: false, legacy: true }),
    run: async (d) => {
      const times = d.all("input[type=time]");
      await d.change(times[1], "23:00");
      await d.change(times[0], "05:30");
      const ranges = d.all(".num-row input[type=range]");
      await d.change(ranges[1], "20");
      await d.change(ranges[0], "55");
      await d.apply();
    },
    result: (d) => ({ calls: d.hass.calls, labels: d.texts(".nr-lbl"), vals: d.texts(".nr-val") }),
  },
  {
    name: "light-legacy-schedule-render",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic", periods: false, legacy: true }),
    run: async () => {},
    result: (d) => ({
      section: d.texts(".section-label"), tf: d.texts(".tf-lbl"), nr: d.texts(".nr-lbl"), vals: d.texts(".nr-val"),
      times: d.all("input[type=time]").map((e) => (e as HTMLInputElement).value),
    }),
  },
  {
    name: "light-linked-readonly",
    tag: TAG, config: cfg, hass: () => seHass({ mode: "Automatic", modeSensor: "Linked" }),
    run: async (d) => {
      await d.click(d.root.querySelector(".power")!);
      await d.click(d.find(".mode", "Manual"));
    },
    result: (d) => ({
      calls: d.hass.calls, modes: d.texts(".mode"), active: d.texts(".mode.active"), note: d.texts(".linked-note"),
      powerDisabled: (d.root.querySelector(".power") as HTMLButtonElement).disabled,
      sliderDisabled: bri(d).disabled, applyBar: d.all(".save-bar").length, periods: d.all(".period").length,
    }),
  },
];
export default scenarios;
