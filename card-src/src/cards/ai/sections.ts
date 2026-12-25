// Settings sections: device roles, intake air, learning profiles
//. Roles and intake sensors stage into the draft.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { loc } from "../../core/i18n";
import { onKeyActivate } from "../../ui/a11y";
import { locHtml } from "../../ui/i18n-html";
import { deleteProfile, loadProfile, saveProfile } from "./actions";
import type { AiContext } from "./context";
import { AI_OUTLET_ROLES, capitalize, type AiProfile } from "./model";

/** Stage a role for an outlet; "" clears the assignment. */
function stageOutletRole(ctx: AiContext, key: string, role: string): void {
  const next = { ...ctx.options.value("outletRoles") };
  if (role) next[key] = role;
  else delete next[key];
  ctx.options.stage({ outletRoles: next });
}

/**
 * Give a plug outlet a learning role so it is learned from its on/off state even
 * in Manual (outlets driven by an HA automation on a sensorless AC strip).
 * Env-mode outlets are detected automatically and shown read-only.
 */
export function deviceRolesSection(ctx: AiContext): unknown {
  const outlets = ctx.assignableOutlets();
  if (!outlets.length) return nothing;
  const roles = ctx.options.value("outletRoles");
  const assigned = outlets.filter((o) => !o.env && roles[o.key]).length;
  const open = ctx.rolesOpen;
  const toggle = () => {
    ctx.rolesOpen = !open;
    ctx.requestUpdate();
  };
  return html`
      <div class="sec-h set-collapse-h" role="button" tabindex="0" aria-expanded=${open ? "true" : "false"}
        @click=${toggle} @keydown=${onKeyActivate(toggle)}>
        <span>${loc("Device roles")}${assigned ? html` <span class="count">${assigned}</span>` : nothing}</span>
        <ha-icon icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
      </div>
      ${open ? html`
        <div class="note">${locHtml("Tag a plug outlet so the AI learns it from its on/off state — use this for outlets you drive from an automation in {manual} (an AC strip has no local sensor, so SF's environment modes won't hold there). Outlets already in an SF environment mode are detected automatically.",
          { manual: html`<b>${loc("Manual")}</b>` })}</div>
        ${outlets.map((o) => {
          const label = `${o.panel.toUpperCase()} · ${loc("Outlet {n}", { n: o.n })}`;
          return html`
          <div class="toggle-row"><span>${label}</span>
            ${o.env
              ? html`<span class="auto-badge" title=${loc("Learned automatically from its SF {mode} mode", { mode: loc(o.mode) })}>${loc("Auto")} · ${loc(o.mode)}</span>`
              : html`<select aria-label=${label} .value=${live(roles[o.key] || "")} @change=${(e: Event) =>
                  stageOutletRole(ctx, o.key, (e.target as HTMLSelectElement).value)}>
                  <option value="" ?selected=${!roles[o.key]}>${loc("None")}</option>
                  ${AI_OUTLET_ROLES.map((r) => html`<option value=${r} ?selected=${roles[o.key] === r}>${loc(capitalize(r))}</option>`)}
                </select>`}
          </div>`;
        })}` : nothing}`;
}

/** Optional intake-air reference sensors (lung-room / outside). */
export function ambientSection(ctx: AiContext): unknown {
  const pick = (label: string, val: string, key: "ambientTemp" | "ambientHumidity", dclass: string) => html`
      <div class="amb-row">
        <span>${label}</span>
        <ha-entity-picker .hass=${ctx.hass} .value=${val} allow-custom-entity
          .includeDomains=${["sensor"]} .includeDeviceClasses=${[dclass]}
          @value-changed=${(e: CustomEvent<{ value?: string }>) => ctx.options.stage({ [key]: e.detail?.value || "" })}>
        </ha-entity-picker>
      </div>`;
  return html`
      <div class="sec-h">${loc("Intake air")} <small>(${loc("recommended")})</small></div>
      <div class="note">${loc("Point these at a lung-room or outside temp/humidity sensor to see a live tent-vs-intake comparison on the Overview.")} ${locHtml("{recommended} — the blower pulls this air, so it's a big driver of tent swings. Leave blank to hide.",
        { recommended: html`<b>${loc("A live intake reference is recommended for AI learning")}</b>` })}</div>
      ${pick(loc("Intake temperature"), ctx.options.value("ambientTemp"), "ambientTemp", "temperature")}
      ${pick(loc("Intake humidity"), ctx.options.value("ambientHumidity"), "ambientHumidity", "humidity")}`;
}

function profiles(ctx: AiContext): AiProfile[] {
  const p = ctx.attrs().profiles;
  return Array.isArray(p) ? p : [];
}

/** Saved learning profiles: save under a name, load (merge) into this grow, delete. */
export function profilesSection(ctx: AiContext): unknown {
  const profs = profiles(ctx);
  const busy = ctx.status.busy;
  return html`
      <div class="sec-h">${loc("Learning profiles")}</div>
      <div class="note">${loc("Save this grow's learned data as a named profile; load it into a new grow with the same setup to warm-start instead of learning from scratch.")}</div>
      <div class="prof-save">
        <input type="text" placeholder=${loc("Profile name")} aria-label=${loc("Profile name")} .value=${ctx.profName}
          @input=${(e: Event) => { ctx.profName = (e.target as HTMLInputElement).value; ctx.requestUpdate(); }}>
        <button class="run prof-btn" ?disabled=${busy || !ctx.profName.trim()}
          @click=${() => void saveProfile(ctx)}><ha-icon icon="mdi:content-save"></ha-icon>${loc("Save")}</button>
      </div>
      ${profs.length ? html`<div class="prof-list">${profs.map((p) => html`
        <div class="prof-row">
          <span class="prof-n" title="${(p.meta?.devices || []).join(", ")}">${p.name}</span>
          <span class="prof-m">${loc("{n} pts", { n: String(p.samples) })} · ${new Date((p.created || 0) * 1000).toLocaleDateString()}</span>
          <button class="pseg" ?disabled=${busy} @click=${() => void loadProfile(ctx, p)}>${loc("Load")}</button>
          <button class="pseg pdel" title=${loc("Delete")} aria-label=${loc("Delete")} @click=${() => void deleteProfile(ctx, p)}>✕</button>
        </div>`)}</div>` : html`<div class="note">${loc("No saved profiles yet.")}</div>`}`;
}
