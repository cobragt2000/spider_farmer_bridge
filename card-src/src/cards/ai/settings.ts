// Settings tab: learning data,
// learning speed, device roles, intake air, profiles, display. Every saved
// control stages into the options draft and commits on one Apply/Discard bar;
// the panel picker and the actions act at once.
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { loc } from "../../core/i18n";
import { commitBar } from "../../ui/commit-bar";
import { locHtml } from "../../ui/i18n-html";
import { toggle } from "../../ui/toggle";
import { reseed } from "./actions";
import { AI_ACCENT, type AiContext } from "./context";
import { fmtBytes } from "./model";
import { noPanelDataNote } from "./overview";
import { ambientSection, deviceRolesSection, profilesSection } from "./sections";
import { clampDays, type LearnLevel } from "./options";

/** Learning-speed choices: stored value and label. */
const levels = (): [LearnLevel, string][] => [
  ["slow", loc("Slow (default)")], ["medium", loc("Medium")], ["fast", loc("Fast")], ["now", loc("I Want It Now")],
];

/** Read-only readout of the durable store's coverage. */
function storeStatus(ctx: AiContext): unknown {
  const a = ctx.attrs();
  const rows = Number(a.store_rows ?? 0);
  const days = a.store_days;
  const bytes = Number(a.store_bytes ?? 0);
  const fmt = (ep: number | null | undefined) => ep ? new Date(ep * 1000).toLocaleDateString(undefined,
    { month: "short", day: "numeric" }) : "—";
  const range = a.store_first && a.store_last ? `${fmt(a.store_first)} – ${fmt(a.store_last)}` : "—";
  const recent = a.store_recent;
  const win = Number(a.store_recent_s ?? 300) || 300;
  const rph = recent == null ? null : Math.round(Number(recent) * 3600 / win);
  const rate = rph == null ? "—"
    : rph === 0 ? loc("0/hr (steady)")
    : `${rph.toLocaleString()}/hr`;
  return html`<div class="store-stat">
      <div class="ss-row"><ha-icon icon="mdi:database"></ha-icon>
        <span>${loc("Durable store")}</span><span class="ss-v">${loc("{n} samples", { n: rows.toLocaleString() })}</span></div>
      <div class="ss-row"><ha-icon icon="mdi:pulse"></ha-icon>
        <span>${loc("Capture rate")}</span><span class="ss-v">${rate}</span></div>
      <div class="ss-row"><ha-icon icon="mdi:calendar-range"></ha-icon>
        <span>${loc("Coverage")}</span><span class="ss-v">${days != null ? loc("{n} days", { n: days }) : "—"} · ${range}</span></div>
      <div class="ss-row"><ha-icon icon="mdi:harddisk"></ha-icon>
        <span>${loc("Database size")}</span><span class="ss-v">${fmtBytes(bytes)}</span></div>
    </div>`;
}

function learningData(ctx: AiContext): unknown {
  const o = ctx.options;
  if (ctx.attrs().store_enabled) {
    return html`<div class="note">${loc("Learns only from live capture once adaptive climate is on — stored the moment a device switches or the air moves, no HA history imported. Read-only.")}</div>
          ${storeStatus(ctx)}
          <button class="reseed" ?disabled=${ctx.status.busy} @click=${() => void reseed(ctx)}>
            <ha-icon icon="mdi:database-remove"></ha-icon>${loc("Clean learning data")}</button>`;
  }
  return html`<div class="note">${loc("The durable training store is off, so it learns from Home Assistant's recorder history. It does not control anything.")}</div>
          <div class="toggle-row"><span>${loc("History window")}</span>
            <span class="daybox">
              <input type="number" min="1" max="90" aria-label=${loc("History window")} .value=${String(o.value("days"))}
                @change=${(e: Event) => o.stage({ days: clampDays(Number((e.target as HTMLInputElement).value)) })}>
              <span class="unit">${loc("days")}</span>
            </span>
          </div>`;
}

