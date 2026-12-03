// The env overlay drawn on the frame: the positioned
// items (mirrors the backend's _overlay_items), drag placement with solid
// neighbours, and the HSV colour wheel.
import { loc } from "../../core/i18n";
import { fmtStamp } from "./format";
import type { OverlaySource, TlFrame } from "./types";

export interface OverlayItem { key: string; text: string; x: number; y: number }

export interface OverlayCtx {
  /** The ⚙ panel is open: preview live readings and the current time. */
  editing: boolean;
  /** Live readings of the chosen panel ({} when none; only used while editing). */
  live: Record<string, string> | null;
  /** Grow-day number for the "day" field. */
  day: () => number;
  /** Local "now" stamp (only used while editing without a frame). */
  now: () => string;
}

/** Grouped -> one stacked box in selection order; otherwise one box per field. */
export function overlayItems(src: OverlaySource, cur: TlFrame | undefined, ctx: OverlayCtx): OverlayItem[] {
  const fields: string[] = Array.isArray(src.overlay_fields) ? (src.overlay_fields as string[]) : [];
  const data = ctx.live && Object.keys(ctx.live).length ? ctx.live : cur && cur.data;
  const lbl: Record<string, string> = { temp: loc("Temp"), humidity: loc("RH"), vpd: "VPD", co2: "CO2", ppfd: "PPFD" };
  const showLabels = src.overlay_labels !== false;
  const rendered: [string, string][] = [];
  for (const f of fields) {
    if (f === "timestamp") {
      rendered.push(["timestamp", cur ? fmtStamp(cur.stamp) : (ctx.editing ? ctx.now() : loc("Time —"))]);
    } else if (f === "day") {
      rendered.push(["day", loc("Day {n}", { n: ctx.day() })]);
    } else {
 // Drop "/m²/s" from PPFD (a stray glyph in burned frames); keep "µmol".
      const raw = data ? (data as Record<string, unknown>)[f] : undefined;
      const v = typeof raw === "string" ? raw.replace(/\/m[²2]\/s/g, "") : raw;
      const tag = showLabels ? `${lbl[f] || f} ` : "";
      rendered.push([f, v ? `${tag}${String(v)}` : `${tag}—`]);
    }
  }
  if (!rendered.length) return [];
  const pos = (src.overlay_pos && typeof src.overlay_pos === "object" ? src.overlay_pos : {}) as Record<string, unknown>;
  const xy = (p: unknown, dx: number, dy: number): [number, number] =>
    Array.isArray(p) && p.length === 2 ? [Number(p[0]), Number(p[1])] : [dx, dy];
  if (src.overlay_grouped !== false) {
    const [x, y] = xy(pos.group, 2, 70);
    const sep = src.overlay_orient === "h" ? "   " : "\n";
    return [{ key: "group", text: rendered.map((r) => r[1]).join(sep), x, y }];
  }
  return rendered.map((r, i) => {
    const [x, y] = xy(pos[r[0]], 2, Math.min(4 + i * 12, 88));
    return { key: r[0], text: r[1], x, y };
  });
}

// ── Drag placement ─────────────────────────────────────────────────────────

export interface Box { left: number; right: number; top: number; bottom: number; width: number; height: number }

/** State captured at grab time (the other boxes do not move while dragging). */
export interface DragGrab {
  key: string;
  grabX: number;
  grabY: number;
  w: number;
  h: number;
  lastX: number;
  lastY: number;
  sibs: Box[];
}

/**
 * One pointer move: keep the grabbed point under the cursor, clamp the whole box
 * inside the stage, slide flush along the other boxes (axis by axis from the last
 * clear position) and return the stored position in % (0.1 precision; x is the
 * right edge when the box centre is past the midline). Updates g.lastX/lastY.
 */
export function dragMove(g: DragGrab, clientX: number, clientY: number, r: Box): [number, number] {
  const boxW = g.w || 0;
  const boxH = g.h || 0;
  let leftX = clientX - g.grabX;
  let topY = clientY - g.grabY;
  leftX = Math.max(r.left, Math.min(leftX, r.right - boxW));
  topY = Math.max(r.top, Math.min(topY, r.bottom - boxH));
  const sibs = g.sibs;
  const hits = (x: number, y: number) =>
    sibs.some((sb) => x < sb.right && x + boxW > sb.left && y < sb.bottom && y + boxH > sb.top);
  let gx = g.lastX, gy = g.lastY;
  if (!hits(leftX, gy)) gx = leftX;
  else {
    let x = leftX;
    for (const sb of sibs) {
      if (gy < sb.bottom && gy + boxH > sb.top) {
        if (gx + boxW <= sb.left + 0.5) x = Math.min(x, sb.left - boxW);
        else if (gx >= sb.right - 0.5) x = Math.max(x, sb.right);
      }
    }
    if (!hits(x, gy)) gx = x;
  }
  if (!hits(gx, topY)) gy = topY;
  else {
    let y = topY;
    for (const sb of sibs) {
      if (gx < sb.right && gx + boxW > sb.left) {
        if (gy + boxH <= sb.top + 0.5) y = Math.min(y, sb.top - boxH);
        else if (gy >= sb.bottom - 0.5) y = Math.max(y, sb.bottom);
      }
    }
    if (!hits(gx, y)) gy = y;
  }
  g.lastX = gx; g.lastY = gy;
  leftX = gx; topY = gy;
  const centerPct = ((leftX + boxW / 2 - r.left) / r.width) * 100;
  const edgeX = centerPct > 50 ? leftX + boxW : leftX;
  const x = Math.max(0, Math.min(100, Math.round(((edgeX - r.left) / r.width) * 1000) / 10));
  const yMax = r.height > 0 ? Math.max(0, (1 - boxH / r.height) * 100) : 92;
  const y = Math.max(0, Math.min(yMax, Math.round(((topY - r.top) / r.height) * 1000) / 10));
  return [x, y];
}

