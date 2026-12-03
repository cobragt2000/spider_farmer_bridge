// Soil probes on the Overview: per-probe
// breakdown under a soil-average tile, the "All Soil Stats" tile + table, and
// the per-sensor ("sensor") and per-metric ("split") tiles with their graphs.
// Probe names come from ctx.model (German sensor names handled there).
import { html, nothing } from "lit";
import { ALARM_HI, ALARM_HI_BG, PARAMS, tint, type ColorMode } from "../../../../core/constants";
import { isUnavailable } from "../../../../core/hass";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import type { SoilMetric } from "../../model";
import { bandInfo } from "./graph-math";
import { displayValue, paramEid } from "./params";
import type { OverviewView } from "./view";

export interface SoilMetricInfo { key: SoilMetric; icon: string; ck: string }

/** The three soil metrics: icon and alarm key (short label via soilShort()). */
export const SOIL_METRICS: SoilMetricInfo[] = [
  { key: "temperature", icon: "mdi:thermometer", ck: "tempSoil" },
  { key: "moisture", icon: "mdi:water", ck: "humiSoil" },
  { key: "ec", icon: "mdi:flash", ck: "ECSoil" },
];

/** Short metric label (translated): Temp / Moisture / EC. */
export function soilShort(metric: SoilMetric): string {
  return metric === "temperature" ? loc("Temp") : metric === "moisture" ? loc("Moisture") : loc("EC");
}

/** Alarm key of a soil metric. */
export const soilAlarmKey = (metric: SoilMetric): string =>
  metric === "temperature" ? "tempSoil" : metric === "moisture" ? "humiSoil" : "ECSoil";

/** The soil-average tile's label (English, from PARAMS): "Soil Temp" / "Moisture" / "Soil EC". */
export function soilMetricLabel(metric: SoilMetric): string {
  const suffix = `soil_avg_${metric}`;
  return PARAMS.find((p) => p[0] === suffix)?.[1] ?? metric.charAt(0).toUpperCase() + metric.slice(1);
}

const offStyle = `background:${ALARM_HI_BG};box-shadow:inset 0 0 0 1px ${ALARM_HI}`;

// ── soil-average breakdown + multi-line graph ────────────────────────────
export function renderSoilPop(ov: OverviewView): unknown {
  const { ctx, st } = ov;
  const metric = st.soilOpen;
  if (!metric) return nothing;
  const rows = ctx.model.soilProbeRows(metric);
  if (!rows.length) return nothing;
  const close = () => ov.set("soilOpen", null);
  return html`
      <div class="soil-pop">
        <div class="soil-pop-head sph-tc">
          <span>${loc("{label} · By Probe", { label: loc(soilMetricLabel(metric)) })}</span>
          <ha-icon icon="mdi:close" role="button" tabindex="0" aria-label=${loc("Close")}
            @click=${close} @keydown=${onKeyActivate(close)}></ha-icon>
        </div>
        ${rows.map(({ name, eid }) => {
          const e = ctx.r.get(eid);
          if (!e) return nothing;
          const off = isUnavailable(e);
          const unit = String(e.attributes.unit_of_measurement || "");
          const val = displayValue(ctx, e, unit);
          const rc = off ? null : ctx.targets.readingColor(soilAlarmKey(metric), e.state);
          return html`
            <div class="soil-pop-row ${off ? "offline" : ""}">
              <span class="spn">${name}</span>
              <span class="spv" style=${rc ? `color:${rc.color}` : nothing}>${off
                ? loc("Offline")
                : html`${val}<span class="unit">${unit}</span>`}</span>
            </div>`;
        })}
      </div>`;
}

export function renderSoilGraph(ov: OverviewView, metric: SoilMetric): unknown {
  const { ctx } = ov;
  const suffix = `soil_avg_${metric}`;
  const avgEid = paramEid(ctx, suffix);
  return ov.graphs.renderSoil({
    key: `soil:${metric}`,
    label: loc(soilMetricLabel(metric)),
    unit: String(ctx.r.get(avgEid)?.attributes.unit_of_measurement || ""),
    probes: ctx.model.soilProbeRows(metric).map((r) => ({ name: r.name, eid: r.eid })),
    avgEid,
    band: bandInfo(ctx.targets.metricBand(suffix)),
    onClose: () => ov.set("soilGraphOpen", null),
  });
}

