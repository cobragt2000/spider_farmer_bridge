// Air temp/humidity sensor self-clean: while it runs the
// controller stops reporting air temp/humi/vpd, so those tiles show "--" with a
// brush badge. renderSensorCleaning is the Calibration tab's start/stop
// section; shared by the Overview tiles and the Calibration tab.
import { html, nothing } from "lit";
import { ids } from "../../core/ids";
import { loc } from "../../core/i18n";
import type { TentContext } from "./context";

export function cleaningActive(ctx: TentContext): boolean {
  const c = ctx.r.get(ids.sensorCleaning(ctx.panel));
  return !!c && c.state === "on";
}

/** Seconds left -> "1h 30m" / "12m", "" when unknown or done. */
export function fmtCleaningRemaining(state: string | undefined): string {
  const s = state !== undefined ? parseInt(state, 10) : NaN;
  if (!Number.isFinite(s) || s <= 0) return "";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function cleaningRemaining(ctx: TentContext): string {
  return fmtCleaningRemaining(ctx.r.get(ids.sensorCleaningTime(ctx.panel))?.state);
}

/** Phase 2 = the 5-minute cooldown after the heat cycle. */
export function cleaningCooling(ctx: TentContext): boolean {
  return ctx.r.get(ids.sensorCleaningPhase(ctx.panel))?.state === "2";
}

export function cleaningLabel(ctx: TentContext): string {
  return loc(cleaningCooling(ctx) ? "Cooling" : "Cleaning");
}

export function setCleaning(ctx: TentContext, on: boolean): Promise<boolean> {
  return ctx.services.call("sf", "set_sensor_heating", { entity_id: ids.sensorCleaning(ctx.panel), on });
}

/** Calibration tab: start/stop the self-clean (nothing without the cleaning sensor). */
export function renderSensorCleaning(ctx: TentContext): unknown {
  const c = ctx.r.get(ids.sensorCleaning(ctx.panel));
  if (!c) return nothing;
  const active = c.state === "on";
  const cooling = cleaningCooling(ctx);
  const rem = cleaningRemaining(ctx);
  const acc = ctx.accent();
  const word = !active ? loc("Not cleaning") : cooling ? loc("Cooling sensor…") : loc("Cleaning sensor…");
  const icon = active && cooling ? "mdi:thermometer-chevron-down" : "mdi:broom";
  const btn = "flex:1;border-radius:8px;padding:9px;font-size:13px;font-weight:500;";
  return html`
      <div class="section-label">${loc("Sensor Cleaning")}</div>
      <div style="font-size:12px;color:var(--secondary-text-color);line-height:1.5;margin:0 0 10px;">
        ${loc("Runs a self-clean heat cycle on the air temp/humidity probe (~2 hours). The probe's device turns off during it, then a 5-minute cooldown follows — Air Temp, Humidity and VPD pause until it finishes.")}
      </div>
      <div style="display:flex;align-items:center;gap:8px;background:var(--secondary-background-color);border-radius:8px;padding:9px 11px;margin-bottom:10px;">
        <ha-icon icon=${icon}
          style="color:${active ? acc : "var(--secondary-text-color)"}"></ha-icon>
        <span style="font-size:13px;">${word}</span>
        <span style="margin-left:auto;font-size:13px;font-weight:500;color:${acc};">${
          active && rem ? loc("{time} left", { time: rem }) : ""}</span>
      </div>
      <div style="display:flex;gap:10px;">
        <button ?disabled=${active} @click=${() => void setCleaning(ctx, true)}
          style="${btn}border:none;cursor:${active ? "not-allowed" : "pointer"};opacity:${active ? ".45" : "1"};background:${acc};color:#fff;">${loc("Start cleaning")}</button>
        <button ?disabled=${!active} @click=${() => void setCleaning(ctx, false)}
          style="${btn}background:transparent;cursor:${active ? "pointer" : "not-allowed"};opacity:${active ? "1" : ".45"};color:${acc};border:1px solid ${acc};">${loc("Stop cleaning")}</button>
      </div>`;
}
