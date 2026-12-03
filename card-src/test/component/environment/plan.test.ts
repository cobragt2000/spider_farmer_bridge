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
