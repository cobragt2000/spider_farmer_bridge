// History graphs of the Overview: the single-line graph
// (param tiles, Power, device levels, soil probes) and the multi-line soil
// graph, sharing the range picker (graph_range), the hover/pin cursor and a
// 10 s refresh while a graph is on screen.
//
// Notable behaviours:
// - history comes from ctx.history (one cache, incremental refresh);
// - the refresh timer runs only while a graph is rendered AND the card is visible;
// - a failed history request shows a short note (retried after 15 s) instead of
// an empty graph;
// - the cursor belongs to the graph it was set on.
import { html, nothing, svg } from "lit";
import { PARAM_ALARM, SOIL_LINE_COLORS, tint } from "../../../../core/constants";
import type { Sample, Series } from "../../../../core/history";
import { isUnavailable } from "../../../../core/hass";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import { VisibilityController } from "../../../../ui/visibility";
import type { TentContext } from "../../context";
import {
  axisLabel, axisTicks, bandInfo, fmtTime, GRAPH_RANGES, lineScale, sampleAt, soilScale, stepPath, withLive,
  type BandInfo, type Pt,
} from "./graph-math";

/** Re-render cadence of an open graph (re-fetches the tail when the cache is stale). */
const REFRESH_MS = 10000;
/** A failed history request is retried after this long. */
const RETRY_MS = 15000;
const W = 520, H = 120, PAD_X = 6, PAD_T = 6, PAD_B = 6;

export interface GraphPicker { options: { key: string; label: string }[]; current: string; onPick: (key: string) => void }

export interface LineGraphSrc {
  eid: string;
  /** Header label (display text, already translated). */
  label: string;
  onClose: () => void;
  /** Param tile suffix (incl. "power"): target band + alarm colouring. Absent = plain sensor graph. */
  suffix?: string;
  /** Metric dropdown next to the range (Power metric, soil probe metric). */
  picker?: GraphPicker;
}

export interface SoilGraphSrc {
  /** Cursor key. */
  key: string;
  /** Short metric label (display text). */
  label: string;
  unit: string;
  probes: { name: string; eid: string }[];
  avgEid: string;
  band: BandInfo | null;
  onClose: () => void;
}

interface Cursor { key: string; sel: number | null; pin: number | null }

export class Graphs {
  private cursor: Cursor = { key: "", sel: null, pin: null };
  /** A graph was rendered in the current render pass. */
  private shown = false;
  private timer?: ReturnType<typeof setInterval>;
  private readonly errAt = new Map<string, number>();
  private readonly vis: VisibilityController;

  constructor(private readonly ctx: TentContext) {
    this.vis = new VisibilityController(ctx.host, (visible) => {
      this.sync();
      if (visible && this.shown) ctx.requestUpdate();
    });
  }

