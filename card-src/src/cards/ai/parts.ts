// Building blocks of the AI card's Overview (
// 14239-14259): gauge, gain bar, intake comparison, ventilation row, forecast
// chip/note, switch-on responses, live indicator, zone badge.
import { html, nothing, svg } from "lit";
import { isUnavailable, type HassEntity } from "../../core/hass";
import { loc } from "../../core/i18n";
import { locHtml } from "../../ui/i18n-html";
import type { AiContext } from "./context";
import {
  confColor, fmtClock, metricLabel, type AiAttributes, type AiForecast, type AiModel, type AiZone,
} from "./model";

/** Gauge tooltip: the per-metric scores the overall confidence is the mean of. */
export function confidencePartsText(parts: AiAttributes["confidence_parts"]): string {
  if (!parts || typeof parts !== "object") return "";
  return Object.entries(parts).filter(([, p]) => p && typeof p.score === "number")
    .map(([mk, p]) => `${loc(metricLabel(mk))} ${Math.round(p.score * 100)}%${p.source === "thermal" ? ` (${loc("heat model")})` : ""}`)
    .join("\n");
}

/** SVG semicircle gauge of the overall confidence (`tip`: optional tooltip). */
export function gauge(pct: number, tip = ""): unknown {
  const v = Math.max(0, Math.min(100, pct));
  const R = 70, CX = 90, CY = 90, W = 16;
  const ang = Math.PI * (1 - v / 100);
  const x = CX + R * Math.cos(ang), y = CY - R * Math.sin(ang);
  const arc = (a0: number, a1: number) =>
    `M ${CX + R * Math.cos(a0)} ${CY - R * Math.sin(a0)} A ${R} ${R} 0 0 1 ${CX + R * Math.cos(a1)} ${CY - R * Math.sin(a1)}`;
  const col = confColor(v);
  return html`<svg viewBox="0 0 180 104" class="gauge" role="img" aria-label=${loc("AI learning confidence {pct}%", { pct: v.toFixed(0) })}>
      ${tip ? svg`<title>${tip}</title>` : nothing}<path d=${arc(Math.PI, 0)} stroke="var(--divider-color,#333)" stroke-width=${W} fill="none" stroke-linecap="round"></path>
      <path d=${arc(Math.PI, ang)} stroke=${col} stroke-width=${W} fill="none" stroke-linecap="round"></path>
      <circle cx=${x} cy=${y} r="7" fill=${col} stroke="var(--card-background-color,#111)" stroke-width="2"></circle>
      <text x="90" y="78" text-anchor="middle" class="g-val">${v.toFixed(0)}<tspan class="g-pct">%</tspan></text>
      <text x="90" y="98" text-anchor="middle" class="g-sub">${loc("learning confidence")}</text>
    </svg>`;
}

/**
 * A device gain as a centre-anchored diverging bar (− left / + right). A gain
 * that rounds to 0.000, or one in a physically impossible direction (neutral),
 * shows only the centre line.
 */
export function gainBar(g: number, max: number, neutral = false): unknown {
  if (neutral || Math.abs(g) < 5e-4) return html`<span class="gb"><span class="gb-mid"></span></span>`;
  const frac = max > 0 ? Math.max(-1, Math.min(1, g / max)) : 0;
  const pct = Math.abs(frac) * 50;
  const pos = g >= 0;
  const col = pos ? "#d1495b" : "#3a86ff";
  return html`<span class="gb">
      <span class="gb-mid"></span>
      <span class="gb-fill" style="left:${pos ? 50 : 50 - pct}%;width:${pct}%;background:${col}"></span>
    </span>`;
}

const reading = (s: HassEntity | undefined) => {
  const v = s ? parseFloat(s.state) : NaN;
  return { ok: Number.isFinite(v), v, unit: String(s?.attributes.unit_of_measurement || "") };
};

/**
 * Live intake-vs-tent comparison (only with an intake sensor configured). The
 * delta is intake − tent (negative = cooler/drier intake).
 */
