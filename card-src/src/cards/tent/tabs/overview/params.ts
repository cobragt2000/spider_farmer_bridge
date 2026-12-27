// Parameter tiles of the Overview (
// 4404-4482): value + colouring, target/range line, trend arrow, dead-zone band,
// cleaning badge, the "Parameters" head with the day/night pill and light-leak
// alert, and the Energy Usage tile.
import { html, nothing } from "lit";
import {
  ALARM_HI, ALARM_HI_BG, CYCLE_DAY, CYCLE_NIGHT, LEAK_PPFD, PARAM_ALARM, tint,
} from "../../../../core/constants";
import { isUnavailable, type HassEntity } from "../../../../core/hass";
import { ids, sfId } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import type { TentContext } from "../../context";
import type { SoilMetric } from "../../model";
import type { Band, Highlight } from "../../targets";
import { cleaningActive, cleaningLabel, cleaningRemaining } from "../../cleaning";
import { bandInfo, type BandInfo } from "./graph-math";
import type { Trend } from "./trend";
import type { OverviewView } from "./view";

/** Tiles that pause (show "--") while the air sensor self-cleans. */
const CLEANING_SUFFIXES = ["temperature", "humidity", "vpd", "leaf_vpd"];

export const paramEid = (ctx: TentContext, suffix: string): string => sfId("sensor", ctx.panel, suffix);

/** Displayed value of a reading without its unit (formatEntityState when available). */
export function displayValue(ctx: TentContext, e: HassEntity, unit: string): string {
  const h = ctx.hass;
  return h?.formatEntityState ? h.formatEntityState(e).replace(unit, "").trim() : e.state;
}

// ── target / range line ──────────────────────────────────────────────────
/** Decimals of a band readout by unit (VPD 2, EC 1, temp/%/ppm/µmol 0), else by magnitude. */
export function bandDecimals(unit: string, mid: number): number {
  const u = unit || "";
  return /kpa/i.test(u) ? 2
    : /ms\/cm/i.test(u) ? 1
    : /°|%|ppm|µmol/.test(u) ? 0
    : mid < 10 ? 2 : mid < 100 ? 1 : 0;
}

export interface SublineIn {
  showTargets: boolean;
  colorSource: string;
  target: { target: number; dead: number } | null;
  band: Band | null;
}

/** "target 26°C · ±1", "target 0.80–1.20 kPa" or "range 18–30 °C". */
export function targetSubline(i: SublineIn, suffix: string, unit: string): unknown {
  if (!i.showTargets) return nothing;
  const ti = i.target;
  if (i.colorSource !== "alarms" && ti)
    return html`<div class="tile-target">${loc("target")} ${ti.target}${unit} · ±${ti.dead}</div>`;
  const b = i.band;
  if (!b) return nothing;
  const isTarget = i.colorSource !== "alarms" || suffix === "leaf_vpd";
  const dec = bandDecimals(unit, Math.abs((b.lo + b.hi) / 2));
  return html`<div class="tile-target">${loc(isTarget ? "target" : "range")} ${b.lo.toFixed(dec)}–${b.hi.toFixed(dec)} ${unit}</div>`;
}

// ── trend arrow + dead-zone band ─────────────────────────────────────────
export function trendIcon(t: Trend | null): unknown {
  if (!t) return nothing;
  const icon = t === "up" ? "mdi:trending-up" : t === "down" ? "mdi:trending-down" : "mdi:trending-neutral";
  const col = t === "up" ? "#ff8a65" : t === "down" ? "#5db2ff" : "var(--secondary-text-color)";
  return html`<ha-icon class="tile-trend" icon=${icon} style="color:${col}"></ha-icon>`;
}

