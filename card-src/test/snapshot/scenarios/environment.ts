// Tent card: Environment tab (targets, Apply/Discard) and the Planting Plan view,
// stage editor, Start/Stop and templates.
import type { Driver } from "../../harness/driver";
import { panelHass } from "../../harness/fixtures";
import { planEntities, planHass, storedTemplates } from "../../harness/fixtures-environment";
import type { Scenario } from "../scenario";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };

const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The dropdown of `ctl` ("Night" / "Day" / "Dead Zone") in the env row headed `row`. */
function envSelect(d: Driver, row: string, ctl: string): HTMLSelectElement {
  const r = d.all(".env-row").find((e) => norm(e.querySelector(".env-row-head")) === row);
  const c = r && [...r.querySelectorAll(".ctl")].find((e) => norm(e.querySelector(".ctl-label")) === ctl);
  const s = c?.querySelector("select");
  if (!s) throw new Error(`no env select ${row}/${ctl}`);
  return s;
}
/** The input of the .ctl labelled `label` (day window, leaf VPD min/max). */
function ctlInput(d: Driver, label: string): HTMLInputElement {
  const c = d.all(".ctl").find((e) => norm(e.querySelector(".ctl-label")) === label);
  const i = c?.querySelector("input");
  if (!i) throw new Error(`no ctl input ${label}`);
  return i;
}
/** The three dropdowns (night, day, dead) of a plan-editor metric row. */
function peRow(d: Driver, label: string): HTMLSelectElement[] {
  const r = d.all(".pe-row").find((e) => norm(e.querySelector(".pe-lbl")) === label);
  if (!r) throw new Error(`no pe-row ${label} (have ${d.all(".pe-lbl").map(norm).join(" | ")})`);
  return [...r.querySelectorAll("select")];
}
/** A plan-editor light block ("Light 1" / "Light 2"). */
function peLight(d: Driver, light: string): Element {
  const l = d.all(".pe-light").find((e) => norm(e.querySelector(".pe-light-head > span")) === light);
  if (!l) throw new Error(`no pe-light ${light}`);
  return l;
}
function peCell(d: Driver, light: string, cell: string): HTMLSelectElement {
  const c = [...peLight(d, light).querySelectorAll(".pe-cell")].find((e) => norm(e.querySelector("span")) === cell);
  const s = c?.querySelector("select");
  if (!s) throw new Error(`no pe-cell ${light}/${cell}`);
  return s;
}
const btn = (d: Driver, label: string) => d.click(d.find("button", label));
/** A template-picker row's button ("Use" / "Delete") by the row's name. */
async function tplBtn(d: Driver, name: string, label: string): Promise<void> {
  const row = d.all("div").reverse().find((e) => norm(e.querySelector("span")) === name && e.querySelector("button"));
  if (!row) throw new Error(`no template row ${name}`);
  await d.click(d.find("button", label, { root: row }));
}
const tplRows = (d: Driver) => d.all("span").filter((e) => (e as HTMLElement).style.fontWeight === "600").map(norm);
// Note: happy-dom selects the wrong <option> for `.selected` bindings (off by one), so
// rendered <select> values are not compared; the service calls carry the picked values.
const planView = (d: Driver) => ({
  seg: d.texts(".env-seg.active"),
  title: d.texts(".plan-banner-title"),
  sub: d.texts(".plan-banner-sub"),
  pct: d.texts(".plan-pct"),
  stages: d.texts(".plan-stage-name"),
  current: d.texts(".plan-stage.current .plan-stage-name"),
  // Stage dates use the machine's locale (toLocaleDateString): only their count here (unit tests compare the text).
  dates: d.all(".plan-stage-dates").length,
  metrics: d.texts(".plan-metric"),
  buttons: d.texts(".plan-btn, .plan-editbtn"),
});

let snap: unknown;

