// <ppfd-3d-card> scene lifecycle with the fake three.js: GPU objects freed on
// rebuild/detach, frames only when something changed, none while hidden or on
// the Settings tab, canvas follows its container, unrelated hass updates skipped.
// Interaction (views, gestures, probe, full screen): interaction.test.ts.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SpiderPpfdCard } from "../../../src/cards/ppfd/card";
import { SpiderPpfdCardEditor } from "../../../src/cards/ppfd/editor";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import {
  alive, cnt, framesRequested, installFakeThree, liveLabels, pendingFrames, ppfdHass, restoreFakeThree, runFrames,
} from "../../harness/fixtures-ppfd";

const CFG = { type: "custom:ppfd-3d-card", card_id: "t1", panel: "dp1" };

beforeAll(() => {
  if (!customElements.get("ppfd-3d-card")) customElements.define("ppfd-3d-card", SpiderPpfdCard);
  if (!customElements.get("spider-ppfd-card-editor")) customElements.define("spider-ppfd-card-editor", SpiderPpfdCardEditor);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  localStorage.clear();
  installFakeThree({ manualFrames: true });
});
afterEach(() => {
  unmountAll();
  restoreFakeThree();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const range = (d: Driver, i: number) => d.all("input[type=range]")[i] as HTMLInputElement;
/** A height in inches as the metric slider takes it: whole centimetres (CHANGES.md). */
const cm = (inches: number) => String(Math.round(inches * 2.54));

describe("ppfd-3d-card scene", () => {
  it("draws the first frame at once and requests no frames while nothing changes", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    expect(cnt.renderers).toBe(1);
    expect(cnt.renders).toBe(1);
    expect(liveLabels()).toEqual(["1800", "15 cm"]);
    expect(pendingFrames()).toBe(0);
    await d.settle(5000);
    expect(framesRequested).toBe(0);
  });

  it("coalesces changes into one frame and rebuilds without leaking", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    const base = alive();
    for (const v of [20, 22, 24, 26]) await d.change(range(d, 0), cm(v), ["input"]);
    expect(pendingFrames()).toBe(1);
    expect(runFrames()).toBe(1);
    expect(cnt.renders).toBe(2);
    expect(liveLabels()[1]).toBe("36 cm");
    for (let i = 0; i < 30; i++) { await d.change(range(d, 1), cm(4 + (i % 10)), ["input"]); runFrames(); }
    expect(alive()).toEqual(base);
    expect(pendingFrames()).toBe(0);
  });

  it("requests no frames on the Settings tab and rebuilds once when the View comes back", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    await d.tab("Settings");
    await d.click(d.find(".pbtn", "Custom"));
    const dot = d.all(".pmapdot")[0];
    const svgEl = d.root.querySelector("svg.pmap") as SVGSVGElement;
    dot.dispatchEvent(new PointerEvent("pointerdown", { clientX: 25, clientY: 20, pointerId: 1, bubbles: true }));
    for (let i = 0; i < 20; i++) svgEl.dispatchEvent(new PointerEvent("pointermove", { clientX: 25 + i, clientY: 20, pointerId: 1, bubbles: true }));
    svgEl.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
    await d.settle();
    expect(framesRequested).toBe(0);
    const renders = cnt.renders;
    await d.tab("View");
    expect(pendingFrames()).toBe(1);
    runFrames();
    expect(cnt.renders).toBe(renders + 1);
    expect(pendingFrames()).toBe(0);
  });

  it("keyboard nudges a custom plant (arrow keys)", async () => {
    const d = await mount("ppfd-3d-card", { ...CFG, defaults: { plant_layout: "custom", num_plants: 1, plant_positions: [[0, 0]] } }, ppfdHass());
    await d.tab("Settings");
    const dot = d.all(".pmapdot")[0] as SVGElement;
    expect(dot.getAttribute("tabindex")).toBe("0");
    dot.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await d.settle();
    const el = d.el as unknown as SpiderPpfdCard;
    // A 2x4 ft tent is drawn landscape: horizontal = length axis.
    expect(el.settings.s.custom[0]).toEqual([0, 0.02]);
    expect((d.root.querySelector(".save-btn") as HTMLButtonElement).disabled).toBe(false);
  });

  it("stops frames while hidden and catches up when visible again", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    const setVis = (v: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    setVis("hidden");
    await d.change(range(d, 0), cm(30), ["input"]);
    expect(pendingFrames()).toBe(0);
    setVis("visible");
    expect(pendingFrames()).toBe(1);
    runFrames();
    expect(liveLabels()[1]).toBe("46 cm");
    delete (document as { visibilityState?: string }).visibilityState;
  });

  it("frees every geometry, material, texture and the renderer on detach, and rebuilds on re-attach", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    const el = d.el;
    const canvas = d.root.querySelector("canvas") as HTMLCanvasElement;
    canvas.dispatchEvent(new PointerEvent("pointerdown", { clientX: 1, clientY: 1, pointerId: 1, pointerType: "mouse" }));
    const removed: string[] = [];
    const orig = document.removeEventListener.bind(document);
    vi.spyOn(document, "removeEventListener").mockImplementation((t: string, f: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => { removed.push(t); orig(t, f, o); });
    for (let round = 0; round < 5; round++) {
      el.remove();
      expect(alive()).toEqual({ geo: 0, mat: 0, tex: 0, renderers: 0 });
      expect(pendingFrames()).toBe(0);
      document.body.appendChild(el);
      await d.settle();
      expect(alive().renderers).toBe(1);
      expect(liveLabels()).toEqual(["1800", "15 cm"]);
    }
    // The outside-click listener of the activated view is gone with it.
    expect(removed).toEqual(expect.arrayContaining(["pointerdown"]));
    el.remove();
    expect(alive()).toEqual({ geo: 0, mat: 0, tex: 0, renderers: 0 });
    expect(cnt.renderers).toBe(6);
  });

  it("sizes the canvas to its container, width and height (ResizeObserver; the height follows an aspect ratio in CSS)", async () => {
    let cb: ResizeObserverCallback | undefined;
    const observed: Element[] = [];
    vi.stubGlobal("ResizeObserver", class {
      constructor(c: ResizeObserverCallback) { cb = c; }
      observe(t: Element) { observed.push(t); }
      disconnect() { cb = undefined; }
      unobserve() {}
    });
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    expect(cnt.sizes).toEqual([[400, 300]]);
    expect(observed[0]?.classList.contains("stage")).toBe(true);
    cb?.([{ contentRect: { width: 612, height: 459 } } as ResizeObserverEntry], {} as ResizeObserver);
    expect(cnt.sizes.at(-1)).toEqual([612, 459]);
    expect(pendingFrames()).toBe(1);
    cb?.([{ contentRect: { width: 0, height: 0 } } as ResizeObserverEntry], {} as ResizeObserver); // hidden tab: ignored
    expect(cnt.sizes.length).toBe(2);
    d.el.remove();
    expect(cb).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("skips hass updates that touched nothing it reads", async () => {
    const h = ppfdHass({}, [], {});
    const d = await mount("ppfd-3d-card", { ...CFG, defaults: { auto_brightness: true, brightness_source: "light.sf_dp1_light_1" } }, h);
    const spy = vi.spyOn(d.el as unknown as { render(): unknown }, "render");
    await d.setHass(h.with({ "sensor.room_temperature": st("sensor.room_temperature", "22.5") }));
    await d.setHass(d.hass.with({ "sensor.sf_dp1_humidity": st("sensor.sf_dp1_humidity", "61") }));
    expect(spy).not.toHaveBeenCalled();
    expect(framesRequested).toBe(0);
    await d.setHass(d.hass.with({ "light.sf_dp1_light_1": st("light.sf_dp1_light_1", "on", { brightness: 64 }) }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(d.texts(".zone")[0]).toContain("25% brightness");
    expect(pendingFrames()).toBe(1);
  });

  it("writes a pending View-tab save when it is removed", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    await d.change(range(d, 0), cm(28), ["input"]);
    expect(d.hass.calls).toEqual([]);
    d.el.remove();
    expect(d.hass.calls.length).toBe(1);
    expect(JSON.parse(String(d.hass.calls[0][2].value)).hin).toBe(28);
    await vi.advanceTimersByTimeAsync(2000);
    expect(d.hass.calls.length).toBe(1);
  });

  it("reports a failed save as a toast", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent<{ message: string }>).detail.message));
    d.hass.failNext.set("sf.set_card_option", "Device control is disabled");
    await d.tab("Settings");
    await d.click(d.find(".pbtn", "Calibrate from panel sensor"));
    await d.settle();
    expect(toasts).toEqual(["Failed to call service sf/set_card_option. Device control is disabled"]);
  });
});

describe("spider-ppfd-card-editor", () => {
  it("gives a card without card_id a random one, once", async () => {
    const events: Record<string, unknown>[] = [];
    document.addEventListener("config-changed", (e) => events.push((e as CustomEvent<{ config: Record<string, unknown> }>).detail.config));
    const d = await mount("spider-ppfd-card-editor", { type: "custom:ppfd-3d-card" }, ppfdHass());
    await d.settle();
    expect(events.length).toBe(1);
    expect(events[0].card_id).toMatch(/^ppfd_[a-z0-9]{1,6}$/);
    const opts = d.all("option").map((o) => (o as HTMLOptionElement).value);
    expect(opts).toContain("light.sf_dp1_light_1");
    expect(opts).not.toContain("sensor.sf_dp1_ppfd");
  });
});
