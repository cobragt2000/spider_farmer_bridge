// Outlets Log / Device Log on the card: history refresh while the tab is open
// and the page visible; cache reuse when
// narrowing the window, failed fetches, keyboard rows, German texts.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "../../harness/driver";
import { makeHass, type FakeHass } from "../../harness/fake-hass";
import { panelHass, panelRegistry, panelStates } from "../../harness/fixtures";
import { historyReply } from "../../harness/fixtures-outlets";

const T0 = "2026-11-20T12:00:00.000Z";
const TENT = "spider-farmer-card";
const olog = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "outlets_log" };
const dlog = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "device_log" };

const history = (h: FakeHass) => h.ws.filter((m) => m.type === "history/history_during_period");
const starts = (h: FakeHass) => history(h).map((m) => `${(m.entity_ids as string[])[0]}@${String(m.start_time)}`);

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  await import("../../../src/index");
});
beforeEach(() => vi.setSystemTime(new Date(T0)));
afterEach(() => { unmountAll(); localStorage.clear(); setHidden(false); });
afterAll(() => vi.useRealTimers());

describe("Outlets Log", () => {
  it("tops up the history every minute while open, stops when the tab is left", async () => {
    const h = panelHass({ outlets_log: "1" });
    const d = await mount(TENT, olog, h);
    expect(starts(h)).toEqual([`switch.sf_ac5_outlet_1@2026-11-19T12:00:00.000Z`, `switch.sf_ac5_outlet_2@2026-11-19T12:00:00.000Z`]);
    await d.settle(60_000);
    // Incremental: only the tail since the last fetch (1 s overlap).
    expect(starts(h).slice(2)).toEqual([`switch.sf_ac5_outlet_1@2026-11-20T11:59:59.000Z`, `switch.sf_ac5_outlet_2@2026-11-20T11:59:59.000Z`]);
    expect(history(h).at(-1)?.end_time).toBe("2026-11-20T12:01:00.000Z");
    await d.tab("Log");
    await d.settle(180_000);
    expect(history(h)).toHaveLength(4);
  });

  it("pauses while the page is hidden and catches up when shown", async () => {
    const h = panelHass({ outlets_log: "1" });
    const d = await mount(TENT, olog, h);
    setHidden(true);
    await d.settle(180_000);
    expect(history(h)).toHaveLength(2);
    setHidden(false);
    await d.settle();
    expect(history(h)).toHaveLength(4);
  });

  it("narrowing the window reuses the cached history, widening fetches", async () => {
    const h = panelHass({ outlets_log: "1" });
    const d = await mount(TENT, olog, h);
    await d.click(d.find(".olog-rb", "6h"));
    await d.click(d.find(".olog-rb", "1h"));
    expect(history(h)).toHaveLength(2);
    await d.click(d.find(".olog-rb", "7d"));
    expect(history(h)).toHaveLength(4);
    expect(h.calls.map((c) => c[2].value)).toEqual(["6", "1", "168"]);
    expect(d.texts(".olog-rb.on")).toEqual(["7d"]);
    expect(d.all(".olog-rb").map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "false", "true"]);
  });

  it("says so when the history cannot be read", async () => {
    const h = makeHass({
      states: panelStates({ outlets_log: "1" }), ...panelRegistry(),
      wsReply: () => { throw new Error("recorder down"); },
    });
    const d = await mount(TENT, olog, h);
    await d.settle();
    expect(d.texts(".olog-load")).toEqual(["History unavailable", "History unavailable"]);
  });

  it("rows open from the keyboard", async () => {
    const h = makeHass({ states: panelStates({ outlets_log: "1" }), ...panelRegistry(), wsReply: historyReply });
    const d = await mount(TENT, olog, h);
    await d.settle();
    const row = d.all(".olog-row")[1];
    expect(row.getAttribute("tabindex")).toBe("0");
    row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await d.settle();
    expect(d.all(".olog-exp .olog-ev")).toHaveLength(5);
  });

  it("German texts", async () => {
    const h = makeHass({ states: panelStates({ outlets_log: "1" }), ...panelRegistry(), wsReply: historyReply, language: "de" });
    const d = await mount(TENT, olog, h);
    await d.settle();
    expect(d.texts(".olog-rb")).toEqual(["1 h", "6 h", "12 h", "24 h", "7 T"]);
    expect(d.texts(".olog-cur")).toEqual(["Jetzt an", "Aus · vor 3 h"]);
    expect(d.texts(".olog-axis span")).toEqual(["24 h", "18 h", "12 h", "6 h", "jetzt"]);
    expect(d.texts(".olog-nm")[0].startsWith("Steckdose 1")).toBe(true);
  });
});

describe("Device Log", () => {
  it("one timeline per device, refreshed while open", async () => {
    const h = panelHass({ device_log: "1" });
    const d = await mount(TENT, dlog, h);
    expect(history(h)).toHaveLength(7);
    await d.settle(60_000);
    expect(history(h)).toHaveLength(14);
    await d.tab("Settings");
    await d.settle(120_000);
    expect(history(h)).toHaveLength(14);
  });

  it("shares the range with the Outlets Log", async () => {
    const h = panelHass({ device_log: "1", outlets_log: "1", olog_range: "12" });
    const d = await mount(TENT, dlog, h);
    expect(d.texts(".olog-rb.on")).toEqual(["12h"]);
    await d.tab("Outlets Log");
    expect(d.texts(".olog-rb.on")).toEqual(["12h"]);
  });
});
