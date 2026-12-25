// Settings → "Temperature source" (AC/S-Station strips) and "Smart control"
// (panels with a dehumidifier). Staged in the Settings draft; committed after the
// card options by sf.set_strip_sensor / sf.set_smart_control.

import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { locHtml } from "../../../../ui/i18n-html";
import { sectionHeader } from "../../../../ui/section";
import { toggle } from "../../../../ui/toggle";
import type { TentContext } from "../../context";
import type { Draft, SettingsView } from "./shared";

export function tempSourceSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const { ctx, accent } = sv;
  if (!ctx.model.isStrip()) return nothing;
  const source = sv.v("tempSource");
  const temp = sv.v("extTemp");
  const humi = sv.v("extHumi");
  const segBtn = (val: "sf" | "external", label: string) => html`
      <button class="seg ${source === val ? "on" : ""}" aria-pressed=${source === val ? "true" : "false"}
        style=${source === val ? `border-color:${accent};color:${accent}` : nothing}
        @click=${() => sv.stage({ tempSource: val })}>${loc(label)}</button>`;
  const picker = (val: string, dc: string, key: "extTemp" | "extHumi", label: string) => {
    const opts = ctx.model.sensorOptions(dc);
    const lid = `sf-ts-${key}`;
    return html`
      <div class="toggle-row" style="margin-top:8px">
        <span id=${lid}>${loc(label)}</span>
        <select style="max-width:60%" aria-labelledby=${lid} .value=${live(val || "")}
          @change=${(e: Event) => sv.stage({ [key]: (e.target as HTMLSelectElement).value } as Draft)}>
          <option value="" ?selected=${!val}>${loc("— choose —")}</option>
          ${opts.map((o) => html`<option value=${o.id} ?selected=${o.id === val}>${o.name}</option>`)}
          ${val && !opts.some((o) => o.id === val) ? html`<option value=${val} selected>${val}</option>` : nothing}
        </select>
      </div>`;
  };
  return html`
      ${sectionHeader(open, "Temperature source", onToggle)}
      ${open ? html`
      <div class="set-note">
        ${locHtml("This strip has no Spider Farmer air sensor. Use a 3rd-party Home Assistant temperature/humidity sensor as its reference — the readings appear on the card (and as {temp} / {humi}) so you can drive the outlets from your own automations.", {
          temp: html`<code>${ids.temperature(ctx.panel)}</code>`, humi: html`<code>_humidity</code>`,
        })}
      </div>
      <div class="set-note" style="font-weight:700;color:var(--warning-color,#ff9800);margin-top:6px">
        ${loc("⚠ Important: while a 3rd-party (External) sensor is in use, control this device from Home Assistant only — you CANNOT use the Spider Farmer app. The app has no access to your 3rd-party sensor and will fight the integration's control.")}
      </div>
      <div style="display:flex;gap:8px;margin-top:4px">
        ${segBtn("sf", "SF sensor")}
        ${segBtn("external", "External sensor")}
      </div>
      ${source === "external" ? html`
        ${picker(temp, "temperature", "extTemp", "Temperature entity")}
        ${picker(humi, "humidity", "extHumi", "Humidity entity")}
      ` : nothing}` : nothing}`;
}

