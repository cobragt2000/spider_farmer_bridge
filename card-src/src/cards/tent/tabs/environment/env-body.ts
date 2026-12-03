// The Environment editor: day
// window, day/night/dead-zone targets per metric, leaf VPD target band, the
// VPD range the targets imply, and one Apply/Discard bar for all of it.

import { html, nothing } from "lit";
import { ENV_ROWS } from "../../../../core/constants";
import { loc } from "../../../../core/i18n";
import type { TentContext } from "../../context";
import { applyBar, envControl, stagedCtl } from "../../controls";

/** Every staged-able entity id of the tab, in the fixed Apply order. */
export function envIds(ctx: TentContext): string[] {
  const m = ctx.model;
  const out: string[] = [];
  for (const t of [m.eid("text", "env_day_start"), m.eid("text", "env_day_end")]) if (ctx.r.get(t)) out.push(t);
  for (const [, day, night, dz] of ENV_ROWS) {
    for (const f of [night, day, dz]) {
      const id = m.eid("number", f);
      if (ctx.r.get(id)) out.push(id);
    }
  }
 // Leaf VPD target min/max are staged with the rest of the tab.
  for (const f of ["leaf_vpd_min", "leaf_vpd_max"]) {
    const id = m.eid("number", f);
    if (ctx.r.get(id)) out.push(id);
  }
  return out;
}

export function renderEnvBody(ctx: TentContext, showLabel: boolean): unknown {
  const m = ctx.model;
  const dayStart = m.eid("text", "env_day_start");
  const dayEnd = m.eid("text", "env_day_end");
  const hasCycle = ctx.r.get(dayStart) || ctx.r.get(dayEnd);
  const acc = ctx.accent();
  return html`
      ${showLabel ? html`<div class="section-label">${loc("Environment")}</div>` : nothing}
      ${hasCycle
        ? html`<div class="env-cycle">
            ${stagedCtl(ctx, dayStart, "Day Cycle Start", "time")}
            ${stagedCtl(ctx, dayEnd, "Day Cycle Stop", "time")}
          </div>`
        : nothing}
      ${ENV_ROWS.map(([label, day, night, dz, icon]) => {
        if (!ctx.r.get(m.eid("number", day))) return nothing;
        return html`
          <div class="env-row">
            <div class="env-row-head">
              <ha-icon icon=${icon} style="color:${acc}"></ha-icon>
              <span>${loc(label)}</span>
            </div>
            <div class="env-grid">
              ${envControl(ctx, m.eid("number", night), "Night")}
              ${envControl(ctx, m.eid("number", day), "Day")}
              <span class="env-spacer"></span>
              ${envControl(ctx, m.eid("number", dz), "Dead Zone")}
            </div>
          </div>`;
      })}
      ${renderLeafVpdTargets(ctx)}
      ${renderVpd(ctx)}
      ${applyBar(ctx, envIds(ctx))}`;
}

/** Target VPD range (kPa) of the day and night setpoints, as the SF app shows it. */
function renderVpd(ctx: TentContext): unknown {
  const m = ctx.model;
  const day = ctx.targets.vpdRangeText(m.eid("number", "env_temp_day"), m.eid("number", "env_humi_day"));
  const night = ctx.targets.vpdRangeText(m.eid("number", "env_temp_night"), m.eid("number", "env_humi_night"));
  if (!day && !night) return nothing;
  return html`
      <div class="env-row">
        <div class="env-row-head">
          <ha-icon icon="mdi:water-opacity" style="color:${ctx.accent()}"></ha-icon>
          <span>${loc("VPD kPa")}</span>
        </div>
        <div class="vpd-grid">
          ${day
            ? html`<div class="vpd-line">
                <span class="vpd-lbl">${loc("Daytime")}</span>
                <span class="vpd-val">${day}</span>
              </div>`
            : nothing}
          ${night
            ? html`<div class="vpd-line">
                <span class="vpd-lbl">${loc("Nighttime")}</span>
                <span class="vpd-val">${night}</span>
              </div>`
            : nothing}
        </div>
      </div>`;
}

/** Leaf VPD target band (local numbers, staged with the tab; colours the Leaf VPD tile). */
function renderLeafVpdTargets(ctx: TentContext): unknown {
  if (!ctx.options.get("showLeafVpd")) return nothing;
  const m = ctx.model;
  if (!ctx.r.get(m.eid("number", "leaf_vpd_min")) || !ctx.r.get(m.eid("number", "leaf_vpd_max"))) return nothing;
  const field = (suffix: string, label: string) => {
    const id = m.eid("number", suffix);
    return html`
      <div class="ctl ${ctx.staging.has(id) ? "staged" : ""}">
        <div class="ctl-label">${loc(label)}</div>
        <div class="ctl-input">
          <span class="num-box">
            <input type="number" step="0.05" min="0" max="4" .value=${ctx.staging.val(id)}
              aria-label=${loc(label)}
              @change=${(ev: Event) => {
                const n = parseFloat((ev.target as HTMLInputElement).value);
                if (Number.isFinite(n)) ctx.staging.stage(id, String(n));
              }} />
            <span class="unit">kPa</span>
          </span>
        </div>
      </div>`;
  };
  return html`
      <div class="env-row">
        <div class="env-row-head">
          <ha-icon icon="mdi:leaf" style="color:${ctx.accent()}"></ha-icon>
          <span>${loc("Leaf VPD target")}</span>
        </div>
        <div class="leaf-tgt-grid">
          ${field("leaf_vpd_min", "Min")}
          ${field("leaf_vpd_max", "Max")}
        </div>
        <div class="set-note" style="margin:8px 2px 0">
          ${loc("Colours the Leaf VPD tile when it drifts outside this band, using the Settings-tab highlight colours.")}
        </div>
      </div>`;
}