function settingsBody(ctx: AiContext): unknown {
  const o = ctx.options;
  const level = o.value("learnLevel");
  const hideTabs = o.value("hideTabs");
  const hour12 = o.value("hour12");
  const msg = ctx.status.msg;
  return html`
      <div class="sec-h">${loc("Learning data")}</div>
      ${learningData(ctx)}
      ${msg ? html`<div class="msg" role="status">${msg}</div>` : nothing}
      <div class="toggle-row"><span>${loc("Learning speed")}
        <small>${loc("— how quickly the model adapts to changes")}</small></span>
        <select aria-label=${loc("Learning speed")} .value=${live(level)}
          @change=${(e: Event) => o.stage({ learnLevel: (e.target as HTMLSelectElement).value as LearnLevel })}>
          ${levels().map(([v, l]) => html`<option value=${v} ?selected=${v === level}>${l}</option>`)}
        </select>
      </div>
      <div class="note">${locHtml("Window the model fits on: Slow = all data (most stable), Medium ≈ 7 days, Fast ≈ 3 days, {now}. After a tent change (adding/removing a device) pick a faster level so it re-learns from recent data, then dial back to Slow once it settles. {keep}", {
        now: html`<b>${loc("I Want It Now ≈ 1 day")}</b>`,
        keep: html`<b>${loc("Keep the tent closed and unchanged while it learns.")}</b>`,
      })}</div>
      <div class="note">${loc("Capture is automatic: a snapshot is stored the moment a device switches or the air actually moves (at your controller's ~6 s frame rate), and it idles when the tent is steady — so fast swings are caught without storing redundant rows. No setting.")}</div>
      <div class="note set-note">${loc("Adaptive climate must be enabled in the integration options (Settings → Devices & services → Spider Farmer Bridge → Configure). It's read-only — it never actuates a device — so it does not need device control.")}</div>

      ${deviceRolesSection(ctx)}
      ${ambientSection(ctx)}
      ${profilesSection(ctx)}

      <div class="sec-h">${loc("Display")}</div>
      <div class="toggle-row">
        <span>${loc("Hide the tab bar")} <small>${loc("— tap the card title to show it again")}</small></span>
        ${toggle({
          on: hideTabs, accent: AI_ACCENT, label: loc("Hide the tab bar"), title: loc("Hide the tab bar"),
          onToggle: () => o.stage({ hideTabs: !hideTabs }),
        })}
      </div>
      <div class="toggle-row">
        <span>${loc("12-hour time (AM/PM)")}</span>
        ${toggle({
          on: hour12, accent: AI_ACCENT, label: loc("12-hour time (AM/PM)"), title: loc("12-hour time (AM/PM)"),
          onToggle: () => o.stage({ hour12: !hour12 }),
        })}
      </div>
      ${commitBar(AI_ACCENT, o.dirty(), () => void apply(ctx), () => o.discard(), "apply-bar")}`;
}

/** Apply: one set_card_option per changed key, in a fixed order. */
export function apply(ctx: AiContext): Promise<boolean> {
  const o = ctx.options;
 // A staged hide-tabs value resets the title-tap override: the view follows the new default.
  if (o.draft?.hideTabs !== undefined) ctx.viewHidden = null;
  return o.apply();
}

export function renderSettings(ctx: AiContext): unknown {
  const list = ctx.sensors();
  const active = ctx.activePanel();
  const noData = ctx.noPanelData();
  const panels = list.map((s) => s.panel);
  if (noData) panels.unshift(active);
  return html`<div class="set">
      ${panels.length > 1 ? html`
        <div class="toggle-row"><span>${loc("Panel")}</span>
          <select aria-label=${loc("Panel")} @change=${(e: Event) => {
            ctx.panel = (e.target as HTMLSelectElement).value;
            ctx.requestUpdate();
          }}>
            ${panels.map((p) => html`<option value=${p} ?selected=${p === active}>${p}</option>`)}
          </select>
        </div>` : nothing}
      ${noData ? noPanelDataNote(ctx) : settingsBody(ctx)}
    </div>`;
}
