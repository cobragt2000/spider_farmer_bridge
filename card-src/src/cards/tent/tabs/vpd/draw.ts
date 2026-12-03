// VPD tab canvas: the temperature ×
// humidity phase grid with the air/leaf points, or the 24 h trend line.
// Same drawing calls; the phase-grid bitmap is cached per
// size/unit/highlight band instead of being recomputed on every hass update.

import type { Sample } from "../../../../core/history";
import { loc } from "../../../../core/i18n";
import { VPD_COL, VPD_TH, vps, type Band, type VpdReadings, type VpdView } from "./model";

export interface VpdDrawInput {
  view: VpdView;
  band: Band;
  highlight: boolean;
  leaf: boolean;
  accent: string;
  r: VpdReadings;
  /** Trend samples; undefined while the history is loading. */
  points?: Sample[];
  /** History fetch failed (trend view). */
  error?: string;
}

const EPS = 0.018;
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Phase colour of a VPD value, anti-aliased across each threshold. */
export function phaseColor(v: number): [number, number, number] {
  const c: [number, number, number] = [VPD_COL[0][0], VPD_COL[0][1], VPD_COL[0][2]];
  for (let k = 0; k < VPD_TH.length; k++) {
    const f = smooth(VPD_TH[k] - EPS, VPD_TH[k] + EPS, v), n = VPD_COL[k + 1];
    c[0] += (n[0] - c[0]) * f; c[1] += (n[1] - c[1]) * f; c[2] += (n[2] - c[2]) * f;
  }
  return c;
}

/** happy-dom and some webviews have no 2D context (or throw): draw nothing. */
function context2d(cv: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return cv.getContext("2d");
  } catch {
    return null;
  }
}

export class VpdPainter {
  private grid?: { key: string; canvas: HTMLCanvasElement };

  draw(cv: HTMLCanvasElement, inp: VpdDrawInput): void {
    const ctx = context2d(cv);
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(280, Math.round(cv.clientWidth || 460)), H = 210;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const PL = 32, PR = 10, PT = 22, PB = 10, pw = W - PL - PR, ph = H - PT - PB;
    if (inp.view === "trend") this.trend(ctx, inp, { W, H, PL, PR, PT, pw, ph });
    else this.phaseGrid(ctx, inp, { W, H, PL, PR, PT, PB, pw, ph });
  }

