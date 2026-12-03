// VPD tab: temperature × humidity phase grid (or 24 h trend) with the air and
// leaf VPD readings against a growth-stage or planting-plan band. Stage, view, highlight, plan source and the custom band are
// persisted at once (set_card_option).
//
// The 24 h trend is refreshed while visible, not fetched once per session; here it is
// refreshed every minute while the trend is on screen (incremental fetch).

import { html, nothing } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import { toggle } from "../../../../ui/toggle";
import { VisibilityController } from "../../../../ui/visibility";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import { VpdPainter, type VpdDrawInput } from "./draw";
import {
  bandVerdict, computeReadings, effectiveBand, planBand, planStageName, stepCustom,
  type VpdReadings, type VpdStage, type VpdView,
} from "./model";

/** Trend refresh period while it is visible. */
export const VPD_REFRESH_MS = 60_000;
const HOURS = 24;

const LEGEND: [string, string][] = [
  ["#1f71a1", "<0.4"], ["#23aa9c", "0.4–0.8"], ["#96c55a", "0.8–1.2"],
  ["#e4c02a", "1.2–1.6"], ["#ec8c2d", "1.6–2.0"], ["#ce4233", "≥2.0"],
];

export class VpdTab implements TabModule {
  private readonly canvasRef = createRef<HTMLCanvasElement>();
  private readonly painter = new VpdPainter();
  private readonly vis: VisibilityController;
  /** This tab rendered in the current card update (the card calls updated() on every module). */
  private shown = false;
  private drawInput?: Omit<VpdDrawInput, "points" | "error">;
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly ctx: TentContext) {
    this.vis = new VisibilityController(ctx.host, (visible) => {
      if (visible) ctx.requestUpdate();
    });
  }

  /** Current readings of this panel, or null when temperature/humidity are missing. */
  readings(): VpdReadings | null {
    const p = this.ctx.panel;
    const air = this.ctx.r.get(ids.temperature(p));
    const rh = this.ctx.r.get(ids.humidity(p));
    if (!air || !rh) return null;
    const leaf = this.ctx.r.get(ids.leafVpd(p));
    return computeReadings({ state: air.state, unit: air.attributes.unit_of_measurement }, rh, leaf?.state);
  }

  render(): unknown {
    this.shown = true;
    this.drawInput = undefined;
    const ctx = this.ctx;
    const o = ctx.options;
    const accent = ctx.accent();
    const r = this.readings();
    if (!r) {
      return html`<div style="padding:24px 16px;color:var(--secondary-text-color);text-align:center">
        ${loc("Waiting for this panel's air temperature and humidity…")}</div>`;
    }
    const stage = o.get("vpdStage");
    const view = o.get("vpdView");
    const highlight = o.get("vpdHighlight");
    const planSource = o.get("vpdPlanSource");
    const custom = o.get("vpdCustom");
    const leafOn = o.get("vpdLeaf");
    const planStage = ctx.targets.planStageCurrent();
    const pBand = planBand(planStage);
    const band = effectiveBand(planSource, pBand, stage, custom);
    this.drawInput = { view, band, highlight, leaf: leafOn, accent, r };

    const verdict = bandVerdict(r.air, band);
    const chipCol = verdict === "in" ? "#46c98a" : verdict === "above" ? "#e5734b" : "#52b6d6";
    const chipBg = verdict === "in" ? "rgba(70,201,138,.15)" : verdict === "above" ? "rgba(229,115,75,.16)" : "rgba(82,182,214,.16)";
    const chipTxt = (verdict === "in" ? loc("In range") : verdict === "above" ? loc("Above target") : loc("Below target"))
      + ` · ${band[0].toFixed(1)}–${band[1].toFixed(1)} kPa`;
    const planActive = ctx.model.planInfo().active;
    const planLocked = planSource && !!pBand;

    const seg = (v: VpdView, label: string) => html`
      <button style="padding:4px 12px;font-size:12px;border:none;cursor:pointer;background:${view === v ? accent : "#1a1e20"};color:${view === v ? "#151515" : "#aeb4b9"}"
        aria-pressed=${view === v ? "true" : "false"}
        @click=${() => void o.set("vpdView", v)}>${loc(label)}</button>`;
    const pill = (k: VpdStage, label: string) => {
      const on = stage === k && !planLocked;
      return html`
      <button style="padding:5px 9px;border-radius:8px;font-size:12px;white-space:nowrap;cursor:${planLocked ? "default" : "pointer"};
        opacity:${planLocked ? ".45" : "1"};
        background:${on ? "rgba(239,139,43,.16)" : "#1e2224"};
        border:1px solid ${on ? accent : "#2f3538"};
        color:${on ? "#fff" : "#c7cccf"}"
        aria-pressed=${on ? "true" : "false"} aria-disabled=${planLocked ? "true" : "false"}
        @click=${() => { if (!planLocked) void o.set("vpdStage", k); }}>${loc(label)}</button>`;
    };
    const link = (label: string, fn: () => void) => html`<span style="color:#52b6d6;cursor:pointer;text-decoration:underline dotted"
        role="button" tabindex="0" @click=${fn} @keydown=${onKeyActivate(fn)}>${label}</span>`;
    const step = (dir: -1 | 1, idx: 0 | 1) => () => {
      void o.set("vpdCustom", stepCustom(o.get("vpdCustom"), dir, idx));
    };
    const stepBtn = (dir: -1 | 1, idx: 0 | 1, text: string, name: string) => {
      const fn = step(dir, idx);
      return html`<b style="cursor:pointer;color:${accent}" role="button" tabindex="0"
        aria-label=${dir < 0 ? loc("Decrease {name}", { name }) : loc("Increase {name}", { name })}
        @click=${fn} @keydown=${onKeyActivate(fn)}>${text}</b>`;
    };
    const box = "display:flex;align-items:center;gap:6px;background:#1e2224;border:1px solid #2f3538;border-radius:8px;padding:3px 8px";
    const swatch = (bg: string, round: boolean, mr: number) =>
      html`<i style="display:inline-block;width:11px;height:11px;border-radius:${round ? "50%" : "2px"};background:${bg};${round ? "border:1px solid #151515;" : ""}vertical-align:-1px;margin-right:${mr}px"></i>`;

    return html`
      <div style="padding:10px 14px 14px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <span style="font-size:12px;letter-spacing:.06em;color:var(--secondary-text-color);font-weight:600">${loc("VAPOR PRESSURE DEFICIT")}</span>
          <div style="display:flex;gap:10px;align-items:center">
            <div style="display:flex;border:1px solid #2f3538;border-radius:8px;overflow:hidden">${seg("grid", "Grid")}${seg("trend", "Trend")}</div>
            <span style="font-size:12px;color:#aeb4b9">${loc("Highlight")}</span>
            ${toggle({ on: highlight, accent, label: loc("Highlight"), onToggle: () => void o.set("vpdHighlight", !highlight) })}
          </div>
        </div>
        <div style="display:flex;justify-content:center;gap:6px;flex-wrap:wrap;margin-bottom:8px">
          ${pill("prop", "🌱 Propagation")}${pill("veg", "🌿 Vegetative")}${pill("flower", "🌸 Flowering")}${pill("custom", "⚙ Custom")}
        </div>
        <div style="font-size:12px;color:var(--secondary-text-color);margin-bottom:10px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap;align-items:center">
          ${loc("Target source:")}
          <span style="color:#c7cccf">${planLocked ? loc("Planting plan · {name}", { name: planStageName(planStage) }) : loc("Growth-stage buttons")}</span>
          ${planSource
            ? link(loc("use stage buttons instead →"), () => void o.set("vpdPlanSource", false))
            : planActive
              ? link(loc("use planting plan instead →"), () => void o.set("vpdPlanSource", true))
              : html`<span style="color:#5a6166;cursor:default" aria-disabled="true"
                  title=${loc("No active planting plan for this device")}>${loc("use planting plan instead →")}</span>`}
        </div>
        ${stage === "custom" && !planLocked ? html`
          <div style="display:flex;align-items:center;gap:10px;margin:0 0 10px;font-size:13px;color:#c7cccf">
            ${loc("Custom band (kPa):")}
            <span style=${box}>
              ${loc("min")} ${stepBtn(-1, 0, "−", loc("min"))}${custom[0].toFixed(2)}${stepBtn(1, 0, "+", loc("min"))}</span>
            <span style=${box}>
              ${loc("max")} ${stepBtn(-1, 1, "−", loc("max"))}${custom[1].toFixed(2)}${stepBtn(1, 1, "+", loc("max"))}</span>
          </div>` : nothing}
        <div style="display:flex;justify-content:center;align-items:baseline;gap:12px;margin-bottom:4px;flex-wrap:wrap">
          <div><span style="font-size:26px;font-weight:700">${r.air.toFixed(2)}</span> <span style="font-size:13px;color:var(--secondary-text-color)">${loc("kPa air VPD")}</span></div>
          ${leafOn ? html`<div><span style="font-size:20px;font-weight:600;color:#c7cccf">${r.leaf.toFixed(2)}</span> <span style="font-size:12px;color:var(--secondary-text-color)">${loc("kPa leaf VPD")}</span></div>` : nothing}
          <span style="font-size:12px;padding:3px 9px;border-radius:20px;font-weight:600;color:${chipCol};background:${chipBg}">${chipTxt}</span>
        </div>
        <div style="text-align:center;font-size:12px;color:var(--secondary-text-color);margin-bottom:10px">${loc("Air {temp} · RH {rh}%", { temp: `${r.airT.toFixed(1)}${r.unit}`, rh: r.rh.toFixed(0) })}</div>
        <div style="background:#121517;border:1px solid #262b2d;border-radius:10px;padding:8px 6px 4px">
          <canvas id="vpdcanvas" style="width:100%;display:block;border-radius:6px" role="img"
            aria-label=${loc("VPD chart")} ${ref(this.canvasRef)}></canvas>
          ${view === "grid" ? html`
            <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;font-size:10.5px;color:#9aa0a4;padding:8px 6px 3px">
              ${LEGEND.map(([bg, label]) => html`
              <span>${swatch(bg, false, 4)}${label}</span>`)}
            </div>
            <div style="display:flex;justify-content:center;gap:16px;flex-wrap:wrap;font-size:10.5px;color:#9aa0a4;padding:0 6px 4px">
              <span>${swatch("#fff", true, 5)}${loc("air")}</span>
              ${leafOn ? html`<span>${swatch("#35e08a", true, 5)}${loc("leaf")}</span>` : nothing}
            </div>` : nothing}
        </div>
      </div>`;
  }

  updated(): void {
    const shown = this.shown;
    this.shown = false;
    if (!shown) {
      this.stopRefresh();
      return;
    }
    const ctx = this.ctx;
    const eid = ids.vpd(ctx.panel);
    const trend = ctx.options.get("vpdView") === "trend";
    if (trend) {
      ctx.history.ensure(eid, HOURS, VPD_REFRESH_MS);
      this.startRefresh();
    } else {
      this.stopRefresh();
    }
    const cv = this.canvasRef.value;
    const inp = this.drawInput;
    if (!cv || !inp || !cv.isConnected) return;
    let points: VpdDrawInput["points"];
    let error: string | undefined;
    if (inp.view === "trend") {
      const s = ctx.history.numeric(eid, HOURS);
 // A first fetch still in flight has no rows yet: show "Loading…", not "not enough".
      points = s.loading && (!s.data || s.data.length < 2) ? undefined : s.data;
      error = s.error;
    }
    this.painter.draw(cv, { ...inp, points, error });
  }

  onTabLeave(): void {
    this.stopRefresh();
  }
  onConfig(): void {
    this.stopRefresh();
  }
  disconnected(): void {
    this.stopRefresh();
  }

  /** Re-fetch the trend's new tail every minute while the card is on screen. */
  private startRefresh(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (!this.vis.visible) return;
      this.ctx.history.ensure(ids.vpd(this.ctx.panel), HOURS, 0);
    }, VPD_REFRESH_MS);
  }
  private stopRefresh(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
