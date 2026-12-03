// Overview tab of <spider-farmer-card> (
// 2575-3020, 4390-4610, 6535-6599): parameter tiles with graphs, soil probes,
// Energy Usage, Climate AI tile, device/outlet tiles (from ctx.devices /
// ctx.outlets), the "sections" and "unified" layouts and rearrange mode.
//
// Sub-modules: params.ts (tiles, head, energy), soil.ts, graph.ts (+graph-math),
// ai-tile.ts, reorder.ts (+order.ts), trend.ts; the cleaning badge helpers are
// shared with the Calibration tab in../../cleaning.ts.
import { html, nothing } from "lit";
import { PARAMS } from "../../../../core/constants";
import { loc } from "../../../../core/i18n";
import type { TileOrder } from "../../../../core/settings/codecs";
import type { OverviewApi, TabModule, TileItem } from "../../api";
import type { TentContext } from "../../context";
import type { SoilMetric } from "../../model";
import { renderAiTile } from "./ai-tile";
import { Graphs } from "./graph";
import { applyOrder, unifiedOrder, type Sec } from "./order";
import {
  energyTile, hasEnergyTile, paramEid, POWER_METRICS, powerMetricLabel, renderParam, renderParamsHead,
} from "./params";
import { hasPop, Reorder } from "./reorder";
import {
  renderSoilAllTable, renderSoilGraph, renderSoilPop, SOIL_METRICS, soilSensorPop, soilSensorTile,
  soilSplitPop, soilSplitTile, soilStatsTile,
} from "./soil";
import { TrendRecorder } from "./trend";
import type { OverviewState, OverviewView } from "./view";


interface Natural { params: TileItem[]; devices: TileItem[]; outlets: TileItem[]; energy: TileItem | null }

/** undefined for an empty expansion. */
const nz = (v: unknown): unknown => (v !== nothing ? v : undefined);
const ids = (a: TileItem[]) => a.map((t) => t.id);

export class OverviewTab implements TabModule, OverviewApi, OverviewView {
  readonly st: OverviewState = {
    paramOpen: null, soilOpen: null, soilGraphOpen: null, soilAllOpen: false,
    soilTileGraph: null, soilTileMetric: "temperature", aiTileOpen: false,
  };
  readonly graphs: Graphs;
  readonly trends = new TrendRecorder();
  private readonly reorder: Reorder;

  constructor(readonly ctx: TentContext) {
    this.graphs = new Graphs(ctx);
    this.reorder = new Reorder(ctx, () => this.presentTileIds());
  }

  get reorderMode(): boolean {
    return this.reorder.active;
  }

 // ── lifecycle ──────────────────────────────────────────────────────────
  willUpdate(hassChanged: boolean): void {
    this.graphs.beginRender();
    if (hassChanged) this.recordTrends();
  }
  updated(): void {
    this.graphs.sync();
    this.reorder.restoreFocus();
  }
  disconnected(): void {
    this.graphs.stop();
  }

 /** Sample every parameter reading for the trend arrows. */
  private recordTrends(): void {
    const states = this.ctx.hass?.states;
    if (!states || !this.ctx.panel) return;
    const now = Date.now();
    for (const [suffix] of PARAMS) {
      const eid = paramEid(this.ctx, suffix);
      const e = states[eid];
      if (e) this.trends.record(eid, parseFloat(e.state), now);
    }
  }

 // ── state ──────────────────────────────────────────────────────────────
  set<K extends keyof OverviewState>(key: K, value: OverviewState[K]): void {
    this.st[key] = value;
    this.ctx.requestUpdate();
  }
  toggleParamGraph(suffix: string): void {
    this.st.paramOpen = this.st.paramOpen === suffix ? null : suffix;
    this.graphs.resetCursor();
    this.ctx.requestUpdate();
  }
  toggleSoilGraph(metric: SoilMetric): void {
    this.st.soilGraphOpen = this.st.soilGraphOpen === metric ? null : metric;
    this.graphs.resetCursor();
    this.ctx.requestUpdate();
  }
  toggleSoilTileGraph(key: string): void {
    this.st.soilTileGraph = this.st.soilTileGraph === key ? null : key;
    this.graphs.resetCursor();
    this.ctx.requestUpdate();
  }
  private setPowerMetric(key: string): void {
    if (key === this.ctx.options.get("powerMetric")) return;
    this.graphs.resetCursor();
    void this.ctx.options.set("powerMetric", key);
  }

