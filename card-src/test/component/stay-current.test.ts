// The real cards seen by src/stay-current.ts: an idle card is quiet on every tab (else an outdated
// page would never reload), and one with work that a reload would lose is not.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { quiet } from "../../src/stay-current";
import { mount, unmountAll, type Driver } from "../harness/driver";
import { panelHass } from "../harness/fixtures";
import { aiHass } from "../harness/fixtures-ai";
import { planHass } from "../harness/fixtures-environment";
import { seHass } from "../harness/fixtures-light";
import { panelOutletsHass } from "../harness/fixtures-outlets";
import { installFakeThree, ppfdHass, restoreFakeThree } from "../harness/fixtures-ppfd";
import { SETUPS } from "../harness/fixtures-tent3d";
import { TL_CFG, tlHass } from "../harness/fixtures-timelapse";
import { installThree, restoreThree } from "../harness/real-three";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const TABS = {
  outlets_log: "1", device_log: "1", vpd_graph: "1", timelapse_tab: "1", tl_cam: "camera.tent_cam",
  ppfd_tab: "1", tent3d_tab: "1", ai_tab: "1",
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  await import("../../src/index");
});
beforeEach(() => {
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
  localStorage.clear();
});
afterEach(() => unmountAll());
afterAll(() => {
  vi.useRealTimers();
});

const openSections = async (d: Driver) => {
  for (const h of d.all(".set-collapse-h")) await d.click(h);
};

describe("an idle card is quiet", () => {
  it("the tent card on every tab, its settings open", async () => {
    const d = await mount(TENT, cfg, panelHass(TABS));
    const tabs = d.texts(".tab");
    expect(tabs.length).toBeGreaterThan(10);
    for (const tab of tabs) {
      await d.tab(tab);
      await openSections(d);
      await d.settle(500);
      expect(quiet(), tab).toBe(true);
    }
  });

  it("the other cards", async () => {
    installFakeThree();
    for (const [tag, config, hass] of [
      ["spider-light-card", { type: "custom:spider-light-card", light: "se1" }, seHass()],
      ["ppfd-3d-card", { type: "custom:ppfd-3d-card", panel: "dp1" }, ppfdHass()],
      ["spider-timelapse-card", TL_CFG, tlHass()],
      ["spider-ai-card", { type: "custom:spider-ai-card", panel: "dp1" }, aiHass()],
    ] as const) {
      const d = await mount(tag, config, hass);
      await d.settle(500);
      expect(quiet(), tag).toBe(true);
      unmountAll();
    }
    restoreFakeThree();
  });

  it("the 3D tent", async () => {
    installThree();
    const { config, hass } = SETUPS.watering();
    const d = await mount("spider-tent-3d-card", config, hass);
    await d.settle(500);
    expect(d.all("canvas")).toHaveLength(1);
    for (const tab of d.texts(".tab")) {
      await d.tab(tab);
      await d.settle(500);
      expect(quiet(), tab).toBe(true);
    }
    unmountAll();
    restoreThree();
  });

  it("no card at all is not", () => {
    expect(quiet()).toBe(false);
  });
});

describe("work that a reload would lose", () => {
  /** Busy after `begin`, quiet again after `end`. */
  async function check(d: Driver, begin: () => Promise<unknown>, end: () => Promise<unknown>): Promise<void> {
    expect(quiet()).toBe(true);
    await begin();
    expect(quiet()).toBe(false);
    await end();
    expect(quiet()).toBe(true);
  }

  it("a setting to apply", async () => {
    const d = await mount(TENT, cfg, panelHass(TABS));
    await d.tab("Settings");
    await openSections(d);
    const flip = () => d.click(d.all(".toggle-row button.toggle")[0]);
    await check(d, flip, () => d.click(d.all(".discard-btn").find((b) => !(b as HTMLButtonElement).disabled)!));
  });

  it("the edits of an outlet, on their way to the controller, and its settings to copy", async () => {
    const d = await mount(TENT, cfg, panelOutletsHass({ custom_outlet_names: "1" }));
    await d.tab("Outlets");
    await d.click(d.all(".tile-outlet")[1]);
    await check(d, () => d.change(d.root.querySelector(".num-box input[type=text]")!, "Heater"), async () => {
      await d.apply();
      expect(quiet()).toBe(false); // "Saving…"
      await d.settle(13000);
    });
    await check(d, () => d.click(d.find(".oc-copybtn", "Copy to…")), () => d.click(d.find(".oc-copybtn", "Copy to…")));
  });

  it("a stage of a plan", async () => {
    const d = await mount(TENT, cfg, planHass());
    await d.tab("Environment");
    await check(d, () => d.click(d.find("button", "+ Add stage")), () => d.click(d.find("button", "Cancel")));
  });

  it("leaf readings", async () => {
    const d = await mount(TENT, cfg, panelHass());
    await d.tab("Calibration");
    const box = d.root.querySelector(".leaf-cal") as HTMLDetailsElement;
    await check(d, async () => box.setAttribute("open", ""), async () => box.removeAttribute("open"));
  });

  it("the time-lapse settings", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    const gear = () => d.click(d.root.querySelector(".tl-gear")!);
    await check(d, gear, gear);
  });

  it("a question", async () => {
    const d = await mount("spider-ai-card", { type: "custom:spider-ai-card", panel: "dp1" }, aiHass());
    await d.tab("Settings");
    await check(d, () => d.click(d.find(".reseed", "Clean learning data")), () => d.click(d.root.querySelector(".sf-confirm-cancel")!));
  });
});
