// HTML labels over the PPFD canvas: plant values, contour levels, the tent size,
// the optional value grid and the probe tooltip. They use the card's font and
// HA's theme colours (styles.ts), stay the same size on screen, and give way to
// each other by priority. Managed directly (not by Lit): they move with every frame.

import type { Pin } from "./scene-build";

export interface Rect { x: number; y: number; w: number; h: number }
export interface Placed { pin: Pin; x: number; y: number; ok: boolean }

const CHAR = 6.3;
/** Estimated label box (CSS px) for a pin drawn at (x, y). */
export function pinRect(pin: Pin, x: number, y: number): Rect {
  const tw = pin.text.length * CHAR;
  switch (pin.kind) {
    case "plant": { const w = tw + 22, h = 20; return { x: x - w / 2, y: y - h - 6, w, h }; }
    case "contour": { const w = tw + 6, h = 13; return { x: x - w / 2, y: y - h / 2, w, h }; }
    case "grid": { const w = tw + 2, h = 11; return { x: x - w / 2, y: y - h / 2, w, h }; }
    default: { const w = tw + 10, h = 15; return { x: x - w / 2, y: y - h / 2, w, h }; }
  }
}

const overlaps = (a: Rect, b: Rect, pad = 2) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/**
 * Which pins to show: inside the viewport, in front of the camera, not on top of
 * a blocked area (the scene's own sprite labels) or of a pin with higher priority.
 */
export function cullPins(items: Placed[], w: number, h: number, blocked: Rect[] = []): Set<string> {
  const keep = new Set<string>();
  const taken: Rect[] = [...blocked];
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.pin.prio - a.it.pin.prio || a.i - b.i);
  for (const { it } of order) {
    if (!it.ok) continue;
    const r = pinRect(it.pin, it.x, it.y);
    if (r.x < 2 || r.y < 2 || r.x + r.w > w - 2 || r.y + r.h > h - 2) continue;
    if (taken.some((t) => overlaps(r, t))) continue;
    taken.push(r);
    keep.add(it.pin.key);
  }
  return keep;
}

export class PinOverlay {
  private readonly els = new Map<string, HTMLElement>();
  private tip?: HTMLElement;
  private mark?: HTMLElement;

  constructor(private readonly root: HTMLElement) {}

  /** Show `items` (projected) that survive culling; drop elements of pins that are gone. */
  place(items: Placed[], w: number, h: number, blocked: Rect[] = []): void {
    const keep = cullPins(items, w, h, blocked);
    const seen = new Set<string>();
    for (const it of items) {
      seen.add(it.pin.key);
      let el = this.els.get(it.pin.key);
      if (!el) {
        el = document.createElement("div");
        this.root.appendChild(el);
        this.els.set(it.pin.key, el);
      }
      const cls = `pin pin-${it.pin.kind}`;
      if (el.className !== cls) el.className = cls;
      if (el.dataset.t !== it.pin.text || el.dataset.c !== (it.pin.color || "")) {
        el.dataset.t = it.pin.text;
        el.dataset.c = it.pin.color || "";
        el.textContent = "";
        if (it.pin.color) {
          const dot = document.createElement("i");
          dot.style.background = it.pin.color;
          el.appendChild(dot);
        }
        el.appendChild(document.createTextNode(it.pin.text));
      }
      const show = keep.has(it.pin.key);
      el.style.display = show ? "" : "none";
      if (show) {
        const anchor = it.pin.kind === "plant" ? "translate(-50%, calc(-100% - 6px))" : "translate(-50%, -50%)";
        el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) ${anchor}`;
      }
    }
    for (const [k, el] of this.els) if (!seen.has(k)) { el.remove(); this.els.delete(k); }
  }

  /** Texts of the visible pins (tests). */
  visibleTexts(kind?: Pin["kind"]): string[] {
    return [...this.els.values()]
      .filter((e) => e.style.display !== "none" && (!kind || e.classList.contains(`pin-${kind}`)))
      .map((e) => e.textContent || "");
  }

  /** The probe tooltip at (x, y) with a value line and position lines; flips near the edges. */
  showProbe(x: number, y: number, value: string, unit: string, lines: string[], w: number, h: number): void {
    if (!this.tip) {
      this.tip = document.createElement("div");
      this.tip.className = "probe";
      this.tip.setAttribute("role", "status");
      this.root.appendChild(this.tip);
      this.mark = document.createElement("div");
      this.mark.className = "probe-mark";
      this.root.appendChild(this.mark);
    }
    const tip = this.tip, mark = this.mark as HTMLElement;
    tip.textContent = "";
    const v = document.createElement("div");
    v.className = "pv";
    const b = document.createElement("b");
    b.textContent = value;
    v.append(b, document.createTextNode(" " + unit));
    tip.appendChild(v);
    for (const l of lines) {
      const d = document.createElement("div");
      d.className = "pl";
      d.textContent = l;
      tip.appendChild(d);
    }
    const right = x < w - 170, below = y < 70;
    tip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${right ? "14px" : "calc(-100% - 14px)"}, ${below ? "14px" : "calc(-100% - 10px)"})`;
    tip.style.display = "";
    mark.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    mark.style.display = "";
    void h;
  }

  hideProbe(): void {
    if (this.tip) this.tip.style.display = "none";
    if (this.mark) this.mark.style.display = "none";
  }

  get probeShown(): boolean {
    return !!this.tip && this.tip.style.display !== "none";
  }

  clear(): void {
    for (const el of this.els.values()) el.remove();
    this.els.clear();
    this.tip?.remove();
    this.mark?.remove();
    this.tip = undefined;
    this.mark = undefined;
  }
}