/** The band strip under a tile value, widened so the marker never clips. */
export function renderBand(b: BandInfo | null, v: number, colWarn: string, colIn: string): unknown {
  if (!b || !Number.isFinite(v)) return nothing;
  let min = b.min, max = b.max;
  const range = (max - min) || 1;
  if (v < min) min = v - range * 0.06;
  if (v > max) max = v + range * 0.06;
  const pc = (x: number) => Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100));
  return html`<div class="tile-band">
      <div class="bz" style=${`left:${pc(b.warnLo)}%;width:${pc(b.warnHi) - pc(b.warnLo)}%;background:${tint(colWarn, 0.28)}`}></div>
      <div class="bz" style=${`left:${pc(b.bandLo)}%;width:${pc(b.bandHi) - pc(b.bandLo)}%;background:${tint(colIn, 0.42)}`}></div>
      <div class="bmark" style=${`left:${pc(v)}%`}></div>
    </div>`;
}

/** PPFD tile: the plan-driven PPFD setpoint while a plan runs a light in a PPFD mode. */
function ppfdPlanTargetSub(ctx: TentContext): unknown {
  if (!ctx.model.planInfo().active) return nothing;
  const p = ctx.panel;
  for (const s of ["light_1", "light_2"]) {
    const lm = ctx.staging.modeOf(sfId("select", p, `${s}_mode`), "");
    if (lm !== "PPFD" && lm !== "PPFD - Plan") continue;
    const tgt = Number(ctx.r.get(sfId("number", p, `${s}_ppfd_target`))?.state);
    if (Number.isFinite(tgt) && tgt > 0) return html`<div class="tile-target">${loc("target")} ${Math.round(tgt)} µmol</div>`;
  }
  return nothing;
}

/** Highlight of a tile reading: alarm verdict first (unless targets-only), else the target verdict. */
function tileHighlight(ctx: TentContext, suffix: string, v: number): Highlight | null {
  const tg = ctx.targets;
  const src = ctx.options.get("colorSource");
  const alarmOor = src !== "targets" ? tg.outOfRange(PARAM_ALARM[suffix], tg.toLimitUnit(suffix, v)) : null;
  const useTarget = src !== "alarms" || suffix === "leaf_vpd";
  const targetOor = useTarget ? tg.targetOutOfRange(suffix, v) : null;
  return tg.colorForOor(alarmOor ?? targetOor);
}

