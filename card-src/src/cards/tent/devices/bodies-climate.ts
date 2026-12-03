// Mode-aware bodies of the heater, humidifier and dehumidifier pops. The power toggle shows only in Manual (other modes drive the
// device themselves); gear/wind + power go in ONE apply_bundle so they don't race.

import type { HassEntity } from "../../../core/hass";
import { loc } from "../../../core/i18n";
import { numOpts } from "../../../core/util";
import { liveModeRow, optSelectRow, stagedPeriodRow, stagedRow } from "../controls";
import { ctlRow, cycleRows, deviceBar, infoRow, powerRow } from "./rows";
import type { DevHost, Dev } from "./shared";

interface GearSpec {
  /** Gear range 1..levels (heater 10, humidifier 4) on number.<suffix>_level. */
  levels: number;
  /** The auto mode whose gear select adds "Automatic". */
  autoMode: "Temperature" | "Humidity";
  /** Translated note under the auto-mode gear. */
  note: string;
}

/** Heater and humidifier share one shape (Manual / Time Slot / Cycle / auto mode). */
function gearBody(h: DevHost, dev: Dev, e: HassEntity, spec: GearSpec): unknown[] {
  const { ctx } = h;
  const s = dev.suffix;
  const on = e.state === "on";
  const modeId = ctx.model.eid("select", `${s}_mode_set`);
  const mode = ctx.staging.modeOf(modeId);
  const gearId = ctx.model.eid("number", `${s}_level`);
  const applyId = ctx.model.eid("text", `${s}_apply`);
  const gearOpts = numOpts(1, spec.levels, 1, (n) => `L${n}`);
  const rows: unknown[] = [];
  if (ctx.r.get(modeId)) rows.push(liveModeRow(ctx, "Mode", modeId, dev.id));
  if (mode === "Manual") rows.push(powerRow(ctx, dev.id, dev.label, on));

  if (mode === "Manual") {
    rows.push(optSelectRow(ctx, "Gear", gearId, gearOpts));
    rows.push(deviceBar(h, applyId, { [modeId]: "mode", [gearId]: "gear", [`power:${dev.id}`]: "onoff" }, dev));
  } else if (mode === "Time Slot") {
    const sStart = ctx.model.eid("text", `${s}_schedule_start`);
    const sStop = ctx.model.eid("text", `${s}_schedule_stop`);
    const map = { [modeId]: "mode", [sStart]: "schedule_start", [sStop]: "schedule_end", [gearId]: "gear" };
    rows.push(stagedPeriodRow(ctx, sStart, sStop, "Schedule"));
    rows.push(optSelectRow(ctx, "Gear", gearId, gearOpts));
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Cycle") {
    const map: Record<string, string> = { [modeId]: "mode" };
    Object.assign(map, cycleRows(ctx, s, rows, "Run Time", "Closing Time"), { [gearId]: "gear" });
    rows.push(optSelectRow(ctx, "Gear", gearId, gearOpts));
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === spec.autoMode) {
 // The auto-mode gear adds "Automatic" via the <suffix>_gear select (older integrations: numeric gear).
    const gearSel = ctx.model.eid("select", `${s}_gear`);
    const hasSel = !!ctx.r.get(gearSel);
    const map = hasSel ? { [modeId]: "mode", [gearSel]: "auto_gear" } : { [modeId]: "mode", [gearId]: "gear" };
    rows.push(hasSel ? stagedRow(ctx, "Gear", gearSel) : optSelectRow(ctx, "Gear", gearId, gearOpts));
    rows.push(infoRow(spec.note, ""));
    rows.push(deviceBar(h, applyId, map, dev));
  }
  return rows;
}

export function heaterBody(h: DevHost, dev: Dev, e: HassEntity): unknown[] {
  return gearBody(h, dev, e, {
    levels: 10, autoMode: "Temperature",
    note: loc("Automatic follows the day/night temperature targets; 1–10 sets a fixed level"),
  });
}

export function humidifierBody(h: DevHost, dev: Dev, e: HassEntity): unknown[] {
  return gearBody(h, dev, e, {
    levels: 4, autoMode: "Humidity",
    note: loc("Automatic follows the day/night humidity targets; 1–4 sets a fixed level"),
  });
}

/** Dehumidifier: Wind Speed is Low/High (select <suffix>_level). */
export function dehumidifierBody(h: DevHost, dev: Dev, e: HassEntity): unknown[] {
  const { ctx } = h;
  const on = e.state === "on";
  const modeId = ctx.model.eid("select", "dehumidifier_mode_set");
  const mode = ctx.staging.modeOf(modeId);
  const windId = ctx.model.eid("select", "dehumidifier_level");
  const applyId = ctx.model.eid("text", "dehumidifier_apply");
  const rows: unknown[] = [];
  if (ctx.r.get(modeId)) rows.push(liveModeRow(ctx, "Mode", modeId, dev.id));
  if (mode === "Manual") rows.push(powerRow(ctx, dev.id, dev.label, on));

  if (mode === "Manual") {
    rows.push(ctlRow(ctx, "Wind Speed", windId));
    rows.push(deviceBar(h, applyId, { [modeId]: "mode", [windId]: "wind", [`power:${dev.id}`]: "onoff" }, dev));
  } else if (mode === "Time Slot") {
    const sStart = ctx.model.eid("text", "dehumidifier_schedule_start");
    const sStop = ctx.model.eid("text", "dehumidifier_schedule_stop");
    const map = { [modeId]: "mode", [sStart]: "schedule_start", [sStop]: "schedule_end", [windId]: "wind" };
    rows.push(stagedPeriodRow(ctx, sStart, sStop, "Schedule"));
    rows.push(stagedRow(ctx, "Wind Speed", windId));
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Cycle") {
    const map: Record<string, string> = { [modeId]: "mode" };
    Object.assign(map, cycleRows(ctx, "dehumidifier", rows, "Run Time", "Closing Time"), { [windId]: "wind" });
    rows.push(stagedRow(ctx, "Wind Speed", windId));
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Humidity") {
    const gearSel = ctx.model.eid("select", "dehumidifier_gear");
    const hasSel = !!ctx.r.get(gearSel);
    const map = hasSel ? { [modeId]: "mode", [gearSel]: "auto_gear" } : { [modeId]: "mode", [windId]: "wind" };
    rows.push(stagedRow(ctx, "Wind Speed", hasSel ? gearSel : windId));
    rows.push(infoRow(loc("Runs on the tent's day/night humidity targets, at Low or High power"), ""));
    rows.push(deviceBar(h, applyId, map, dev));
  }
  return rows;
}
