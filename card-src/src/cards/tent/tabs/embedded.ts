// Time-lapse, PPFD, 3D and Climate AI tabs: the standalone cards embedded and bound
// to this card's panel.
//
// All of them are created with document.createElement + setConfig (not by
// handing the time-lapse card `.config=` in the template, which skips setConfig).

import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { TL_INTERVALS } from "../../../core/constants";
import { ids } from "../../../core/ids";
import { loc } from "../../../core/i18n";
import type { HomeAssistant } from "../../../core/hass";
import type { TentModule } from "../api";
import type { TentContext } from "../context";
import { tag } from "../../../core/variant";

interface CardEl extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(c: Record<string, unknown>): void;
}

export class EmbeddedTabs implements TentModule {
  private ppfdEl?: CardEl;
  private tent3dEl?: CardEl;
  private tent3dKey = "";
  private aiEl?: CardEl;
  private tlEl?: CardEl;
  private tlCfgKey = "";
  private embedPanel?: string;

  constructor(private readonly ctx: TentContext) {}

  onConfig(): void {
    this.ensurePanel();
  }

  /** Recreate the embedded cards when the bound panel changed. */
  private ensurePanel(): void {
    if (this.embedPanel !== this.ctx.panel) {
      this.embedPanel = this.ctx.panel;
      this.ppfdEl = undefined;
      this.tent3dEl = undefined;
      this.tent3dKey = "";
      this.aiEl = undefined;
      this.tlEl = undefined;
      this.tlCfgKey = "";
    }
  }

  /** A hass update this card skipped: the embedded cards still get it. */
  passHass(): void {
    for (const el of [this.ppfdEl, this.tent3dEl, this.aiEl, this.tlEl]) if (el && el.isConnected) el.hass = this.ctx.hass;
  }

  renderAi(): unknown {
    this.ensurePanel();
    if (!this.aiEl) {
      this.aiEl = document.createElement(tag("spider-ai-card")) as CardEl;
      this.aiEl.setConfig({ type: `custom:${tag("spider-ai-card")}`, panel: this.ctx.panel });
    }
    this.aiEl.hass = this.ctx.hass;
    (this.aiEl as { hour12?: boolean }).hour12 = this.ctx.options.get("hour12");   // parent (tent) overrides
    return html`<div style="padding:2px">${this.aiEl}</div>`;
  }

  renderPpfd(): unknown {
    this.ensurePanel();
    if (!this.ppfdEl) {
      const panel = this.ctx.panel;
      const lightEid = panel && this.ctx.hass?.states[ids.light1(panel)] ? ids.light1(panel) : "";
      this.ppfdEl = document.createElement(tag("ppfd-3d-card")) as CardEl;
      this.ppfdEl.setConfig({
        type: `custom:${tag("ppfd-3d-card")}`, panel, card_id: `ppfd_tab_${panel || "x"}`,
        title: this.ctx.config.title || "PPFD",
        defaults: lightEid ? { auto_brightness: true, brightness_source: lightEid } : {},
      });
    }
    this.ppfdEl.hass = this.ctx.hass;
    return html`<div style="padding:2px">${this.ppfdEl}</div>`;
  }

  renderTent3d(): unknown {
    this.ensurePanel();
    const { panel, config } = this.ctx;
    const cfg: Record<string, unknown> = {
      type: `custom:${tag("spider-tent-3d-card")}`, panel, card_id: `tent3d_tab_${panel || "x"}`,
      ...(config.outlets?.length ? { outlets: config.outlets } : {}),
    };
    const key = JSON.stringify(cfg);
    if (!this.tent3dEl) {
      this.tent3dEl = document.createElement(tag("spider-tent-3d-card")) as CardEl;
      (this.tent3dEl as { embedded?: boolean }).embedded = true;
    }
    if (key !== this.tent3dKey) { this.tent3dKey = key; this.tent3dEl.setConfig(cfg); }
    this.tent3dEl.hass = this.ctx.hass;
    return html`<div style="padding:2px">${this.tent3dEl}</div>`;
  }

  renderTimelapse(): unknown {
    this.ensurePanel();
    const ctx = this.ctx;
    const o = ctx.options;
    const cams = ctx.index.domainIds("camera");
    const cam = o.get("tlCam");
    const interval = o.get("tlInterval");
    const dailyAt = o.get("tlDailyAt");
    const tlId = `${ctx.panel}_main`;
    const configured = !!ctx.hass?.states[ids.timelapseSensor(tlId)];
    const pick = html`
      <div class="toggle-row" style="margin-top:8px">
        <span id="tl-cam-l">${loc("Camera")}</span>
        <select style="max-width:60%" aria-labelledby="tl-cam-l" .value=${live(cam || "")}
          @change=${(e: Event) => void o.set("tlCam", (e.target as HTMLSelectElement).value)}>
          <option value="">${loc("— choose camera —")}</option>
          ${cams.map((id) => html`<option value=${id} ?selected=${id === cam}>${
            String(ctx.hass?.states[id]?.attributes?.friendly_name || id)}</option>`)}
        </select>
      </div>`;
    const reconfigure = (iv: number, at: string) => {
      if (!configured || !cam) return;
      const data: Record<string, unknown> = { tl_id: tlId, interval: iv };
      if (iv === 86400) data.daily_at = at;
      void ctx.services.call("sf", "timelapse_configure", data);
    };
    const ivPick = html`
      <div class="toggle-row" style="margin-top:8px">
        <span id="tl-iv-l">${loc("Snapshot interval")}</span>
        <select style="max-width:60%" aria-labelledby="tl-iv-l" .value=${live(String(interval))}
          @change=${(e: Event) => {
            const iv = Number((e.target as HTMLSelectElement).value) || 300;
            void o.set("tlInterval", iv);
            reconfigure(iv, dailyAt);
          }}>
          ${TL_INTERVALS.map(([v, lbl]) => html`<option value=${v} ?selected=${v === interval}>${loc(lbl)}</option>`)}
        </select>
      </div>
      ${interval === 86400 ? html`
        <div class="toggle-row" style="margin-top:8px">
          <span id="tl-at-l">${loc("Capture daily at")}</span>
          <input type="time" style="max-width:60%" aria-labelledby="tl-at-l" .value=${live(dailyAt)}
            @change=${(e: Event) => {
              const at = (e.target as HTMLInputElement).value || "00:00";
              void o.set("tlDailyAt", at);
              reconfigure(interval, at);
            }}>
        </div>` : nothing}`;
    if (!cam) {
      return html`<div style="padding:4px 2px">
        <div class="set-note">${loc("Pick a camera to start this panel's time-lapse.")}</div>
        ${pick}${ivPick}</div>`;
    }
 // The title is data here (it names the default capture folder), so it stays English.
    const cfg: Record<string, unknown> = {
      type: `custom:${tag("spider-timelapse-card")}`, panel: ctx.panel, camera: cam,
      title: (ctx.config.title || "Grow") + " Time-lapse", tl_id: tlId, interval,
    };
    if (interval === 86400) cfg.daily_at = dailyAt;
    const key = JSON.stringify(cfg);
    if (!this.tlEl) this.tlEl = document.createElement(tag("spider-timelapse-card")) as CardEl;
    if (key !== this.tlCfgKey) {
      this.tlCfgKey = key;
      this.tlEl.setConfig(cfg);
    }
    this.tlEl.hass = ctx.hass;
    (this.tlEl as { hour12?: boolean }).hour12 = o.get("hour12");   // parent (tent) overrides
    return html`<div style="padding:2px">
      ${configured ? nothing : html`${pick}${ivPick}`}
      ${this.tlEl}
    </div>`;
  }
}
