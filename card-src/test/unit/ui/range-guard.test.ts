// Sliders under a finger: scrolling past leaves them alone, dragging and tapping move them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RangeGuard } from "../../../src/ui/range-guard";

type Host = HTMLElement & { addController(c: unknown): void };
let host: Host, slider: HTMLInputElement, guard: RangeGuard, heard: [string, string][];

const touch = (type: string, x = 0, y = 0, fingers = 1, on: EventTarget = slider): void => {
  const e = new Event(type, { bubbles: true, composed: true });
  Object.defineProperty(e, "touches", { value: type === "touchend" || type === "touchcancel" ? [] : Array.from({ length: fingers }, () => ({ clientX: x, clientY: y })) });
  on.dispatchEvent(e);
};
/** What the browser does: the value jumps, then the page hears of it. */
const set = (v: string, type = "input"): void => { slider.value = v; slider.dispatchEvent(new Event(type, { bubbles: true, composed: true })); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  host = document.createElement("div") as unknown as Host; host.addController = () => {};
  const root = host.attachShadow({ mode: "open" });
  slider = document.createElement("input"); slider.type = "range"; slider.min = "0"; slider.max = "100"; slider.value = "50"; root.appendChild(slider);
  document.body.appendChild(host);
  heard = []; for (const t of ["input", "change"]) slider.addEventListener(t, () => heard.push([t, slider.value]));
  guard = new RangeGuard(host as never); guard.hostConnected(); vi.advanceTimersByTime(1000);
});
afterEach(() => { guard.hostDisconnected(); host.remove(); vi.useRealTimers(); });

describe("RangeGuard", () => {
  it("scrolling past a slider does not move it, and nobody hears of it", () => {
    touch("touchstart", 100, 100); set("80"); touch("touchmove", 101, 112); set("81"); touch("touchmove", 102, 160); touch("touchcancel"); set("81", "change");
    expect(slider.value).toBe("50"); expect(heard).toEqual([]);
  });
  it("a finger that goes sideways takes it along, from the first value on", () => {
    touch("touchstart", 100, 100); set("52"); expect(heard).toEqual([]);
    touch("touchmove", 112, 102); expect(heard).toEqual([["input", "52"]]);
    set("60"); set("70"); touch("touchend"); set("70", "change");
    expect(heard).toEqual([["input", "52"], ["input", "60"], ["input", "70"], ["change", "70"]]); expect(slider.value).toBe("70");
  });
  it("a tap sets it; a tap that only stops the page does not", () => {
    touch("touchstart", 100, 100); set("90"); touch("touchend"); expect(heard).toEqual([["input", "90"]]); expect(slider.value).toBe("90");
    vi.advanceTimersByTime(1000); heard.length = 0;
    window.dispatchEvent(new Event("scroll")); vi.advanceTimersByTime(60);
    touch("touchstart", 100, 100); set("10"); touch("touchend"); set("10", "change");
    expect(slider.value).toBe("90"); expect(heard).toEqual([]);
  });
  it("a second finger means zooming, not setting", () => {
    touch("touchstart", 100, 100); set("70"); touch("touchstart", 100, 100, 2); set("75"); touch("touchend");
    expect(slider.value).toBe("50"); expect(heard).toEqual([]);
  });
  it("mouse and keyboard work as ever, also right after a finger", () => {
    set("40"); set("40", "change"); expect(heard).toEqual([["input", "40"], ["change", "40"]]);
    touch("touchstart", 0, 0); touch("touchmove", 0, 40); touch("touchcancel"); vi.advanceTimersByTime(500); heard.length = 0;
    set("30"); expect(heard).toEqual([["input", "30"]]);
  });
  it("leaves other controls alone, and lets go when its card is taken away", () => {
    const box = document.createElement("input"); box.type = "checkbox"; host.shadowRoot!.appendChild(box); let n = 0; box.addEventListener("change", () => n++);
    touch("touchstart", 0, 0, 1, box); box.dispatchEvent(new Event("change", { bubbles: true })); expect(n).toBe(1);
    guard.hostDisconnected(); touch("touchstart", 0, 0); set("77"); expect(heard).toEqual([["input", "77"]]);
  });
});
