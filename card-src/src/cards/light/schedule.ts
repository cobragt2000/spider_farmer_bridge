// Schedule editor of <spider-light-card>: the
// multi-period, weekday-aware editor over sensor.sf_<se>_schedule (applied with
// sf.set_se_schedule), and the legacy single-period fallback over the
// schedule_start/stop texts and brightness/fade numbers (staged by entity id).
import { html, nothing } from "lit";
import type { HassEntity, HassReader } from "../../core/hass";
import { ids, sfId } from "../../core/ids";
import { loc } from "../../core/i18n";
import { dayLetters } from "../../core/util";
import { sliderBubble } from "../../ui/slider";

export interface SePeriod {
  enabled: number;
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  /** "HH:MM" */
  start: string;
  end: string;
  brightness: number;
  /** minutes */
  fade: number;
}

/** Entity ids of one SE light slot. */
export function seIds(slot: string) {
  return {
    light: ids.seLight(slot),
    modeSelect: sfId("select", slot, "mode"),
    modeSensor: sfId("sensor", slot, "mode"),
    schedule: sfId("sensor", slot, "schedule"),
    start: sfId("text", slot, "schedule_start"),
    stop: sfId("text", slot, "schedule_stop"),
    brightness: sfId("number", slot, "schedule_brightness"),
    fade: sfId("number", slot, "sunrise_sunset_fade"),
  };
}

/** A new period ("+ Add period"). */
export const NEW_PERIOD: Readonly<SePeriod> = {
  enabled: 1, days: [0, 1, 2, 3, 4, 5, 6], start: "08:00", end: "20:00", brightness: 50, fade: 0,
};

export interface ScheduleHost {
  readonly r: HassReader;
  accent(): string;
  /** The periods shown: the draft while editing, else the sensor's. */
  periods(slot: string): SePeriod[];
  /** Copy the periods into the draft and change them. */
  edit(slot: string, fn: (periods: SePeriod[]) => void): void;
  /** Staged value of a legacy entity (by id), else `fallback`. */
  cur(key: string, fallback: string): string;
  stageCtl(key: string, value: string): void;
}

/** <span class="sl-live"><input type=range …><span class="sl-bub"></span></span>. */
export function rangeField(o: {
  min: number | string; max: number | string; step?: number | string; value: string | number;
  unit: string; accent: string; label: string; cls?: string; disabled?: boolean;
  onChange: (value: string) => void;
}): unknown {
  return html`<span class="sl-live${o.cls ? ` ${o.cls}` : ""}">
            <input type="range" min=${o.min} max=${o.max} step=${o.step ?? nothing} .value=${String(o.value)}
              style="accent-color:${o.accent}" data-unit=${o.unit} ?disabled=${!!o.disabled}
              aria-label=${o.label}
              @input=${sliderBubble}
              @change=${(e: Event) => o.onChange((e.target as HTMLInputElement).value)} />
            <span class="sl-bub"></span>
          </span>`;
}

/** Multi-period editor when the schedule sensor exists, else the legacy entities. */
export function renderSchedule(h: ScheduleHost, slot: string): unknown {
  if (!h.r.get(seIds(slot).schedule)) return renderScheduleLegacy(h, slot);
  const periods = h.periods(slot);
  const accent = h.accent();
  return html`
      <div class="section-label">${loc("Schedule")}</div>
      ${periods.map((p, i) => renderPeriod(h, slot, p, i, accent))}
      <div class="sched-actions">
        <button class="add"
          @click=${() => h.edit(slot, (a) => a.push({ ...NEW_PERIOD, days: [...NEW_PERIOD.days] }))}>
          ${loc("+ Add period")}
        </button>
      </div>`;
}

function toggleDay(days: number[], di: number): void {
  const k = days.indexOf(di);
  if (k >= 0) days.splice(k, 1);
  else days.push(di);
  days.sort((x, y) => x - y);
}

