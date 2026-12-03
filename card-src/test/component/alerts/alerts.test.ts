// Alerts tab in the card: no flash-back after Apply, draft restored when
// the call fails, labelled switches.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { alarmBlock, alertsHass } from "../../harness/fixtures-vpd-cali";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "alerts" };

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

const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const row = (d: Driver, name: string) =>
  d.all(".alert-row, .alert-bool").find((r) => text(r.querySelector(".alert-name")).split(" ")[0] === name) as HTMLElement;
const sw = (d: Driver, name: string) => row(d, name).querySelector("button.toggle") as HTMLElement;
const isOn = (d: Driver, name: string) => sw(d, name).getAttribute("aria-checked") === "true";

describe("Alerts tab", () => {
  it("labels each switch with its metric", async () => {
    const d = await mount(TENT, cfg, alertsHass());
    expect(sw(d, "VPD").getAttribute("role")).toBe("switch");
    expect(sw(d, "VPD").getAttribute("aria-label")).toBe("Toggle VPD alarm");
    expect(sw(d, "Device").getAttribute("aria-label")).toBe("Toggle Device Offline alarm");
  });

  it("keeps the applied values on screen until the sensor reports them", async () => {
    const d = await mount(TENT, cfg, alertsHass());
    expect(isOn(d, "VPD")).toBe(false);
    await d.click(sw(d, "VPD"));
    await d.apply();
    expect(d.hass.calls).toHaveLength(1);
    // Draft gone, but the saved block is still shown — it must not flash back to "off".
    expect(isOn(d, "VPD")).toBe(true);
    // An unrelated update of the sensor (same settings) does not drop it…
    await d.setHass(d.hass.with({}));
    expect(isOn(d, "VPD")).toBe(true);
    // …the reported change does.
    const next = alarmBlock() as { climate: Record<string, unknown>[] };
    next.climate[2].enabled = 1;
    next.climate[0].max = 29;
    await d.setHass(d.hass.with({
      "sensor.sf_dp1_alarm_settings": st("sensor.sf_dp1_alarm_settings", "6 on", { settings: next, card_options: {} }),
    }));
    expect(isOn(d, "VPD")).toBe(true);
    expect((row(d, "Air").querySelectorAll("select")[1] as HTMLSelectElement).selectedOptions[0]?.value).toBe("29");
  });

  it("falls back to the server values after 8 s without a report", async () => {
    const d = await mount(TENT, cfg, alertsHass());
    await d.click(sw(d, "CO2"));
    await d.apply();
    expect(isOn(d, "CO2")).toBe(true);
    await vi.advanceTimersByTimeAsync(8100);
    await d.settle();
    expect(isOn(d, "CO2")).toBe(false);
  });

  it("restores the draft and raises a toast when the call fails", async () => {
    const d = await mount(TENT, cfg, alertsHass());
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    d.hass.failNext.set("sf.set_alarm_settings", "Device control is disabled");
    await d.click(sw(d, "Dehumidifier"));
    await d.apply();
    await d.settle();
    expect(toasts).toEqual(["Failed to call service sf/set_alarm_settings. Device control is disabled"]);
    expect(isOn(d, "Dehumidifier")).toBe(true);
    await vi.advanceTimersByTimeAsync(12_000);
    await d.settle();
    // Still staged: Apply is available again and sends the same block.
    await d.apply();
    expect(d.hass.calls).toHaveLength(2);
    expect(d.hass.calls[1]).toEqual(d.hass.calls[0]);
  });
});
