// <ppfd-3d-card> interaction with the fake three.js: wheel only after activation
// (and then the page does not scroll), Esc / click outside / focus leaving,
// mouse drag and pan, hover and tap probe, one finger scrolls the page while two
// fingers rotate and pinch, double tap resets, view buttons and keys, full screen
// (native and the in-card fallback), clean-up on disconnect.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { basisOf, canopyHit, KEY_YAW, KEY_ZOOM, PITCH_MAX, presetOrbit, project, TOOLBAR_PX, type Orbit } from "../../../src/cards/ppfd/camera";
import { SpiderPpfdCard } from "../../../src/cards/ppfd/card";
import { SpiderPpfdCardEditor } from "../../../src/cards/ppfd/editor";
import { probePpfd } from "../../../src/cards/ppfd/lightmap";
import { fieldFor, sceneBox, type SceneInput } from "../../../src/cards/ppfd/scene-build";
import { HINT_MS, type PpfdScene } from "../../../src/cards/ppfd/scene";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { alive, cnt, installFakeThree, pendingFrames, ppfdHass, restoreFakeThree, runFrames } from "../../harness/fixtures-ppfd";

const CFG = { type: "custom:ppfd-3d-card", card_id: "t1", panel: "dp1" };
const SIZE = { w: 400, h: 300 }; // happy-dom has no layout: the scene's default size
const FRAME = { ...SIZE, top: TOOLBAR_PX }; // the preset framing keeps the toolbar band clear

beforeAll(() => {
  if (!customElements.get("ppfd-3d-card")) customElements.define("ppfd-3d-card", SpiderPpfdCard);
  if (!customElements.get("spider-ppfd-card-editor")) customElements.define("spider-ppfd-card-editor", SpiderPpfdCardEditor);
});
let clock = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  localStorage.clear();
  installFakeThree({ manualFrames: true });
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
});
afterEach(() => {
  unmountAll();
  restoreFakeThree();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Parts { d: Driver; s: PpfdScene; canvas: HTMLCanvasElement; stage: HTMLElement; input: () => SceneInput }
async function setup(cfg: Record<string, unknown> = CFG): Promise<Parts> {
  const d = await mount("ppfd-3d-card", cfg, ppfdHass());
  const el = d.el as unknown as { scene: PpfdScene; sceneInput(): SceneInput };
  return {
    d, s: el.scene, input: () => el.sceneInput(),
    canvas: d.root.querySelector("canvas") as HTMLCanvasElement, stage: d.root.querySelector(".stage") as HTMLElement,
  };
}
const ptr = (type: string, o: { id?: number; kind?: string; x?: number; y?: number; button?: number; shift?: boolean } = {}) =>
  new PointerEvent(type, {
    pointerId: o.id ?? 1, pointerType: o.kind ?? "mouse", clientX: o.x ?? 200, clientY: o.y ?? 150, button: o.button ?? 0,
    shiftKey: !!o.shift, bubbles: true, cancelable: true, composed: true,
  });
const wheel = (dy: number) => new WheelEvent("wheel", { deltaY: dy, bubbles: true, cancelable: true, composed: true });
const key = (k: string) => new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, composed: true });
const orbit = (s: PpfdScene): Orbit => s.orbitNow as Orbit;
/** Run frames (advancing the clock) until no more are requested, e.g. to finish a view transition. */
function finishFrames(): number {
  let n = 0;
  for (let i = 0; i < 60 && pendingFrames(); i++) { clock += 100; n += runFrames(); }
  return n;
}
async function click(p: Parts): Promise<void> {
  p.canvas.dispatchEvent(ptr("pointerdown"));
  p.canvas.dispatchEvent(ptr("pointerup"));
  await p.d.settle();
}
const hint = (d: Driver) => d.root.querySelector(".vhint") as HTMLElement;

