// Outlet pop editors without device entities:
// - config rows for a mode picked but not applied yet (its entities appear only
// after Apply), committed with the mode by sf.set_outlet_config;
// - the Light Env Day/Night picker (integration-driven, no entity);
// - the multi-slot, weekday-aware Time Slot editor (sf.set_outlet_schedule).

import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { dayLetters } from "../../../../core/util";
import { tempUnit } from "../alerts/model";
import { outletKey } from "./detail";
import type { OutletState } from "./state";

/** Heating temperatures shown: the draft over the device's own over its defaults (22/18 °C). */
export function heatingValues(st: OutletState, slot: string, n: number): { target: string; trigger: string; ok: boolean } {
  const d = st.cfg[outletKey(slot, n)] ?? {};
  const c = tempUnit(st.ctx.hass).includes("C");
  const val = (f: string, def: number) => {
    const live = Number(st.ctx.r.get(ids.outletField("number", slot, n, f))?.state || NaN);
    return d[f] ?? String(Number.isFinite(live) ? Math.round(live) : def);
  };
  const target = val("heat_target", c ? 22 : 72), trigger = val("heat_trigger", c ? 18 : 64);
  const [lo, hi] = heatRange(c), inside = (v: string) => v !== "" && Number(v) >= lo && Number(v) <= hi;
  return { target, trigger, ok: inside(target) && inside(trigger) && Number(target) > Number(trigger) };
}
/** The app's own limits. */
const heatRange = (celsius: boolean): [number, number] => (celsius ? [2, 43] : [36, 109]);

function renderHeating(st: OutletState, slot: string, n: number): unknown {
  const k = outletKey(slot, n);
  const d = st.cfg[k] ?? {};
  const v = heatingValues(st, slot, n);
  const unit = tempUnit(st.ctx.hass);
  const [lo, hi] = heatRange(unit.includes("C"));
  const row = (label: string, field: string, value: string) => html`
      <div class="dev-row ${field in d ? "staged" : ""}">
        <span class="dev-lbl">${loc(label)}</span>
        <span class="num-box">
          <input type="number" min=${lo} max=${hi} step="1" aria-label=${loc(label)} .value=${value}
            @change=${(e: Event) => st.setCfg(k, { [field]: (e.target as HTMLInputElement).value })} />
          <span class="unit">${unit}</span>
        </span>
      </div>`;
  return html`
      ${row("Turns on below", "heat_trigger", v.trigger)}
      ${row("Turns off at", "heat_target", v.target)}
      <div class="set-note ${v.ok ? "" : "warn"}" style="margin-top:8px" role=${v.ok ? "note" : "alert"}>
        ${v.ok ? loc("Follows the substrate temperature. Choose which soil sensor it uses in the Spider Farmer app.")
          : loc("The off temperature must be above the on temperature, and both between {lo} and {hi}.", { lo: `${lo}${unit}`, hi: `${hi}${unit}` })}
      </div>`;
}

/** Local config controls for a freshly picked mode (defaults mirror the device). */
export function renderModeConfig(st: OutletState, slot: string, n: number, mode: string): unknown {
  const k = outletKey(slot, n);
  const d = st.cfg[k] ?? {};
  const set = (field: string, val: string) => st.setCfg(k, { [field]: val });
  const numRow = (label: string, field: string, def: number, unit: string) => html`
      <div class="dev-row ${field in d ? "staged" : ""}">
        <span class="dev-lbl">${loc(label)}</span>
        <span class="num-box">
          <input type="number" min="0" max="1440" aria-label=${loc(label)} .value=${d[field] ?? String(def)}
            @change=${(e: Event) => set(field, (e.target as HTMLInputElement).value)} />
          ${unit ? html`<span class="unit">${unit}</span>` : nothing}
        </span>
      </div>`;
  const timeRow = (label: string, field: string, def: string) => html`
      <div class="dev-row ${field in d ? "staged" : ""}">
        <span class="dev-lbl">${loc(label)}</span>
        <span class="num-box">
          <input type="time" aria-label=${loc(label)} .value=${d[field] ?? def}
            @change=${(e: Event) => set(field, (e.target as HTMLInputElement).value)} />
        </span>
      </div>`;
  const selRow = (label: string, field: string, opts: string[]) => html`
      <div class="dev-row ${field in d ? "staged" : ""}">
        <span class="dev-lbl">${loc(label)}</span>
        <span class="ctl-input">
          <select aria-label=${loc(label)} .value=${live(d[field] ?? opts[0])} @change=${(e: Event) => set(field, (e.target as HTMLSelectElement).value)}>
            ${opts.map((o) => html`<option value=${o}
              ?selected=${(d[field] ?? opts[0]) === o}>${loc(o)}</option>`)}
          </select>
        </span>
      </div>`;
  switch (mode) {
    case "Cycle": return html`
        ${timeRow("Start", "cycle_start", "12:00")}
        ${numRow("Run Duration", "cycle_run", 60, "min")}
        ${numRow("Off Duration", "cycle_off", 60, "min")}
        ${numRow("Execution Times", "cycle_times", 1, "")}`;
    case "Temperature": return selRow("Device", "temp_device", ["Heating", "Cooling"]);
    case "Humidity": return selRow("Device", "humidity_device", ["Humidifying", "Dehumidifying"]);
    case "Substrate Heating": return renderHeating(st, slot, n);
    case "CO2": return selRow("Device", "co2_device", ["Aeration", "Exhaust"]);
    default: return nothing;
  }
}