 // ── API ────────────────────────────────────────────────────────────────
  /** Settings → Layout → "Rearrange / Hide Tiles": seed the draft from the showing order. */
  enterReorder(): void {
    if (this.ctx.model.outletOnly()) return;
    const nat = this.natural();
    const order = this.ctx.options.get("tileOrder");
    const same = (x: string) => x;
    this.reorder.enter({
      params: applyOrder(ids(nat.params), same, order.params),
      devices: applyOrder(ids(nat.devices), same, order.devices),
      outlets: applyOrder(ids(nat.outlets), same, order.outlets),
 // Seeded from the same pinned ordering the unified panel renders.
      all: ids(unifiedOrder(this.unifiedNatural(nat), order.all)),
    });
    this.ctx.setTab("overview");
  }

  /** Energy Usage section (outlet-only strips show it on the Outlets tab). */
  renderEnergySection(): unknown {
    if (!hasEnergyTile(this.ctx)) return nothing;
    return html`
      <div class="section-label">${loc("Energy Usage")}</div>
      <div class="grid">${energyTile(this)}</div>
      ${this.st.paramOpen === "power" ? this.powerGraph() : nothing}`;
  }

  /** Single-line graph of any sensor (device level graphs); `label` is display text. */
  renderSensorGraph(src: { eid: string; label: string; onClose: () => void }): unknown {
    return this.graphs.renderLine({ eid: src.eid, label: src.label, onClose: src.onClose });
  }

 // ── tiles ──────────────────────────────────────────────────────────────
  /** The open param graph (PARAMS label, or the Power metric). */
  private paramGraph(suffix: string): unknown {
    if (suffix === "power") return this.powerGraph();
    const p = PARAMS.find((x) => x[0] === suffix);
    return this.graphs.renderLine({
      eid: paramEid(this.ctx, suffix),
      label: p ? loc(p[1]) : suffix.charAt(0).toUpperCase() + suffix.slice(1),
      suffix,
      onClose: () => { this.st.paramOpen = null; },
    });
  }

  private powerGraph(): unknown {
    const pm = this.ctx.options.get("powerMetric");
    const key = (POWER_METRICS as readonly string[]).includes(pm) ? pm : "power";
    return this.graphs.renderLine({
      eid: paramEid(this.ctx, key),
      label: powerMetricLabel(key),
      suffix: "power",
      onClose: () => { this.st.paramOpen = null; },
      picker: {
        options: POWER_METRICS.map((k) => ({ key: k, label: powerMetricLabel(k) })),
        current: pm,
        onPick: (k) => this.setPowerMetric(k),
      },
    });
  }

  /** Under a param tile: its graph and, for a soil average, the probe graph / breakdown. */
  private paramPop(suffix: string): unknown {
    const parts: unknown[] = [];
    if (this.st.paramOpen === suffix) parts.push(this.paramGraph(suffix));
    if (suffix.startsWith("soil_avg_")) {
      const metric = suffix.slice("soil_avg_".length) as SoilMetric;
      if (this.st.soilGraphOpen === metric) parts.push(renderSoilGraph(this, metric));
      if (this.st.soilOpen === metric) {
        const sp = renderSoilPop(this);
        if (sp !== nothing) parts.push(sp);
      }
    }
    return parts.length ? html`${parts}` : undefined;
  }

  /** Overview tiles in default order with stable ids (before any saved order). */
  private natural(): Natural {
    const ctx = this.ctx;
    const o = ctx.options;
    const soilMode = o.get("soilMode");
    const soilKeep = o.get("soilKeep");
    const showAvg = soilMode === "avg" || soilKeep === "keep";
    const showStats = soilMode === "avg" || soilKeep === "keep" || soilKeep === "stats";
    const params: TileItem[] = [];
    for (const p of PARAMS) {
      if (p[0].startsWith("soil_avg_") && !showAvg) continue;
      const tpl = renderParam(this, p);
      if (tpl !== nothing) params.push({ id: p[0], tpl, pop: this.paramPop(p[0]) });
    }
    if (soilMode === "sensor") {
      for (const slot of ctx.model.soilProbeSlots())
        params.push({ id: `soil_sensor_${slot}`, tpl: soilSensorTile(this, slot), pop: nz(soilSensorPop(this, slot)) });
    } else if (soilMode === "split") {
      for (const slot of ctx.model.soilProbeSlots()) {
        for (const m of SOIL_METRICS) {
          const t = soilSplitTile(this, slot, m);
          if (t !== nothing) params.push({ id: `soil_${slot}_${m.key}`, tpl: t, pop: nz(soilSplitPop(this, slot, m.key)) });
        }
      }
    }
    if (showStats) {
      const soil = soilStatsTile(this);
      if (soil !== nothing) params.push({ id: "soil_stats", tpl: soil, pop: nz(renderSoilAllTable(this)) });
    }
    const energy: TileItem | null = hasEnergyTile(ctx)
      ? { id: "energy", tpl: energyTile(this), pop: this.st.paramOpen === "power" ? nz(this.powerGraph()) : undefined }
      : null;
    return { params, devices: ctx.devices.tileItems(), outlets: ctx.outlets.tileItems(), energy };
  }