  private trend(
    ctx: CanvasRenderingContext2D, inp: VpdDrawInput,
    g: { W: number; H: number; PL: number; PR: number; PT: number; pw: number; ph: number },
  ): void {
    const { W, H, PL, PR, PT, pw, ph } = g;
    const band = inp.band;
    const YMIN = 0.2, YMAX = 2.0;
    const ty = (v: number) => PT + (1 - (v - YMIN) / (YMAX - YMIN)) * ph;
    ctx.strokeStyle = "#242a2c"; ctx.fillStyle = "#8b9298"; ctx.font = "9px sans-serif"; ctx.textAlign = "end"; ctx.lineWidth = 1;
    for (const gv of [0.4, 0.8, 1.2, 1.6]) {
      const y = ty(gv);
      ctx.beginPath(); ctx.moveTo(PL, y); ctx.lineTo(W - PR, y); ctx.stroke(); ctx.fillText(gv.toFixed(1), PL - 5, y + 3);
    }
    if (inp.highlight) {
      const yt = ty(Math.min(band[1], YMAX)), yb = ty(Math.max(band[0], YMIN));
      ctx.fillStyle = "rgba(70,201,138,.16)"; ctx.fillRect(PL, yt, pw, yb - yt);
    }
    const pts = inp.points;
    const message = (text: string) => {
      ctx.fillStyle = "#8b9298"; ctx.textAlign = "center"; ctx.fillText(text, W / 2, H / 2);
    };
    if (inp.error && (!pts || pts.length < 2)) { message(loc("Could not load the VPD history.")); return; }
    if (!pts) { message(loc("Loading 24h history…")); return; }
    if (pts.length < 2) { message(loc("Not enough VPD history yet.")); return; }
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t, span = Math.max(1, t1 - t0);
    const tx = (t: number) => PL + ((t - t0) / span) * pw;
    const clamp = (v: number) => Math.max(YMIN, Math.min(YMAX, v));
    ctx.beginPath();
    pts.forEach((pt, i) => {
      const x = tx(pt.t), y = ty(clamp(pt.v));
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.strokeStyle = inp.accent; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
    const last = pts[pts.length - 1];
    ctx.beginPath(); ctx.arc(tx(last.t), ty(clamp(last.v)), 4, 0, 7); ctx.fillStyle = inp.accent; ctx.fill();
    ctx.fillStyle = "#8b9298";
    ["-24h", "-12h", loc("now")].forEach((lab, i) => {
      const x = PL + (i / 2) * pw;
      ctx.textAlign = i === 0 ? "start" : i === 2 ? "end" : "center";
      ctx.fillText(lab, x, H - 7);
    });
  }

  private phaseGrid(
    ctx: CanvasRenderingContext2D, inp: VpdDrawInput,
    g: { W: number; H: number; PL: number; PR: number; PT: number; PB: number; pw: number; ph: number },
  ): void {
    const { W, H, PL, PR, PT, PB, pw, ph } = g;
    const r = inp.r;
    const isF = r.isF, TMAX = isF ? 90 : 32, TMIN = isF ? 60 : 16, RMIN = 30, RMAX = 90;
    const off = this.gridBitmap(Math.round(pw), Math.round(ph), isF, inp.highlight, inp.band);
    if (!off) return;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(off, PL, PT, pw, ph);
    const X = (rh: number) => PL + ((RMAX - rh) / (RMAX - RMIN)) * pw; // high RH left
    const Y = (td: number) => PT + ((td - TMIN) / (TMAX - TMIN)) * ph; // low temp top
    ctx.fillStyle = "#eef1f2"; ctx.font = "9px sans-serif"; ctx.textAlign = "end";
    const ticks = isF ? [60, 68, 76, 84, 90] : [16, 20, 24, 28, 32];
    ticks.forEach((t) => ctx.fillText(t + "°", PL - 5, Y(t) + 3));
    ctx.textAlign = "center";
    [90, 75, 60, 45, 30].forEach((rh) => ctx.fillText(rh + "%", X(rh), PT - 7));
    const cx = X(r.rh), cy = Y(r.airT);
    ctx.save(); ctx.setLineDash([3, 4]); ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(PL, cy); ctx.lineTo(W - PR, cy); ctx.moveTo(cx, PT); ctx.lineTo(cx, H - PB); ctx.stroke(); ctx.restore();
 // Leaf point = green circle (when enabled), air point = white circle.
    if (inp.leaf) {
      const ly = Y(r.leafT);
      ctx.beginPath(); ctx.arc(cx, ly, 5, 0, 7); ctx.fillStyle = "#35e08a"; ctx.fill(); ctx.strokeStyle = "#151515"; ctx.lineWidth = 1.3; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 7); ctx.fillStyle = "#ffffff"; ctx.fill(); ctx.strokeStyle = "#151515"; ctx.lineWidth = 1.3; ctx.stroke();
  }

  /** The phase-grid bitmap (humidity high→low left→right, temperature low→high top→bottom). */
  private gridBitmap(GW: number, GH: number, isF: boolean, highlight: boolean, band: Band): HTMLCanvasElement | null {
    const key = `${GW}|${GH}|${isF}|${highlight ? band.join(",") : ""}`;
    if (this.grid?.key === key) return this.grid.canvas;
    const TMAX = isF ? 90 : 32, TMIN = isF ? 60 : 16, RMIN = 30, RMAX = 90;
    const toC = (x: number) => (isF ? ((x - 32) * 5) / 9 : x);
    const off = document.createElement("canvas");
    off.width = GW; off.height = GH;
    const octx = context2d(off);
    if (!octx) return null;
    const img = octx.createImageData(GW, GH), D = img.data;
    for (let py = 0; py < GH; py++) for (let px = 0; px < GW; px++) {
      const rh = RMAX - ((px + 0.5) / GW) * (RMAX - RMIN), td = TMIN + ((py + 0.5) / GH) * (TMAX - TMIN), tc = toC(td);
      const v = vps(tc) - (vps(tc) * rh) / 100, c = phaseColor(v);
      let rr = c[0], gg = c[1], bb = c[2];
      if (highlight) {
        const b = smooth(band[0] - 0.05, band[0] + 0.02, v) * (1 - smooth(band[1] - 0.02, band[1] + 0.05, v));
        const dk = (1 - b) * 0.66;
        rr = rr * (1 - dk) + 18 * dk; gg = gg * (1 - dk) + 21 * dk; bb = bb * (1 - dk) + 23 * dk;
      }
      const k = (py * GW + px) * 4;
      D[k] = rr; D[k + 1] = gg; D[k + 2] = bb; D[k + 3] = 255;
    }
    octx.putImageData(img, 0, 0);
    this.grid = { key, canvas: off };
    return off;
  }
}
