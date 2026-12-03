// Mode-aware body of a light pop: Manual / Time Slot /
// PPFD (/ PPFD - Plan while a plan runs). Mode and power show in every mode.

import { html } from "lit";
import type { HassEntity } from "../../../core/hass";
import { loc } from "../../../core/i18n";
import { numOpts, offOpts } from "../../../core/util";
import { liveModeRow, optSelect, optSelectRow, stagedPeriodRow } from "../controls";
import { durMinutes, durationText, tempThresholdOpts } from "./format";
import { brightnessRow, deviceBar, infoRow, powerRow } from "./rows";
import type { DevHost, Dev } from "./shared";

const pctOpts = () => numOpts(11, 100, 1, (n) => `${n}%`);
const fadeOpts = () => offOpts(1, 60, 1, (n) => `${n} min`);

export function lightBody(h: DevHost, dev: Dev, e: HassEntity): unknown[] {
  const { ctx } = h;
  const m = ctx.model;
  const s = dev.suffix;
  const on = e.state === "on";
  const modeId = m.eid("select", `${s}_mode`);
  const mode = ctx.staging.modeOf(modeId);

  const curBriE = ctx.r.get(m.eid("sensor", `${s}_brightness`));
  const curPpfdE = ctx.r.get(m.eid("sensor", "ppfd"));
  const briTxt = curBriE && Number.isFinite(Number(curBriE.state)) ? `${Math.round(Number(curBriE.state))}%` : "—";
  const ppfdTxt = curPpfdE && Number.isFinite(Number(curPpfdE.state)) ? `${Math.round(Number(curPpfdE.state))} µmol` : "—";

  const applyId = m.eid("text", `${s}_apply`);
  const goDark = m.eid("number", `${s}_go_dark`);
  const turnOff = m.eid("number", `${s}_turn_off`);
  const thresholds = (rows: unknown[]) => {
    rows.push(optSelectRow(ctx, "Go dark", goDark, tempThresholdOpts(ctx)));
    rows.push(optSelectRow(ctx, "Turn off", turnOff, tempThresholdOpts(ctx)));
  };
  const rows: unknown[] = [];
 // While a plan runs the controller offers only Manual / PPFD - Plan.
  const modeOpts = m.planInfo().active ? ["Manual", "PPFD - Plan"] : ["Manual", "Time Slot", "PPFD"];
  if (ctx.r.get(modeId)) rows.push(liveModeRow(ctx, "Mode", modeId, undefined, modeOpts));
  rows.push(powerRow(ctx, dev.id, dev.label, on));

  if (mode === "Manual") {
    const bri = Math.round((Number(e.attributes.brightness ?? 0) / 255) * 100);
    const map = { [modeId]: "mode", [goDark]: "dim_threshold", [turnOff]: "off_threshold" };
    rows.push(brightnessRow(ctx, dev, on ? bri : 0));
    rows.push(infoRow(loc("Current PPFD"), ppfdTxt));
    thresholds(rows);
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "Time Slot") {
    const startId = m.eid("text", `${s}_schedule_start`);
    const stopId = m.eid("text", `${s}_schedule_stop`);
    const briId = m.eid("number", `${s}_schedule_brightness`);
    const fadeId = m.eid("number", `${s}_fade`);
    const map = {
      [modeId]: "mode", [startId]: "schedule_start", [stopId]: "schedule_end",
      [briId]: "schedule_brightness", [fadeId]: "fade_minutes",
      [goDark]: "dim_threshold", [turnOff]: "off_threshold",
    };
    rows.push(infoRow(loc("Current"), `${briTxt} · ${ppfdTxt}`));
    const dur = durationText(ctx, startId, stopId);
    if (dur) rows.push(infoRow(loc("Light duration"), dur));
    rows.push(stagedPeriodRow(ctx, startId, stopId, "Lighting period"));
    rows.push(optSelectRow(ctx, "Target Brightness", briId, pctOpts()));
    rows.push(optSelectRow(ctx, "Simulate Sunrise/Sunset", fadeId, fadeOpts()));
    thresholds(rows);
    rows.push(deviceBar(h, applyId, map, dev));
  } else if (mode === "PPFD" || mode === "PPFD - Plan") {
    const startId = m.eid("text", `${s}_ppfd_start`);
    const stopId = m.eid("text", `${s}_ppfd_stop`);
    const targetId = m.eid("number", `${s}_ppfd_target`);
    const fadeId = m.eid("number", `${s}_ppfd_fade`);
    const minId = m.eid("number", `${s}_ppfd_min`);
    const maxId = m.eid("number", `${s}_ppfd_max`);
    const map = {
      [modeId]: "mode", [startId]: "ppfd_start", [stopId]: "ppfd_end",
      [targetId]: "ppfd_target", [fadeId]: "ppfd_fade_minutes",
      [minId]: "ppfd_min", [maxId]: "ppfd_max",
      [goDark]: "dim_threshold", [turnOff]: "off_threshold",
    };
    rows.push(infoRow(loc("Current"), `${briTxt} · ${ppfdTxt}`));
    const dur = durationText(ctx, startId, stopId);
    const durMin = durMinutes(ctx, startId, stopId);
    const tgt = Number(ctx.r.get(targetId)?.state);
    if (dur && durMin != null && Number.isFinite(tgt)) {
      const dli = (tgt * durMin * 60) / 1e6;
      rows.push(infoRow(loc("DLI · duration"), `${dli.toFixed(2)} mol/m²/day · ${dur}`));
    } else if (dur) {
      rows.push(infoRow(loc("Light duration"), dur));
    }
    rows.push(stagedPeriodRow(ctx, startId, stopId, "Lighting period"));
 // Target PPFD with the current reading beside it.
    rows.push(html`<div class="dev-row ${ctx.staging.has(targetId) ? "staged" : ""}">
        <span class="dev-lbl">${loc("Target PPFD")}</span>
        <div class="ctl-input">${optSelect(ctx, targetId, numOpts(20, 2000, 10, (n) => `${n} µmol`))}</div>
        <span class="dev-val" style="margin-left:8px" title=${loc("current")}>${ppfdTxt}</span>
      </div>`);
    rows.push(optSelectRow(ctx, "Dimming Range Min", minId, pctOpts()));
    rows.push(optSelectRow(ctx, "Dimming Range Max", maxId, pctOpts()));
    rows.push(optSelectRow(ctx, "Simulate Sunrise/Sunset", fadeId, fadeOpts()));
    thresholds(rows);
    rows.push(deviceBar(h, applyId, map, dev));
  }
  return rows;
}