/** Light Env "Follows" Day/Night picker of an AC-strip outlet (staged as cfg.light_device). */
export function renderLightEnvConfig(st: OutletState, slot: string, n: number): unknown {
  const k = outletKey(slot, n);
  const d = st.cfg[k] ?? {};
  const saved = st.lightDir(k) ?? "Day";
  const cur = d.light_device ?? saved;
  const staged = "light_device" in d && d.light_device !== saved;
  return html`
      <div class="set-note" style="margin-top:6px">
        ${loc("Follows the environment day/night cycle (from Environment/Planting Plan): on during the selected phase, off in the other. The integration drives it.")}
      </div>
      <div class="dev-row ${staged ? "staged" : ""}">
        <span class="dev-lbl">${loc("Follows")}</span>
        <span class="ctl-input">
          <select aria-label=${loc("Follows")} .value=${live(cur)}
            @change=${(e: Event) => st.setCfg(k, { light_device: (e.target as HTMLSelectElement).value })}>
            ${["Day", "Night"].map((o) => html`<option value=${o} ?selected=${cur === o}>${loc(o)}</option>`)}
          </select>
        </span>
      </div>`;
}

/** Multi-slot Time Slot editor over the outlet's schedule draft. */
export function renderSchedule(st: OutletState, slot: string, n: number): unknown {
  const periods = st.periods(slot, n);
  const accent = st.ctx.accent();
  const edit = (fn: Parameters<OutletState["editPeriods"]>[2]) => st.editPeriods(slot, n, fn);
  const letters = dayLetters();
  return html`
      <div class="ts-editor">
        ${periods.map((p, i) => html`
          <div class="period">
            <div class="period-head">
              <span class="period-name">${loc("Slot {n}", { n: i + 1 })}</span>
              <button class="del" aria-label=${loc("Delete slot")}
                @click=${() => edit((a) => a.splice(i, 1))}>✕</button>
            </div>
            <div class="days">
              ${letters.map((d, di) => {
                const on = p.days.includes(di);
                return html`<button class="day ${on ? "on" : ""}" aria-pressed=${on ? "true" : "false"}
                  style=${on ? `background:${accent};border-color:${accent}` : ""}
                  @click=${() => edit((a) => {
                    const arr = a[i].days;
                    const at = arr.indexOf(di);
                    if (at >= 0) arr.splice(at, 1);
                    else arr.push(di);
                    arr.sort((x, y) => x - y);
                  })}>${d}</button>`;
              })}
            </div>
            <div class="sched-times">
              <div class="tf">
                <span class="tf-lbl">${loc("Start")}</span>
                <input type="time" aria-label=${loc("Start")} .value=${p.start}
                  @change=${(e: Event) => edit((a) => { a[i].start = (e.target as HTMLInputElement).value; })} />
              </div>
              <span class="dash">—</span>
              <div class="tf">
                <span class="tf-lbl">${loc("Stop")}</span>
                <input type="time" aria-label=${loc("Stop")} .value=${p.end}
                  @change=${(e: Event) => edit((a) => { a[i].end = (e.target as HTMLInputElement).value; })} />
              </div>
            </div>
          </div>`)}
        <div class="sched-actions">
          <button class="add"
            @click=${() => edit((a) => a.push({ days: [0, 1, 2, 3, 4, 5, 6], start: "08:00", end: "20:00" }))}>
            ${loc("+ Add slot")}
          </button>
        </div>
      </div>`;
}
