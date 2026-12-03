// Overview tab: what the learning has found.
// Read-only except the per-metric collapse, which is saved at once (ai_closed_models).
import { html, nothing } from "lit";
import { isUnavailable } from "../../core/hass";
import { loc } from "../../core/i18n";
import { onKeyActivate } from "../../ui/a11y";
import { locHtml } from "../../ui/i18n-html";
import type { AiContext } from "./context";
import {
  allowedSign, combineGain, confColor, gainRows, gridRows, hasDayNight, isUnsure, jointSign, metricLabel, metricMeta,
  uncertaintyNote, type AiAttributes, type AiModel, type Regime,
} from "./model";
import {
  confidencePartsText, effGain, forecastChip, forecastRow, gainBar, gauge, intakeCompare, liveIndicator, stepRows,
  ventRow, zoneBadge,
} from "./parts";
import { thermalSection } from "./thermal";

/** A configured panel without a learning sensor. */
export function noPanelDataNote(ctx: AiContext): unknown {
  return html`<div class="empty">
      <ha-icon icon="mdi:brain"></ha-icon>
      <div class="empty-t">${loc("No adaptive-climate data for this panel")}</div>
      <div class="empty-s">${loc("Panel {panel} has no learning sensor. Learning runs per panel or zone — a panel whose devices belong to a zone is learned on the zone's sensor panel.", { panel: ctx.panel })}</div>
    </div>`;
}

function noDataYet(): unknown {
  return html`<div class="empty">
        <ha-icon icon="mdi:brain"></ha-icon>
        <div class="empty-t">${loc("No learning data yet")}</div>
        <div class="empty-s">${locHtml("To start, enable {ai} in the integration options. It learns from live capture as soon as it's on — no device control needed.",
          { ai: html`<b>${loc("Adaptive climate (AI)")}</b>` })}</div>
      </div>`;
}

/** Collapse / expand one metric's model, saved at once (an immediate write, not staged). */
function toggleMetric(ctx: AiContext, mk: string): void {
  const closed = ctx.options.get("closedModels");
  void ctx.options.set("closedModels", { ...closed, [mk]: !closed[mk] });
}

function modelBlock(ctx: AiContext, mk: string, md: AiModel, closed: boolean): unknown {
  const meta = metricMeta(mk);
  const gains = md.gains || {};
 // One row per gain; with the backend's uncertainty keys merged groups are one
 // row and inactive devices are left out (gainRows).
  const rows = gainRows(md);
  const gmax = Math.max(1e-6, ...rows.filter((r) => !isUnsure(r.status)).map((r) => Math.abs(r.g)));
  const toggle = () => toggleMetric(ctx, mk);
  const conf = md.confidence * 100;
  return html`<div class="model ${closed ? "closed" : ""}">
              <div class="model-h" style="cursor:pointer" role="button" tabindex="0"
                aria-expanded=${closed ? "false" : "true"}
                @click=${toggle} @keydown=${onKeyActivate(toggle)}>
                <ha-icon icon=${meta.icon}></ha-icon>
                <span class="model-name">${loc(meta.label)}</span>
                <span class="chip" style="background:${confColor(conf)}22;color:${confColor(conf)}">
                  ${loc("{pct}% conf", { pct: conf.toFixed(0) })}</span>
                ${forecastChip(md.forecast)}
                <span class="model-meta${closed ? "" : " mm-open"}">n=${md.n} · R²=${(md.r2 ?? 0).toFixed(2)} · ${loc("drift")} ${md.drift >= 0 ? "+" : ""}${md.drift.toFixed(3)} ${meta.unit}</span>
                <ha-icon class="m-chev" icon=${closed ? "mdi:chevron-down" : "mdi:chevron-up"}></ha-icon>
              </div>
              ${closed || rows.length === 0 ? nothing : rows.map((r) => {
                const eg = r.members.reduce((s, dev) => s + effGain(ctx, mk, md, dev, gains[dev] ?? 0), 0);
                const vented = r.members.includes("blower") && eg !== r.g;
                const asign = jointSign(r.members.map((dev) => allowedSign(ctx.devKind(dev), mk)));
                const wrong = asign !== 0 && Math.abs(eg) >= 5e-4 && Math.sign(eg) !== asign;
                const unsure = isUnsure(r.status);
                const val = `${eg >= 0 ? "+" : ""}${eg.toFixed(3)}`;
                const reason = wrong ? loc("Physically this device can't move {metric} in this direction — shown neutral as noise (the value is still printed). It should settle as confidence rises.", { metric: loc(metricLabel(mk)) }) : vented ? loc("Blower effect is intake-air exchange — shown at the current intake/tent gap; the Intake · blower row below has the detail.") : "";
                const title = [reason, uncertaintyNote(val, r.se, r.status, 3)].filter(Boolean).join("\n");
                return html`
                <div class=${unsure ? "gain-row unsure" : "gain-row"} title=${title || nothing}>
                  <span class="gain-dev">${r.members.map((dev) => ctx.devLabel(dev)).join(" + ")}</span>
                  ${gainBar(eg, gmax, wrong || unsure)}
                  <span class="gain-val">${val}</span>
                </div>`;
              })}
              ${closed ? nothing : ventRow(mk, md)}
              ${closed ? nothing : forecastRow(md.forecast)}
              ${closed ? nothing : stepRows(ctx, mk)}
            </div>`;
}

