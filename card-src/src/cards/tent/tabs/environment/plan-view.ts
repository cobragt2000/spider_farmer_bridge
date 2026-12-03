// Planting Plan read view: banner with
// progress, the current stage (or all stages), Edit / Add stage / From
// template, Start/Stop Plan with "Please Wait" until the plan sensor follows.

import { html, nothing } from "lit";
import { PPFD_TARGET_MIN } from "../../../../core/constants";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import type { TentContext } from "../../context";
import type { PanelModel } from "../../model";
import { fmtNum } from "../../targets";
import { planStageDates } from "./plan-codec";
import { renderStageEditor } from "./plan-editor";
import type { PlanState } from "./plan-state";
import { renderTemplatePicker } from "./templates";

export type PlanInfo = ReturnType<PanelModel["planInfo"]>;
type Stage = Record<string, unknown>;

const BTN_PRIMARY = (acc: string) => `background:${acc};border-color:${acc};color:#0c1f06`;

export function renderPlan(ctx: TentContext, st: PlanState, plan: PlanInfo): unknown {
  if (st.editStage != null && st.draft && st.draft[st.editStage]) return renderStageEditor(ctx, st, st.editStage);
  if (st.templateMode) return renderTemplatePicker(ctx, st);
  const acc = ctx.accent();
  const canToggle = !!ctx.r.get(ids.planEnabled(ctx.panel));
  const stages = plan.stages;
  const prog = plan.progress || {};

 // Only the current stage by default, "Show all" for the rest; Edit pencil per stage.
  const stageList = (curId: unknown) => {
    const curIdx = Math.max(0, stages.findIndex((s) => s.stageId === curId));
    const idxs = st.showAll ? stages.map((_, i) => i) : [curIdx];
    return html`
        <div class="section-label">${loc("Stages")}</div>
        ${idxs.filter((i) => stages[i]).map((i) => renderPlanStage(ctx, st, stages[i], curId, i))}
        ${stages.length > 1 ? html`<button class="plan-editbtn" style="margin:2px 0 6px"
          aria-expanded=${st.showAll ? "true" : "false"}
          @click=${() => st.toggleShowAll()}>
          ${st.showAll ? loc("Show less") : loc("Show all {n} stages", { n: stages.length })}</button>` : nothing}
        <div style="display:flex;gap:10px">
          <button class="plan-btn" style="flex:1" @click=${() => st.addStage()}>${loc("+ Add stage")}</button>
          <button class="plan-btn" style="flex:1" @click=${() => st.openTemplates("append")}>${loc("+ From template")}</button>
        </div>`;
  };

  const startStop = (label: string, running: boolean) => {
 // "Please Wait" only while the pending action has not yet flipped this button's state.
    const waiting = (st.pending === "start" && !running) || (st.pending === "stop" && running);
    if (waiting) {
      return html`
          <button class="plan-btn ${running ? "stop" : "start"}" disabled aria-busy="true"
            style="opacity:.7;cursor:default${running ? "" : `;${BTN_PRIMARY(acc)}`}">
            ${st.pending === "start" ? loc("Starting — Please Wait…") : loc("Stopping — Please Wait…")}
          </button>`;
    }
    return html`
        <button class="plan-btn ${running ? "stop" : "start"}"
          style=${running ? "" : BTN_PRIMARY(acc)}
          @click=${() => st.startStop(running)}>
          ${loc(label)}</button>`;
  };

  if (!plan.active) {
    if (!stages.length) {
      return html`
          <div class="plan-empty">
            <ha-icon icon="mdi:sprout-outline"></ha-icon>
            <div class="plan-empty-title">${loc("No planting plan running")}</div>
            <div class="plan-empty-sub">
              ${loc("Create a plan here, or in the Spider Farmer app. While a plan runs the manual Environment targets pause.")}
            </div>
            <div style="display:flex;gap:10px;max-width:340px;margin:14px auto 0">
              <button class="plan-btn" style="flex:1;${BTN_PRIMARY(acc)}"
                @click=${() => st.openTemplates("new")}>${loc("From template")}</button>
              <button class="plan-btn" style="flex:1"
                @click=${() => st.startEdit(true)}>${loc("Custom")}</button>
            </div>
          </div>`;
    }
    return html`
        <div class="plan-banner">
          <ha-icon icon="mdi:sprout-outline" style="color:var(--secondary-text-color)"></ha-icon>
          <div style="flex:1">
            <div class="plan-banner-title">${loc("Planting plan stopped")}</div>
            <div class="plan-banner-sub">
              ${loc(stages.length === 1 ? "{n} stage · running the manual Environment targets"
                : "{n} stages · running the manual Environment targets", { n: stages.length })}
            </div>
          </div>
        </div>
        ${stageList(null)}
        ${canToggle ? html`<div class="plan-actions">${startStop("Start Plan", false)}</div>` : nothing}`;
  }

  const cur = stages.find((s) => s.stageId === prog.stageId) || stages[0];
  const pct = Number(prog.progress);
  const hasBar = Number.isFinite(pct);
  const days: string[] = [];
  if (prog.planted != null) days.push(loc("{n} planted", { n: fmtNum(prog.planted) }));
  if (prog.remain != null) days.push(loc("{n} left", { n: fmtNum(prog.remain) }));
  if (prog.totalDays != null) days.push(loc("{n} total", { n: fmtNum(prog.totalDays) }));
  return html`
      <div class="plan-banner">
        <ha-icon icon="mdi:sprout" style="color:${acc}"></ha-icon>
        <div style="flex:1">
          <div class="plan-banner-title">${(cur && cur.label) || loc("Planting plan active")}</div>
          <div class="plan-banner-sub">
            ${days.length ? loc("{days} days", { days: days.join(" · ") })
              : loc(stages.length === 1 ? "{n} stage · managed by the controller" : "{n} stages · managed by the controller", { n: stages.length })}
          </div>
        </div>
        ${hasBar ? html`<div class="plan-pct" style="color:${acc}">${Math.round(pct)}%</div>` : nothing}
      </div>
      ${hasBar
        ? html`<div class="plan-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
            aria-valuenow=${Math.max(0, Math.min(100, Math.round(pct)))}><div class="plan-bar-fill"
            style="width:${Math.max(0, Math.min(100, pct))}%;background:${acc}"></div></div>`
        : nothing}
      ${stageList(prog.stageId)}
      ${canToggle ? html`<div class="plan-actions">${startStop("Stop Plan", true)}</div>` : nothing}
      <div class="plan-note">
        <ha-icon icon="mdi:information-outline"></ha-icon>
        <span>${loc("While a plan is active the controller sets temperature, humidity and CO₂ from the plan schedule. Switch to Environment to see the manual targets used when no plan runs.")}</span>
      </div>`;
}

