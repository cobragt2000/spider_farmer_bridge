// Climate AI tile on the Overview: learning confidence
// with a forecast-test glance; expands to per-metric confidence and links to the
// Climate AI tab.
import { html, nothing } from "lit";
import { isUnavailable, type HassEntity } from "../../../../core/hass";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import type { OverviewView } from "./view";

interface AiModel { confidence?: unknown; forecast?: { status?: unknown } }
type Models = Record<string, AiModel | undefined>;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const models = (v: unknown): Models => obj(v) as Models;
const fcStatus = (m: AiModel | undefined): string | undefined => {
  const s = m && m.forecast && typeof m.forecast === "object" ? m.forecast.status : undefined;
  return typeof s === "string" ? s : undefined;
};
const fcColor = (fc?: string) => (fc === "passed" ? "#4caf50" : fc === "failed" ? "#e57373" : "#9e9e9e");
const fcMark = (fc?: string) => (fc === "passed" ? "✓" : fc === "failed" ? "✕" : "…");

const META: Record<string, [string, () => string]> = {
  temperature: ["mdi:thermometer", () => loc("Temperature")],
  humidity: ["mdi:water-percent", () => loc("Humidity")],
  vpd: ["mdi:water-opacity", () => loc("VPD")],
};

export function renderAiTile(ov: OverviewView): unknown {
  const { ctx, st } = ov;
  const p = ctx.panel;
  const e = p ? ctx.r.get(ids.aiConfidence(p)) : undefined;
  if (!e || isUnavailable(e)) return nothing;
  const conf = Math.round(parseFloat(e.state) || 0);
  const open = st.aiTileOpen;
  const fcm = models(e.attributes.models);
  const fcDots = ["temperature", "humidity", "vpd"].filter((k) => fcm[k]).map((k) => {
    const fc = fcStatus(fcm[k]);
    return html`<span style="color:${fcColor(fc)};font-weight:700">${fcMark(fc)}</span>`;
  });
  const act = () => ov.set("aiTileOpen", !open);
  return html`<div class="section-label">${loc("Climate AI")}</div>
      <div class="grid">
        <div class="tile clickable ${open ? "active" : ""}" role="button" tabindex="0"
          aria-expanded=${open ? "true" : "false"}
          @click=${act} @keydown=${onKeyActivate(act)}>
          <div class="tile-label"><span class="tl-name">${loc("Learning")}</span>
            <span class="tl-right"><ha-icon class="tile-more" icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon></span>
          </div>
          <ha-icon icon="mdi:brain" style="color:${ctx.accent()}"></ha-icon>
          <div class="tile-val">${conf}<span class="unit">%</span></div>
          <div class="tile-target">${loc("confidence")}</div>
          ${fcDots.length ? html`<div class="tile-target ai-fc-glance" title=${loc("Forecast test per metric — temperature · humidity · VPD")}>${loc("forecast")} ${fcDots}</div>` : nothing}
        </div>
      </div>
      ${open ? aiTileExp(ov, e) : nothing}`;
}

/** Per-metric confidence (overall, day, night) and forecast-test status. */
function aiTileExp(ov: OverviewView, e: HassEntity): unknown {
  const A = e.attributes;
  const all = models(A.models);
  const day = obj(A.day), night = obj(A.night);
  const dayM = models(day.models);
  const nightM = models(night.models);
  const hasDN = !!(A.day && A.night);
  const keys = Object.keys(META).filter((k) => all[k]);
  const confPct = (m?: AiModel) => (m ? (Number(m.confidence) || 0) * 100 : -1);
  const cc = (m?: AiModel) => {
    const v = confPct(m);
    return v < 0 ? "var(--secondary-text-color)" : v >= 66 ? "#4caf50" : v >= 33 ? "#e3b341" : "#e57373";
  };
  const pct = (m?: AiModel) => (m ? `${Math.round((Number(m.confidence) || 0) * 100)}%` : "—");
  const cols = hasDN ? "1fr auto 3.4em 3.4em 3.4em" : "1fr auto 3.4em";
  const openAi = () => ov.ctx.setTab("ai");
  return html`<div class="tile-exp ai-exp">
      ${keys.length ? html`<div class="ai-grid" style="grid-template-columns:${cols}">
        <div class="ai-gh"></div><div class="ai-gh"></div><div class="ai-gh">${loc("Overall")}</div>
        ${hasDN ? html`<div class="ai-gh">${loc("Day")}</div><div class="ai-gh">${loc("Night")}</div>` : nothing}
        ${keys.map((k) => {
          const fc = fcStatus(all[k]);
          const fcTitle = fc === "passed" ? loc("Forecast test passed") : fc === "failed" ? loc("Forecast test failed") : loc("Forecast test pending");
          return html`
          <div class="ai-gn"><ha-icon icon=${META[k][0]}></ha-icon>${META[k][1]()}</div>
          <div class="ai-gf">${fc ? html`<span style="color:${fcColor(fc)}" title=${fcTitle}>${fcMark(fc)} ${loc("forecast")}</span>` : nothing}</div>
          <div class="ai-gv" style="color:${cc(all[k])}">${pct(all[k])}</div>
          ${hasDN ? html`<div class="ai-gv" style="color:${cc(dayM[k])}">${pct(dayM[k])}</div>
            <div class="ai-gv" style="color:${cc(nightM[k])}">${pct(nightM[k])}</div>` : nothing}`;
        })}
      </div>` : html`<div class="ai-row">${loc("Gathering data…")}</div>`}
      <div class="ai-more" role="button" tabindex="0" @click=${openAi} @keydown=${onKeyActivate(openAi)}>${loc("Open Climate AI →")}</div>
    </div>`;
}