const scenarios: Scenario[] = [
  {
    name: "env-render",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => { await d.tab("Environment"); },
    result: (d) => ({
      seg: d.texts(".env-seg"), active: d.texts(".env-seg.active"),
      heads: d.texts(".env-row-head"), labels: d.texts(".ctl-label"),
      cycle: d.all(".env-cycle input").map((e) => (e as HTMLInputElement).value),
      leaf: d.all(".leaf-tgt-grid input").map((e) => (e as HTMLInputElement).value),
      vpd: d.texts(".vpd-line"),
    }),
  },
  {
    name: "env-targets-apply",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.change(ctlInput(d, "Day Cycle Start"), "07:00", ["change"]);
      await d.change(envSelect(d, "Temperature", "Night"), "20", ["change"]);
      await d.change(envSelect(d, "Temperature", "Day"), "27", ["change"]);
      await d.change(envSelect(d, "Humidity", "Dead Zone"), "6", ["change"]);
      await d.change(envSelect(d, "CO2", "Day"), "1000", ["change"]);
      await d.change(ctlInput(d, "Min"), "0.9", ["change"]);
      await d.apply();
    },
  },
  {
    name: "env-targets-discard",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.change(envSelect(d, "Temperature", "Day"), "30", ["change"]);
      await d.change(ctlInput(d, "Max"), "1.5", ["change"]);
      snap = { staged: d.all(".ctl.staged").length, apply: d.all(".save-btn:not([disabled])").length };
      await d.click(d.find(".discard-btn", "Discard"));
    },
    result: (d) => ({
      calls: d.hass.calls, before: snap, staged: d.all(".ctl.staged").length,
      apply: d.all(".save-btn:not([disabled])").length,
    }),
  },
  {
    name: "env-plan-view",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      snap = planView(d);
      await btn(d, "Show all 3 stages");
    },
    result: (d) => ({ first: snap, all: planView(d) }),
  },
  {
    name: "env-plan-view-stopped",
    tag: TENT, config: cfg, hass: () => planHass({ active: false }),
    run: async (d) => {
      await d.tab("Environment");
      snap = d.texts(".env-seg.active");
      await d.click(d.find(".env-seg", "Planting Plan"));
    },
    result: (d) => ({ seg: snap, view: planView(d) }),
  },
  {
    name: "env-plan-edit-save",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      snap = {
        name: (d.root.querySelector(".pe-name") as HTMLInputElement).value,
        dates: d.all(".pe-dates input").map((e) => (e as HTMLInputElement).value),
        alarm: (d.root.querySelector(".pe-alarmrow input") as HTMLInputElement).value,
        rows: d.texts(".pe-lbl"), lights: d.texts(".pe-light-head"), cells: d.texts(".pe-cell > span"),
      };
      await d.change(d.root.querySelector(".pe-name")!, "Late veg", ["change"]);
      await d.change(peRow(d, "Temp °C")[1], "27", ["change"]);
      await d.change(peRow(d, "Humidity")[2], "8", ["change"]);
      await d.change(d.all(".pe-dates input")[1], "2026-12-15", ["change"]);
      await d.click(d.find(".pe-modebtn", "Time Slot", { root: peLight(d, "Light 1") }));
      await d.change(peCell(d, "Light 1", "Brightness"), "85", ["change"]);
      await d.change(peCell(d, "Light 2", "Turn off"), "38", ["change"]);
      await btn(d, "Save & activate");
    },
    result: (d) => ({ editor: snap, calls: d.hass.calls, after: d.texts(".plan-stage-name") }),
  },
  {
    name: "env-plan-edit-save-fahrenheit",
    tag: TENT, config: cfg, hass: () => planHass({ fahrenheit: true }),
    run: async (d) => {
      await d.tab("Environment");
      snap = d.texts(".plan-metric");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      await d.change(peRow(d, "Temp °F")[0], "68", ["change"]);
      await d.change(peCell(d, "Light 1", "Go dark"), "95", ["change"]);
      await btn(d, "Save & activate");
    },
    result: (d) => ({ metrics: snap, calls: d.hass.calls }),
  },
  {
    name: "env-plan-stop",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await btn(d, "Stop Plan");
      snap = d.texts(".plan-btn");
      await d.setHass(d.hass.with(planEntities(false)));
    },
    result: (d) => ({ calls: d.hass.calls, waiting: snap, after: d.texts(".plan-btn"), seg: d.texts(".env-seg.active") }),
  },
  {
    name: "env-plan-start",
    tag: TENT, config: cfg, hass: () => planHass({ active: false }),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.find(".env-seg", "Planting Plan"));
      await btn(d, "Start Plan");
      snap = d.texts(".plan-btn");
      await d.setHass(d.hass.with(planEntities(true)));
    },
    result: (d) => ({ calls: d.hass.calls, waiting: snap, after: d.texts(".plan-btn"), title: d.texts(".plan-banner-title") }),
  },
  {
    name: "env-plan-template-save",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      await d.change(peRow(d, "Humidity")[1], "62", ["change"]);
      const name = d.all("input.pe-name").find((e) => (e as HTMLInputElement).placeholder === "Template name")!;
      await d.change(name, "My grow", ["input"]);
      await btn(d, "Save as template");
      snap = (d.root.textContent ?? "").includes("“My grow” saved to My templates");
      await btn(d, "Cancel");
      await btn(d, "+ From template");
    },
    result: (d) => ({ calls: d.hass.calls, msg: snap, rows: tplRows(d) }),
  },
  {
    name: "env-plan-preset-new",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.find(".env-seg", "Planting Plan"));
      await btn(d, "From template");
      snap = tplRows(d);
      await tplBtn(d, "🌸 Flowering period", "Use");
      await btn(d, "Save Plan");
    },
    result: (d) => ({ rows: snap, calls: d.hass.calls }),
  },
  {
    name: "env-plan-preset-append",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      await d.click(d.root.querySelector(".pe-back")!);
      await btn(d, "+ From template");
      await tplBtn(d, "🌿 Vegetative growth", "Use");
      await btn(d, "Save & activate");
    },
  },
  {
    name: "env-plan-custom-new",
    tag: TENT, config: cfg, hass: () => panelHass(),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.find(".env-seg", "Planting Plan"));
      await btn(d, "Custom");
      await d.change(d.all(".pe-dates input")[0], "2026-12-01", ["change"]);
      await d.change(d.all(".pe-dates input")[1], "2027-01-10", ["change"]);
      await btn(d, "Save Plan");
    },
  },
  {
    name: "env-plan-add-stage",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await btn(d, "+ Add stage");
      await d.change(d.root.querySelector(".pe-name")!, "Ripen", ["change"]);
      await d.click(d.find(".pe-modebtn", "PPFD", { root: peLight(d, "Light 1") }));
      await d.change(peCell(d, "Light 1", "Target"), "500", ["change"]);
      await btn(d, "Save & activate");
    },
  },
  {
    name: "env-plan-delete-stage",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await btn(d, "Show all 3 stages");
      await d.click(d.all(".plan-stage-edit")[2]);
      await d.click(d.root.querySelector(".pe-del")!);
      snap = d.texts(".pe-delq");
      await d.click(d.root.querySelector(".pe-del-yes")!);
    },
    result: (d) => ({ ask: snap, calls: d.hass.calls }),
  },
  {
    name: "env-plan-my-template-use",
    tag: TENT, config: cfg, hass: () => planHass({ cardOptions: { plan_templates: storedTemplates() } }),
    run: async (d) => {
      await d.tab("Environment");
      await d.click(d.root.querySelector(".plan-stage-edit")!);
      await d.click(d.root.querySelector(".pe-back")!);
      await btn(d, "+ From template");
      snap = tplRows(d);
      await tplBtn(d, "💾 Autoflower", "Use");
      await btn(d, "Save & activate");
    },
    result: (d) => ({ rows: snap, calls: d.hass.calls }),
  },
  {
    name: "env-plan-my-template-delete",
    tag: TENT, config: cfg, hass: () => planHass({ cardOptions: { plan_templates: storedTemplates() } }),
    run: async (d) => {
      await d.tab("Environment");
      await btn(d, "+ From template");
      await tplBtn(d, "💾 Quick", "Delete");
    },
    // Calls only: a re-render is not required here, so the scenario records the
    // service calls rather than the rendered list.
  },
  {
    name: "env-leave-tab-resets",
    tag: TENT, config: cfg, hass: () => planHass(),
    run: async (d) => {
      await d.tab("Environment");
      await btn(d, "Show all 3 stages");
      await d.click(d.all(".plan-stage-edit")[0]);
      await d.click(d.root.querySelector(".pe-del")!);
      await d.tab("Overview");
      await d.tab("Environment");
      snap = { seg: d.texts(".env-seg.active"), editor: d.all(".pe-head").length, stages: d.texts(".plan-stage-name") };
      await d.click(d.find(".env-seg", "Environment"));
      await d.change(envSelect(d, "Temperature", "Day"), "30", ["change"]);
      await d.tab("Overview");
      await d.tab("Environment");
      await d.click(d.find(".env-seg", "Environment"));
    },
    result: (d) => ({ first: snap, staged: d.all(".ctl.staged").length, calls: d.hass.calls }),
  },
];
export default scenarios;