describe("activation and the wheel", () => {
  it("the wheel scrolls the page until a click activates the view; then it zooms and the page stays", async () => {
    const p = await setup();
    const dist0 = orbit(p.s).dist;
    const w1 = wheel(-120);
    p.canvas.dispatchEvent(w1);
    await p.d.settle();
    expect(w1.defaultPrevented).toBe(false);
    expect(orbit(p.s).dist).toBe(dist0);
    expect(pendingFrames()).toBe(0);
    expect(hint(p.d).classList.contains("show")).toBe(true);
    expect(hint(p.d).textContent?.trim()).toBe("Click to interact");
    await p.d.settle(HINT_MS + 10);
    expect(hint(p.d).classList.contains("show")).toBe(false);

    await click(p);
    expect(p.stage.classList.contains("act")).toBe(true);
    const renders = cnt.renders;
    const w2 = wheel(-120);
    p.canvas.dispatchEvent(w2);
    expect(w2.defaultPrevented).toBe(true);
    expect(orbit(p.s).dist).toBeLessThan(dist0);
    expect(pendingFrames()).toBe(1);
    runFrames();
    expect(cnt.renders).toBe(renders + 1);
    const w3 = wheel(240);
    p.canvas.dispatchEvent(w3);
    expect(orbit(p.s).dist).toBeGreaterThan(dist0);
  });

  it("Esc, a click outside and focus leaving the view deactivate it; focus on its toolbar does not", async () => {
    const p = await setup();
    await click(p);
    const esc = key("Escape");
    p.canvas.dispatchEvent(esc);
    await p.d.settle();
    expect(esc.defaultPrevented).toBe(true);
    expect(p.stage.classList.contains("act")).toBe(false);
    const w = wheel(-100);
    p.canvas.dispatchEvent(w);
    expect(w.defaultPrevented).toBe(false);

    await click(p);
    document.body.dispatchEvent(ptr("pointerdown"));
    await p.d.settle();
    expect(p.stage.classList.contains("act")).toBe(false);

    await click(p);
    const btn = p.d.root.querySelector(".vbtn") as HTMLElement;
    p.canvas.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true, relatedTarget: btn }));
    await p.d.settle();
    expect(p.stage.classList.contains("act")).toBe(true);
    p.canvas.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true, relatedTarget: null }));
    await p.d.settle();
    expect(p.stage.classList.contains("act")).toBe(false);
  });

  it("keyboard focus activates; arrows rotate, + and − zoom, 0 resets, handled keys do not scroll", async () => {
    const p = await setup();
    p.canvas.focus();
    await p.d.settle();
    expect(p.stage.classList.contains("act")).toBe(true);
    const o0 = orbit(p.s);
    const left = key("ArrowLeft");
    p.canvas.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(true);
    expect(orbit(p.s).yaw).toBeCloseTo(o0.yaw + KEY_YAW);
    p.canvas.dispatchEvent(key("ArrowUp"));
    expect(orbit(p.s).pitch).toBeGreaterThan(o0.pitch);
    p.canvas.dispatchEvent(key("+"));
    expect(orbit(p.s).dist).toBeCloseTo(o0.dist / KEY_ZOOM);
    p.canvas.dispatchEvent(key("-"));
    expect(orbit(p.s).dist).toBeCloseTo(o0.dist);
    const tab = key("Tab");
    p.canvas.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    p.canvas.dispatchEvent(key("0"));
    finishFrames();
    expect(orbit(p.s)).toEqual(presetOrbit("3d", sceneBox(p.input()), FRAME));
  });
});

