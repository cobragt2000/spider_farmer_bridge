// Device tiles: keyboard, German states, error rollback, level graph, optimistic
// state, cooldown ticker lifecycle (devices module in the minimal Overview host).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { devicesHass, modeSel } from "../../harness/fixtures-devices";
import { HOST_TAG, graphCalls } from "./host";

const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const tile = (d: Driver, label: string) =>
  d.all(".tile-device").find((t) => norm(t.querySelector(".tl-name")) === label) as HTMLElement;
const row = (d: Driver, label: string) =>
  d.all(".soil-pop .dev-row").find((r) => norm(r.querySelector(".dev-lbl")) === label) as HTMLElement;
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
});
afterEach(() => {
  unmountAll();
  localStorage.clear();
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
});

describe("device tiles", () => {
  it("are focusable buttons that open and close with the keyboard", async () => {
    const d = await mount(HOST_TAG, cfg, devicesHass());
    const t = tile(d, "Fan");
    expect(t.getAttribute("role")).toBe("button");
    expect(t.getAttribute("tabindex")).toBe("0");
    key(t, "Enter");
    await d.settle();
    expect(tile(d, "Fan").getAttribute("aria-expanded")).toBe("true");
    expect(norm(d.root.querySelector(".soil-pop-head"))).toBe("Fan");
    const close = d.root.querySelector(".soil-pop-head ha-icon")!;
    expect(close.getAttribute("tabindex")).toBe("0");
    key(close, " ");
    await d.settle();
    expect(d.root.querySelector(".soil-pop")).toBeNull();
  });

  it("translate On / Off / faults in German", async () => {
    const d = await mount(HOST_TAG, cfg, devicesHass({}, {
      "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "on", { percentage: 0 }),
      "switch.sf_dp1_heater": st("switch.sf_dp1_heater", "on"),
      "sensor.sf_dp1_humidifier_tank": st("sensor.sf_dp1_humidifier_tank", "Empty"),
    }, "de"));
    const vals = d.texts(".tile-device .tile-val");
    // The dehumidifier's level is translated too (not the raw "High").
    expect(vals).toEqual(["75%", "Aus", "An", "60%", "An", "LEER", "Hoch"]);
  });

  it("roll back a failed quick toggle and show the error", async () => {
    const h = devicesHass({ device_quick: "1" });
    h.failNext.set("fan.turn_off", "Device control is disabled");
    const d = await mount(HOST_TAG, cfg, h);
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent).detail.message));
    const btn = () => d.find(".oq-btn", "Fan");
    expect(btn().getAttribute("aria-pressed")).toBe("true");
    await d.click(btn());
    await d.settle();
    expect(toasts[0]).toContain("Device control is disabled");
    expect(btn().className).toContain("live");
    expect(norm(tile(d, "Fan").querySelector(".tile-val"))).toBe("40%");
  });

  it("drop a mode pick whose apply_bundle failed", async () => {
    const h = devicesHass();
    h.failNext.set("sf.apply_bundle", "rejected");
    const d = await mount(HOST_TAG, cfg, h);
    await d.click(tile(d, "Heater"));
    await d.change(row(d, "Mode").querySelector("select")!, "Time Slot");
    expect(row(d, "Schedule")).toBeTruthy();
    await d.apply();
    await d.settle();
    expect(row(d, "Schedule")).toBeUndefined();
    expect((row(d, "Mode").querySelector("select") as HTMLSelectElement).value).toBe("Manual");
  });

  it("hold the applied power and level until the device reports them", async () => {
    const d = await mount(HOST_TAG, cfg, devicesHass());
    await d.click(tile(d, "Fan"));
    await d.change(row(d, "Speed").querySelector("select")!, "70");
    await d.click(row(d, "Power").querySelector("button.toggle")!);
    await d.apply();
    expect(norm(tile(d, "Fan").querySelector(".tile-val"))).toBe("Off");
    await d.settle(3000);
    expect(norm(tile(d, "Fan").querySelector(".tile-val"))).toBe("Off");
    await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "off", { percentage: 70 }) }));
    expect(norm(tile(d, "Fan").querySelector(".tile-val"))).toBe("Off");
    await d.setHass(d.hass.with({ "fan.sf_dp1_fan": st("fan.sf_dp1_fan", "on", { percentage: 40 }) }));
    expect(norm(tile(d, "Fan").querySelector(".tile-val"))).toBe("40%");
  });

  it("open the level graph from the chart icon", async () => {
    graphCalls.length = 0;
    const d = await mount(HOST_TAG, cfg, devicesHass());
    const btn = () => tile(d, "Heater").querySelector(".device-graph-btn") as HTMLElement;
    expect(btn().getAttribute("aria-expanded")).toBe("false");
    key(btn(), "Enter");
    await d.settle();
    expect(btn().getAttribute("aria-expanded")).toBe("true");
    expect(tile(d, "Heater").getAttribute("aria-expanded")).toBe("false");
    expect(graphCalls.at(-1)).toEqual({ eid: "sensor.sf_dp1_heater_level", label: "Heater · Level" });
    await d.click(d.root.querySelector(".test-graph-close")!);
    expect(d.root.querySelector(".test-graph")).toBeNull();
  });

  it("show both the graph and the controls of one device", async () => {
    const d = await mount(HOST_TAG, cfg, devicesHass({}, {
      "select.sf_dp1_light_1_mode": modeSel("light_1_mode", "Manual", ["Manual", "Time Slot", "PPFD"]),
    }));
    await d.click(tile(d, "Light 1").querySelector(".device-graph-btn")!);
    await d.click(tile(d, "Light 1"));
    const exp = d.root.querySelector(".tile-exp")!;
    expect(exp.querySelector(".test-graph")).toBeTruthy();
    expect(exp.querySelector(".soil-pop")).toBeTruthy();
  });

  it("stop the cooldown ticker when the card is removed", async () => {
    vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
    const d = await mount(HOST_TAG, cfg, devicesHass({ cooldown_show: "1" }, {
      "switch.sf_dp1_dehumidifier": { ...st("switch.sf_dp1_dehumidifier", "off"), last_changed: "2026-11-20T11:59:00+00:00" },
      "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", "80"),
    }));
    expect(d.texts(".cd-pill .cd-txt")).toEqual(["Starts in 2:00"]);
    await d.settle(1500);
    expect(d.texts(".cd-pill .cd-txt")).toEqual(["Starts in 1:59"]);
    const spy = vi.spyOn(d.el as unknown as { render: () => unknown }, "render");
    d.el.remove();
    await vi.advanceTimersByTimeAsync(5000);
    expect(spy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