/** One parameter tile, or nothing when its sensor does not exist. */
export function renderParam(ov: OverviewView, [suffix, label, icon]: [string, string, string]): unknown {
  const { ctx, st } = ov;
  const o = ctx.options;
  if (suffix === "leaf_vpd" && !o.get("showLeafVpd")) return nothing;
  const e = ctx.r.get(paramEid(ctx, suffix));
  if (!e) return nothing;
  const unit = String(e.attributes.unit_of_measurement || "");
 // An unavailable soil average = a probe is offline: always flagged red.
  const offline = suffix.startsWith("soil_avg_") && isUnavailable(e);
  const cleaning = CLEANING_SUFFIXES.includes(suffix) && cleaningActive(ctx);
  const val = cleaning ? "--" : offline ? loc("Offline") : displayValue(ctx, e, unit);
  const metric = suffix.startsWith("soil_avg_") ? (suffix.slice("soil_avg_".length) as SoilMetric) : null;
 // A soil average expands to its per-probe breakdown, with two or more probes.
  const expandable = !!metric && ctx.model.soilProbeRows(metric).length > 1;
  const open = expandable && st.soilOpen === metric;
  const graphOpen = st.paramOpen === suffix;
  const sgOpen = !!metric && st.soilGraphOpen === metric;
  const v = parseFloat(e.state);
  const rc = offline || cleaning || !Number.isFinite(v) ? null : tileHighlight(ctx, suffix, v);
  const graphable = !offline && !expandable;
  const accent = ctx.accent();
  let tileStyle = open || graphOpen || sgOpen ? `box-shadow:inset 0 0 0 1px ${accent}` : "";
  let valStyle = "";
  if (offline) {
    tileStyle = `background:${ALARM_HI_BG};box-shadow:inset 0 0 0 1px ${ALARM_HI}`;
    valStyle = `color:${ALARM_HI}`;
  } else if (rc && rc.mode === "text") {
    valStyle = `color:${rc.color}`;
  } else if (rc && rc.mode === "tile") {
    tileStyle = `background:${tint(rc.color)};box-shadow:inset 0 0 0 1px ${rc.color}`;
  }
  const clickable = expandable || graphable;
  const act = expandable && metric
    ? () => { if (!ov.reorderMode) ov.set("soilOpen", open ? null : metric); }
    : graphable ? () => { if (!ov.reorderMode) ov.toggleParamGraph(suffix); } : undefined;
  const soilGraph = (ev: Event) => {
    ev.stopPropagation();
    if (metric && !ov.reorderMode) ov.toggleSoilGraph(metric);
  };
  const band = o.get("showBand") ? bandInfo(ctx.targets.metricBand(suffix)) : null;
  return html`
      <div class="tile ${clickable ? "clickable" : ""} ${open || graphOpen || sgOpen ? "active" : ""}"
        style=${tileStyle || nothing}
        role=${clickable ? "button" : nothing}
        tabindex=${clickable && !ov.reorderMode ? "0" : nothing}
        aria-expanded=${clickable ? (open || graphOpen ? "true" : "false") : nothing}
        @click=${act}
        @keydown=${act ? onKeyActivate(act) : undefined}>
        <div class="tile-label">
          <span class="tl-name">${loc(label)}</span>
          <span class="tl-right">
            ${cleaning ? html`<ha-icon icon="mdi:broom" title=${loc("Sensor cleaning")}
              style="--mdc-icon-size:15px;color:var(--warning-color,#ff9800)"></ha-icon>` : nothing}
            ${o.get("showTrend") ? trendIcon(ov.trends.trend(paramEid(ctx, suffix))) : nothing}
            ${expandable && metric
              ? html`<ha-icon class="tile-more soil-graph-btn"
                  icon="mdi:chart-line" title=${loc("History graph")}
                  role="button" aria-label=${loc("History graph")}
                  tabindex=${ov.reorderMode ? nothing : "0"} aria-expanded=${sgOpen ? "true" : "false"}
                  style=${sgOpen ? `color:${accent}` : nothing}
                  @click=${soilGraph} @keydown=${onKeyActivate(soilGraph)}></ha-icon>`
              : nothing}
            ${expandable
              ? html`<ha-icon class="tile-more"
                  icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>`
              : graphable
              ? html`<ha-icon class="tile-more"
                  icon=${graphOpen ? "mdi:chevron-up" : "mdi:chart-line"}></ha-icon>`
              : nothing}
          </span>
        </div>
        <ha-icon icon="${icon}" style="color:${accent}"></ha-icon>
        <div class="tile-val" style=${valStyle || nothing}>${val}${
          offline || cleaning ? nothing : html`<span class="unit">${unit}</span>`}</div>
        ${cleaning
          ? html`<div class="tile-target" style="color:var(--warning-color,#ff9800)">${cleaningLabel(ctx)}${
              cleaningRemaining(ctx) ? " · " + cleaningRemaining(ctx) : ""}</div>`
          : offline ? nothing : targetSubline({
              showTargets: o.get("showTargets"), colorSource: o.get("colorSource"),
              target: ctx.targets.targetInfo(suffix), band: ctx.targets.metricBand(suffix),
            }, suffix, unit)}
        ${!offline && !cleaning && suffix === "ppfd" ? ppfdPlanTargetSub(ctx) : nothing}
        ${offline || cleaning || !o.get("showBand") ? nothing : renderBand(band, v, o.get("colWarn"), o.get("colIn"))}
      </div>`;
}

