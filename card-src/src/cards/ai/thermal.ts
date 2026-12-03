// Overview section "Heat model": the backend's two-store heat model of the tent
// (air + thermal mass, loss to the ambient), published as the `thermal`
// attribute of sensor.sf_<panel>_ai_confidence. Rendered only when published.
import { html, nothing } from "lit";
import { loc } from "../../core/i18n";
import type { AiContext } from "./context";
import { confColor, fmtClock, isUnsure, uncertaintyNote, type AiThermal, type AiThermalInput } from "./model";

/** Symbol of a temperature difference: K for °C, °F for °F. */
export const diffSymbol = (unit: string): string => (unit === "°F" ? "°F" : "K");

/** Signed with `dp` decimals ("+3.2", "-1.6"; a value rounding to zero is "+0.0"). */
export function signed(v: number, dp = 1): string {
  const s = v.toFixed(dp);
  if (Number(s) === 0) return `+${(0).toFixed(dp)}`;
  return v > 0 ? `+${s}` : s;
}

const pm = (se: number | null | undefined, dp = 1) => (typeof se === "number" ? ` ± ${se.toFixed(dp)}` : "");
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A temperature in the model's unit: "18.4°C". */
export const temp = (v: number, unit: string): string => `${v.toFixed(1)}${unit}`;

/** Column label of a forecast horizon in minutes: "+15 min", "+1 h", "+6 h". */
export function horizonLabel(min: string | number): string {
  const m = Number(min);
  return m < 60 ? loc("+{n} min", { n: m }) : loc("+{n} h", { n: Number((m / 60).toFixed(1)) });
}

/** Horizons (minutes) published in `forecast` or `skill`, ascending. */
export function horizons(t: AiThermal): string[] {
  const keys = new Set([...Object.keys(t.forecast || {}), ...Object.keys(t.skill || {})]);
  return [...keys].filter((k) => Number.isFinite(Number(k))).sort((a, b) => Number(a) - Number(b));
}

/** Loss to the surroundings: W/K when an input is metered in W, else K/h per K of tent–ambient gap. */
export function lossText(t: AiThermal): string | null {
  if (num(t.loss_w_per_k)) return `${t.loss_w_per_k.toFixed(1)}${pm(t.loss_w_per_k_se)} W/K`;
  if (num(t.loss_per_h)) return loc("{v} {d}/h per {d}", { v: t.loss_per_h.toFixed(2), d: diffSymbol(t.unit) });
  return null;
}

/** Tooltip of the loss row: the two time constants. */
export function tauText(t: AiThermal): string {
  const parts: string[] = [];
  if (num(t.tau_fast_min)) parts.push(loc("fast {a} min", { a: Math.round(t.tau_fast_min) }));
  if (num(t.tau_slow_h)) parts.push(loc("slow {b} h", { b: t.tau_slow_h.toFixed(1) }));
  return parts.length ? loc("Time constants: {list}", { list: parts.join(" · ") }) : "";
}

/** All heaters at their full level: the largest steady-state rise. */
export function heaterText(t: AiThermal): string | null {
  return num(t.heater_rise) ? `${signed(t.heater_rise)}${pm(t.heater_rise_se)} ${diffSymbol(t.unit)}` : null;
}

/** End-of-dark temperature with the heaters on all night / off. */
export function nightText(t: AiThermal): string | null {
  const n = t.night;
  if (!n || typeof n !== "object") return null;
  const a = num(n.with_heater) ? temp(n.with_heater, t.unit) : null;
  const b = num(n.without_heater) ? temp(n.without_heater, t.unit) : null;
  if (a && b) return loc("with heater {a} · without {b}", { a, b });
  if (a) return loc("with heater {a}", { a });
  return b;
}

/** An input's steady-state effect: "+3.2 K"; not yet significant with its error "+0.4 ± 0.6 K". */
export function riseText(inp: AiThermalInput, unit: string): string {
  if (!num(inp.rise)) return "—";
  return `${signed(inp.rise)}${isUnsure(inp.status) ? pm(inp.rise_se) : ""} ${diffSymbol(unit)}`;
}

/** The level a rise refers to: "at 47 W", "at 25 %". */
export const levelText = (inp: AiThermalInput): string =>
  loc("at {level}", { level: `${Math.round(Number(inp.level) || 0)} ${inp.unit}` });

/** Display label of an input or anomaly key (merged devices "A + B"). */
export function inputLabel(ctx: AiContext, key: string, inp?: AiThermalInput): string {
  const members = inp && Array.isArray(inp.members) && inp.members.length ? inp.members : key.split("+");
  return members.map((d) => ctx.devLabel(d)).join(" + ");
}