/** One stage card: name, Current badge, Edit pencil, dates, N/D pairs and lights. */
function renderPlanStage(ctx: TentContext, st: PlanState, s: Stage, currentId: unknown, idx: number): unknown {
  const acc = ctx.accent();
  const isCurrent = currentId != null && s.stageId === currentId;
  const dates = planStageDates(s);
  const pair = (label: string, night: unknown, day: unknown, suffix = "") => html`
      <div class="plan-metric">
        <span class="plan-metric-label">${loc(label)}</span>
        <span class="plan-metric-vals">
          <span>${loc("N {value}", { value: fmtNum(night) + suffix })}</span>
          <span>${loc("D {value}", { value: fmtNum(day) + suffix })}</span>
        </span>
      </div>`;
 // A plan light is a schedule: badges are the photoperiod + intensity (or PPFD target).
  const lightRow = (label: string, L: unknown) => {
    if (!L || typeof L !== "object") return nothing;
    const l = L as Record<string, unknown>;
    const mode = l.mode || "";
    let a = "", b = "";
    if (mode === "Manual") {
      const bri = Number(l.ts_bri) || 0;
      a = bri > 0 ? `${bri}%` : loc("Off");
    } else if (mode === "PPFD") {
      a = `${String(l.ppfd_start)}–${String(l.ppfd_stop)}`;
 // 20 µmol is the target floor; the editor shows it as the default, so this must too.
      b = `PPFD ${Math.max(PPFD_TARGET_MIN, Math.round(Number(l.ppfd_target) || 0))}`;
    } else {
      a = `${String(l.ts_start)}–${String(l.ts_stop)}`;
      b = `${Math.round(Number(l.ts_bri) || 0)}%`;
    }
    return html`
        <div class="plan-metric">
          <span class="plan-metric-label">${loc(label)}</span>
          <span class="plan-metric-vals">
            ${a ? html`<span>${a}</span>` : nothing}
            ${b ? html`<span>${b}</span>` : nothing}
          </span>
        </div>`;
  };
  const has1 = st.lightHas("light1");
  const has2 = st.lightHas("light2");
  const edit = () => st.openStage(idx);
  return html`
      <div class="plan-stage ${isCurrent ? "current" : ""}"
        style=${isCurrent ? `border-color:${acc}` : ""}>
        <div class="plan-stage-head">
          <span class="plan-stage-dot" style="background:${acc}"></span>
          <span class="plan-stage-name">${s.label || loc("Stage")}</span>
          ${isCurrent
            ? html`<span class="plan-stage-badge" style="color:${acc};border-color:${acc}">${loc("Current")}</span>`
            : nothing}
          ${idx >= 0 ? html`<ha-icon icon="mdi:pencil" class="plan-stage-edit"
            role="button" tabindex="0" aria-label=${loc("Edit stage")}
            @click=${edit} @keydown=${onKeyActivate(edit)}></ha-icon>` : nothing}
        </div>
        ${dates ? html`<div class="plan-stage-dates">${dates}</div>` : nothing}
        <div class="plan-stage-grid">
          ${st.envHas("temp") ? pair("Temp", ctx.targets.fmtTemp(s.temp_night), ctx.targets.fmtTemp(s.temp_day)) : nothing}
          ${st.envHas("humi") ? pair("Humidity", s.humi_night, s.humi_day, "%") : nothing}
          ${st.envHas("co2") ? pair("CO₂", s.co2_night, s.co2_day, "") : nothing}
          ${has1 ? lightRow(has2 ? "Light 1" : "Light", s.light1) : nothing}
          ${has2 ? lightRow("Light 2", s.light2) : nothing}
        </div>
      </div>`;
}