  /** Unified panel: quick rows (when enabled) on top, then sensors, energy, devices, outlets. */
  private unifiedNatural(nat: Natural): TileItem[] {
    const ctx = this.ctx;
    const o = ctx.options;
    const items: TileItem[] = [];
    if (o.get("unifiedDeviceQuick")) {
      const q = ctx.devices.renderQuickRow(true);
      if (q !== nothing) items.push({ id: "quickrow:devices", tpl: q, full: true });
    }
    if (o.get("unifiedOutletQuick")) {
      for (const slot of ctx.model.outletSlots()) {
        const q = ctx.outlets.renderQuickRow(slot, true);
        if (q !== nothing) items.push({ id: `quickrow:${slot}`, tpl: q, full: true });
      }
    }
    items.push(...nat.params, ...(nat.energy ? [nat.energy] : []), ...nat.devices, ...nat.outlets);
    return items;
  }

  /** Present ids per section and of the unified panel, natural order (Reset). */
  private presentTileIds(): TileOrder {
    const n = this.natural();
    return { params: ids(n.params), devices: ids(n.devices), outlets: ids(n.outlets), all: ids(this.unifiedNatural(n)) };
  }

  /** Every tile once (sections + unified extras), for the Hidden tray. */
  private trayTiles(nat: Natural, unified: TileItem[]): TileItem[] {
    const seen = new Set<string>();
    const all: TileItem[] = [];
    const add = (t: TileItem) => { if (!seen.has(t.id)) { seen.add(t.id); all.push(t); } };
    nat.params.forEach(add);
    nat.devices.forEach(add);
    nat.outlets.forEach(add);
    if (nat.energy) add(nat.energy);
    unified.forEach(add);
    return all;
  }

 // ── render ─────────────────────────────────────────────────────────────
  render(): unknown {
    const ctx = this.ctx;
    const o = ctx.options;
    const ro = this.reorder.active;
    const rd = this.reorder;
    const nat = this.natural();
    const unifiedItems = this.unifiedNatural(nat);
    const vis = (arr: TileItem[]) => arr.filter((t) => !rd.isHidden(t.id));
    const sorted = (sec: Exclude<Sec, "all">) => vis(applyOrder(nat[sec], (t) => t.id, rd.order(sec)));
    const tray = ro ? rd.renderTray(this.trayTiles(nat, unifiedItems)) : nothing;

    if (o.get("layoutMode") === "unified") {
      const merged = vis(unifiedOrder(unifiedItems, rd.order("all")));
      return html`
        ${ro ? rd.renderBar() : nothing}
        ${merged.length ? rd.renderGrid("all", merged) : nothing}
        ${o.get("showAiTile") ? renderAiTile(this) : nothing}
        ${tray}`;
    }

    const params = sorted("params");
    const devices = sorted("devices");
    const outlets = sorted("outlets");
    const showOutlets = (o.get("outletsOnOverview") || o.get("outletQuickOverview")) && ctx.model.hasOutlets();
    const energy = nat.energy && !rd.isHidden("energy") ? nat.energy : null;
    return html`
      ${ro ? rd.renderBar() : nothing}
      ${params.length ? html`${renderParamsHead(ctx)}${rd.renderGrid("params", params)}` : nothing}
      ${o.get("showAiTile") ? renderAiTile(this) : nothing}
      ${energy
        ? html`<div class="section-label">${loc("Energy Usage")}</div>
            <div class="grid">${ro ? html`<div class="rwrap">${rd.hideBtn("energy", false)}${energy.tpl}</div>` : energy.tpl}</div>
            ${!ro && hasPop(energy.pop) ? energy.pop : nothing}`
        : nothing}
      ${devices.length
        ? html`<div class="section-label">${loc("Devices")}</div>
            ${ro ? nothing : ctx.devices.renderQuickRow()}
            ${rd.renderGrid("devices", devices)}`
        : nothing}
      ${showOutlets
        ? html`<div class="section-label">${loc("Outlets")}</div>
            ${o.get("outletQuickOverview") && !ro ? ctx.model.outletSlots().map((sl) => ctx.outlets.renderQuickRow(sl)) : nothing}
            ${o.get("outletsOnOverview") ? rd.renderGrid("outlets", outlets) : nothing}`
        : nothing}
      ${tray}`;
  }
}
