// Log tab in the card: "today" rolls over at midnight without a sensor
// update; picking a date stops following today.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { panelHass } from "../../harness/fixtures";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"], default_tab: "log" };

beforeAll(async () => {
  await import("../../../src/index");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T23:59:30Z"));
  localStorage.clear();
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const epoch = (iso: string) => Date.parse(iso) / 1000;
function hass() {
  const events = [
    { epoch: epoch("2026-11-21T00:00:10Z"), devType: 3, device: "VPD", alarmType: 1, alarm: "Above threshold" },
    { epoch: epoch("2026-11-20T10:00:00Z"), devType: 2, device: "Humidity", alarmType: null, alarm: "Restoring normal" },
  ];
  return panelHass().with({ "sensor.sf_dp1_alarms": st("sensor.sf_dp1_alarms", "x", { events, count: 2 }) });
}

describe("Log tab", () => {
  it("rolls over to the new day at local midnight", async () => {
    const d = await mount(TENT, cfg, hass());
    expect(d.texts(".log-title")).toEqual(["Humidity Restoring normal"]);
    await vi.advanceTimersByTimeAsync(31_000);
    await d.settle();
    expect(d.texts(".log-title")).toEqual(["VPD Above threshold"]);
    expect((d.root.querySelector(".log-filters input[type=date]") as HTMLInputElement).value).toBe("2026-11-21");
  });

  it("stays on a picked date", async () => {
    const d = await mount(TENT, cfg, hass());
    await d.change(d.root.querySelector(".log-filters input[type=date]")!, "2026-11-20", ["change"]);
    await vi.advanceTimersByTimeAsync(31_000);
    await d.settle();
    expect(d.texts(".log-title")).toEqual(["Humidity Restoring normal"]);
  });

  it("labels the filters", async () => {
    const d = await mount(TENT, cfg, hass());
    expect(d.all(".log-filters select, .log-filters input").map((e) => e.getAttribute("aria-label"))).toEqual(["Type", "Date"]);
  });
});
