// The HTML labels over the 3D view: placed at projected points, moved apart when
// they would overlap, and dropped (lowest priority first) when there is no room.
// Text goes in with textContent only: names come from the user's installation.
import type { Projected } from "../ppfd/camera";

export interface LabelText { name: string; value: string; tone: "on" | "off" | "alert" | "data"; more: string[]; priority: number }
export interface Rect { x: number; y: number; w: number; h: number }

const hit = (a: Rect, b: Rect, pad: number): boolean =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

export interface Wanted { id: string; x: number; y: number; w: number; h: number; priority: number }

/**
 * Pure placement: each label is centred above its point; when taken, it tries
 * the places around it, then gives way. Returns the top-left corners of those shown.
 */
export function placeLabels(list: Wanted[], view: { w: number; h: number; top: number }, blocked: Rect[] = []): Map<string, Rect> {
  const out = new Map<string, Rect>(), used = [...blocked];
  for (const l of [...list].sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1))) {
    if (l.x < -8 || l.x > view.w + 8 || l.y < view.top - 30 || l.y > view.h + 20 || l.w > view.w) continue;
    // [across, down] in label sizes: over the point, a step up or down, beside it, further away.
    for (const [i, k] of [[0, 0], [0, -1], [0, 1], [0.6, 0.5], [-0.6, 0.5], [0, -2], [0, 2], [0.6, -0.5], [-0.6, -0.5], [0, -3]]) {
      const x = Math.max(4, Math.min(view.w - l.w - 4, l.x - l.w / 2 + i * l.w)), y = l.y - l.h - 2 + k * (l.h + 3), r = { x, y, w: l.w, h: l.h };
      if (y < view.top || y + l.h > view.h - 4 || used.some((u) => hit(u, r, 2))) continue;
      out.set(l.id, r); used.push(r);
      break;
    }
  }
  return out;
}

/** SVG path from each label that had to step aside to the point it belongs to. */
export function leaders(list: Wanted[], spots: Map<string, Rect>): string {
  let d = "";
  for (const l of list) {
    const r = spots.get(l.id);
    if (!r) continue;
    // Nearest point of the label's box; none when the label is at its point.
    const x = Math.max(r.x + 6, Math.min(r.x + r.w - 6, l.x)), y = Math.max(r.y, Math.min(r.y + r.h, l.y));
    if (Math.hypot(x - l.x, y - l.y) < 9) continue;
    d += `M${Math.round(x)} ${Math.round(y)}L${Math.round(l.x)} ${Math.round(l.y)}m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0`;
  }
  return d;
}

interface Tag { el: HTMLDivElement; key: string; w: number; h: number; text: LabelText; shown: boolean }

export class LabelLayer {
  private readonly tags = new Map<string, Tag>();
  compact = false;
  /** Goes up with every text that came, went or changed: the labels have to be laid out again. */
  version = 0;
  private readonly lines = document.createElementNS("http://www.w3.org/2000/svg", "path");
  constructor(private readonly host: HTMLElement) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ld");
    svg.setAttribute("aria-hidden", "true");
    svg.appendChild(this.lines);
    host.replaceChildren(svg);
  }

  set(id: string, text: LabelText | null): void {
    let t = this.tags.get(id);
    if (!text) { if (t) { t.el.remove(); this.tags.delete(id); this.version++; } return; }
    if (!t) {
      const el = document.createElement("div");
      el.className = "lb";
      this.host.appendChild(el);
      t = { el, key: "", w: 0, h: 0, text, shown: false };
      this.tags.set(id, t);
    }
    t.text = text;
    const key = JSON.stringify([text.name, text.value, text.tone, text.more, this.compact]);
    if (key === t.key) return;
    t.key = key; t.w = 0; this.version++;
    t.el.className = `lb ${text.tone}${this.compact ? " sm" : ""}${t.shown ? " in" : ""}`;
    t.el.textContent = "";
    const add = (cls: string, s: string): void => { const e = document.createElement("span"); e.className = cls; e.textContent = s; t!.el.appendChild(e); };
    // Short form: the number if there is one, or whose "on" or "off" it is, in its colour.
    const short = this.compact && !!text.value && !!text.name, byName = short && text.tone !== "alert" && !/\d/.test(text.value);
    if (text.name && !short) add("n", text.name);
    if (text.value) add("v", byName ? text.name : text.value);
    if (!this.compact) for (const m of text.more) add("m", m);
  }
  keep(ids: Set<string>): void {
    for (const id of [...this.tags.keys()]) if (!ids.has(id)) this.set(id, null);
  }
  recompact(on: boolean): void {
    if (on === this.compact) return;
    this.compact = on;
    for (const [id, t] of this.tags) this.set(id, t.text);
  }
  clear(): void {
    for (const id of [...this.tags.keys()]) this.set(id, null);
    this.lines.setAttribute("d", "");
  }
  layout(at: (id: string) => Projected | null, view: { w: number; h: number; top: number }): void {
    const want: Wanted[] = [];
    for (const [id, t] of this.tags) {
      const p = at(id);
      if (!p || !p.inFront) continue;
      if (!t.w) { t.w = t.el.offsetWidth || 60; t.h = t.el.offsetHeight || 20; }
      want.push({ id, x: p.x, y: p.y, w: t.w, h: t.h, priority: t.text.priority });
    }
    const spots = placeLabels(want, view);
    this.lines.setAttribute("d", leaders(want, spots));
    for (const [id, t] of this.tags) {
      const r = spots.get(id);
      if (r) t.el.style.transform = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)`;
      if (!!r !== t.shown) { t.shown = !!r; t.el.classList.toggle("in", t.shown); }
    }
  }
}
