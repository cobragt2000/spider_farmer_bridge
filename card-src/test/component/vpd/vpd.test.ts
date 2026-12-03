// VPD tab in the card: trend refresh while visible, timers stop on
// leave/disconnect, keyboard/ARIA additions.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { vpdHass } from "../../harness/fixtures-vpd-cali";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "vpd" };

beforeAll(async () => {
  await import("../../../src/index");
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

const historyMsgs = (d: Driver) => d.hass.ws.filter((m) => m.type === "history/history_during_period");
function setDocVisible(visible: boolean): void {
  Object.defineProperty(document, "visibilityState", { value: visible ? "visible" : "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("VPD trend history", () => {
  afterEach(() => setDocVisible(true));

  it("refreshes the tail every minute while shown, never while hidden or gone", async () => {
    const d = await mount(TENT, cfg, vpdHass({ vpd_graph: "1", vpd_view: "trend" }));
    await d.settle();
    expect(historyMsgs(d)).toHaveLength(1);
    const first = historyMsgs(d)[0];
    expect(first).toMatchObject({ start_time: "2026-11-19T12:00:00.000Z", end_time: "2026-11-20T12:00:00.000Z", entity_ids: ["sensor.sf_dp1_vpd"] });

    // Renders inside the minute do not refetch.
    await d.setHass(d.hass.with({}));
    expect(historyMsgs(d)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(60_000);
    await d.settle();
    expect(historyMsgs(d)).toHaveLength(2);
    // Incremental: only the new tail since the last fetch.
    expect(historyMsgs(d)[1]).toMatchObject({
      start_time: "2026-11-20T11:59:59.000Z", end_time: "2026-11-20T12:01:00.000Z",
    });

    // Grid view: no polling.
    await d.click(d.find("button", "Grid"));
    await vi.advanceTimersByTimeAsync(180_000);
    expect(historyMsgs(d)).toHaveLength(2);

    // Back to the trend: the stale cache is topped up at once.
    await d.click(d.find("button", "Trend"));
    expect(historyMsgs(d)).toHaveLength(3);

    // Hidden browser tab: no polling; visible again: topped up.
    setDocVisible(false);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(historyMsgs(d)).toHaveLength(3);
    setDocVisible(true);
    await d.settle();
    expect(historyMsgs(d)).toHaveLength(4);

    // Another tab: polling stops.
    await d.tab("Log");
    await vi.advanceTimersByTimeAsync(180_000);
    expect(historyMsgs(d)).toHaveLength(4);
    await d.tab("VPD");
    expect(historyMsgs(d)).toHaveLength(5);

    // Removed from the page: the interval is gone.
    d.el.remove();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(historyMsgs(d)).toHaveLength(5);
  });

  it("does not fetch history in the grid view", async () => {
    const d = await mount(TENT, cfg, vpdHass({ vpd_graph: "1" }));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(historyMsgs(d)).toHaveLength(0);
  });
});

describe("VPD tab accessibility", () => {
  it("labels the switch, the chart and the view buttons", async () => {
    const d = await mount(TENT, cfg, vpdHass({ vpd_graph: "1", vpd_highlight: "1" }));
    const sw = d.root.querySelector("button.toggle") as HTMLElement;
    expect(sw.getAttribute("role")).toBe("switch");
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.getAttribute("aria-label")).toBe("Highlight");
    const cv = d.root.querySelector("#vpdcanvas") as HTMLElement;
    expect(cv.getAttribute("role")).toBe("img");
    expect(cv.getAttribute("aria-label")).toBe("VPD chart");
    expect(d.find("button", "Grid").getAttribute("aria-pressed")).toBe("true");
    expect(d.find("button", "🌿 Vegetative").getAttribute("aria-pressed")).toBe("true");
  });

  it("plan link and custom-band steppers work from the keyboard", async () => {
    const d = await mount(TENT, cfg, vpdHass({ vpd_graph: "1", vpd_stage: "custom" }, { plan: true }));
    const plus = d.all("b").filter((b) => b.textContent === "+")[1] as HTMLElement;
    expect(plus.getAttribute("role")).toBe("button");
    expect(plus.getAttribute("tabindex")).toBe("0");
    expect(plus.getAttribute("aria-label")).toBe("Increase max");
    plus.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await d.settle();
    const link = d.find("span", "use planting plan instead →");
    link.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    await d.settle();
    expect(d.hass.calls.map((c) => [c[2].key, c[2].value])).toEqual([["vpd_custom", "[1,1.45]"], ["vpd_plan_src", "1"]]);
    // Plan drives the band now: stage pills are disabled for assistive tech too.
    expect(d.find("button", "🌱 Propagation").getAttribute("aria-disabled")).toBe("true");
  });
});
