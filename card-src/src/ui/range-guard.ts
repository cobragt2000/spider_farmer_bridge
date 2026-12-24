// Sliders and fingers. Browsers move a slider the moment a finger lands on it, so scrolling
// a form with the thumb over a slider changes its value. With this controller a slider only
// follows a finger that goes sideways or taps it; one that scrolls past leaves it alone.
// Mouse and keyboard are not touched.
import type { ReactiveController, ReactiveControllerHost } from "lit";

/** How far (px) a finger goes before it is clear what it wants. */
const SLOP = 8;
/** A tap this soon (ms) after scrolling is only meant to stop the page. */
const COASTING_MS = 250;
/** Browsers send "change" a little after the finger is gone. */
const AFTER_MS = 400;

interface Finger {
  el: HTMLInputElement;
  was: string;
  /** What the browser wanted to set before the finger had made up its mind. */
  next: string | null;
  x: number; y: number;
  coasting: boolean;
  does: "" | "slide" | "scroll";
}

export class RangeGuard implements ReactiveController {
  private finger: Finger | null = null;
  private scrolledAt = -Infinity;
  private stop?: AbortController;

  constructor(private readonly host: ReactiveControllerHost & HTMLElement) {
    host.addController(this);
  }

  hostConnected(): void {
    this.hostDisconnected();
    const root = this.host.shadowRoot ?? this.host, stop = (this.stop = new AbortController());
    const quiet = { capture: true, passive: true, signal: stop.signal };
    const scrolled = () => { this.scrolledAt = performance.now(); };
    root.addEventListener("scroll", scrolled, quiet);
    window.addEventListener("scroll", scrolled, quiet);
    root.addEventListener("touchstart", (e) => this.start(e as TouchEvent), quiet);
    root.addEventListener("touchmove", (e) => this.move(e as TouchEvent), quiet);
    root.addEventListener("touchend", () => this.end(false), quiet);
    root.addEventListener("touchcancel", () => this.end(true), quiet);
    for (const type of ["input", "change"] as const) root.addEventListener(type, (e) => this.hold(e, type), { capture: true, signal: stop.signal });
  }
  hostDisconnected(): void {
    this.stop?.abort();
    this.stop = undefined; this.finger = null;
  }

  private start(e: TouchEvent): void {
    if (e.touches.length > 1) { if (this.finger && !this.finger.does) this.scroll(this.finger); return; }
    const el = e.target as HTMLInputElement, t = e.touches[0];
    this.finger = el.type === "range" ? { el, was: el.value, next: null, x: t.clientX, y: t.clientY, coasting: performance.now() - this.scrolledAt < COASTING_MS, does: "" } : null;
  }
  private move(e: TouchEvent): void {
    const f = this.finger;
    if (!f || f.does) return;
    const dx = Math.abs(e.touches[0].clientX - f.x), dy = Math.abs(e.touches[0].clientY - f.y);
    if (Math.max(dx, dy) < SLOP) return;
    if (dx > dy * 1.2) this.slide(f); else this.scroll(f);
  }
  private end(cancelled: boolean): void {
    const f = this.finger;
    if (!f) return;
    if (!f.does) { if (cancelled || f.coasting) this.scroll(f); else this.slide(f); }
    setTimeout(() => { if (this.finger === f) this.finger = null; }, AFTER_MS);
  }
  private slide(f: Finger): void {
    f.does = "slide";
    if (f.next === null || f.next === f.was) return;
    f.el.value = f.next;
    f.el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  }
  private scroll(f: Finger): void {
    f.does = "scroll";
    f.el.value = f.was;
  }
  /** Until the finger has made up its mind, the slider stays as it was and nobody hears of it. */
  private hold(e: Event, type: "input" | "change"): void {
    const f = this.finger;
    if (!f || f.does === "slide" || e.target !== f.el) return;
    e.stopImmediatePropagation();
    if (type === "input") f.next = f.el.value;
    f.el.value = f.was;
  }
}
