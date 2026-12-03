// Input of the PPFD view.
//
// Mouse: drag rotates (right / middle / Shift-drag pans), hovering probes the
// canopy, double-click resets. The wheel zooms only once the view was activated
// by a click (or keyboard focus); then it does not scroll the page. Before that
// the wheel scrolls the page and a "click to interact" hint shows.
// Esc, a click outside or focus leaving the view deactivates it.
// Touch (the canvas has touch-action: pan-y): one finger scrolls the page as
// usual and a tap probes; two fingers rotate (moving) and zoom (pinching);
// a double tap resets.
// Keyboard (focused canvas): arrows rotate, + / - zoom, 0 / Home resets.

import {
  dragOrbit, KEY_PITCH, KEY_YAW, KEY_ZOOM, orbitBy, panBy, pinchFactor, wheelFactor, zoomBy,
  type Orbit, type SceneBox, type Screen, type ViewMode,
} from "./camera";

export type HintKind = "click" | "touch";

export interface ControlsHost {
  orbit(): Orbit;
  mode(): ViewMode;
  box(): SceneBox;
  screen(): Screen;
  /** A new camera from a gesture (drawn on the next frame). */
  setOrbit(o: Orbit): void;
  reset(): void;
  /** Show the PPFD under a viewport pixel (`sticky`: a tap; stays until the next tap). */
  probe(sx: number, sy: number, sticky: boolean): void;
  unprobe(): void;
  hint(kind: HintKind | null): void;
  activeChanged(on: boolean): void;
}

/** A tap: finger down and up within this many pixels and milliseconds. */
const TAP_PX = 10, TAP_MS = 450;
/** A second tap within this window and distance is a double tap. */
const DOUBLE_MS = 320, DOUBLE_PX = 32;

interface Drag { id: number; x: number; y: number; pan: boolean }
interface Gesture { x: number; y: number; dist: number; orbit: Orbit }
interface Tap { id: number; x: number; y: number; t: number; moved: boolean }

export class PpfdControls {
  private _active = false;
  private canvas: HTMLCanvasElement | null = null;
  private stage: HTMLElement | null = null;
  private drag: Drag | null = null;
  private readonly touches = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;
  private tap: Tap | null = null;
  private lastTap: { x: number; y: number; t: number } | null = null;

  constructor(private readonly host: ControlsHost, private readonly now: () => number = () => performance.now()) {}

  /** The wheel zooms (the view was clicked or focused). */
  get active(): boolean {
    return this._active;
  }

  attach(canvas: HTMLCanvasElement, stage: HTMLElement): void {
    this.detach();
    this.canvas = canvas;
    this.stage = stage;
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onCancel);
    canvas.addEventListener("pointerleave", this.onLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("dblclick", this.onDbl);
    canvas.addEventListener("contextmenu", this.onMenu);
    canvas.addEventListener("keydown", this.onKey);
    canvas.addEventListener("focus", this.onFocus);
    stage.addEventListener("focusout", this.onFocusOut);
    document.addEventListener("pointerdown", this.onDocDown, true);
  }

  detach(): void {
    const c = this.canvas, s = this.stage;
    if (c) {
      c.removeEventListener("pointerdown", this.onDown);
      c.removeEventListener("pointermove", this.onMove);
      c.removeEventListener("pointerup", this.onUp);
      c.removeEventListener("pointercancel", this.onCancel);
      c.removeEventListener("pointerleave", this.onLeave);
      c.removeEventListener("wheel", this.onWheel);
      c.removeEventListener("dblclick", this.onDbl);
      c.removeEventListener("contextmenu", this.onMenu);
      c.removeEventListener("keydown", this.onKey);
      c.removeEventListener("focus", this.onFocus);
    }
    s?.removeEventListener("focusout", this.onFocusOut);
    document.removeEventListener("pointerdown", this.onDocDown, true);
    this.canvas = null;
    this.stage = null;
    this.drag = null;
    this.gesture = null;
    this.tap = null;
    this.touches.clear();
    this._active = false;
  }

  /** Activate / deactivate (Esc, click outside, focus leaving). */
  setActive(on: boolean): void {
    if (on === this._active) return;
    this._active = on;
    this.host.activeChanged(on);
    if (on) this.host.hint(null);
  }