describe("mouse and touch", () => {
  it("drag rotates, Shift-drag pans, hovering probes the canopy (value and position)", async () => {
    const p = await setup();
    const o0 = orbit(p.s);
    p.canvas.dispatchEvent(ptr("pointerdown"));
    p.canvas.dispatchEvent(ptr("pointermove", { x: 260 }));
    p.canvas.dispatchEvent(ptr("pointerup", { x: 260 }));
    expect(orbit(p.s).yaw).toBeLessThan(o0.yaw);
    const o1 = orbit(p.s);
    p.canvas.dispatchEvent(ptr("pointerdown", { shift: true }));
    p.canvas.dispatchEvent(ptr("pointermove", { x: 240, y: 170, shift: true }));
    p.canvas.dispatchEvent(ptr("pointerup", { x: 240, y: 170 }));
    expect(orbit(p.s).yaw).toBe(o1.yaw);
    expect(orbit(p.s).target).not.toEqual(o1.target);

    // hover a canopy point (where it lands depends on the framing, so aim at it)
    const aim = project(basisOf(orbit(p.s)), SIZE, [0.1, sceneBox(p.input()).canopyY, 0.1]);
    const hx = Math.round(aim.x), hy = Math.round(aim.y);
    p.canvas.dispatchEvent(ptr("pointermove", { x: hx, y: hy }));
    runFrames();
    const inp = p.input();
    const hit = canopyHit(orbit(p.s), SIZE, hx, hy, sceneBox(inp))!;
    const tip = p.d.root.querySelector(".ov .probe") as HTMLElement;
    expect(tip.style.display).toBe("");
    expect(tip.querySelector("b")?.textContent).toBe(String(probePpfd(fieldFor(inp), hit[0], hit[1])));
    expect(tip.textContent).toContain("μmol/m²/s");
    expect(tip.textContent).toMatch(/cm from centre/);
    p.canvas.dispatchEvent(ptr("pointerleave"));
    expect(tip.style.display).toBe("none");
    // Off the canopy: no tooltip.
    p.canvas.dispatchEvent(ptr("pointermove", { x: 2, y: 2 }));
    runFrames();
    expect(tip.style.display).toBe("none");
  });

  it("one finger scrolls the page: nothing prevented, no rotation, a two-finger hint when the browser takes over", async () => {
    const p = await setup();
    const o0 = orbit(p.s);
    const down = ptr("pointerdown", { kind: "touch", id: 7 });
    p.canvas.dispatchEvent(down);
    const move = ptr("pointermove", { kind: "touch", id: 7, y: 260 });
    p.canvas.dispatchEvent(move);
    expect(down.defaultPrevented || move.defaultPrevented).toBe(false);
    expect(orbit(p.s)).toEqual(o0);
    p.canvas.dispatchEvent(ptr("pointercancel", { kind: "touch", id: 7, y: 260 }));
    await p.d.settle();
    expect(hint(p.d).textContent?.trim()).toBe("Use two fingers to rotate and zoom");
    expect(String(SpiderPpfdCard.styles)).toContain("touch-action: pan-y");
  });

  it("two fingers rotate when moved and zoom when pinched", async () => {
    const p = await setup();
    const o0 = orbit(p.s);
    p.canvas.dispatchEvent(ptr("pointerdown", { kind: "touch", id: 1, x: 150 }));
    const second = ptr("pointerdown", { kind: "touch", id: 2, x: 250 });
    p.canvas.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(true);
    const m1 = ptr("pointermove", { kind: "touch", id: 1, x: 190 });
    p.canvas.dispatchEvent(m1);
    p.canvas.dispatchEvent(ptr("pointermove", { kind: "touch", id: 2, x: 290 }));
    expect(m1.defaultPrevented).toBe(true);
    expect(orbit(p.s).yaw).toBeLessThan(o0.yaw);
    expect(orbit(p.s).dist).toBeCloseTo(o0.dist);
    // Pinch apart around the same midpoint: closer.
    p.canvas.dispatchEvent(ptr("pointermove", { kind: "touch", id: 1, x: 140 }));
    p.canvas.dispatchEvent(ptr("pointermove", { kind: "touch", id: 2, x: 340 }));
    expect(orbit(p.s).dist).toBeCloseTo(o0.dist / 2);
    p.canvas.dispatchEvent(ptr("pointerup", { kind: "touch", id: 2, x: 340 }));
    const o1 = orbit(p.s);
    p.canvas.dispatchEvent(ptr("pointermove", { kind: "touch", id: 1, x: 100 }));
    p.canvas.dispatchEvent(ptr("pointerup", { kind: "touch", id: 1, x: 100 }));
    expect(orbit(p.s)).toEqual(o1); // the finger left behind does nothing
    expect(p.d.root.querySelector(".ov .probe")).toBeNull(); // and the lift is no tap
  });

  it("a tap probes, a double tap resets the view", async () => {
    const p = await setup();
    p.canvas.dispatchEvent(key("ArrowLeft"));
    p.canvas.dispatchEvent(key("ArrowLeft"));
    finishFrames();
    const tap = (x: number) => {
      p.canvas.dispatchEvent(ptr("pointerdown", { kind: "touch", id: 3, x }));
      clock += 60;
      p.canvas.dispatchEvent(ptr("pointerup", { kind: "touch", id: 3, x }));
    };
    tap(200);
    runFrames();
    const tip = p.d.root.querySelector(".ov .probe") as HTMLElement;
    expect(tip.style.display).toBe("");
    clock += 900;
    tap(205); // a second, separate tap: still a probe
    runFrames();
    expect(tip.style.display).toBe("");
    clock += 150;
    tap(207); // within the double-tap window
    expect(tip.style.display).toBe("none");
    finishFrames();
    expect(orbit(p.s)).toEqual(presetOrbit("3d", sceneBox(p.input()), FRAME));
  });
});