// ── All Soil Stats ───────────────────────────────────────────────────────
export function soilStatsTile(ov: OverviewView): unknown {
  const { ctx, st } = ov;
  const slots = ctx.model.soilProbeSlots();
  if (slots.length < 2) return nothing;
  const open = st.soilAllOpen;
  const accent = ctx.accent();
  const offline = slots.filter((s) => ctx.model.probeOffline(s)).length;
  const tileStyle = offline ? offStyle : open ? `box-shadow:inset 0 0 0 1px ${accent}` : "";
  const valText = offline ? loc("{n} offline", { n: offline }) : loc("{n} probes", { n: slots.length });
  const act = () => { if (!ov.reorderMode) ov.set("soilAllOpen", !open); };
  return html`
      <div class="tile clickable ${open ? "active" : ""}" style=${tileStyle || nothing}
        role="button" tabindex=${ov.reorderMode ? nothing : "0"} aria-expanded=${open ? "true" : "false"}
        @click=${act} @keydown=${onKeyActivate(act)}>
        <div class="tile-label">${loc("All Soil Stats")}
          <ha-icon class="tile-more"
            icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
        </div>
        <ha-icon icon="mdi:sprout" style="color:${offline ? ALARM_HI : accent}"></ha-icon>
        <div class="tile-val" style=${offline ? `color:${ALARM_HI}` : nothing}>${valText}</div>
      </div>`;
}

/** "21.2 °C", "—" when unknown/unavailable. */
function soilCellValue(ov: OverviewView, slot: string, metric: SoilMetric): string {
  const { ctx } = ov;
  const e = ctx.r.get(ids.soil(ctx.panel, slot, metric));
  if (!e || isUnavailable(e)) return "—";
  return ctx.hass?.formatEntityState ? ctx.hass.formatEntityState(e) : `${e.state}${e.attributes.unit_of_measurement ?? ""}`;
}

/** Text colour of a table value ("" when nothing applies or the probe is offline). */
function soilCellStyle(ov: OverviewView, slot: string, metric: SoilMetric): string {
  const { ctx } = ov;
  const e = ctx.r.get(ids.soil(ctx.panel, slot, metric));
  if (!e || isUnavailable(e)) return "";
  const rc = ctx.targets.readingColor(soilAlarmKey(metric), e.state);
  return rc ? `color:${rc.color}` : "";
}

export function renderSoilAllTable(ov: OverviewView): unknown {
  const { ctx, st } = ov;
  const slots = ctx.model.soilProbeSlots();
  if (slots.length < 2 || !st.soilAllOpen) return nothing;
  const cell = (slot: string, m: SoilMetric) =>
    html`<span class="sa-v" style=${soilCellStyle(ov, slot, m) || nothing}>${soilCellValue(ov, slot, m)}</span>`;
  return html`
      <div class="soil-all">
        <div class="soil-all-row soil-all-hd">
          <span class="sa-name">${loc("Probe")}</span>
          <span class="sa-v">${loc("Temp")}</span>
          <span class="sa-v">WC</span>
          <span class="sa-v">EC</span>
        </div>
        ${slots.map((slot) => html`
            <div class="soil-all-row ${ctx.model.probeOffline(slot) ? "offline" : ""}">
              <span class="sa-name">${ctx.model.probeNameForSlot(slot)}</span>
              ${cell(slot, "temperature")}
              ${cell(slot, "moisture")}
              ${cell(slot, "ec")}
            </div>`)}
      </div>`;
}

// ── per-sensor / split tiles ─────────────────────────────────────────────
interface SoilCell { val: string; unit: string; color: string | null; mode: ColorMode; off: boolean }

function soilCell(ov: OverviewView, slot: string, m: SoilMetricInfo): SoilCell {
  const { ctx } = ov;
  const e = ctx.r.get(ids.soil(ctx.panel, slot, m.key));
  if (!e) return { val: "—", unit: "", color: null, mode: "off", off: true };
  const off = isUnavailable(e);
  const unit = String(e.attributes.unit_of_measurement || "");
  const val = off ? "Offline" : displayValue(ctx, e, unit);
  const rc = off ? null : ctx.targets.readingColor(m.ck, e.state);
  return { val, unit, color: rc ? rc.color : null, mode: rc ? rc.mode : "off", off };
}

