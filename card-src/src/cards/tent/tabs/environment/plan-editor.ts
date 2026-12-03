// Single-stage editor of the planting plan:
// name, dates, alarm, night/day/dead-zone dropdowns per metric, the light
// schedule per light, Save / Cancel, two-step delete and "Save as template".

import { html, nothing } from "lit";
import { loc } from "../../../../core/i18n";
import { numOpts, offOpts, type Opt } from "../../../../core/util";
import { onKeyActivate } from "../../../../ui/a11y";
import type { TentContext } from "../../context";
import { durText, threshOpts, type DraftStage, type PlanLight } from "./plan-codec";
import type { PlanLightKey, PlanState } from "./plan-state";

const BTN_PRIMARY = (acc: string) => `background:${acc};border-color:${acc};color:#0c1f06`;

/** A draft-bound <select> (plain values, not an entity); matches the value numerically. */
function peSelect(cur: unknown, options: Opt[], onChange: (v: string) => void, label?: string): unknown {
  const match = options.find((o) => Number(o.value) === Number(cur))?.value
    ?? options.find((o) => o.value === String(cur))?.value ?? String(cur ?? "");
  return html`<select class="pe-sel" aria-label=${label ?? nothing}
      @change=${(e: Event) => onChange((e.target as HTMLSelectElement).value)}>
      ${options.map((o) => html`<option value=${o.value}
        .selected=${String(o.value) === String(match)}>${loc(o.label)}</option>`)}
    </select>`;
}

/** Options from the device's own number entity (same ranges as the Environment editor). */
function envOptsFor(ctx: TentContext, field: string): Opt[] {
  const e = ctx.r.get(ctx.model.eid("number", field));
  const min = Number(e?.attributes?.min ?? 0);
  const max = Number(e?.attributes?.max ?? 100);
  const step = Number(e?.attributes?.step ?? 1) || 1;
  const unit = e?.attributes?.unit_of_measurement ?? "";
  return numOpts(min, max, step, (n) => `${n}${unit}`);
}

const field = (s: DraftStage, key: string): unknown => (s as unknown as Record<string, unknown>)[key];

function renderStageLight(ctx: TentContext, st: PlanState, s: DraftStage, i: number, which: PlanLightKey): unknown {
  const acc = ctx.accent();
  const L: PlanLight | null = s[which];
  if (!L) return nothing;
  const set = (key: string, val: unknown) => st.setField(i, which, { ...L, [key]: val });
  const time = (key: string) => html`<input type="time" class="pe-in"
      .value=${String(L[key] ?? "")} @change=${(e: Event) => set(key, (e.target as HTMLInputElement).value)}>`;
  const sel = (key: string, opts: Opt[], label: string) => peSelect(L[key], opts, (v) => set(key, v), loc(label));
  const modeBtn = (m: string) => html`<button class="pe-modebtn ${L.mode === m ? "on" : ""}"
      aria-pressed=${L.mode === m ? "true" : "false"}
      style=${L.mode === m ? `border-color:${acc};color:${acc}` : ""}
      @click=${() => set("mode", m)}>${loc(m)}</button>`;
  const isPPFD = L.mode === "PPFD";
  const startK = isPPFD ? "ppfd_start" : "ts_start";
  const stopK = isPPFD ? "ppfd_stop" : "ts_stop";
  const dur = durText(L[startK], L[stopK]);
  const bri = numOpts(11, 100, 1, (n) => `${n}%`);
  const ppfd = numOpts(20, 2000, 10, (n) => `${n} µmol`);
  const fade = offOpts(1, 60, 1, (n) => `${n} min`);
  const thr = threshOpts(st.isF());
  const cell = (label: string, key: string, opts: Opt[]) => html`<label class="pe-cell">
      <span>${loc(label)}</span>${sel(key, opts, label)}</label>`;
  const rowN = (cells: unknown[]) => html`<div class="pe-cellrow">${cells}</div>`;
  const gd = cell("Go dark", "go_dark", thr);
  const to = cell("Turn off", "turn_off", thr);
  return html`
      <div class="pe-light">
        <div class="pe-light-head"><span>${which === "light1" ? loc("Light 1") : loc("Light 2")}</span>
          <span class="pe-modes">${modeBtn("Time Slot")}${modeBtn("PPFD")}</span></div>
        <div class="pe-timesrow">
          <label>${loc("On")}${time(startK)}</label>
          <label>${loc("Off")}${time(stopK)}</label>
        </div>
        ${dur ? html`<div class="pe-durrow">${loc("Light Duration · {duration}", { duration: dur })}</div>` : nothing}
        ${isPPFD ? html`
          ${rowN([cell("Target", "ppfd_target", ppfd), cell("Dim min", "ppfd_min", bri),
            cell("Dim max", "ppfd_max", bri), cell("Sunrise/set", "ppfd_fade", fade)])}
          ${rowN([gd, to])}`
        : html`
          ${rowN([cell("Brightness", "ts_bri", bri), cell("Sunrise/set", "ts_fade", fade), gd, to])}`}
      </div>`;
}

