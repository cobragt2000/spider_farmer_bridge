// Mode-aware bodies of the fan and blower pops: Manual /
// Time Slot / Cycle / Environment. The power toggle shows only in Manual.

import type { HassEntity } from "../../../core/hass";
import { autoOpts, numOpts, offOpts } from "../../../core/util";
import { liveModeRow, optSelectRow, stagedPeriodRow, stagedRow } from "../controls";
import { ctlRow, cycleRows, deviceBar, powerRow, speedRow } from "./rows";
import type { DevHost, Dev } from "./shared";

/** Fan: gears L1-L10, oscillation Off-10, standby below the running gear, natural wind. */
export function fanBody(h: DevHost, dev: Dev, e: HassEntity): unknown[] {
  const { ctx } = h;
  const m = ctx.model;
  const on = e.state === "on";
  const modeId = m.eid("select", "fan_mode_set");
  const mode = ctx.staging.modeOf(modeId);
  const osc = m.eid("number", "fan_oscillation");
  const gear = m.eid("number", "fan_schedule_gear");
  const standby = m.eid("number", "fan_standby_speed");
  const natWind = m.eid("switch", "fan_natural_wind");
  const sStart = m.eid("text", "fan_schedule_start");
  const sStop = m.eid("text", "fan_schedule_stop");

  const gearRow = () => optSelectRow(ctx, "Gear", gear, numOpts(1, 10, 1, (n) => `L${n}`));
  const gearVal = Math.max(1, Math.round(Number(ctx.staging.val(gear)) || 1));
 // Standby sits below the running gear, unless the gear is Automatic (0) or not fetched yet ("").
  const gearAuto = ["", "0"].includes(String(ctx.staging.val(gear)));
  const standbyRow = () => optSelectRow(ctx, "Standby Speed", standby, offOpts(1, gearAuto ? 10 : gearVal - 1));
  const oscRow = () => optSelectRow(ctx, "Oscillation", osc, offOpts(1, 10));
  const extras = (rows: unknown[]) => {
    rows.push(oscRow());
    rows.push(ctlRow(ctx, "Natural Wind", natWind));
  };

  const applyId = m.eid("text", "fan_apply");
  const rows: unknown[] = [];
  if (ctx.r.get(modeId)) rows.push(liveModeRow(ctx, "Mode", modeId, dev.id));
  if (mode === "Manual") rows.push(powerRow(ctx, dev.id, dev.label, on));

  if (mode === "Manual") {
    const pct = Math.round(Number(e.attributes.percentage ?? 0));
    rows.push(speedRow(ctx, dev, on ? pct : 0, 0, 10));
    extras(rows);
    rows.push(deviceBar(h, applyId, { [modeId]: "mode" }, dev));
  } else if (mode === "Time Slot") {
    const map = {
      [modeId]: "mode", [sStart]: "schedule_start", [sStop]: "schedule_end",
      [gear]: "schedule_speed", [standby]: "standby_speed",
    };
    rows.push(stagedPeriodRow(ctx, sStart, sStop, "Schedule"));
    rows.push(gearRow());
    rows.push(standbyRow());
    extras(rows);
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Cycle") {
    const map: Record<string, string> = { [modeId]: "mode" };
    Object.assign(map, cycleRows(ctx, "fan", rows, "Run Duration", "Off Duration"), { [gear]: "schedule_speed", [standby]: "standby_speed" });
    rows.push(gearRow());
    rows.push(standbyRow());
    extras(rows);
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Environment") {
    const runMode = m.eid("select", "fan_run_mode");
    const map = { [modeId]: "mode", [runMode]: "env_submode", [gear]: "schedule_speed", [standby]: "standby_speed" };
    rows.push(stagedRow(ctx, "Run Mode", runMode));
 // The Environment running gear adds "Automatic" (the controller picks the gear).
    rows.push(optSelectRow(ctx, "Gear", gear, autoOpts(1, 10, 1, (n) => `L${n}`)));
    rows.push(standbyRow());
    extras(rows);
    rows.push(deviceBar(h, applyId, map, dev));
  }
  return rows;
}

/** Blower: speed 25-100 %, standby below the running speed, Close-CO2 toggle. */
export function blowerBody(h: DevHost, dev: Dev, e: HassEntity): unknown[] {
  const { ctx } = h;
  const m = ctx.model;
  const on = e.state === "on";
  const modeId = m.eid("select", "blower_mode_set");
  const mode = ctx.staging.modeOf(modeId);
  const runSpeed = m.eid("number", "blower_running_speed");
  const standby = m.eid("number", "blower_standby_speed");
  const closeCo2 = m.eid("switch", "blower_close_co2");
  const applyId = m.eid("text", "blower_apply");
  const sStart = m.eid("text", "blower_schedule_start");
  const sStop = m.eid("text", "blower_schedule_stop");

  const speedSel = () => optSelectRow(ctx, "Running Speed", runSpeed, numOpts(25, 100, 1, (n) => `${n}%`));
 // Automatic (0) or a blank running speed: Standby gets the full 25-100 range.
  const runAuto = ["", "0"].includes(String(ctx.staging.val(runSpeed)));
  const runVal = Math.max(25, Math.round(Number(ctx.staging.val(runSpeed)) || 25));
  const standbyRow = () => optSelectRow(ctx, "Standby Speed", standby, offOpts(25, runAuto ? 100 : runVal - 1));
  const co2Row = () => ctlRow(ctx, "Close CO2 Device", closeCo2);

  const rows: unknown[] = [];
  if (ctx.r.get(modeId)) rows.push(liveModeRow(ctx, "Mode", modeId, dev.id));
  if (mode === "Manual") rows.push(powerRow(ctx, dev.id, dev.label, on));

  if (mode === "Manual") {
    const pct = Math.round(Number(e.attributes.percentage ?? 0));
    rows.push(speedRow(ctx, dev, on ? pct : 0, 25));
    rows.push(co2Row());
    rows.push(deviceBar(h, applyId, { [modeId]: "mode" }, dev));
  } else if (mode === "Time Slot") {
    const map = {
      [modeId]: "mode", [sStart]: "schedule_start", [sStop]: "schedule_end",
      [runSpeed]: "schedule_speed", [standby]: "standby_speed",
    };
    rows.push(stagedPeriodRow(ctx, sStart, sStop, "Schedule"));
    rows.push(speedSel());
    rows.push(standbyRow());
    rows.push(co2Row());
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Cycle") {
    const map: Record<string, string> = { [modeId]: "mode" };
    Object.assign(map, cycleRows(ctx, "blower", rows, "Run Duration", "Off Duration"), { [runSpeed]: "schedule_speed", [standby]: "standby_speed" });
    rows.push(speedSel());
    rows.push(standbyRow());
    rows.push(co2Row());
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Environment") {
    const runMode = m.eid("select", "blower_run_mode");
    const map = { [modeId]: "mode", [runMode]: "env_submode", [runSpeed]: "schedule_speed", [standby]: "standby_speed" };
    rows.push(stagedRow(ctx, "Run Mode", runMode));
 // The Environment running speed adds "Automatic" (the controller picks the %).
    rows.push(optSelectRow(ctx, "Running Speed", runSpeed, autoOpts(25, 100, 1, (n) => `${n}%`)));
    rows.push(standbyRow());
    rows.push(co2Row());
    rows.push(deviceBar(h, applyId, map, dev));
  }
  return rows;
}
