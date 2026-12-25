// Environment tab of the card: behaviour the snapshots cannot cover (timers,
// rollback on errors, keyboard, German texts).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SpiderFarmerCard } from "../../../src/cards/tent/card";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { makeHass } from "../../harness/fake-hass";
import { panelHass, panelRegistry } from "../../harness/fixtures";
import { planEntities, planHass, planStates, storedTemplates } from "../../harness/fixtures-environment";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

beforeAll(() => {
  if (!customElements.get(TENT)) customElements.define(TENT, SpiderFarmerCard);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
  localStorage.clear();
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const btn = (d: Driver, label: string) => d.click(d.find("button", label));
async function useTemplate(d: Driver, name: string, label = "Use"): Promise<void> {
  const row = d.all("div").reverse().find((e) => norm(e.querySelector("span")) === name && e.querySelector("button"));
  if (!row) throw new Error(`no row ${name}`);
  await d.click(d.find("button", label, { root: row }));
}
const setPlanStages = (d: Driver) => {
  const c = d.hass.calls.find(([dom, s]) => dom === "sf" && s === "set_plan");
  return (c?.[2].stages ?? []) as { label: string }[];
};
const planBtns = (d: Driver) => d.texts(".plan-btn");

describe("Environment tab: planting plan", () => {
  it("adding a template stage without an open draft keeps the plan's stages", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    await btn(d, "+ From template");
    await useTemplate(d, "🌿 Vegetative growth");
    expect((d.root.querySelector(".pe-name") as HTMLInputElement).value).toBe("Vegetative growth");
    await btn(d, "Save & activate");
    expect(setPlanStages(d).map((s) => s.label)).toEqual(["Seedling", "Veg", "Flower", "Vegetative growth"]);
  });

  it("adding a My template without an open draft keeps the plan's stages", async () => {
    const d = await mount(TENT, cfg, planHass({ cardOptions: { plan_templates: storedTemplates() } }));
    await d.tab("Environment");
    await btn(d, "+ From template");
    await useTemplate(d, "💾 Quick");
    await btn(d, "Save & activate");
    expect(setPlanStages(d).map((s) => s.label)).toEqual(["Seedling", "Veg", "Flower", "Only"]);
  });

  it("leaving the tab closes the template picker", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    await btn(d, "+ From template");
    expect(d.has(".section-label", "Add a stage from a template")).toBe(true);
    await d.tab("Overview");
    await d.tab("Environment");
    expect(d.has(".section-label", "Add a stage from a template")).toBe(false);
    expect(d.texts(".plan-stage-name")).toEqual(["Veg"]);
  });

  it("a rejected set_plan keeps the edits and shows the error", async () => {
    const d = await mount(TENT, cfg, planHass());
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    await d.tab("Environment");
    await d.click(d.root.querySelector(".plan-stage-edit")!);
    await d.change(d.root.querySelector(".pe-name")!, "Kept", ["change"]);
    d.hass.failNext.set("sf.set_plan", "Device control is disabled");
    await btn(d, "Save & activate");
    await d.settle();
    expect(toasts.some((t) => t.includes("Device control is disabled"))).toBe(true);
    expect((d.root.querySelector(".pe-name") as HTMLInputElement).value).toBe("Kept");
  });

  it("a rejected Stop clears “Please Wait” at once", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    d.hass.failNext.set("switch.turn_off", "nope");
    await btn(d, "Stop Plan");
    await d.settle();
    expect(planBtns(d)).toContain("Stop Plan");
  });

  it("“Please Wait” ends after 15 s when the plan sensor never follows", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    await btn(d, "Stop Plan");
    expect(planBtns(d)).toContain("Stopping — Please Wait…");
    await d.settle(14000);
    expect(planBtns(d)).toContain("Stopping — Please Wait…");
    await d.settle(1500);
    expect(planBtns(d)).toContain("Stop Plan");
  });

  it("“Please Wait” ends when the plan sensor flips", async () => {
    const d = await mount(TENT, cfg, planHass({ active: false }));
    await d.tab("Environment");
    await d.click(d.find(".env-seg", "Planting Plan"));
    await btn(d, "Start Plan");
    expect(planBtns(d)).toContain("Starting — Please Wait…");
    await d.setHass(d.hass.with(planEntities(true)));
    expect(planBtns(d)).toContain("Stop Plan");
  });

  it("the “saved to My templates” note goes away after 3 s", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    await d.click(d.root.querySelector(".plan-stage-edit")!);
    const name = d.all("input.pe-name").find((e) => (e as HTMLInputElement).placeholder === "Template name")!;
    await d.change(name, "Mine", ["input"]);
    await btn(d, "Save as template");
    expect(norm(d.root.querySelector("[role=status]"))).toBe("“Mine” saved to My templates");
    await d.settle(3100);
    expect(d.root.querySelector("[role=status]")).toBeNull();
  });

  it("deleting a My template updates the list at once", async () => {
    const d = await mount(TENT, cfg, planHass({ cardOptions: { plan_templates: storedTemplates() } }));
    await d.tab("Environment");
    await btn(d, "+ From template");
    await useTemplate(d, "💾 Quick", "Delete");
    const rows = d.all("span").filter((e) => (e as HTMLElement).style.fontWeight === "600").map(norm);
    expect(rows).toContain("💾 Autoflower");
    expect(rows).not.toContain("💾 Quick");
  });

  it("falls back to the legacy localStorage templates", async () => {
    localStorage.setItem("sf-plan-templates", storedTemplates());
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    await btn(d, "+ From template");
    const rows = d.all("span").filter((e) => (e as HTMLElement).style.fontWeight === "600").map(norm);
    expect(rows.slice(-2)).toEqual(["💾 Autoflower", "💾 Quick"]);
  });

  it("an empty My template does not break the view", async () => {
    const d = await mount(TENT, cfg, panelHass({ plan_templates: JSON.stringify([{ name: "Empty", stages: [] }]) }));
    await d.tab("Environment");
    await d.click(d.find(".env-seg", "Planting Plan"));
    await btn(d, "From template");
    await useTemplate(d, "💾 Empty");
    expect(d.has(".plan-empty-title", "No planting plan running")).toBe(true);
    expect(d.root.querySelector(".pe-head")).toBeNull();
  });

  it("stage pencil and back arrow work from the keyboard", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    const pencil = d.root.querySelector(".plan-stage-edit") as HTMLElement;
    expect(pencil.getAttribute("role")).toBe("button");
    pencil.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await d.settle();
    expect(d.root.querySelector(".pe-head")).not.toBeNull();
    (d.root.querySelector(".pe-back") as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    await d.settle();
    expect(d.root.querySelector(".pe-head")).toBeNull();
  });

  it("stops its timers when the card is removed", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    const before = vi.getTimerCount();
    await btn(d, "Stop Plan");
    expect(vi.getTimerCount()).toBeGreaterThan(before);
    d.el.remove();
    expect(vi.getTimerCount()).toBeLessThanOrEqual(before);
  });
});