describe("toolbar", () => {
  it("preset views are pressed buttons; the top view offers the value grid; reset returns to the preset", async () => {
    const p = await setup();
    const btns = p.d.all(".vbtn[data-v]") as HTMLButtonElement[];
    expect(btns.map((b) => [b.tagName, b.textContent?.trim(), b.getAttribute("aria-pressed")])).toEqual([
      ["BUTTON", "3D", "true"], ["BUTTON", "Top view", "false"], ["BUTTON", "Side", "false"],
    ]);
    expect(p.d.root.querySelector('.vbtn[data-t="grid"]')).toBeNull();
    await p.d.click(btns[1]);
    expect(p.s.mode).toBe("top");
    expect(btns[1].getAttribute("aria-pressed")).toBe("true");
    expect(pendingFrames()).toBe(1);
    expect(finishFrames()).toBeGreaterThan(2); // animated
    expect(orbit(p.s).pitch).toBe(PITCH_MAX);
    expect(p.s.labelTexts("contour").length).toBeGreaterThan(0);
    const grid = p.d.root.querySelector('.vbtn[data-t="grid"]') as HTMLButtonElement;
    expect(grid.getAttribute("aria-label")).toBe("Value grid");
    await p.d.click(grid);
    finishFrames();
    expect(grid.getAttribute("aria-pressed")).toBe("true");
    expect(p.s.labelTexts("grid").length).toBeGreaterThan(4);
    expect(p.s.labelTexts("contour")).toEqual([]);

    p.canvas.dispatchEvent(key("ArrowLeft"));
    expect(orbit(p.s).yaw).not.toBe(presetOrbit("top", sceneBox(p.input()), FRAME).yaw);
    await p.d.click(p.d.root.querySelector('.vbtn[data-t="reset"]') as HTMLElement);
    finishFrames();
    expect(orbit(p.s)).toEqual(presetOrbit("top", sceneBox(p.input()), FRAME));

    await p.d.click(btns[2]);
    finishFrames();
    expect(p.s.mode).toBe("side");
    expect(p.d.root.querySelector('.vbtn[data-t="grid"]')).toBeNull();
    expect(p.s.labelTexts("grid")).toEqual([]);
  });

  it("full screen falls back to an enlarged in-card view; Esc, the button and a tab switch leave it", async () => {
    const p = await setup();
    const fs = () => p.d.root.querySelector('.vbtn[data-t="fs"]') as HTMLButtonElement;
    const vw = () => p.d.root.querySelector(".vw") as HTMLElement;
    expect(fs().getAttribute("aria-label")).toBe("Fullscreen");
    await p.d.click(fs());
    expect(vw().classList.contains("big")).toBe(true);
    expect(fs().getAttribute("aria-pressed")).toBe("true");
    expect(fs().getAttribute("aria-label")).toBe("Exit fullscreen");
    vw().dispatchEvent(key("Escape"));
    await p.d.settle();
    expect(vw().classList.contains("big")).toBe(false);
    await p.d.click(fs());
    await p.d.click(fs());
    expect(vw().classList.contains("big")).toBe(false);
    await p.d.click(fs());
    await p.d.tab("Settings");
    await p.d.tab("View");
    expect(vw().classList.contains("big")).toBe(false);
  });

  it("uses the Fullscreen API when the browser has it, and notices when the browser leaves it", async () => {
    const p = await setup();
    let fsEl: Element | null = null;
    const req = vi.fn(async function (this: Element) { fsEl = this; });
    const exit = vi.fn(async () => { fsEl = null; });
    Object.defineProperty(HTMLElement.prototype, "requestFullscreen", { value: req, configurable: true });
    Object.defineProperty(document, "fullscreenElement", { get: () => fsEl, configurable: true });
    Object.defineProperty(document, "exitFullscreen", { value: exit, configurable: true });
    try {
      const vw = p.d.root.querySelector(".vw") as HTMLElement;
      await p.d.click(p.d.root.querySelector('.vbtn[data-t="fs"]') as HTMLElement);
      expect(req).toHaveBeenCalledTimes(1);
      expect(req.mock.contexts[0]).toBe(vw);
      expect(vw.classList.contains("fs")).toBe(true);
      fsEl = null; // the browser left full screen (Esc)
      document.dispatchEvent(new Event("fullscreenchange"));
      await p.d.settle();
      expect(vw.classList.contains("fs")).toBe(false);
      // A refused request falls back to the enlarged view.
      req.mockImplementationOnce(async () => { throw new Error("denied"); });
      await p.d.click(p.d.root.querySelector('.vbtn[data-t="fs"]') as HTMLElement);
      await p.d.settle();
      expect(vw.classList.contains("big")).toBe(true);
      // Native full screen is left when the card goes away.
      await p.d.click(p.d.root.querySelector('.vbtn[data-t="fs"]') as HTMLElement);
      await p.d.click(p.d.root.querySelector('.vbtn[data-t="fs"]') as HTMLElement);
      expect(fsEl).toBe(vw);
      p.d.el.remove();
      expect(exit).toHaveBeenCalled();
    } finally {
      delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { fullscreenElement?: unknown }).fullscreenElement;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    }
  });
});