/** Pointer handling for dragging overlay boxes on the stage. */
export class OverlayDragger {
  private grab: DragGrab | null = null;

  constructor(
    private readonly root: () => ParentNode,
    private readonly onMove: (key: string, xy: [number, number]) => void,
  ) {}

  readonly down = (e: PointerEvent, key: string): void => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement | null;
    const g: DragGrab = { key, grabX: 0, grabY: 0, w: 0, h: 0, lastX: 0, lastY: 0, sibs: [] };
    if (el) {
      const b = el.getBoundingClientRect();
      g.grabX = e.clientX - b.left;
      g.grabY = e.clientY - b.top;
      g.w = b.width; g.h = b.height;
      g.lastX = b.left; g.lastY = b.top;
      g.sibs = Array.from(this.root().querySelectorAll(".tl-ov"))
        .filter((x) => x !== el)
        .map((x) => (x as HTMLElement).getBoundingClientRect());
    }
    this.grab = g;
    window.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up);
  };

  private readonly move = (e: PointerEvent): void => {
    const g = this.grab;
    if (!g) return;
    const stage = this.root().querySelector(".tl-stage") as HTMLElement | null;
    if (!stage) return;
    this.onMove(g.key, dragMove(g, e.clientX, e.clientY, stage.getBoundingClientRect()));
  };

  private readonly up = (): void => {
    window.removeEventListener("pointermove", this.move);
    window.removeEventListener("pointerup", this.up);
    this.grab = null;
  };

  dispose(): void {
    this.up();
  }
}

// ── Colour wheel ──────────────────────────────────────────────────────────

export function hsv2rgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

const drawn = new WeakSet<HTMLCanvasElement>();

/** Paint the HSV disc once per canvas element. */
export function drawWheel(canvas: HTMLCanvasElement | null): void {
  if (!canvas || drawn.has(canvas)) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawn.add(canvas);
  const W = canvas.width, H = canvas.height, cx = W / 2, cy = H / 2, R = Math.min(cx, cy);
  const img = ctx.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - cx, dy = y - cy, dist = Math.sqrt(dx * dx + dy * dy), i = (y * W + x) * 4;
    if (dist > R) { d[i + 3] = 0; continue; }
    let h = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (h < 0) h += 360;
    const [r, g, b] = hsv2rgb(h, dist / R, 1);
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Hex colour under a pointer position on the wheel (box = the canvas rect). */
export function wheelColor(clientX: number, clientY: number, box: Box): string {
  const cx = box.width / 2, cy = box.height / 2, R = Math.min(cx, cy);
  const dx = clientX - box.left - cx, dy = clientY - box.top - cy;
  let h = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (h < 0) h += 360;
  const s = Math.min(1, Math.sqrt(dx * dx + dy * dy) / R);
  const [rr, gg, bb] = hsv2rgb(h, s, 1);
  return "#" + [rr, gg, bb].map((n) => n.toString(16).padStart(2, "0")).join("");
}

/** Pointer handling of the wheel: pick on down and while moving. */
export class ColorWheel {
  private stop: (() => void) | null = null;

  constructor(private readonly onPick: (hex: string) => void) {}

  readonly down = (e: PointerEvent): void => {
    const canvas = e.currentTarget as HTMLCanvasElement;
    const pick = (ev: PointerEvent) => this.onPick(wheelColor(ev.clientX, ev.clientY, canvas.getBoundingClientRect()));
    pick(e);
    this.dispose();
    const up = () => this.dispose();
    window.addEventListener("pointermove", pick);
    window.addEventListener("pointerup", up);
    this.stop = () => {
      window.removeEventListener("pointermove", pick);
      window.removeEventListener("pointerup", up);
    };
  };

  dispose(): void {
    const s = this.stop;
    this.stop = null;
    s?.();
  }
}
