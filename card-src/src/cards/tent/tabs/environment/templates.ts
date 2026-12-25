// Planting-plan template picker: the built-in templates
// and "My templates" (card_options plan_templates), for a new plan or to add a
// stage to the plan being edited.

import { html, nothing } from "lit";
import { loc } from "../../../../core/i18n";
import type { TentContext } from "../../context";
import { PLAN_PRESETS, type PlanTemplate } from "./plan-codec";
import type { PlanState } from "./plan-state";

export function renderTemplatePicker(ctx: TentContext, st: PlanState): unknown {
  const acc = ctx.accent();
  const append = st.templateMode === "append";
  const isF = st.isF();
  const tU = isF ? "°F" : "°C";
  const c = (v: number) => (isF ? Math.round((v * 9) / 5 + 32) : Math.round(v * 10) / 10);
  const my = st.templates();
  const cloud = st.cloud();
  const admin = st.isAdmin();
 // `name` is display text already (template names are the user's own words, never translated).
  const row = (name: string, sub: string, use: () => void, del?: () => void, extra: unknown = nothing) => html`
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--divider-color,#2a2f31)">
        <div style="display:flex;flex-direction:column;gap:2px;min-width:0">
          <span style="font-weight:600">${name}</span>
          <span style="font-size:12px;color:var(--secondary-text-color)">${sub}</span>
        </div>
        <span style="display:flex;gap:6px;flex:none">
          ${extra}
          <button class="plan-editbtn" style="border-color:${acc};color:${acc}"
            aria-label=${loc("Use {name}", { name })} @click=${use}>${loc("Use")}</button>
          ${del ? html`<button class="plan-editbtn" aria-label=${loc("Delete {name}", { name })}
            @click=${del}>${loc("Delete")}</button>` : nothing}
        </span>
      </div>`;
 // Signed in: offer to save the template to the account, or say it is there.
  const toAccount = (t: PlanTemplate): unknown => {
    const there = st.inCloud(t);
    if (there === null) return nothing;
    if (there) return html`<span style="align-self:center;font-size:12px;color:var(--secondary-text-color)">☁️ ${loc("In your account")}</span>`;
    return html`<button class="plan-editbtn" ?disabled=${st.cloudBusy !== ""}
      aria-label=${loc("Save {name} to your Spider Farmer account", { name: t.name })}
      @click=${() => st.saveToCloud(t)}>${st.cloudBusy === `save:${t.name}` ? loc("Saving…") : loc("Save to account")}</button>`;
  };
  return html`
      <div class="section-label">${append ? loc("Add a stage from a template") : loc("New plan from a template")}</div>
      <div style="font-size:12px;color:var(--secondary-text-color);margin:2px 0 4px">${loc("System templates")}</div>
      ${PLAN_PRESETS.map((p) => row(
        `${p.emoji} ${loc(p.label)}`,
        p.key === "dry" ? loc("lights off · dark · set dates on apply")
          : `${c(p.tC)}/${c(p.tCn)}${tU} · ${p.hd}/${p.hn}% RH · PPFD ${p.ppfd}`,
        () => st.usePreset(p, append)))}
      <div style="font-size:12px;color:var(--secondary-text-color);margin:12px 0 4px">${loc("My templates")}</div>
      ${my.length
        ? my.map((t) => {
            const n = Array.isArray(t.stages) ? t.stages.length : 0;
            return row(`💾 ${t.name}`, loc(n === 1 ? "{n} stage" : "{n} stages", { n }),
              () => st.useTemplate(t.name, append), () => st.deleteTemplate(t.name), toAccount(t));
          })
        : html`<div style="font-size:12px;color:var(--secondary-text-color);padding:6px 0">
            ${loc("No saved templates yet — build or edit a plan, then “Save as template”.")}</div>`}
      ${admin && (cloud.loading || cloud.rows.length > 0) ? html`
        <div style="font-size:12px;color:var(--secondary-text-color);margin:12px 0 4px">${loc("From your Spider Farmer account")}</div>
        ${cloud.loading && !cloud.rows.length
          ? html`<div style="font-size:12px;color:var(--secondary-text-color);padding:6px 0">${loc("Loading profiles\u2026")}</div>`
          : cloud.rows.map((p) => row(
              `\u2601\uFE0F ${p.source === "preset" ? loc(p.name) : p.name}`,
              p.source === "preset" ? loc("Spider Farmer preset") : loc("Your saved profile"),
              () => void st.useCloudProfile(p, append)))}` : nothing}
      <button class="plan-btn" style="margin-top:12px" @click=${() => st.openTemplates(null)}>${loc("Cancel")}</button>`;
}