describe("clean-up", () => {
  it("removed from the page: GPU freed, labels, listeners and the hint gone, the enlarged view left", async () => {
    const p = await setup();
    await click(p);
    p.canvas.dispatchEvent(ptr("pointermove", { x: 200, y: 160 }));
    runFrames();
    p.canvas.dispatchEvent(ptr("pointercancel", { kind: "touch", id: 9 }));
    await p.d.click(p.d.root.querySelector('.vbtn[data-t="fs"]') as HTMLElement);
    expect(p.d.root.querySelectorAll(".ov > *").length).toBeGreaterThan(2);
    const removed: string[] = [];
    const orig = document.removeEventListener.bind(document);
    vi.spyOn(document, "removeEventListener").mockImplementation((t: string, f: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => { removed.push(t); orig(t, f, o); });
    p.d.el.remove();
    expect(alive()).toEqual({ geo: 0, mat: 0, tex: 0, renderers: 0 });
    expect(pendingFrames()).toBe(0);
    expect(removed).toContain("pointerdown");
    expect(p.d.root.querySelectorAll(".ov > *").length).toBe(0);
    // Back on the page: a fresh scene, not activated, not enlarged; the wheel scrolls the page again.
    document.body.appendChild(p.d.el);
    await p.d.settle();
    expect(alive().renderers).toBe(1);
    expect((p.d.root.querySelector(".vw") as HTMLElement).classList.contains("big")).toBe(false);
    expect(p.stage.classList.contains("act")).toBe(false);
    const w = wheel(-100);
    (p.d.root.querySelector("canvas") as HTMLCanvasElement).dispatchEvent(w);
    expect(w.defaultPrevented).toBe(false);
    // The camera survived the detach.
    expect(p.s.orbitNow).not.toBeNull();
  });

  it("draws nothing while idle; a hover draws one frame; the inactive wheel draws none", async () => {
    const p = await setup();
    const renders = cnt.renders;
    await p.d.settle(5000);
    expect(pendingFrames()).toBe(0);
    p.canvas.dispatchEvent(wheel(-50));
    expect(pendingFrames()).toBe(0);
    p.canvas.dispatchEvent(ptr("pointermove", { x: 200, y: 160 }));
    expect(pendingFrames()).toBe(1);
    runFrames();
    expect(cnt.renders).toBe(renders + 1);
    expect(pendingFrames()).toBe(0);
  });
});

describe("theme and legend", () => {
  it("follows HA's dark / light theme (scene rebuilt, overlays styled by the theme class)", async () => {
    const h = ppfdHass();
    const d = await mount("ppfd-3d-card", CFG, Object.assign(h.with({}), { themes: { darkMode: false } }));
    const vw = () => d.root.querySelector(".vw") as HTMLElement;
    expect(vw().classList.contains("light")).toBe(true);
    expect(pendingFrames()).toBe(0);
    await d.setHass(Object.assign(d.hass.with({}), { themes: { darkMode: true } }));
    expect(vw().classList.contains("dark")).toBe(true);
    expect(pendingFrames()).toBe(1);
    // An unrelated hass update with the same theme renders nothing.
    await d.setHass(Object.assign(d.hass.with({}), { themes: { darkMode: true } }));
    runFrames();
    expect(pendingFrames()).toBe(0);
  });

  it("legend: the scale, the canopy's range, the plants on it and the growth zones that occur", async () => {
    const d = await mount("ppfd-3d-card", CFG, ppfdHass());
    // SE4500, 6 in light-to-canopy at 100 %: 1800 in the centre, 900 in the corners.
    expect(d.texts(".vleg .lgticks span")).toEqual(["0", "200", "400", "600", "800", "1000"]);
    expect(d.texts(".vleg .lgz")).toEqual(["Peak flower zone", "High intensity — watch heat"]);
    // The fixture's average once, labelled (no longer two pins on the canopy); the tiles keep "Avg canopy".
    expect(d.texts(".vleg .lgavg")).toEqual(["Area avg 1350 μmol/m²/s"]);
    expect(d.texts(".stat .sl")).toContain("Avg canopy");
    expect((d.root.querySelector(".vleg") as HTMLElement).getAttribute("aria-label")).toBe("Light on the canopy: 900–1800 μmol/m²/s");
    const range = d.root.querySelector(".lgrange") as HTMLElement;
    expect(range.style.left).toBe("75.00%");
    expect(d.all(".lgplant").length).toBe(2);
  });
});

describe("sections cell (HA layout grid)", () => {
  it("fills the cell only when HA sets layout=grid, and follows a change", async () => {
    const p = await setup();
    const host = p.d.el as unknown as HTMLElement & { layout?: string; updateComplete: Promise<unknown> };
    expect(host.hasAttribute("fill")).toBe(false);
    host.layout = "grid";
    await host.updateComplete;
    expect(host.hasAttribute("fill")).toBe(true);
    host.layout = "masonry";
    await host.updateComplete;
    expect(host.hasAttribute("fill")).toBe(false);
  });

  it("the stylesheet gives the 3D view the left-over cell height and the fallback full screen covers the window", () => {
    const css = String(SpiderPpfdCard.styles);
    expect(css).toMatch(/:host\(\[fill\]\) #w \{[^}]*height: 100%[^}]*flex-direction: column/);
    expect(css).toMatch(/:host\(\[fill\]\) \.vw:not\(\.fs\):not\(\.big\) \.stage \{[^}]*flex: 1 1 0[^}]*aspect-ratio: auto/);
    expect(css).toMatch(/\.vw\.big \{[^}]*position: fixed; inset: 0/);
    expect(css).not.toMatch(/82vh/);
  });
});