export function intakeCompare(ctx: AiContext): unknown {
  const at = ctx.options.get("ambientTemp");
  const ah = ctx.options.get("ambientHumidity");
  if (!at && !ah) return nothing;
  if (!ctx.hass) return nothing;
  const row = (label: string, tent: HassEntity | undefined, ambEid: string, icon: string) => {
    const t = reading(tent), a = reading(ambEid ? ctx.r.get(ambEid) : undefined);
    if (!a.ok) return nothing;
    const unit = t.unit || a.unit || "";
    const d = t.ok ? a.v - t.v : NaN;
    const dcls = Number.isFinite(d) ? (d > 0 ? "up" : d < 0 ? "dn" : "") : "";
    return html`<div class="ic-row">
        <ha-icon icon=${icon}></ha-icon><span class="ic-l">${label}</span>
        <span class="ic-v">${a.v.toFixed(1) + unit}</span>
        <ha-icon class="ic-arrow" icon="mdi:arrow-right"></ha-icon>
        <span class="ic-v">${t.ok ? t.v.toFixed(1) + unit : "—"}</span>
        ${Number.isFinite(d) ? html`<span class="ic-d ${dcls}">${d > 0 ? "+" : ""}${d.toFixed(1)}${unit}</span>` : nothing}
      </div>`;
  };
  return html`<div class="intake" title=${loc("Intake (lung-room/outside) air → tent reading, and the gap the blower works across")}>
      <div class="ic-h">${loc("Intake air → Tent")}</div>
      ${at ? row(loc("Temp"), ctx.tentReading("temperature"), at, "mdi:thermometer") : nothing}
      ${ah ? row(loc("Humidity"), ctx.tentReading("humidity"), ah, "mdi:water-percent") : nothing}
    </div>`;
}

/** Current intake − tent gap for a metric (the air the blower pulls in). */
export function ventGap(ctx: AiContext, mk: string): number | null {
  if (!ctx.hass) return null;
  const ambEid = mk === "temperature" ? ctx.options.get("ambientTemp")
    : mk === "humidity" ? ctx.options.get("ambientHumidity") : "";
  if (!ambEid) return null;
  const a = parseFloat(ctx.r.get(ambEid)?.state ?? "");
  const t = parseFloat(ctx.tentReading(mk)?.state ?? "");
  return Number.isFinite(a) && Number.isFinite(t) ? a - t : null;
}

/**
 * The blower's real effect is ventilation (md.vent), not its residual gain:
 * show residual + vent × the current intake/tent gap.
 */
export function effGain(ctx: AiContext, mk: string, md: AiModel, dev: string, g: number): number {
  const vb = md.vent?.blower;
  if (dev === "blower" && typeof vb === "number") {
    const gap = ventGap(ctx, mk);
    if (gap != null) return g + vb * gap;
  }
  return g;
}

/** Ventilation line: the learned intake term at full blower with a 10-unit cooler/drier intake. */
export function ventRow(mk: string, md: AiModel): unknown {
  const vg = md.vent?.blower;
  if (typeof vg !== "number" || vg === 0) return nothing;
  const unit = mk === "humidity" ? "%/min" : "°/min";
  const refLabel = mk === "humidity" ? loc("intake 10% drier") : loc("intake 10° cooler");
  const eff = vg * 100 * -10;
  return html`<div class="gain-row" title=${loc("Intake-air exchange (learned ventilation term): the blower pulls lung-room/outside air through the tent; its effect on {metric} scales with how far the intake sits from the tent.", { metric: loc(metricLabel(mk)) })}>
      <span class="gain-dev"><ha-icon icon="mdi:weather-windy" style="--mdc-icon-size:13px;vertical-align:-2px;opacity:.75"></ha-icon> ${loc("Intake · blower")}</span>
      <span style="flex:1;text-align:right;font-size:.74em;opacity:.65;padding-right:6px">${loc("at full blower, {ref}", { ref: refLabel })}</span>
      <span class="gain-val">${eff >= 0 ? "+" : ""}${eff.toFixed(2)}${unit}</span>
    </div>`;
}

const fcVars = (f: AiForecast) => ({ h: f.horizon_min ?? 15, s: Math.round((f.skill ?? 0) * 100) });

/** Forecast self-test chip in a model header. */
export function forecastChip(f: AiForecast | undefined): unknown {
  if (!f || !f.status) return nothing;
  const col = f.status === "passed" ? "#4caf50" : f.status === "failed" ? "#e57373" : "#9e9e9e";
  const mark = f.status === "passed" ? "✓" : f.status === "failed" ? "✕" : "…";
  const title = f.status === "pending"
    ? loc("Forecast test: waiting for at least 6 hours of data")
    : loc("Forecast test ({h} min ahead): skill {s}% vs. assuming no change", fcVars(f));
  return html`<span class="chip" title=${title} style="background:${col}22;color:${col}">${mark} ${loc("forecast")}</span>`;
}

/** Forecast self-test note under a model's gains. */
export function forecastRow(f: AiForecast | undefined): unknown {
  if (!f || !f.status) return nothing;
  const v = fcVars(f);
  const txt = f.status === "passed"
    ? loc("Forecast test passed — predicts {h} min ahead better than assuming no change (skill {s}%).", v)
    : f.status === "failed"
 // a backend that publishes `horizons` takes the confidence from the skill itself (no halving)
      ? f.horizons && typeof f.horizons === "object"
        ? loc("Forecast test failed — can't yet beat assuming no change {h} min ahead (skill {s}%).", v)
        : loc("Forecast test failed — can't yet beat assuming no change {h} min ahead (skill {s}%). Learning % is halved until it passes.", v)
      : loc("Forecast test pending — needs at least 6 hours of data.");
  return html`<div class="fc-note ${f.status}">${txt}${horizonsText(f)}</div>`;
}