/** "sensor" mode: one tile per probe with Temp / Moisture / EC; tap for its graph. */
export function soilSensorTile(ov: OverviewView, slot: string): unknown {
  const { ctx, st } = ov;
  const name = ctx.model.probeNameForSlot(slot);
  const off = ctx.model.probeOffline(slot);
  const accent = ctx.accent();
  const gOpen = st.soilTileGraph === slot;
  const style = off ? offStyle : gOpen ? `box-shadow:inset 0 0 0 1px ${accent}` : "";
  const act = () => { if (!ov.reorderMode) ov.toggleSoilTileGraph(slot); };
  return html`
      <div class="tile clickable ${gOpen ? "active" : ""}" style=${style || nothing}
        role="button" tabindex=${ov.reorderMode ? nothing : "0"} aria-expanded=${gOpen ? "true" : "false"}
        @click=${act} @keydown=${onKeyActivate(act)}>
        <div class="tile-label"><span class="tl-name">${name}</span>
          <span class="tl-right"><ha-icon class="tile-more"
            icon=${gOpen ? "mdi:chevron-up" : "mdi:chart-line"}></ha-icon></span>
        </div>
        <div class="soil-rows">
          ${SOIL_METRICS.map((m) => {
            const c = soilCell(ov, slot, m);
            return html`<div class="sr">
              <span class="k">${soilShort(m.key)}</span>
              <span class="v" style=${off ? `color:${ALARM_HI}` : c.color ? `color:${c.color}` : nothing}>${
                c.off ? loc("Offline") : html`${c.val}<span class="unit">${c.unit}</span>`}</span>
            </div>`;
          })}
        </div>
      </div>`;
}

/** "sensor" mode graph: one probe, with a Temp / Moisture / EC picker. */
export function soilSensorPop(ov: OverviewView, slot: string): unknown {
  const { ctx, st } = ov;
  if (st.soilTileGraph !== slot) return nothing;
  const m = st.soilTileMetric;
  return ov.graphs.renderLine({
    eid: ids.soil(ctx.panel, slot, m),
    label: `${ctx.model.probeNameForSlot(slot)} · ${soilShort(m)}`,
    onClose: () => ov.set("soilTileGraph", null),
    picker: {
      options: SOIL_METRICS.map((x) => ({ key: x.key, label: soilShort(x.key) })),
      current: m,
      onPick: (k) => ov.set("soilTileMetric", k as SoilMetric),
    },
  });
}

/** "split" mode: one standard tile per probe and metric. */
export function soilSplitTile(ov: OverviewView, slot: string, m: SoilMetricInfo): unknown {
  const { ctx, st } = ov;
  if (!ctx.r.get(ids.soil(ctx.panel, slot, m.key))) return nothing;
  const key = `${slot}:${m.key}`;
  const gOpen = st.soilTileGraph === key;
  const c = soilCell(ov, slot, m);
  const accent = ctx.accent();
  let style = gOpen ? `box-shadow:inset 0 0 0 1px ${accent}` : "";
  let valStyle = "";
  if (c.off) {
    style = offStyle;
    valStyle = `color:${ALARM_HI}`;
  } else if (c.color && c.mode === "text") valStyle = `color:${c.color}`;
  else if (c.color && c.mode === "tile") style = `background:${tint(c.color)};box-shadow:inset 0 0 0 1px ${c.color}`;
  const act = () => { if (!ov.reorderMode) ov.toggleSoilTileGraph(key); };
  return html`
      <div class="tile clickable ${gOpen ? "active" : ""}" style=${style || nothing}
        role="button" tabindex=${ov.reorderMode ? nothing : "0"} aria-expanded=${gOpen ? "true" : "false"}
        @click=${act} @keydown=${onKeyActivate(act)}>
        <div class="tile-label"><span class="tl-name">${ctx.model.probeNameForSlot(slot)} ${soilShort(m.key)}</span>
          <span class="tl-right"><ha-icon class="tile-more"
            icon=${gOpen ? "mdi:chevron-up" : "mdi:chart-line"}></ha-icon></span>
        </div>
        <ha-icon icon="${m.icon}" style="color:${c.off ? ALARM_HI : accent}"></ha-icon>
        <div class="tile-val" style=${valStyle || nothing}>${
          c.off ? loc("Offline") : html`${c.val}<span class="unit">${c.unit}</span>`}</div>
      </div>`;
}

export function soilSplitPop(ov: OverviewView, slot: string, metric: SoilMetric): unknown {
  const { ctx, st } = ov;
  if (st.soilTileGraph !== `${slot}:${metric}`) return nothing;
  return ov.graphs.renderLine({
    eid: ids.soil(ctx.panel, slot, metric),
    label: `${ctx.model.probeNameForSlot(slot)} · ${soilShort(metric)}`,
    onClose: () => ov.set("soilTileGraph", null),
  });
}