export function renderStageEditor(ctx: TentContext, st: PlanState, i: number): unknown {
  const acc = ctx.accent();
  const draft = st.draft;
  const s = draft?.[i];
  if (!s) return nothing;
  const tU = st.isF() ? "°F" : "°C";
  const active = st.active();
  const saveLabel = active ? loc("Save & activate") : loc("Save Plan");
  const set = (key: string, val: unknown) => st.setField(i, key, val);
  const date = (key: "start" | "end") => html`<input type="date" class="pe-in"
      .value=${String(s[key] ?? "")} @change=${(e: Event) => set(key, (e.target as HTMLInputElement).value)}>`;
  const trip = (label: string, base: string, valOpts: Opt[], dzOpts: Opt[]) => html`
      <div class="pe-row"><span class="pe-lbl">${label}</span>
        <span class="pe-cells">
          ${peSelect(field(s, `${base}_night`), valOpts, (v) => set(`${base}_night`, v), `${label} · ${loc("Night")}`)}
          ${peSelect(field(s, `${base}_day`), valOpts, (v) => set(`${base}_day`, v), `${label} · ${loc("Day")}`)}
          ${peSelect(field(s, `${base}_dz`), dzOpts, (v) => set(`${base}_dz`, v), `${label} · ${loc("Dead")}`)}
        </span></div>`;
  const back = () => st.closeStage();
  const arm = () => st.setDelArm(true);
  return html`
      ${st.delArm
        ? html`<div class="pe-head pe-delrow">
            <span class="pe-delq">${loc("Delete this stage?")}</span>
            <button class="pe-del-yes" @click=${() => { st.delArm = false; st.removeStage(i); }}>${loc("Delete")}</button>
            <button class="pe-del-no" @click=${() => st.setDelArm(false)}>${loc("Cancel")}</button>
          </div>`
        : html`<div class="pe-head">
            <ha-icon icon="mdi:arrow-left" class="pe-back" role="button" tabindex="0" aria-label=${loc("Back")}
              @click=${back} @keydown=${onKeyActivate(back)}></ha-icon>
            <input class="pe-name" aria-label=${loc("Stage name")} .value=${s.label || ""}
              @change=${(e: Event) => set("label", (e.target as HTMLInputElement).value)}>
            <ha-icon icon="mdi:delete" class="pe-del" role="button" tabindex="0" aria-label=${loc("Delete stage")}
              @click=${arm} @keydown=${onKeyActivate(arm)}></ha-icon>
          </div>`}
      <div class="pe-dates">
        <label>${loc("Start")}${date("start")}</label>
        <label>${loc("End")}${date("end")}</label>
      </div>
      <div class="pe-alarmrow">
        <label>${loc("Alarm")}<input type="datetime-local" class="pe-in"
          .value=${String(s.alarm ?? "")}
          @change=${(e: Event) => set("alarm", (e.target as HTMLInputElement).value)}></label>
      </div>
      <div class="pe-grid-head"><span></span><span class="pe-cells">
        <span>${loc("Night")}</span><span>${loc("Day")}</span><span>${loc("Dead")}</span></span></div>
      ${st.envHas("temp") ? trip(loc("Temp {unit}", { unit: tU }), "temp", envOptsFor(ctx, "env_temp_day"), envOptsFor(ctx, "env_temp_deadband")) : nothing}
      ${st.envHas("humi") ? trip(loc("Humidity"), "humi", envOptsFor(ctx, "env_humi_day"), envOptsFor(ctx, "env_humi_deadband")) : nothing}
      ${st.envHas("co2") ? trip(loc("CO₂"), "co2", envOptsFor(ctx, "env_co2_day"), envOptsFor(ctx, "env_co2_deadband")) : nothing}
      ${st.lightHas("light1") ? renderStageLight(ctx, st, s, i, "light1") : nothing}
      ${st.lightHas("light2") ? renderStageLight(ctx, st, s, i, "light2") : nothing}
      <div class="plan-actions" style="display:flex;gap:10px">
        <button class="plan-btn" style="flex:1;${BTN_PRIMARY(acc)}"
          @click=${() => st.save(st.active())}>${saveLabel}</button>
        <button class="plan-btn" style="flex:1" @click=${() => st.cancelEdit()}>${loc("Cancel")}</button>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;align-items:center">
        <input class="pe-name" style="flex:1;min-width:0" placeholder=${loc("Template name")}
          aria-label=${loc("Template name")} .value=${st.templateName}
          @input=${(e: Event) => st.setTemplateName((e.target as HTMLInputElement).value)}>
        <button class="plan-btn" style="flex:0 0 auto;width:auto;padding:11px 14px;white-space:nowrap"
          ?disabled=${!st.templateName.trim()}
          @click=${() => st.saveTemplate(st.templateName)}>${loc("Save as template")}</button>
      </div>
      ${st.savedName ? html`<div role="status" style="display:flex;align-items:center;gap:6px;margin-top:8px;
        color:#46c98a;font-size:13px;font-weight:600">
        <ha-icon icon="mdi:check-circle" style="--mdc-icon-size:18px"></ha-icon>${
          loc("“{name}” saved to My templates", { name: st.savedName })}</div>` : nothing}
      <div class="plan-note" style="margin-top:6px">
        <ha-icon icon="mdi:information-outline"></ha-icon>
        <span>${loc("“Save as template” stores this whole plan under My templates (on the controller, so it syncs across your devices) — it doesn't change the running plan. Use “{button}” to apply it to the controller.",
          { button: saveLabel })}</span>
      </div>`;
}
