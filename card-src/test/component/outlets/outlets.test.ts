// Outlets tab on the card: rollback + toast on failed calls, keyboard access,
// German display with English option values, drafts dropped on tab leave, the
// Overview tile items.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { TentContext } from "../../../src/cards/tent/context";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { panelOutletsHass, stationHassLang } from "../../harness/fixtures-outlets";

beforeAll(async () => {
  await import("../../../src/index");
});
afterEach(() => { unmountAll(); localStorage.clear(); });

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const stCfg = { type: "custom:spider-farmer-card", panel: "st1" };

function toasts(d: Driver): string[] {
  const out: string[] = [];
  document.addEventListener("hass-notification", (e) => out.push((e as CustomEvent<{ message: string }>).detail.message));
  return out;
}
const quickClasses = (d: Driver) => d.all(".oq-row .oq-btn").map((b) => b.className.replace(/\s+/g, " ").trim());
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

describe("Outlets tab", () => {
  it("rolls a failed quick toggle back and shows the error", async () => {
    const h = panelOutletsHass({ outlet_quick: "1" });
    h.failNext.set("switch.toggle", "Device control is disabled");
    const d = await mount(TENT, cfg, h);
    const msgs = toasts(d);
    await d.tab("Outlets");
    expect(quickClasses(d)[0]).toBe("oq-btn live");
    await d.click(d.all(".oq-row .oq-btn")[0]);
    await d.settle();
    expect(h.calls).toEqual([["switch", "toggle", { entity_id: "switch.sf_ac5_outlet_1" }]]);
    expect(quickClasses(d)[0]).toBe("oq-btn live");
    expect(d.texts(".tile-outlet .tile-val")[0]).toBe("On");
    expect(msgs).toEqual(["Failed to call service switch/toggle. Device control is disabled"]);
  });

  it("rolls back a failed Apply of the power toggle", async () => {
    const h = panelOutletsHass();
    h.failNext.set("switch.turn_off", "offline");
    const d = await mount(TENT, cfg, h);
    const msgs = toasts(d);
    await d.tab("Outlets");
    await d.click(d.all(".tile-outlet")[0]);
    const power = d.all(".ctl").find((c) => c.querySelector(".ctl-label")?.textContent === "Power")!;
    await d.click(power.querySelector("button.toggle")!);
    await d.apply();
    await d.settle();
    expect(d.texts(".tile-outlet .tile-val")[0]).toBe("On");
    expect(msgs).toHaveLength(1);
  });

  it("opens and closes a tile from the keyboard", async () => {
    const d = await mount(TENT, cfg, panelOutletsHass());
    await d.tab("Outlets");
    const tile = d.all(".tile-outlet")[1];
    expect(tile.getAttribute("role")).toBe("button");
    expect(tile.getAttribute("tabindex")).toBe("0");
    key(tile, "Enter");
    await d.settle();
    expect(d.all(".tile-outlet")[1].getAttribute("aria-expanded")).toBe("true");
    expect(d.texts(".soil-pop-head > span:first-child")).toEqual(["Outlet 2"]);
    const close = d.root.querySelector(".soil-pop-head ha-icon[icon='mdi:close']")!;
    expect(close.getAttribute("tabindex")).toBe("0");
    key(close, " ");
    await d.settle();
    expect(d.all(".soil-pop")).toHaveLength(0);
  });

  it("drops staged edits when leaving the tab, keeps the pop open", async () => {
    const h = panelOutletsHass();
    const d = await mount(TENT, cfg, h);
    await d.tab("Outlets");
    await d.click(d.all(".tile-outlet")[1]);
    await d.click(d.find(".sched-actions .add", "+ Add slot"));
    expect(d.all(".ts-editor .period")).toHaveLength(2);
    expect(d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
    await d.tab("Log");
    await d.tab("Outlets");
    expect(d.all(".ts-editor .period")).toHaveLength(1);
    expect(d.all(".save-btn").some((b) => !(b as HTMLButtonElement).disabled)).toBe(false);
    expect(h.calls).toEqual([]);
  });

  it("German: translated labels, English option values and payloads", async () => {
    const h = stationHassLang({}, "de");
    const d = await mount(TENT, stCfg, h);
    expect(d.texts(".tile-outlet .tile-label")).toEqual(["Steckdose 1"]);
    expect(d.texts(".tab.active")).toEqual(["Steckdosen"]);
    await d.click(d.all(".tile-outlet")[0]);
    const opts = d.all(".soil-pop select option") as HTMLOptionElement[];
    const dehum = opts.find((o) => o.value === "Dehumidification")!;
    expect(dehum.textContent?.trim()).toBe("Entfeuchtung");
    await d.change(d.all(".soil-pop select")[0], "Blower", ["change"]);
    const sub = d.all(".soil-pop select")[1].querySelectorAll("option");
    expect([...sub].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ["Temperature Priority", "Temperatur zuerst"], ["Humidity Priority", "Feuchte zuerst"],
    ]);
    await d.apply();
    expect(h.calls).toEqual([["sf", "set_outlet_config", {
      entity_id: "select.sf_st1_outlet_1_mode", mode: "Blower (Temperature Priority)", config: { dev_type: "3" },
    }]]);
  });

  it("German tile detail and cycle summary", async () => {
    const d = await mount(TENT, cfg, panelOutletsHass({}, "de"));
    await d.tab("Steckdosen");
    expect(d.texts(".tile-outlet .tile-sub2")).toEqual(["08:00–20:00", "30m an · 90m aus · ×2 @ 06:00", "Entfeuchten"]);
    expect(d.texts(".tile-outlet .tile-sub")).toEqual(["Manuell", "Zeitfenster", "Zyklus", "Luftfeuchte"]);
  });

  it("gives Overview one tile item per outlet, with the open pop", async () => {
    const d = await mount(TENT, cfg, panelOutletsHass());
    const ctx = (d.el as unknown as { ctx: TentContext }).ctx;
    let items = ctx.outlets.tileItems();
    expect(items.map((i) => i.id)).toEqual(["ac5:1", "ac5:2", "ac5:3", "ac5:4"]);
    expect(items.every((i) => i.pop === undefined)).toBe(true);
    await d.tab("Outlets");
    await d.click(d.all(".tile-outlet")[2]);
    items = ctx.outlets.tileItems();
    expect(items.map((i) => i.pop !== undefined)).toEqual([false, false, true, false]);
  });

  it("quick row only when enabled, unless forced", async () => {
    const d = await mount(TENT, cfg, panelOutletsHass());
    const ctx = (d.el as unknown as { ctx: TentContext }).ctx;
    await d.tab("Outlets");
    expect(d.all(".oq-row")).toHaveLength(0);
    expect(ctx.outlets.renderQuickRow("ac5")).toBe(ctx.outlets.renderQuickRow("nope"));
    expect(ctx.outlets.renderQuickRow("ac5", true)).not.toBe(ctx.outlets.renderQuickRow("ac5"));
  });
});
