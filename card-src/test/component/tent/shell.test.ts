// Tent card shell: render skipping, keyboard, error toast + rollback, German UI.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mount, unmountAll } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { panelHass } from "../../harness/fixtures";

beforeAll(async () => {
  await import("../../../src/index");
});
afterEach(() => { unmountAll(); localStorage.clear(); });

const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };

describe("spider-farmer-card shell", () => {
  it("skips a hass update that touched nothing it rendered", async () => {
    const d = await mount("spider-farmer-card", cfg, panelHass());
    const el = d.el as unknown as { render: () => unknown };
    const spy = vi.spyOn(el, "render");
    await d.setHass(d.hass.with({ "sensor.room_temperature": st("sensor.room_temperature", "22.0") }));
    expect(spy).not.toHaveBeenCalled();
    await d.setHass(d.hass.with({ "sensor.sf_dp1_alarm_settings": st("sensor.sf_dp1_alarm_settings", "3 on", { card_options: { hide_tabs: "1" } }) }));
    expect(spy).toHaveBeenCalled();
    expect(d.all(".tab")).toHaveLength(0);
  });

  it("renders tabs as a tablist with arrow-key navigation", async () => {
    const d = await mount("spider-farmer-card", cfg, panelHass());
    const list = d.root.querySelector("[role=tablist]")!;
    expect(list).toBeTruthy();
    expect(d.root.querySelector(".tab.active")!.getAttribute("aria-selected")).toBe("true");
    list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await d.settle();
    expect(d.texts(".tab.active")).toEqual(["Environment"]);
    list.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    await d.settle();
    expect(d.texts(".tab.active")).toEqual(["Settings"]);
  });

  it("title is keyboard-operable and a failed save is rolled back with a toast", async () => {
    const h = panelHass();
    h.failNext.set("sf.set_card_option", "Device control is disabled");
    const d = await mount("spider-farmer-card", cfg, h);
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent).detail.message));
    const title = d.root.querySelector(".header .title")!;
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await d.settle();
    await d.settle();
    expect(h.calls.at(-1)?.[2]).toMatchObject({ key: "hide_tabs", value: "1" });
    expect(toasts[0]).toContain("Device control is disabled");
    expect(d.all(".tab").length).toBeGreaterThan(0);
  });

  it("speaks German", async () => {
    const d = await mount("spider-farmer-card", cfg, panelHass({}, "de"));
    expect(d.texts(".tab")).toContain("Einstellungen");
    await d.tab("Einstellungen");
    expect(d.texts(".set-collapse-h")).toContain("Farben & Kachel-Aussehen");
  });

  it("requires a panel", () => {
    const el = document.createElement("spider-farmer-card") as unknown as { setConfig: (c: object) => void };
    expect(() => el.setConfig({ type: "custom:spider-farmer-card" })).toThrow(/panel/);
  });
});
