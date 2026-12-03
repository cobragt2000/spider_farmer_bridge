// Overview tab: keyboard access, keyboard rearranging, the graph refresh timer
// (only while a graph is shown and the card is visible), history errors,
// the cross-module API and the Calibration tab's cleaning section.
import { html, render } from "lit";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { sensorPanelHass, st } from "../../harness/fixtures-overview";
import { stationHass } from "../../harness/fixtures";
import type { SpiderFarmerCard } from "../../../src/cards/tent/card";
import type { OverviewTab } from "../../../src/cards/tent/tabs/overview/index";
import { renderSensorCleaning } from "../../../src/cards/tent/cleaning";

beforeAll(async () => {
  await import("../../../src/index");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
});
afterEach(() => {
  unmountAll();
  localStorage.clear();
  vi.useRealTimers();
});

const cfg = { type: "custom:spider-farmer-card", panel: "dp1" };
const card = (d: Driver) => d.el as unknown as SpiderFarmerCard;
const overview = (d: Driver) => card(d).ctx.overview as OverviewTab;
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const tile = (d: Driver, label: string) => d.find(".tile", label, { prefix: true });
/** Advance the fake clock by exactly `ms` and let the card render. */
const wait = async (d: Driver, ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await d.settle();
};

describe("Overview keyboard access", () => {
  it("clickable tiles are focusable and open their graph with Enter / Space", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass());
    const t = tile(d, "Air Temp");
    expect(t.getAttribute("role")).toBe("button");
    expect(t.getAttribute("tabindex")).toBe("0");
    expect(t.getAttribute("aria-expanded")).toBe("false");
    key(t, "Enter");
    await d.settle();
    expect(d.all(".param-graph")).toHaveLength(1);
    expect(tile(d, "Air Temp").getAttribute("aria-expanded")).toBe("true");
    key(tile(d, "Air Temp"), " ");
    await d.settle();
    expect(d.all(".param-graph")).toHaveLength(0);
  });

  it("the soil chart icon and the graph close icon work from the keyboard", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass());
    const btn = tile(d, "Soil Temp").querySelector(".soil-graph-btn")!;
    expect(btn.getAttribute("tabindex")).toBe("0");
    key(btn, "Enter");
    await d.settle();
    // The icon handles its own key; the tile underneath (breakdown) stays closed.
    expect(d.texts(".param-graph .pg-head")[0]).toContain("Soil Temp · By Probe");
    expect(d.all(".soil-pop")).toHaveLength(0);
    const close = d.root.querySelector(".param-graph ha-icon[icon='mdi:close']")!;
    expect(close.getAttribute("aria-label")).toBe("Close");
    key(close, "Enter");
    await d.settle();
    expect(d.all(".param-graph")).toHaveLength(0);
  });

  it("the graph selects are labelled", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass());
    await d.click(tile(d, "Air Temp"));
    expect(d.root.querySelector(".pg-range")!.getAttribute("aria-label")).toBe("Graph range");
  });
});

describe("Rearrange with the keyboard", () => {
  it("arrow keys move the focused tile, focus follows it, Apply saves the order", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass());
    overview(d).enterReorder();
    await d.settle();
    const ids = () => d.all(".rgrid .rwrap").map((w) => w.getAttribute("data-tid"));
    expect(ids().slice(0, 3)).toEqual(["temperature", "humidity", "vpd"]);
    const first = d.all(".rgrid .rwrap")[0] as HTMLElement;
    expect(first.getAttribute("tabindex")).toBe("0");
    first.focus();
    key(first, "ArrowRight");
    await d.settle();
    expect(ids().slice(0, 3)).toEqual(["humidity", "temperature", "vpd"]);
    expect((d.root.activeElement as HTMLElement | null)?.dataset.tid).toBe("temperature");
    key(d.all(".rgrid .rwrap")[1], "ArrowLeft");
    key(d.all(".rgrid .rwrap")[0], "ArrowLeft"); // already first: no-op
    await d.settle();
    expect(ids().slice(0, 2)).toEqual(["temperature", "humidity"]);
    key(d.all(".rgrid .rwrap")[2], "ArrowDown");
    await d.settle();
    await d.apply();
    const [, , data] = d.hass.calls[0];
    expect(data.key).toBe("tile_order");
    expect(JSON.parse(String(data.value)).params.slice(0, 4)).toEqual(["temperature", "humidity", "leaf_vpd", "vpd"]);
    expect(overview(d).reorderMode).toBe(false);
  });

  it("tile actions are inert while rearranging", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass());
    overview(d).enterReorder();
    await d.settle();
    const t = tile(d, "Air Temp");
    expect(t.hasAttribute("tabindex")).toBe(false);
    t.click();
    await d.settle();
    expect(d.all(".param-graph")).toHaveLength(0);
  });

  it("an outlet-only strip has no rearrange mode", async () => {
    const d = await mount("spider-farmer-card", { type: "custom:spider-farmer-card", panel: "st1" }, stationHass());
    overview(d).enterReorder();
    expect(overview(d).reorderMode).toBe(false);
  });
});