 // ── pointer ────────────────────────────────────────────────────────────────
  /** Viewport pixel of an event (the canvas may be scaled by CSS). */
  private local(e: { clientX: number; clientY: number }): [number, number] {
    const c = this.canvas;
    const r = c?.getBoundingClientRect();
    const s = this.host.screen();
    if (!r || !r.width || !r.height) return [e.clientX - (r?.left || 0), e.clientY - (r?.top || 0)];
    return [((e.clientX - r.left) * s.w) / r.width, ((e.clientY - r.top) * s.h) / r.height];
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.pointerType === "touch") { this.touchDown(e); return; }
 // Mouse / pen: activates the view and starts a drag.
    if (!this._active) {
      try { this.canvas?.focus({ preventScroll: true }); } catch { /* old browsers */ }
      this.setActive(true);
    }
    const [x, y] = this.local(e);
    this.drag = { id: e.pointerId, x, y, pan: e.button === 1 || e.button === 2 || e.shiftKey };
    try { this.canvas?.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
    this.host.unprobe();
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType === "touch") { this.touchMove(e); return; }
    const [x, y] = this.local(e);
    const d = this.drag;
    if (d && d.id === e.pointerId) {
      const dx = x - d.x, dy = y - d.y;
      d.x = x; d.y = y;
      if (!dx && !dy) return;
      const o = this.host.orbit();
      this.host.setOrbit(d.pan ? panBy(o, this.host.screen(), dx, dy, this.host.box()) : dragOrbit(o, this.host.mode(), dx, dy));
      return;
    }
    this.host.probe(x, y, false);
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerType === "touch") { this.touchUp(e, false); return; }
    if (this.drag && this.drag.id === e.pointerId) {
      this.drag = null;
      try { this.canvas?.releasePointerCapture?.(e.pointerId); } catch { /* released */ }
    }
  };

  private readonly onCancel = (e: PointerEvent): void => {
    if (e.pointerType === "touch") { this.touchUp(e, true); return; }
    this.drag = null;
  };

  private readonly onLeave = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return;
    if (!this.drag) this.host.unprobe();
  };

 // ── touch ──────────────────────────────────────────────────────────────────
  private touchDown(e: PointerEvent): void {
    const [x, y] = this.local(e);
    this.touches.set(e.pointerId, { x, y });
    if (this.touches.size === 2) {
 // Two fingers: rotate / zoom from here on (no tap, no scrolling: touch-action pan-y).
      this.tap = null;
      const [a, b] = [...this.touches.values()];
      this.gesture = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y), orbit: this.host.orbit() };
      this.host.unprobe();
      e.preventDefault();
    } else if (this.touches.size === 1) {
      this.tap = { id: e.pointerId, x, y, t: this.now(), moved: false };
    } else {
      this.tap = null;
    }
  }

  private touchMove(e: PointerEvent): void {
    const p = this.touches.get(e.pointerId);
    if (!p) return;
    const [x, y] = this.local(e);
    p.x = x; p.y = y;
    const t = this.tap;
    if (t && t.id === e.pointerId && Math.hypot(x - t.x, y - t.y) > TAP_PX) t.moved = true;
    const g = this.gesture;
    if (g && this.touches.size >= 2) {
      e.preventDefault();
      const [a, b] = [...this.touches.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      let o = dragOrbit(g.orbit, this.host.mode(), mx - g.x, my - g.y);
      o = zoomBy(o, pinchFactor(g.dist, Math.hypot(a.x - b.x, a.y - b.y)), this.host.box());
      this.host.setOrbit(o);
    }
  }

  private touchUp(e: PointerEvent, cancelled: boolean): void {
    if (!this.touches.has(e.pointerId)) return;
    const [x, y] = this.local(e);
    this.touches.delete(e.pointerId);
    if (this.gesture) {
 // The gesture ends when a finger lifts; the remaining one does nothing.
      if (this.touches.size < 2) this.gesture = null;
      this.tap = null;
      return;
    }
    const t = this.tap;
    this.tap = null;
    if (cancelled) {
 // The browser took the finger to scroll the page: remind of the two-finger gesture.
      if (t && t.id === e.pointerId) this.host.hint("touch");
      return;
    }
    if (!t || t.id !== e.pointerId || t.moved || this.now() - t.t > TAP_MS) return;
    const now = this.now(), last = this.lastTap;
    if (last && now - last.t <= DOUBLE_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_PX) {
      this.lastTap = null;
      this.host.unprobe();
      this.host.reset();
      return;
    }
    this.lastTap = { x, y, t: now };
    this.host.probe(x, y, true);
  }

 // ── wheel, keys, focus ───────────────────────────────────────────────────────
  private readonly onWheel = (e: WheelEvent): void => {
    if (!this._active) {
 // Not activated: the page scrolls as usual.
      this.host.hint("click");
      return;
    }
    e.preventDefault();
    this.host.setOrbit(zoomBy(this.host.orbit(), wheelFactor(e.deltaY, e.deltaMode), this.host.box()));
  };

  private readonly onDbl = (e: MouseEvent): void => {
    e.preventDefault();
    this.host.reset();
  };

  private readonly onMenu = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    const o = this.host.orbit(), mode = this.host.mode(), box = this.host.box();
    let next: Orbit | null = null;
    switch (e.key) {
      case "ArrowLeft": next = orbitBy(o, mode, KEY_YAW, 0); break;
      case "ArrowRight": next = orbitBy(o, mode, -KEY_YAW, 0); break;
      case "ArrowUp": next = orbitBy(o, mode, 0, KEY_PITCH); break;
      case "ArrowDown": next = orbitBy(o, mode, 0, -KEY_PITCH); break;
      case "+": case "=": case "Add": next = zoomBy(o, KEY_ZOOM, box); break;
      case "-": case "_": case "Subtract": next = zoomBy(o, 1 / KEY_ZOOM, box); break;
      case "0": case "Home": e.preventDefault(); this.host.reset(); return;
      case "Escape": if (this._active) { e.preventDefault(); this.setActive(false); } return;
      default: return;
    }
    e.preventDefault();
    if (!this._active) this.setActive(true);
    this.host.setOrbit(next);
  };

  private readonly onFocus = (): void => {
    this.setActive(true);
  };

  private readonly onFocusOut = (e: FocusEvent): void => {
    const to = e.relatedTarget as Node | null;
    if (to && this.stage && (this.stage === to || this.stage.contains(to))) return;
    this.setActive(false);
  };

  private readonly onDocDown = (e: Event): void => {
    if (!this._active || !this.stage) return;
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    if (!path.includes(this.stage)) this.setActive(false);
  };
}