// ── "Parameters" head ────────────────────────────────────────────────────
/** Light while the schedule says dark: PPFD over the floor, else the daytime light sensor. */
export function lightLeak(ctx: TentContext): { on: boolean; text: string } {
  if (ctx.targets.cycleIsDay() !== false) return { on: false, text: "" };
  const p = ctx.panel;
  const ppfd = ctx.r.get(ids.ppfd(p));
  if (ppfd) {
    const v = Number(ppfd.state);
    return Number.isFinite(v) && v > LEAK_PPFD
      ? { on: true, text: loc("Light detected · {ppfd} µmol", { ppfd: Math.round(v) }) }
      : { on: false, text: "" };
  }
  const ls = ctx.r.get(sfId("binary_sensor", p, "daytime_light_sensor"));
  return ls && ls.state === "on" ? { on: true, text: loc("Light detected") } : { on: false, text: "" };
}

export function renderParamsHead(ctx: TentContext): unknown {
  const isDay = ctx.targets.cycleIsDay();
  const leak = lightLeak(ctx);
  const badge = isDay === null
    ? nothing
    : html`<span class="cycle-badge"
          style="color:${isDay ? CYCLE_DAY : CYCLE_NIGHT};background:${
            isDay ? "rgba(224,168,58,0.14)" : "rgba(143,155,212,0.16)"}">
          <ha-icon icon=${isDay ? "mdi:white-balance-sunny" : "mdi:weather-night"}></ha-icon>${
          isDay ? loc("Day Cycle") : loc("Night Cycle")}</span>`;
  return html`
      <div class="params-head">
        <span class="ph-label">${loc("Parameters")}</span>
        <span class="ph-mid">${leak.on
          ? html`<span class="leak-badge" role="status">
              <ha-icon icon="mdi:alert"></ha-icon>${leak.text}</span>`
          : nothing}</span>
        ${badge}
      </div>`;
}

// ── Energy Usage (metered plugs, S-Station) ──────────────────────────────
export function hasEnergyTile(ctx: TentContext): boolean {
  return !ctx.options.get("hideEnergyTile") && !!ctx.r.get(ids.power(ctx.panel));
}

export function energyTile(ov: OverviewView): unknown {
  const { ctx } = ov;
  const fmt = (suffix: string, unit: string, dec: number) => {
    const e = ctx.r.get(paramEid(ctx, suffix));
    const v = e ? Number(e.state) : NaN;
    return Number.isFinite(v) ? `${v.toFixed(dec)}${unit}` : "–";
  };
  const open = ov.st.paramOpen === "power";
  const accent = ctx.accent();
  const act = () => { if (!ov.reorderMode) ov.toggleParamGraph("power"); };
  return html`
      <div class="tile clickable ${open ? "active" : ""}"
        style=${open ? `box-shadow:inset 0 0 0 1px ${accent}` : nothing}
        role="button" tabindex=${ov.reorderMode ? nothing : "0"} aria-expanded=${open ? "true" : "false"}
        @click=${act} @keydown=${onKeyActivate(act)}>
        <div class="tile-label">
          <span class="tl-name">${loc("Power")}</span>
          <span class="tl-right">
            <ha-icon class="tile-more"
              icon=${open ? "mdi:chevron-up" : "mdi:chart-line"}></ha-icon>
          </span>
        </div>
        <ha-icon icon="mdi:flash" style="color:${accent}"></ha-icon>
        <div class="tile-val">${fmt("power", "", 0)}<span class="unit">W</span></div>
        <div class="tile-target">${fmt("voltage", " V", 0)} · ${fmt("current", " A", 2)}</div>
        <div class="tile-target">${fmt("energy", " kWh", 2)}</div>
      </div>`;
}

/** Power graph metrics (power_metric). */
export const POWER_METRICS = ["power", "voltage", "current", "energy"] as const;
export function powerMetricLabel(key: string): string {
  return key === "voltage" ? loc("Volts") : key === "current" ? loc("Amps") : key === "energy" ? loc("kWh") : loc("Watts");
}