describe("Environment tab: German", () => {
  it("translates the plan banner and stage dates as whole phrases", async () => {
    const hass = makeHass({ states: planStates(), ...panelRegistry(), language: "de" });
    const d = await mount(TENT, cfg, hass);
    await d.tab("Umgebung");
    expect(d.texts(".plan-banner-sub")).toEqual(["Tage: 51 gepflanzt · 87 übrig · 138 gesamt"]);
    expect(d.texts(".plan-stage-dates")[0]).toMatch(/· 51 Tage$/);
    await d.click(d.root.querySelector(".plan-stage-edit")!);
    expect(d.texts(".pe-lbl")).toEqual(["Temp °C", "Luftfeuchte", "CO₂"]);
  });
});

describe("Environment tab: templates in the Spider Farmer account", () => {
  const LIGHT = { mode: "PPFD", go_dark: 0, turn_off: 0, ts_start: "00:00", ts_stop: "00:00", ts_bri: 0, ts_fade: 0,
    ppfd_target: 300, ppfd_start: "05:00", ppfd_stop: "23:00", ppfd_fade: 30, ppfd_min: 11, ppfd_max: 100 };
  const STAGE = { stageId: null, label: "种子育苗", temp_day: 25, temp_night: 20, temp_dz: 2, humi_day: 70, humi_night: 65,
    humi_dz: 5, co2_day: 600, co2_night: 400, co2_dz: 100, light1: LIGHT, light2: LIGHT,
    day: { start: "08:00", end: "20:00" } };
  /** A signed-in account holding `saved`; save_cloud_profile adds to it. */
  function account(hass: ReturnType<typeof planHass>, saved: string[] = [], fail = false) {
    const plain = hass.callService.bind(hass);
    const got: Record<string, unknown>[] = [];
    hass.callService = ((dom: string, svc: string, data: Record<string, unknown> = {}, ...rest: unknown[]) => {
      if (svc === "list_cloud_profiles") return Promise.resolve({ response: {
        saved: saved.map((name, i) => ({ id: i + 1, name })), presets: [{ id: 541, name: "种子育苗" }] } });
      if (svc === "get_cloud_profile") return Promise.resolve({ response: { stage: STAGE } });
      if (svc === "save_cloud_profile") {
        if (fail) return Promise.reject(new Error("nope"));
        got.push(data); saved.push(String(data.name));
        return Promise.resolve({ response: {} });
      }
      return (plain as (...a: unknown[]) => unknown)(dom, svc, data, ...rest);
    }) as typeof hass.callService;
    return got;
  }

  it("Use opens a preset in the editor under a readable name and writes nothing", async () => {
    const hass = planHass();
    account(hass);
    const d = await mount(TENT, cfg, hass);
    await d.tab("Environment");
    await btn(d, "+ From template");
    await d.settle?.();
    await useTemplate(d, "☁️ Seedling cultivation");
    expect(d.hass.calls.filter(([, s]) => s === "set_plan" || s === "import_cloud_profile")).toEqual([]);
    expect((d.root.querySelector(".pe-name") as HTMLInputElement).value).toBe("Seedling cultivation");
    await btn(d, "Save & activate");
    expect(setPlanStages(d).map((s) => s.label)).toEqual(["Seedling", "Veg", "Flower", "Seedling cultivation"]);
    expect((setPlanStages(d)[3] as unknown as { target: { day: unknown } }).target.day).toEqual({ start: "08:00", end: "20:00" });
  });

  it("saves a My template to the account, one per stage, and then says it is there", async () => {
    const two = JSON.parse(storedTemplates() as string) as { name: string; stages: { label: string }[] }[];
    const hass = planHass({ cardOptions: { plan_templates: storedTemplates() } });
    const got = account(hass);
    const d = await mount(TENT, cfg, hass);
    await d.tab("Environment");
    await btn(d, "+ From template");
    await useTemplate(d, "💾 Quick", "Save to account");
    expect(got.map((g) => g.name)).toEqual(["Quick"]);
    expect(Object.keys(got[0].stage as object)).toContain("target");
    const row = d.all("div").reverse().find((e) => norm(e.querySelector("span")) === "💾 Quick" && e.querySelector("button"));
    expect(norm(row)).toContain("In your account");
    const multi = two.find((t) => t.stages.length > 1);
    if (multi) {
      await useTemplate(d, `💾 ${multi.name}`, "Save to account");
      expect(got.slice(1).map((g) => g.name)).toEqual(multi.stages.map((s) => `${multi.name} - ${s.label}`));
    }
  });

  it("no Save to account without an account", async () => {
    const d = await mount(TENT, cfg, planHass({ cardOptions: { plan_templates: storedTemplates() } }));
    await d.tab("Environment");
    await btn(d, "+ From template");
    expect(d.texts("button")).not.toContain("Save to account");
  });
});
