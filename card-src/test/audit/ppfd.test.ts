// Audit: <ppfd-3d-card> persistence ("ppfd:<card_id>" on
// sensor.sf_<panel>_alarm_settings).
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Driver } from "../harness/driver";
import { st } from "../harness/fake-hass";
import { installFakeThree, ppfdHass, restoreFakeThree } from "../harness/fixtures-ppfd";
import { load, mount, only } from "./_mount";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; restoreFakeThree(); });

const CFG = { type: "custom:ppfd-3d-card", card_id: "g1", panel: "dp1", light_model: "SE4500" };
const ALARM = "sensor.sf_dp1_alarm_settings";
const STORED = {
  model: "SE5000", hin: 30, plantIn: 14, numPlants: 9, photo: 20, dim: 70, placement: "grid", rows: 3, cols: 3,
  margin: 0.2, cal: 1.1, calRef: { src: "sensor" }, custom: [], tW: 1.2192, tL: 1.2192, tH: 2.1336, auto: false, src: "",
};
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const viewInput = (d: Driver, label: string) =>
  d.all(".cg").find((c) => text(c.querySelector(".cl")).startsWith(label))!.querySelector("input") as HTMLInputElement;

describe("PPFD card: storage sensor unavailable at load", () => {
  // AUDIT-K7: the card waits for card_options before adopting a stored blob. An EXISTING
  // but unavailable alarm_settings sensor (controller offline -> no card_options attribute)
  // is not treated as "no saved value"; once the sensor comes back the stored blob is
  // adopted, and the next View-tab change writes that blob's values, not the config defaults.
  // Repro needs an empty localStorage cache (new device / cleared browser).
  it("AUDIT-K7 a View change after an offline load keeps the stored blob", async () => {
    const rew = await only("ppfd-3d-card", CFG,
      () => {
        installFakeThree();
        return ppfdHass({}, [st(ALARM, "unavailable", { friendly_name: "x" })]);
      },
      async (d) => {
        // Controller back online: card_options carries the stored blob again.
        await d.setHass(d.hass.with({ [ALARM]: st(ALARM, "0 on", { settings: {}, card_options: { "ppfd:g1": JSON.stringify(STORED) } }) }));
        await d.change(viewInput(d, "Light height"), "71"); // 28 in: the metric slider runs in cm
        await d.settle(800);
      },
      (d) => d.hass.calls.map(([, , data]) => JSON.parse(String(data.value)) as Record<string, unknown>));
    // The card writes once, keeping the stored values (not cal 1 / SE4500 defaults).
    expect(rew).toHaveLength(1);
    expect(rew[0]).toMatchObject({ cal: 1.1, model: "SE5000", numPlants: 9, placement: "grid", hin: 28 });
  });

  it("AUDIT-K7 a View change while still offline writes nothing (stored value never seen)", async () => {
    installFakeThree();
    const d = await mount("ppfd-3d-card", CFG, ppfdHass({}, [st(ALARM, "unavailable", { friendly_name: "x" })]));
    const toasts: string[] = [];
    d.el.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    await d.change(viewInput(d, "Light height"), "71"); // 28 in: the metric slider runs in cm
    await d.settle(800);
    expect(d.hass.calls).toEqual([]);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatch(/^Not saved/);
  });
});