export function smartSection(sv: SettingsView, open: boolean, onToggle: () => void): unknown {
  const { ctx, accent } = sv;
  if (!ctx.r.get(ids.dehumidifier(ctx.panel))) return nothing;
  const cur: Record<string, unknown> = { ...(ctx.options.get("smart") || {}), ...(sv.v("smart") ?? {}) };
  const scStage = (patch: Record<string, unknown>) => sv.stage({ smart: { ...cur, ...patch } });
  const enabled = !!cur.enabled;
  const num = (v: unknown, dflt: number) => (Number.isFinite(Number(v)) ? Number(v) : dflt);
  const pctRow = (label: string, key: string, dflt: number, step = 1) => html`
      <div class="toggle-row" style="margin-top:8px">
        <span>${loc(label)}</span>
        <input type="number" style="max-width:90px" step=${step} aria-label=${loc(label)}
          .value=${String(num(cur[key], dflt))}
          @change=${(e: Event) => scStage({ [key]: Number((e.target as HTMLInputElement).value) })} />
      </div>`;
  const minRow = (label: string, key: string, dfltSec: number) => html`
      <div class="toggle-row" style="margin-top:8px">
        <span>${loc(label)} <span style="color:var(--secondary-text-color)">${loc("(min)")}</span></span>
        <input type="number" style="max-width:90px" step="0.5" min="0" aria-label=${loc(label)}
          .value=${String(Math.round((num(cur[key], dfltSec) / 60) * 10) / 10)}
          @change=${(e: Event) => scStage({ [key]: Math.round(Number((e.target as HTMLInputElement).value) * 60) })} />
      </div>`;
  const humOpts = ctx.model.sensorOptions("humidity");
  const humidity = typeof cur.humidity === "string" ? cur.humidity : "";
  return html`
      ${sectionHeader(open, "Smart control", onToggle)}
      ${open ? html`
      <div class="set-note" style="color:var(--warning-color,#ff9800)">
        ${loc("⚠ When enabled, the integration drives the dehumidifier itself (full Manual) to hold your humidity target — this overrides Spider Farmer's own automation. It runs continuously in Home Assistant (works with no dashboard open). On an HA restart the gear holds its last state until HA is back.")}
      </div>
      <div class="toggle-row">
        <span>${loc("Enable smart humidity control")}</span>
        ${toggle({ on: enabled, accent, label: loc("Enable smart humidity control"), onToggle: () => scStage({ enabled: !enabled }) })}
      </div>
      ${enabled ? html`
        <div class="toggle-row" style="margin-top:8px">
          <span id="sf-sc-h">${loc("Humidity sensor")}</span>
          <select style="max-width:60%" aria-labelledby="sf-sc-h" .value=${live(humidity || "")}
            @change=${(e: Event) => scStage({ humidity: (e.target as HTMLSelectElement).value })}>
            <option value="" ?selected=${!humidity}>${loc("Strip sensor (default)")}</option>
            ${humOpts.map((o) => html`<option value=${o.id} ?selected=${o.id === humidity}>${o.name}</option>`)}
            ${humidity && !humOpts.some((o) => o.id === humidity)
              ? html`<option value=${humidity} selected>${humidity}</option>` : nothing}
          </select>
        </div>
        ${pctRow("Target humidity %", "target", 55)}
        ${pctRow("Deadband % (turn on above target+this)", "deadband", 5)}
        ${minRow("Escalate to High after", "escalate_after_s", 300)}
        ${pctRow("…if RH hasn't dropped this %", "escalate_drop", 1, 0.5)}
        ${pctRow("Ease back to Low within % of target", "ease_band", 3)}
        ${minRow("Minimum on time", "min_on_s", 120)}
        ${minRow("Minimum off time", "min_off_s", 120)}
      ` : nothing}` : nothing}`;
}

/**
 * Service calls for the staged temperature source and smart control (after the
 * set_card_option calls). Shows the new values optimistically.
 */
export function commitStrip(ctx: TentContext, d: Draft): Promise<boolean>[] {
  const o = ctx.options;
  const calls: Promise<boolean>[] = [];
  const p = ctx.panel;
 // Temperature source (sf.set_strip_sensor).
  const source = d.tempSource ?? o.get("tempSource");
  const temp = d.extTemp ?? o.get("extTemp");
  const humi = d.extHumi ?? o.get("extHumi");
  if (!(source === o.get("tempSource") && temp === o.get("extTemp") && humi === o.get("extHumi"))) {
    const anchor = ctx.r.get(ids.indicatorLight(p)) ? ids.indicatorLight(p) : ids.outletSwitch(p, 1);
    o.override("tempSource", source);
    o.override("extTemp", temp);
    o.override("extHumi", humi);
    calls.push(ctx.services.call("sf", "set_strip_sensor", {
      entity_id: anchor, source,
      temp_entity: source === "external" ? temp : "",
      humi_entity: source === "external" ? humi : "",
    }));
  }
 // Smart control (sf.set_smart_control).
  const sc = d.smart;
  if (sc && JSON.stringify(sc) !== JSON.stringify(o.get("smart") || {})) {
    const anchor = ctx.r.get(ids.dehumidifier(p)) ? ids.dehumidifier(p) : ids.indicatorLight(p);
    const { enabled, ...settings } = sc;
    o.override("smart", { ...sc });
    calls.push(ctx.services.call("sf", "set_smart_control", { entity_id: anchor, enabled: !!enabled, settings }));
  }
  return calls;
}
