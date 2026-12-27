// Leaf-VPD calibration on the Calibration tab: day and
// night leaf offsets (staged with the tab's Apply bar) and a calibrator that
// averages 5 measured leaf temperatures and stages (avg leaf − live air) into
// the offset picked below.

import { html, nothing } from "lit";
import { ids, sfId } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import type { TentContext } from "../../context";

/** Average of the finite readings, null when none. */
export function leafAverage(spots: number[]): number | null {
  const valid = spots.filter((v) => Number.isFinite(v));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

/** Offset rounded to 0.1 as staged ("−1.5"). */
export const offsetValue = (v: number): string => String(Math.round(v * 10) / 10);

/** "+1.2" / "-0.4". */
const sign = (v: number): string => (v >= 0 ? "+" : "") + v.toFixed(1);

/** The air temperature in the offset's unit (the sensor can be set to another one in HA). */
export function inUnit(v: number, from: unknown, to: unknown): number {
  if (from === "°C" && to === "°F") return (v * 9) / 5 + 32;
  if (from === "°F" && to === "°C") return ((v - 32) * 5) / 9;
  return v;
}

export class LeafCalibrator {
  /** The 5 measured leaf temperatures (seeded with the live air temperature). */
  spots: number[] = [];
  /** Which offset the calibrator fills. */
  target: "day" | "night" = "day";

  constructor(private readonly ctx: TentContext) {}

  private setSpot(i: number, raw: string): void {
    const next = [...this.spots];
    next[i] = parseFloat(raw);
    this.spots = next;
    this.ctx.requestUpdate();
  }

  render(): unknown {
    const ctx = this.ctx;
    if (!ctx.options.get("showLeafVpd")) return nothing; // Leaf VPD hidden in Settings
    const p = ctx.panel;
    const offId = sfId("number", p, "leaf_offset");
    const off = ctx.r.get(offId);
    if (!off) return nothing; // panel has no air temp/humidity
    const unit = off.attributes.unit_of_measurement || "°";
    const temp = ctx.r.get(ids.temperature(p));
    const air = temp && Number.isFinite(+temp.state) ? inUnit(+temp.state, temp.attributes.unit_of_measurement, unit) : null;
    if (this.spots.length !== 5) {
      const seed = air ?? 0;
      this.spots = Array<number>(5).fill(Math.round(seed * 10) / 10);
    }
    const spots = this.spots;
    const avg = leafAverage(spots);
    const derived = avg != null && air != null ? avg - air : null;
    const staging = ctx.staging;
    const stageOff = (v: number) => staging.stage(offId, offsetValue(v));
    const offNightId = sfId("number", p, "leaf_offset_night");
    const hasNight = !!ctx.r.get(offNightId);
    const stageNight = (v: number) => staging.stage(offNightId, offsetValue(v));
    const accent = ctx.accent();
 // One reading box serves both offsets: Day unless Night exists and is picked.
    const calTarget = hasNight ? this.target : "day";
    const stageCal = (v: number) => (calTarget === "night" ? stageNight(v) : stageOff(v));
    const pick = (t: "day" | "night") => () => {
      this.target = t;
      ctx.requestUpdate();
    };
    const offsetRow = (label: string, id: string, stage: (v: number) => void) => html`
      <div class="toggle-row ${staging.has(id) ? "staged" : ""}">
        <span>${loc(label)}</span>
        <span class="num-box">
          <input type="number" step="0.1" .value=${staging.val(id)} aria-label=${loc(label)}
            @change=${(e: Event) => {
              const n = parseFloat((e.target as HTMLInputElement).value);
              if (Number.isFinite(n)) stage(n);
            }} />
          <span class="unit">${unit}</span>
        </span>
      </div>`;
    const seg = (t: "day" | "night", icon: string, label: string) => html`
          <button class="seg ${calTarget === t ? "on" : ""}" aria-pressed=${calTarget === t ? "true" : "false"}
            style=${calTarget === t ? `border-color:${accent};color:${accent}` : nothing}
            @click=${pick(t)}>
            <ha-icon icon=${icon}></ha-icon><span>${loc(label)}</span>
          </button>`;
    return html`
      <div class="section-label" style="margin-top:16px">${loc("Leaf VPD")}</div>
      <div class="set-note">
        ${loc("VPD referenced to the leaf surface, which runs cooler than the air. Under the light leaves transpire and sit well below air; lights-off they settle near air temp — so set a Day and Night offset. Calibrate the day value from measurements if you like, then Apply.")}
      </div>
      ${offsetRow("Leaf offset (day)", offId, stageOff)}
      ${hasNight ? offsetRow("Leaf offset (night)", offNightId, stageNight) : nothing}
      <details class="leaf-cal">
        <summary>${loc("Calibrate from 5 readings")}</summary>
        <div class="set-note">
          ${loc("Point an IR thermometer at 5 leaf spots and enter each. The average becomes leaf temp; the implied offset (leaf − air) fills the offset you pick below — Apply to save it. Measure under the light for Day, lights-off for Night.")}
        </div>
        ${hasNight ? html`
        <div class="seg-row" style="grid-template-columns:repeat(2,1fr);margin-bottom:8px">
          ${seg("day", "mdi:white-balance-sunny", "Day")}
          ${seg("night", "mdi:weather-night", "Night")}
        </div>` : nothing}
        <div class="leaf-spots">
          ${spots.map((v, i) => html`<input type="number" step="0.1"
            aria-label=${loc("Leaf reading {n}", { n: i + 1 })}
            .value=${Number.isFinite(v) ? String(v) : ""}
            @input=${(e: Event) => this.setSpot(i, (e.target as HTMLInputElement).value)} />`)}
        </div>
        <div class="leaf-cal-foot">
          <span>
            ${loc("Avg {value}", { value: avg != null ? avg.toFixed(1) + unit : "—" })}
            · ${loc("offset {value}", { value: derived != null ? sign(derived) + unit : "—" })}
          </span>
          <button class="leaf-apply" ?disabled=${derived == null}
            @click=${() => { if (derived != null) stageCal(derived); }}>
            ${loc(calTarget === "night" ? "Use for night" : "Use for day")}</button>
        </div>
      </details>`;
  }
}
