// Calibration tab: air and soil calibration offsets,
// probe substrates, the leaf-VPD offsets/calibrator and sensor cleaning. Every
// edit is staged (ctx.staging) and committed by the tab's Apply bar.

import { html, nothing } from "lit";
import { PARAM_ALARM } from "../../../../core/constants";
import { isUnavailable } from "../../../../core/hass";
import { ids, sfId } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import { applyBar, rangeSelect, stagedCtl } from "../../controls";
// The Sensor Cleaning section is exported by the Overview module (it shares the tile badge helpers).
import { renderSensorCleaning } from "../../cleaning";
import type { SoilMetric } from "../../model";
import { displayValue, paramEid } from "../overview/params";
import { LeafCalibrator } from "./leaf";

// offset field, label, the live sensor's suffix, and that reading's alarm key (for the actual's colour).
const AIR: [string, string, string, string][] = [
  ["cal_air_temp", "Air Temp", "temperature", PARAM_ALARM.temperature],
  ["cal_air_humidity", "Air Humidity", "humidity", PARAM_ALARM.humidity],
  ["cal_ppfd", "PPFD", "ppfd", PARAM_ALARM.ppfd],
  ["cal_co2", "CO2", "co2", PARAM_ALARM.co2],
];
// offset field, label, the live sensor metric, and that metric's alarm key.
const SOIL: [string, string, SoilMetric, string][] = [
  ["cal_temp", "Temp", "temperature", "tempSoil"],
  ["cal_moisture", "Moisture", "moisture", "humiSoil"],
  ["cal_ec", "EC", "ec", "ECSoil"],
];

/** Decimals shown in a formatted reading ("71.60" -> 2, "40" -> 0). */
function decimalsOf(s: string): number {
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
}
const fmtNum = (n: number, dec: number): string => (Number.isFinite(n) ? n.toFixed(dec) : "—");

/** One calibration control: the raw BASE reading, the staged offset and the resulting ACTUAL
 * (base + calibration) shown above the staged offset dropdown. The actual updates as the offset
 * changes (a live preview) and is coloured by its alarm band. `sensorId` is the live reading entity;
 * returns nothing when the panel has no such offset entity.
 *
 * The controller applies the stored offset to the value it reports, so the live sensor already
 * includes the current calibration. We strip that applied offset to recover the raw reading, then
 * preview raw + staged = the value the controller will report — otherwise a non-zero offset would
 * be counted twice (base already shifted, then the offset added again). */
function calCtl(ctx: TentContext, calId: string, sensorId: string, label: string, alarmKey: string): unknown {
  const calE = ctx.r.get(calId);
  if (!calE) return nothing;
  const e = ctx.r.get(sensorId);
  const off = !e || isUnavailable(e);
  let body: unknown = html`<span class="cl-dim">—</span>`;
  if (e && !off) {
    const unit = String(e.attributes.unit_of_measurement || "");
    const reading = Number(e.state);
    const applied = Number(calE.state);
    const offset = Number(ctx.staging.val(calId));
    const dec = decimalsOf(displayValue(ctx, e, unit));
    const base = Number.isFinite(reading) && Number.isFinite(applied) ? reading - applied : reading;
    const actual = Number.isFinite(base) && Number.isFinite(offset) ? base + offset : base;
    const rc = ctx.targets.readingColor(alarmKey, String(actual));
    const sign = offset < 0 ? "−" : "+";
    body = html`<span class="cl-dim">${fmtNum(base, dec)} ${sign} ${
        fmtNum(Math.abs(offset), decimalsOf(String(Math.abs(offset))))} =</span>
        <span class="cl-act" style=${rc ? `color:${rc.color}` : nothing}>${
        fmtNum(actual, dec)}<span class="unit">${unit}</span></span>`;
  }
  return html`
      <div class="ctl">
        <div class="ctl-label">${loc(label)}</div>
        <div class="cali-live" title=${loc("Live reading")}>${body}</div>
        <div class="ctl-input">${rangeSelect(ctx, calId)}</div>
      </div>`;
}

export class CalibrationTab implements TabModule {
  private readonly leaf: LeafCalibrator;

  constructor(private readonly ctx: TentContext) {
    this.leaf = new LeafCalibrator(ctx);
  }

 /** Every staged-able entity id on the tab, in the fixed Apply order. */
  caliIds(): string[] {
    const ctx = this.ctx;
    const p = ctx.panel;
    const out: string[] = [];
    for (const [f] of AIR) {
      const id = sfId("number", p, f);
      if (ctx.r.get(id)) out.push(id);
    }
    for (const slot of ctx.model.caliSoilSlots()) {
      for (const [f] of SOIL) {
        const id = ids.soilCal(p, slot, f);
        if (ctx.r.get(id)) out.push(id);
      }
      const sub = ids.soilSubstrate(p, slot);
      if (ctx.r.get(sub)) out.push(sub);
    }
    for (const f of ["leaf_offset", "leaf_offset_night"]) {
      const id = sfId("number", p, f);
      if (ctx.r.get(id)) out.push(id);
    }
    return out;
  }

  render(): unknown {
    const ctx = this.ctx;
    const p = ctx.panel;
    const airRows = AIR
      .map(([f, l, suffix, ck]) => calCtl(ctx, sfId("number", p, f), paramEid(ctx, suffix), l, ck))
      .filter((x) => x !== nothing);
    const soilBlocks = ctx.model.caliSoilSlots().map((slot) => {
      const rows = SOIL
        .map(([f, l, metric, ck]) => calCtl(ctx, ids.soilCal(p, slot, f), ids.soil(p, slot, metric), l, ck))
        .filter((x) => x !== nothing);
      const sub = stagedCtl(ctx, ids.soilSubstrate(p, slot), "Substrate");
      return html`
        <div class="env-row">
          <div class="env-row-head">
            <ha-icon icon="mdi:sprout" style="color:${ctx.accent()}"></ha-icon>
            <span>${ctx.model.probeNameForSlot(slot)}</span>
          </div>
          <div class="cali-soil-grid">${rows}${sub !== nothing ? sub : nothing}</div>
        </div>`;
    });
    const leafCal = this.leaf.render();
    if (!airRows.length && !soilBlocks.length && leafCal === nothing) {
      return html`<div class="cali-empty">
        ${loc("No calibration entities yet — they appear once the controller has reported its configuration.")}
      </div>`;
    }
    return html`
      ${airRows.length
        ? html`<div class="section-label">${loc("Air Calibration")}</div>
            <div class="cali-air">${airRows}</div>`
        : nothing}
      ${soilBlocks.length
        ? html`<div class="section-label">${loc("Soil Calibration")}</div>${soilBlocks}`
        : nothing}
      ${leafCal}
      ${renderSensorCleaning(ctx)}
      ${applyBar(ctx, this.caliIds())}`;
  }
}