function anomalyChips(ctx: AiContext, t: AiThermal): unknown {
  const seen = new Set<string>();
  const chips: unknown[] = [];
  for (const an of Array.isArray(t.anomalies) ? t.anomalies : []) {
    const id = `${an.kind}|${an.device}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const device = inputLabel(ctx, an.device, t.inputs?.[an.device]);
    const txt = an.kind === "lamp_no_heat" ? loc("{device}: on, but no warming", { device })
      : an.kind === "heater_no_effect" ? loc("{device}: on, but no effect", { device }) : "";
    if (!txt) continue;
    chips.push(html`<span class="chip th-warn" title=${num(an.at) ? new Date(an.at * 1000).toLocaleString() : nothing}>${txt}</span>`);
  }
  return chips.length ? html`<div class="th-anom">${chips}</div>` : nothing;
}

const row = (k: unknown, v: string | null, title = ""): unknown => v === null ? nothing
  : html`<div class="th-row" title=${title || nothing}><span class="th-k">${k}</span><span class="th-v">${v}</span></div>`;

function forecastTable(t: AiThermal): unknown {
  const hs = horizons(t);
  if (!hs.length) return nothing;
  const d = diffSymbol(t.unit);
  const fc = t.forecast || {}, sk = t.skill || {};
  const maeTitle = (h: string) => {
    const a = t.mae?.[h], b = t.mae_persistence?.[h];
    return num(a) && num(b) ? loc("±{a} (no change ±{b})", { a: `${a.toFixed(2)} ${d}`, b: `${b.toFixed(2)} ${d}` }) : nothing;
  };
  return html`<div class="th-fc" style="grid-template-columns:auto repeat(${hs.length},1fr)">
      <span></span>${hs.map((h) => html`<span class="th-fh">${horizonLabel(h)}</span>`)}
      <span class="th-k">${loc("Forecast")}</span>${hs.map((h) => html`<span>${num(fc[h]) ? temp(fc[h] as number, t.unit) : "—"}</span>`)}
      <span class="th-k">${loc("Forecast skill")}</span>${hs.map((h) => html`<span title=${maeTitle(h)}>${num(sk[h]) ? `${Math.round((sk[h] as number) * 100)}%` : "—"}</span>`)}
    </div>`;
}

function inputRows(ctx: AiContext, t: AiThermal): unknown {
  const entries = Object.entries(t.inputs && typeof t.inputs === "object" ? t.inputs : {}).filter(([, i]) => i && typeof i === "object");
  const active = entries.filter(([, i]) => i.status !== "inactive");
  const inactive = entries.filter(([, i]) => i.status === "inactive");
  const d = diffSymbol(t.unit);
  return html`${active.map(([key, inp]) => {
      const unsure = isUnsure(inp.status);
      const note = num(inp.rise) ? uncertaintyNote(signed(inp.rise), inp.rise_se, inp.status, 1, ` ${d}`) : "";
      const title = [note, num(inp.switches) ? loc("{n} switchings", { n: inp.switches }) : ""].filter(Boolean).join(" · ");
      return html`<div class=${unsure ? "gain-row th-in unsure" : "gain-row th-in"} title=${title || nothing}>
        <span class="gain-dev">${inputLabel(ctx, key, inp)}</span>
        <span class="sr-d">${levelText(inp)}</span>
        <span class="gain-val">${riseText(inp, t.unit)}</span>
      </div>`;
    })}
    ${inactive.length ? html`<div class="th-sub th-inact">${loc("Too few switchings: {list}", { list: inactive.map(([k, i]) => inputLabel(ctx, k, i)).join(", ") })}</div>` : nothing}`;
}

function pendingReason(reason: string | undefined): string {
  return reason === "no_data" ? loc("No data yet")
    : reason === "short" ? loc("Too few days of data yet")
      : reason === "no_inputs" ? loc("No usable devices yet") : reason || "";
}

/** The "Heat model" section (after the response models, before the cross-coupling grid). */
export function thermalSection(ctx: AiContext, t: AiThermal): unknown {
  const days = num(t.days) ? `${t.days.toFixed(1)} ${loc("days")}` : "";
  if (t.status !== "ok") {
    return html`<div class="sec-h">${loc("Heat model")}</div>
      <div class="note th-pending" title=${pendingReason(t.reason) || nothing}>${loc("Collecting data")}${days ? ` · ${days}` : ""}</div>`;
  }
  const conf = num(t.confidence) ? t.confidence : 0;
  const col = confColor(conf);
  const night = nightText(t);
  return html`<div class="sec-h">${loc("Heat model")}
        <span class="chip" style="background:${col}22;color:${col}">${loc("{pct}% conf", { pct: conf.toFixed(0) })}</span>
        ${days ? html`<span class="sec-sub">${days}</span>` : nothing}</div>
      <div class="model th">
        ${anomalyChips(ctx, t)}
        ${row(loc("Loss to the surroundings"), lossText(t), tauText(t))}
        ${row(loc("Heater max."), heaterText(t))}
        ${night !== null && t.night ? row(html`${loc("Night forecast")} <span class="th-sub">${fmtClock(t.night.end, ctx.hour12())}</span>`, night,
          num(t.night.expected) ? loc("As last night: {v}", { v: temp(t.night.expected, t.unit) }) : "") : nothing}
        ${forecastTable(t)}
        ${inputRows(ctx, t)}
      </div>`;
}