describe("Graph refresh timer", () => {
  it("runs only while a graph is shown and the card is visible, and stops on disconnect", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass({ history: { "sensor.sf_dp1_temperature": [22, 23, 24] } }));
    const g = overview(d).graphs;
    expect(g.refreshing).toBe(false);
    await d.click(tile(d, "Air Temp"));
    expect(g.refreshing).toBe(true);
    expect(d.hass.ws).toHaveLength(1);
    // Every 10 s the graph re-renders; a cache older than 15 s fetches only the new tail.
    await wait(d, 20000);
    expect(d.hass.ws.length).toBe(2);
    const tail = d.hass.ws[d.hass.ws.length - 1];
    expect(Date.parse(String(tail.start_time))).toBeGreaterThan(Date.parse("2026-11-20T11:00:00Z"));

    // Hidden browser tab: timer stops; visible again: restarts.
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(g.refreshing).toBe(false);
    const n = d.hass.ws.length;
    await wait(d, 60000);
    expect(d.hass.ws.length).toBe(n);
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await d.settle();
    expect(g.refreshing).toBe(true);

    // Leaving the tab (no graph rendered) stops it.
    await d.tab("Settings");
    expect(g.refreshing).toBe(false);
    await d.tab("Overview");
    expect(g.refreshing).toBe(true);
    d.el.remove();
    expect(g.refreshing).toBe(false);
  });
});

describe("History errors", () => {
  it("show a short note and retry after 15 s, without a request loop", async () => {
    const h = sensorPanelHass();
    let fail = true;
    h.callWS = <T>(msg: Record<string, unknown>): Promise<T> => {
      h.ws.push(msg);
      return fail ? Promise.reject({ message: "recorder down" }) : Promise.resolve({} as T);
    };
    const d = await mount("spider-farmer-card", cfg, h);
    await d.click(tile(d, "Air Temp"));
    await d.settle();
    expect(d.texts(".param-graph .pg-note")).toEqual(["Could not load the history."]);
    expect(h.ws).toHaveLength(1);
    await wait(d, 10000);
    expect(h.ws).toHaveLength(1);
    fail = false;
    await wait(d, 10000);
    expect(h.ws).toHaveLength(2);
    expect(d.texts(".param-graph .pg-note")).toEqual(["Not enough history yet for Air Temp at this range."]);
  });
});

describe("Overview API for other modules", () => {
  it("renderSensorGraph draws any sensor with whole-number gear bounds and its own close", async () => {
    const d = await mount("spider-farmer-card", cfg, sensorPanelHass({
      patch: { "sensor.sf_dp1_fan_speed": st("sensor.sf_dp1_fan_speed", "3") },
      history: { "sensor.sf_dp1_fan_speed": [1, 2, 4, 3] },
    }));
    const onClose = vi.fn();
    const ov = overview(d);
    const host = document.createElement("div");
    const draw = () => render(html`${ov.renderSensorGraph({ eid: "sensor.sf_dp1_fan_speed", label: "Fan · Speed", onClose })}`, host);
    draw();
    await d.settle();
    draw();
    expect(host.querySelector(".pg-head")!.textContent).toContain("Fan · Speed");
    expect([...host.querySelectorAll(".pg-yax span")].map((s) => s.textContent)).toEqual(["4", "1"]);
    (host.querySelector("ha-icon[icon='mdi:close']") as HTMLElement).click();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("renderEnergySection shows the S-Station's Energy Usage on the outlet-only Outlets tab", async () => {
    const d = await mount("spider-farmer-card", { type: "custom:spider-farmer-card", panel: "st1" }, stationHass());
    const host = document.createElement("div");
    render(html`${overview(d).renderEnergySection()}`, host);
    expect(host.querySelector(".section-label")!.textContent).toBe("Energy Usage");
    expect(host.querySelector(".tile-val")!.textContent).toBe("35W");
  });
});

describe("Sensor cleaning section (Calibration tab)", () => {
  it("starts and stops the self-clean", async () => {
    const h = sensorPanelHass();
    const d = await mount("spider-farmer-card", cfg, h);
    const host = document.createElement("div");
    render(html`${renderSensorCleaning(card(d).ctx)}`, host);
    const [start, stop] = [...host.querySelectorAll("button")];
    expect(stop.disabled).toBe(true);
    start.click();
    expect(h.calls).toEqual([["sf", "set_sensor_heating", { entity_id: "binary_sensor.sf_dp1_sensor_cleaning", on: true }]]);
  });
});