 // ── lifecycle ──────────────────────────────────────────────────────────
  /** Start of a render pass (willUpdate). */
  beginRender(): void {
    this.shown = false;
  }
  /** After a render: run the refresh timer only while a graph is on screen and visible. */
  sync(): void {
    const want = this.shown && this.vis.visible;
    if (want && !this.timer) this.timer = setInterval(() => this.ctx.requestUpdate(), REFRESH_MS);
    else if (!want) this.stop();
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
  get refreshing(): boolean {
    return !!this.timer;
  }

 // ── shared state ───────────────────────────────────────────────────────
  resetCursor(): void {
    this.cursor = { key: "", sel: null, pin: null };
  }
  private cursorTime(key: string): number | null {
    if (this.cursor.key !== key) return null;
    return this.cursor.sel != null ? this.cursor.sel : this.cursor.pin;
  }
  private setCursor(key: string, t: number, pin: boolean): void {
    if (this.cursor.key !== key) this.cursor = { key, sel: null, pin: null };
    this.cursor.sel = t;
    if (pin) this.cursor.pin = t;
    this.ctx.requestUpdate();
  }
  private leave(key: string): void {
    if (this.cursor.key !== key || this.cursor.sel == null) return;
    this.cursor.sel = null;
    this.ctx.requestUpdate();
  }

  range(): number {
    return this.ctx.options.get("graphRange");
  }
  /** Change the window (hours); saved at once (graph_range). */
  setRange(hrs: number): void {
    if (hrs === this.range()) return;
    this.resetCursor();
    void this.ctx.options.set("graphRange", hrs);
  }

  /** History of `eid` for the current window; fetches/refreshes as needed. */
  series(eid: string): Series<Sample> {
    const h = this.ctx.history;
    const hours = this.range();
    const cur = h.numeric(eid, hours);
    if (cur.error && !cur.loading) {
      const now = Date.now();
      const at = this.errAt.get(eid);
      if (at === undefined) { this.errAt.set(eid, now); return cur; }
      if (now - at < RETRY_MS) return cur;
      this.errAt.delete(eid);
    } else if (!cur.error) this.errAt.delete(eid);
    h.ensure(eid, hours);
    return h.numeric(eid, hours);
  }

  /** Recorded points + the live value at now. */
  private points(eid: string, s: Series<Sample>): Pt[] {
    const le = this.ctx.r.get(eid);
    const live = le && !isUnavailable(le) ? parseFloat(le.state) : NaN;
    return withLive(s.data, live, Date.now());
  }

 // ── pieces ─────────────────────────────────────────────────────────────
  private rangeSelect(): unknown {
    const range = this.range();
    return html`<select class="pg-range" aria-label=${loc("Graph range")} @change=${(e: Event) =>
        this.setRange(Number((e.target as HTMLSelectElement).value))}>
      ${GRAPH_RANGES.map(([v, l]) => html`
        <option value=${v} ?selected=${range === v}>${l}</option>`)}
    </select>`;
  }

  private pickerSelect(p?: GraphPicker): unknown {
    if (!p) return nothing;
    return html`<select class="pg-range" aria-label=${loc("Graph metric")} @change=${(e: Event) =>
        p.onPick((e.target as HTMLSelectElement).value)}>
      ${p.options.map((o) => html`
        <option value=${o.key} ?selected=${p.current === o.key}>${o.label}</option>`)}
    </select>`;
  }

  private closeIcon(onClose: () => void): unknown {
    const close = () => {
      this.resetCursor();
      onClose();
      this.ctx.requestUpdate();
    };
    return html`<ha-icon icon="mdi:close" role="button" tabindex="0" aria-label=${loc("Close")}
      @click=${close} @keydown=${onKeyActivate(close)}></ha-icon>`;
  }

  private svgHandlers(key: string, t0: number, t1: number) {
    const pick = (ev: PointerEvent, pin: boolean) => {
      const r = (ev.currentTarget as SVGElement).getBoundingClientRect();
      if (!r.width) return;
      const frac = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      this.setCursor(key, t0 + frac * (t1 - t0), pin);
    };
    return {
      move: (e: PointerEvent) => pick(e, false),
      down: (e: PointerEvent) => {
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
        pick(e, true);
      },
      leave: () => this.leave(key),
    };
  }

 // ── single-line graph ──────────────────────────────────────────────────
  renderLine(src: LineGraphSrc): unknown {
    this.shown = true;
    const ctx = this.ctx;
    const o = ctx.options;
    const tg = ctx.targets;
    const suffix = src.suffix;
    const plain = suffix === undefined;
    const isPower = suffix === "power";
    const eid = src.eid;
    const range = this.range();
    const unit = String(ctx.r.get(eid)?.attributes.unit_of_measurement || "");
 // A plain graph without a unit is an integer gear (fan speed, heater level).
    const gear = plain && !unit;
    const label = src.label;
    const metricSel = this.pickerSelect(src.picker);
    const rangeSel = this.rangeSelect();
    const close = this.closeIcon(src.onClose);
    const s = this.series(eid);
    if (s.loading && !s.data?.length) {
      return html`<div class="param-graph"><div class="pg-head"><span>${label}</span>${metricSel}${rangeSel}<span class="pg-now">…</span>${close}</div><span class="pg-note">${loc("Loading history…")}</span></div>`;
    }
    const pts = this.points(eid, s);
    if (pts.length < 2) {
      const note = s.error ? loc("Could not load the history.")
        : loc("Not enough history yet for {name} at this range.", { name: label });
      return html`<div class="param-graph"><div class="pg-head"><span>${label}</span>${metricSel}${rangeSel}<span class="pg-now"></span>${close}</div><span class="pg-note">${note}</span></div>`;
    }

    const vals = pts.map((p) => p.v);
    const b = plain ? null : bandInfo(tg.metricBand(suffix));
    const sc = lineScale(vals, gear, b, unit);
    const { lo, hi, vmin, vmax, avg, last } = sc;
    const f = (n: number) => n.toFixed(sc.dec);
    const oor = plain ? null
      : suffix === "leaf_vpd" || o.get("colorSource") !== "alarms"
        ? tg.targetOutOfRange(suffix, last) : tg.outOfRange(PARAM_ALARM[suffix], tg.toLimitUnit(suffix, last));
    const colHi = o.get("colHi"), colLo = o.get("colLo"), colWarn = o.get("colWarn"), colIn = o.get("colIn");
    const nowCol = oor === "above" ? colHi : oor === "below" ? colLo
      : oor === "near" ? colWarn : "var(--primary-text-color)";

    const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
    const x = (t: number) => PAD_X + ((t - t0) / (t1 - t0)) * (W - 2 * PAD_X);
    const y = (v: number) => H - PAD_B - ((v - lo) / (hi - lo)) * (H - PAD_T - PAD_B);
    const line = stepPath(pts, x, y);
 // Power: fill down to the 0 baseline so the draw reads as a level above 0.
    const yBase = (H - PAD_B).toFixed(1);
    const area = isPower ? `${line} L${x(pts[pts.length - 1].t).toFixed(1)} ${yBase} L${x(pts[0].t).toFixed(1)} ${yBase} Z` : null;
    const accent = ctx.accent();
    const iMin = vals.indexOf(vmin), iMax = vals.indexOf(vmax);
    const guide = (v: number, col: string) => svg`<line x1="0" x2=${W} y1=${y(v).toFixed(1)} y2=${y(v).toFixed(1)} stroke=${col} stroke-width="1" stroke-dasharray="3 3" opacity="0.6"></line>`;
    const axisFmt = axisLabel(range, o.get("hour12"));
    const ticks = axisTicks(range, t0, t1);
    const selT = this.cursorTime(eid);
    const sel = selT != null ? sampleAt(pts, selT) : null;
    const headVal = sel != null ? sel.v : last;
    const on = this.svgHandlers(eid, t0, t1);

    return html`<div class="param-graph">
      <div class="pg-head">
        <span>${label}</span>${metricSel}${rangeSel}
        <span class="pg-now" style="color:${sel != null ? "var(--primary-text-color)" : nowCol}">
          ${sel != null ? html`<span class="pg-at">${fmtTime(sel.t)}</span> ` : nothing}${f(headVal)}<span class="pg-u">${unit}</span></span>
        ${close}
      </div>
      <div class="pg-stats">
        <span>${loc("min")} <b>${f(vmin)}</b></span><span>${loc("avg")} <b>${f(avg)}</b></span>
        <span>${loc("max")} <b>${f(vmax)}</b></span>
        ${b ? html`<span>${loc("band")} <b>${f(b.bandLo)}–${f(b.bandHi)}</b> ${unit}</span>` : nothing}
      </div>
      <div class="pg-plot">
        <div class="pg-yax"><span>${f(hi)}</span><span>${f(lo)}</span></div>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="pg-svg"
          @pointermove=${on.move} @pointerdown=${on.down} @pointerleave=${on.leave}>
          ${ticks.map((tk) => svg`<line x1=${x(tk).toFixed(1)} x2=${x(tk).toFixed(1)} y1="0" y2=${H} stroke="var(--divider-color, #333)" stroke-width="1" opacity="0.35"></line>`)}
          ${b ? svg`
            <rect x="0" y=${y(b.warnHi).toFixed(1)} width=${W} height=${(y(b.bandHi) - y(b.warnHi)).toFixed(1)} fill=${tint(colWarn, 0.16)}></rect>
            <rect x="0" y=${y(b.bandLo).toFixed(1)} width=${W} height=${(y(b.warnLo) - y(b.bandLo)).toFixed(1)} fill=${tint(colWarn, 0.16)}></rect>
            <rect x="0" y=${y(b.bandHi).toFixed(1)} width=${W} height=${(y(b.bandLo) - y(b.bandHi)).toFixed(1)} fill=${tint(colIn, 0.20)}></rect>
            ${guide(b.bandHi, colIn)}${guide(b.bandLo, colIn)}` : nothing}
          ${area ? svg`<path d=${area} fill=${tint(accent, 0.18)} stroke="none"></path>` : nothing}
          <path d=${line} fill="none" stroke=${accent} stroke-width="2"></path>
          <circle cx=${x(pts[iMin].t).toFixed(1)} cy=${y(vmin).toFixed(1)} r="2.5" fill=${colLo}></circle>
          <circle cx=${x(pts[iMax].t).toFixed(1)} cy=${y(vmax).toFixed(1)} r="2.5" fill=${colHi}></circle>
          <circle cx=${x(pts[pts.length - 1].t).toFixed(1)} cy=${y(last).toFixed(1)} r="3.5" fill=${accent}></circle>
          ${sel != null ? svg`
            <line x1=${x(sel.t).toFixed(1)} x2=${x(sel.t).toFixed(1)} y1="0" y2=${H} stroke="var(--secondary-text-color)" stroke-width="1" opacity="0.7"></line>
            <circle cx=${x(sel.t).toFixed(1)} cy=${y(sel.v).toFixed(1)} r="4" fill="var(--primary-text-color)"></circle>` : nothing}
          <rect x="0" y="0" width=${W} height=${H} fill="transparent"></rect>
        </svg>
      </div>
      <div class="pg-xax">${ticks.map((tk) => html`<span>${axisFmt(tk)}</span>`)}</div>
    </div>`;
  }

 // ── multi-line soil graph ──────────────────────────────────────────────
  renderSoil(src: SoilGraphSrc): unknown {
    this.shown = true;
    const ctx = this.ctx;
    const o = ctx.options;
    const range = this.range();
    const unit = src.unit;
    const head = (mid: unknown) => html`<div class="pg-head">
      <span>${loc("{label} · By Probe", { label: src.label })}</span>${this.rangeSelect()}<span class="pg-now">${mid}</span>${this.closeIcon(src.onClose)}</div>`;

    interface S { name: string; avg: boolean; color: string; width: number; pts: Pt[]; live: number; off: boolean; error: boolean }
    let anyLoading = false;
    const build = (name: string, eid: string, color: string, width: number, avg: boolean): S => {
      const s = this.series(eid);
      if (s.loading) anyLoading = true;
      const le = ctx.r.get(eid);
      return {
        name, avg, color, width, pts: this.points(eid, s),
        live: le ? parseFloat(le.state) : NaN, off: isUnavailable(le), error: !!s.error,
      };
    };
    const series: S[] = src.probes.map((p, i) =>
      build(p.name, p.eid, SOIL_LINE_COLORS[i % SOIL_LINE_COLORS.length], 1.5, false));
    series.push(build("Average", src.avgEid, ctx.accent(), 2.6, true));

    if (anyLoading && series.every((s) => !s.pts.length)) {
      return html`<div class="param-graph">${head(html`…`)}<span class="pg-note">${loc("Loading history…")}</span></div>`;
    }
    const drawable = series.filter((s) => s.pts.length >= 2);
    if (!drawable.length) {
      const note = series.some((s) => s.error) ? loc("Could not load the history.") : loc("Not enough history yet at this range.");
      return html`<div class="param-graph">${head(nothing)}<span class="pg-note">${note}</span></div>`;
    }

    const b = src.band;
    const sc = soilScale(drawable.flatMap((s) => s.pts.map((p) => p.v)), b);
    const { lo, hi } = sc;
    const f = (n: number) => n.toFixed(sc.dec);
    const t0 = Math.min(...drawable.map((s) => s.pts[0].t));
    const t1 = Math.max(...drawable.map((s) => s.pts[s.pts.length - 1].t)) || t0 + 1;
    const x = (t: number) => PAD_X + ((t - t0) / (t1 - t0)) * (W - 2 * PAD_X);
    const y = (v: number) => H - PAD_B - ((v - lo) / (hi - lo)) * (H - PAD_T - PAD_B);
    const axisFmt = axisLabel(range, o.get("hour12"));
    const ticks = axisTicks(range, t0, t1);
    const colIn = o.get("colIn");
    const selT = this.cursorTime(src.key);
    const selC = selT != null ? Math.max(t0, Math.min(t1, selT)) : null;
    const on = this.svgHandlers(src.key, t0, t1);

    return html`<div class="param-graph">
      ${head(selC != null ? html`<span class="pg-at">${fmtTime(selC)}</span>` : nothing)}
      <div class="pg-plot">
        <div class="pg-yax"><span>${f(hi)}</span><span>${f(lo)}</span></div>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="pg-svg"
          @pointermove=${on.move} @pointerdown=${on.down} @pointerleave=${on.leave}>
          ${ticks.map((tk) => svg`<line x1=${x(tk).toFixed(1)} x2=${x(tk).toFixed(1)} y1="0" y2=${H} stroke="var(--divider-color, #333)" stroke-width="1" opacity="0.35"></line>`)}
          ${b ? svg`
            <rect x="0" y=${y(b.bandHi).toFixed(1)} width=${W} height=${(y(b.bandLo) - y(b.bandHi)).toFixed(1)} fill=${tint(colIn, 0.14)}></rect>
            <line x1="0" x2=${W} y1=${y(b.bandHi).toFixed(1)} y2=${y(b.bandHi).toFixed(1)} stroke=${colIn} stroke-width="1" stroke-dasharray="3 3" opacity="0.5"></line>
            <line x1="0" x2=${W} y1=${y(b.bandLo).toFixed(1)} y2=${y(b.bandLo).toFixed(1)} stroke=${colIn} stroke-width="1" stroke-dasharray="3 3" opacity="0.5"></line>` : nothing}
          ${drawable.map((s) => svg`<path d=${stepPath(s.pts, x, y)} fill="none" stroke=${s.color} stroke-width=${s.width} opacity=${s.avg ? 1 : 0.85}></path>`)}
          ${selC != null ? svg`
            <line x1=${x(selC).toFixed(1)} x2=${x(selC).toFixed(1)} y1="0" y2=${H} stroke="var(--secondary-text-color)" stroke-width="1" opacity="0.7"></line>
            ${drawable.map((s) => {
              const p = sampleAt(s.pts, selC);
              return svg`<circle cx=${x(p.t).toFixed(1)} cy=${y(p.v).toFixed(1)} r="3" fill=${s.color}></circle>`;
            })}` : nothing}
          <rect x="0" y="0" width=${W} height=${H} fill="transparent"></rect>
        </svg>
      </div>
      <div class="pg-xax">${ticks.map((tk) => html`<span>${axisFmt(tk)}</span>`)}</div>
      <div class="pg-legend">
        ${series.map((s) => {
          const sampled = selC != null && s.pts.length ? sampleAt(s.pts, selC).v : s.live;
          const txt = s.off && selC == null ? loc("offline")
            : Number.isFinite(sampled) ? `${f(sampled)}${unit}` : "—";
          return html`<span class="pg-leg ${s.avg ? "avg" : ""}">
            <i style="background:${s.color}"></i>${s.avg ? loc("Average") : s.name} <b>${txt}</b></span>`;
        })}
      </div>
    </div>`;
  }
}