function renderPeriod(h: ScheduleHost, slot: string, p: SePeriod, i: number, accent: string): unknown {
  const val = (e: Event) => (e.target as HTMLInputElement).value;
  const days = Array.isArray(p.days) ? p.days : [];
  return html`
      <div class="period">
        <div class="period-head">
          <span class="period-name">${loc("Period {n}", { n: i + 1 })}</span>
          <button class="del" aria-label=${loc("Delete period")}
            @click=${() => h.edit(slot, (a) => a.splice(i, 1))}>✕</button>
        </div>
        <div class="days">
          ${dayLetters().map((d, di) => html`<button
              class="day ${days.includes(di) ? "on" : ""}"
              style=${days.includes(di) ? `background:${accent};border-color:${accent}` : ""}
              aria-pressed=${days.includes(di) ? "true" : "false"}
              @click=${() => h.edit(slot, (a) => toggleDay(Array.isArray(a[i].days) ? a[i].days : (a[i].days = []), di))}>${d}</button>`)}
        </div>
        <div class="sched-times">
          <div class="tf">
            <span class="tf-lbl">${loc("Start")}</span>
            <input type="time" .value=${p.start} aria-label=${loc("Start")}
              @change=${(e: Event) => h.edit(slot, (a) => { a[i].start = val(e); })} />
          </div>
          <span class="dash">—</span>
          <div class="tf">
            <span class="tf-lbl">${loc("Stop")}</span>
            <input type="time" .value=${p.end} aria-label=${loc("Stop")}
              @change=${(e: Event) => h.edit(slot, (a) => { a[i].end = val(e); })} />
          </div>
        </div>
        <div class="num-row">
          <span class="nr-lbl">${loc("Brightness")}</span>
          ${rangeField({
            min: 11, max: 100, value: p.brightness, unit: "%", accent, label: loc("Brightness"),
            onChange: (v) => h.edit(slot, (a) => { a[i].brightness = Number(v); }),
          })}
          <span class="nr-val">${p.brightness}%</span>
        </div>
        <div class="num-row">
          <span class="nr-lbl">${loc("Sun fade")}</span>
          ${rangeField({
            min: 0, max: 30, value: p.fade, unit: "m", accent, label: loc("Sun fade"),
            onChange: (v) => h.edit(slot, (a) => { a[i].fade = Number(v); }),
          })}
          <span class="nr-val">${p.fade}m</span>
        </div>
      </div>`;
}

/** Legacy single period: start/stop texts and brightness/fade numbers, staged by entity id. */
function renderScheduleLegacy(h: ScheduleHost, slot: string): unknown {
  const e = seIds(slot);
  const start = h.r.get(e.start);
  const stop = h.r.get(e.stop);
  const briN = h.r.get(e.brightness);
  const fade = h.r.get(e.fade);
  if (!start && !stop && !briN && !fade) return nothing;
  return html`
      <div class="section-label">${loc("Schedule")}</div>
      ${start || stop
        ? html`<div class="sched-times">
            ${timeField(h, e.start, "Start")}
            <span class="dash">—</span>
            ${timeField(h, e.stop, "Stop")}
          </div>`
        : nothing}
      ${briN ? numRow(h, e.brightness, "Brightness", briN) : nothing}
      ${fade ? numRow(h, e.fade, "Sunrise / sunset fade", fade) : nothing}`;
}

const liveText = (e: HassEntity): string => (e.state === "unknown" || e.state === "unavailable" ? "" : e.state);

function timeField(h: ScheduleHost, id: string, label: "Start" | "Stop"): unknown {
  const e = h.r.get(id);
  if (!e) return nothing;
  const v = h.cur(id, liveText(e));
  const text = label === "Start" ? loc("Start") : loc("Stop");
  return html`<div class="tf">
      <span class="tf-lbl">${text}</span>
      <input type="time" .value=${v} aria-label=${text}
        @change=${(ev: Event) => h.stageCtl(id, (ev.target as HTMLInputElement).value)} />
    </div>`;
}

function numRow(h: ScheduleHost, id: string, label: "Brightness" | "Sunrise / sunset fade", e: HassEntity): unknown {
  const min = e.attributes.min ?? 0;
  const max = e.attributes.max ?? 100;
  const step = e.attributes.step ?? 1;
  const unit = e.attributes.unit_of_measurement ?? "";
  const v = h.cur(id, liveText(e));
  const text = label === "Brightness" ? loc("Brightness") : loc("Sunrise / sunset fade");
  return html`<div class="num-row">
      <span class="nr-lbl">${text}</span>
      ${rangeField({ min, max, step, value: v, unit, accent: h.accent(), label: text, onChange: (val) => h.stageCtl(id, val) })}
      <span class="nr-val">${v}${unit}</span>
    </div>`;
}