/**
 * Device × metric grid of the raw gains (tinted by size; impossible directions
 * and effects not yet told from noise untinted; merged groups one row).
 */
function crossGrid(
  ctx: AiContext, models: Record<string, AiModel>, metrics: string[], rows: { key: string; members: string[] }[],
): unknown {
  const cells = (mk: string) => rows.map((r) => combineGain(models[mk], r.members));
  const gmax = Math.max(1e-6, ...metrics.flatMap((k) => cells(k).filter((c) => !isUnsure(c.status)).map((c) => Math.abs(c.g))));
  return html`
          <div class="sec-h">${loc("Cross-coupling grid")} <span class="sec-sub">${loc("device → metric gain")}</span></div>
          <div class="grid" style="grid-template-columns:120px repeat(${metrics.length},1fr)">
            <div class="gc gc-h"></div>
            ${metrics.map((mk) => html`<div class="gc gc-h">${loc(metricLabel(mk)).slice(0, 4)}</div>`)}
            ${rows.map((r) => {
              const label = r.members.map((dev) => ctx.devLabel(dev)).join(" + ");
              return html`
              <div class="gc gc-dev">${label}</div>
              ${metrics.map((mk) => {
                const c = combineGain(models[mk], r.members);
                const inactive = c.status === "inactive";
                const g = inactive ? 0 : c.g;
                const gasign = jointSign(r.members.map((dev) => allowedSign(ctx.devKind(dev), mk)));
                const gwrong = gasign !== 0 && Math.sign(g) !== gasign && g !== 0;
                const a = (Math.abs(g) < 5e-3 || gwrong || isUnsure(c.status)) ? 0 : Math.min(1, Math.abs(g) / gmax);
                const col = g >= 0 ? "209,73,91" : "58,134,255";
                const what = inactive ? loc("too few switchings") : uncertaintyNote(g.toFixed(3), c.se, c.status, 3) || g.toFixed(3);
                return html`<div class="gc gc-cell" style="background:rgba(${col},${(a * 0.8).toFixed(2)})"
                  title="${label} → ${loc(metricLabel(mk))}: ${what}">${g ? g.toFixed(2) : "·"}</div>`;
              })}`;
            })}
          </div>`;
}

export function renderOverview(ctx: AiContext): unknown {
  const e = ctx.entity();
  if (ctx.noPanelData()) return noPanelDataNote(ctx);
  if (!e || isUnavailable(e)) return noDataYet();
  const a = e.attributes as AiAttributes;
  const rd = ctx.regimeData();
  const days = a.store_days ?? a.history_days;
  const models = rd.models;
  const metrics = Object.keys(models);
  const devices = gridRows(models, metrics);
  const closed = ctx.options.get("closedModels");
  const regBtn = (id: Regime, label: string) => html`<button
      class="reg ${ctx.regime === id ? "on" : ""}" aria-pressed=${ctx.regime === id ? "true" : "false"}
      @click=${() => { ctx.regime = id; ctx.requestUpdate(); }}>${label}</button>`;

  return html`
      <div class="ov">
        ${hasDayNight(a) ? html`<div class="regime" title=${loc("Day and night are learned separately")}>
          ${regBtn("all", loc("Combined"))}${regBtn("day", "☀ " + loc("Day"))}${regBtn("night", "☾ " + loc("Night"))}
        </div>` : nothing}
        <div class="meter">
          ${gauge(rd.confidence, ctx.regime === "all" || !hasDayNight(a) ? confidencePartsText(a.confidence_parts) : "")}
          <div class="meter-stats">
            <div class="ms"><span class="ms-v">${rd.samples.toLocaleString()}</span><span class="ms-k">${loc("samples")}</span></div>
            <div class="ms"><span class="ms-v">${metrics.length}</span><span class="ms-k">${loc("models")}</span></div>
            <div class="ms"><span class="ms-v">${days ?? "—"}</span><span class="ms-k">${loc("days")}</span></div>
          </div>
        </div>

        ${a.zone ? zoneBadge(a.zone) : nothing}
        ${intakeCompare(ctx)}
        ${liveIndicator(ctx)}

        <div class="sec-h">${loc("Per-Metric Response Models")}</div>
        ${metrics.length === 0 ? html`<div class="note">${loc("No models yet.")}</div>` : html`
          ${metrics.every((mk) => closed[mk]) ? nothing : html`<div class="note">${loc("Learned rate of change per minute = idle drift + each device's effect (gain × its output %).")}
            <span class="lg"><i class="sw cool"></i>${loc("cools / dries")}</span>
            <span class="lg"><i class="sw warm"></i>${loc("warms / humidifies")}</span></div>`}
          ${metrics.map((mk) => modelBlock(ctx, mk, models[mk], !!closed[mk]))}`}

        ${a.thermal && typeof a.thermal === "object" ? thermalSection(ctx, a.thermal) : nothing}${devices.length && metrics.length ? crossGrid(ctx, models, metrics, devices) : nothing}
      </div>`;
}