const pctOrDash = (v: number | null | undefined) => (typeof v === "number" ? `${Math.round(v * 100)}%` : "—");

/** " Skill 1 h 24% · 3 h 12%" when the backend publishes the longer horizons. */
export function horizonsText(f: AiForecast): string {
  const hz = f.horizons;
  if (!hz || typeof hz !== "object") return "";
  return " " + loc("Skill 1 h {a} · 3 h {b}", { a: pctOrDash(hz["60"]), b: pctOrDash(hz["180"]) });
}

/** Measured switch-on response per device for a metric (top 6 by size). */
export function stepRows(ctx: AiContext, mk: string): unknown {
  const st = ctx.attrs().steps?.[mk];
  if (!st || typeof st !== "object") return nothing;
  const unit = mk === "temperature" ? "°" : mk === "humidity" ? "%" : " kPa";
  const dp = mk === "vpd" ? 3 : 1;
  const rows = Object.entries(st)
    .sort((a, b) => Math.abs(b[1].change) - Math.abs(a[1].change)).slice(0, 6);
  if (!rows.length) return nothing;
  return html`<div class="sr-h">${loc("Switch-on response")}</div>
      ${rows.map(([dev, v]) => {
        const parts: string[] = [];
        if (v.start_min != null) parts.push(loc("starts ~{a} min", { a: v.start_min }));
        if (v.t63_min != null) parts.push(loc("63% by {b} min", { b: v.t63_min }));
        parts.push(loc("{n} switch-ons", { n: String(v.events) }));
        return html`<div class="gain-row sr-row">
          <span class="gain-dev">${ctx.devLabel(dev)}</span>
          <span class="sr-d">${parts.join(" · ")}</span>
          <span class="gain-val">${v.change >= 0 ? "+" : ""}${Number(v.change).toFixed(dp)}${unit}</span>
        </div>`;
      })}`;
}

/** "Refits hourly · last 14:05" (refit_s published by the backend). */
export function refitText(refitS: number, lastFit: number | null | undefined, hour12 = false): string {
  const every = refitS === 3600 ? loc("Refits hourly") : loc("Refits every {n} min", { n: Math.round(refitS / 60) });
  return typeof lastFit === "number" && lastFit > 0 ? `${every} · ${loc("last {time}", { time: fmtClock(lastFit, hour12) })}` : every;
}

/**
 * The models re-fit continuously (~15 s): a live indicator instead of a
 * countdown. A backend that refits on a schedule publishes refit_s: then the
 * interval and the time of the last fit.
 */
export function liveIndicator(ctx: AiContext): unknown {
  const e = ctx.entity();
  if (!e || isUnavailable(e)) return nothing;
  const a = e.attributes as AiAttributes;
  if (typeof a.refit_s === "number" && a.refit_s > 0) {
    return html`<div class="countdown" title=${typeof a.last_fit === "number" ? new Date(a.last_fit * 1000).toLocaleString() : nothing}>
      <div class="cd-main">
        <ha-icon icon="mdi:update"></ha-icon>
        <span>${refitText(a.refit_s, a.last_fit, ctx.hour12())}</span>
      </div>
    </div>`;
  }
  return html`<div class="countdown" title=${loc("Model re-fits continuously")}>
      <div class="cd-main">
        <ha-icon icon="mdi:pulse"></ha-icon>
        <span>${locHtml("Updating {live}", { live: html`<b>${loc("live")}</b>` })}</span>
      </div>
    </div>`;
}

/**
 * Zone composition: a chip per controller with its learnable-device count (the
 * sensor controller tagged) plus an external-devices chip.
 */
export function zoneBadge(zone: AiZone): unknown {
  const panels = Array.isArray(zone.panels) ? zone.panels : null;
  if (!panels) {
    return html`<div class="zone-badge"><ha-icon icon="mdi:vector-combine"></ha-icon>
        ${loc("Zone")} <b>${zone.name}</b></div>`;
  }
  const chip = (label: string, sensor: boolean) => html`<span class="zchip ${sensor ? "zsensor" : ""}">${label}</span>`;
  return html`<div class="zone-badge">
      <ha-icon icon="mdi:vector-combine"></ha-icon>
      <span class="zname">${zone.name}</span>
      ${panels.map((p) => chip(
        `${String(p.slot).toUpperCase()}${p.sensor ? ` · ${loc("sensor")}` : ""} · ${loc("{n} dev", { n: String(p.devices) })}`, !!p.sensor))}
      ${Number(zone.external) > 0 ? chip(loc("{n} external", { n: String(zone.external) }), false) : nothing}
    </div>`;
}
