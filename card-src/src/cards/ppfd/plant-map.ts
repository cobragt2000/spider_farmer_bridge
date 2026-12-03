// Top-down drag map for the Custom plant placement.
// Additive: each dot is focusable and the arrow keys nudge it (pointer-only before).
import { html, svg } from "lit";
import { loc } from "../../core/i18n";
import { mapGeom, plantPositions } from "./model";
import type { PpfdSettings } from "./state";

/** Fraction of the tent an arrow key moves a dot. */
const KEY_STEP = 0.02;
const LIMIT = 0.48;
const clamp = (v: number) => Math.max(-LIMIT, Math.min(LIMIT, v));

export interface PlantMapHost {
  readonly settings: PpfdSettings;
  /** State changed: rebuild the scene and re-render. */
  changed(): void;
}

export class PlantMap {
  private dragPlant = -1;
  private dragOff: [number, number] = [0, 0];

  constructor(private readonly host: PlantMapHost) {}

  get dragging(): boolean {
    return this.dragPlant >= 0;
  }

  render(): unknown {
    const s = this.host.settings.s;
    const { tW, tL } = s;
    const { land, W, H, y0, Ht } = mapGeom(tW, tL);
    const pos = plantPositions(s);
    return html`<div class="pmapwrap">
      <div class="hint">${loc("Drag each plant to place it in the tent (shown from above).")}</div>
      <svg class="pmap" viewBox="0 0 ${W} ${H}" style="aspect-ratio:${W} / ${H}"
        @pointermove=${this.move} @pointerup=${this.up} @pointerleave=${this.up}>
        <rect x="1" y=${y0 + 1} width=${W - 2} height=${Ht - 2} rx="3" class="pmaptent"></rect>
        <line x1=${W / 2} y1=${y0 + 1} x2=${W / 2} y2=${y0 + Ht - 1} class="pmapmid"></line>
        <line x1="1" y1=${y0 + Ht / 2} x2=${W - 1} y2=${y0 + Ht / 2} class="pmapmid"></line>
        ${pos.map(([x, z], i) => {
          const cfx = x / tW, cfz = z / tL;
          const hF = land ? cfz : cfx, vF = land ? cfx : cfz;
          const cx = (hF + 0.5) * W, cy = y0 + (vF + 0.5) * Ht;
          return svg`<circle cx=${cx} cy=${cy} r="5" class="pmapdot" tabindex="0" role="button"
            aria-label=${loc("Plant {n}", { n: i + 1 })}
            @pointerdown=${(e: PointerEvent) => this.down(i, e)}
            @keydown=${(e: KeyboardEvent) => this.key(i, e)}></circle><text x=${cx} y=${cy + 2.3} class="pmaptxt">${i + 1}</text>`;
        })}
      </svg>
    </div>`;
  }

  /** Pointer → [horizontal, vertical] tent fraction (-0.5..0.5), through the SVG's screen matrix. */
  private pt(svgEl: SVGSVGElement, e: PointerEvent): [number, number] {
    const s = this.host.settings.s;
    const { W, H, y0, Ht } = mapGeom(s.tW, s.tL);
    const m = svgEl.getScreenCTM?.();
    let x: number, y: number;
    if (m) {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      x = p.x; y = p.y;
    } else {
      const rc = svgEl.getBoundingClientRect();
      x = (e.clientX - rc.left) / rc.width * W; y = (e.clientY - rc.top) / rc.height * H;
    }
    return [x / W - 0.5, (y - y0) / Ht - 0.5];
  }

  /** Pointer → [width-frac, length-frac], honouring the orientation and the grab offset. */
  private fracs(e: PointerEvent, svgEl: SVGSVGElement): [number, number] {
    const s = this.host.settings.s;
    const land = s.tL >= s.tW;
    const [pH, pV] = this.pt(svgEl, e);
    const hF = clamp(pH + this.dragOff[0]);
    const vF = clamp(pV + this.dragOff[1]);
    return land ? [vF, hF] : [hF, vF];
  }

  private down(i: number, e: PointerEvent): void {
    this.dragPlant = i;
    const svgEl = (e.target as Element).closest("svg");
    const s = this.host.settings.s;
    const land = s.tL >= s.tW;
    if (svgEl) {
      const [pH, pV] = this.pt(svgEl, e);
      const cur = s.custom[i] ?? [0, 0];
      const dotH = land ? cur[1] : cur[0], dotV = land ? cur[0] : cur[1];
      this.dragOff = [dotH - pH, dotV - pV]; // keep the grabbed point under the pointer
      try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* ok */ }
    } else this.dragOff = [0, 0];
    e.preventDefault();
  }

  private readonly move = (e: PointerEvent): void => {
    if (this.dragPlant < 0) return;
    const [cfx, cfz] = this.fracs(e, e.currentTarget as SVGSVGElement);
    this.host.settings.setCustom(this.dragPlant, [cfx, cfz]);
    this.host.changed();
  };

  private readonly up = (): void => {
    if (this.dragPlant < 0) return;
    this.dragPlant = -1;
    this.dragOff = [0, 0];
    this.host.changed();
  };

  private key(i: number, e: KeyboardEvent): void {
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, -KEY_STEP], ArrowDown: [0, KEY_STEP],
    };
    const step = d[e.key];
    if (!step) return;
    e.preventDefault();
    const st = this.host.settings;
    const land = st.s.tL >= st.s.tW;
    const cur = st.s.custom[i] ?? [0, 0];
    const hF = clamp((land ? cur[1] : cur[0]) + step[0]);
    const vF = clamp((land ? cur[0] : cur[1]) + step[1]);
    st.setCustom(i, land ? [vF, hF] : [hF, vF]);
    this.host.changed();
  }
}
