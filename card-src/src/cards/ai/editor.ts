// <spider-ai-card-editor>: title and panel of the AI Climate Stats card
//.
import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { EntityIndex } from "../../core/discovery";
import type { HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { emitConfig } from "../../ui/editor";
import type { AiConfig } from "./context";

export class SpiderAiStatsCardEditor extends LitElement {
  static override properties = { hass: { attribute: false }, _config: { state: true } };
  declare hass?: HomeAssistant;
  declare _config: AiConfig;

  constructor() {
    super();
    this._config = {} as AiConfig;
  }

  setConfig(config: AiConfig): void {
    this._config = config || ({} as AiConfig);
  }

 /** Set one key and fire config-changed. */
  private set(key: "title" | "panel", v: string): void {
    const config = { ...this._config, [key]: v };
    this._config = config;
    emitConfig(this, config);
  }

  /** Panels with a learning sensor (sorted). */
  private panels(): string[] {
    return this.hass ? EntityIndex.for(this.hass).aiSensors().map((s) => s.panel).sort() : [];
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    const c = this._config || {};
    const panels = this.panels();
    return html`<div class="ped">
      <div class="ped-note">${loc("Set up the Adaptive-climate AI Stats card. It's read-only — it visualises what the integration has learned and never controls a device.")}</div>
      <label class="pf"><span>${loc("Title")}</span>
        <input type="text" .value=${c.title || ""} placeholder=${loc("AI Climate Stats")}
          @change=${(e: Event) => this.set("title", (e.target as HTMLInputElement).value)}></label>
      <label class="pf"><span>${loc("Panel")}</span>
        <select .value=${live(c.panel || "")} @change=${(e: Event) => this.set("panel", (e.target as HTMLSelectElement).value)}>
          <option value="" ?selected=${!c.panel}>${loc("Auto (first found)")}</option>
          ${panels.map((p) => html`<option value=${p} ?selected=${c.panel === p}>${p}</option>`)}
        </select></label>
      ${panels.length === 0
        ? html`<div class="ped-note">${loc("No learning sensor found yet — enable Adaptive climate (AI) in the integration options, then add this card.")}</div>`
        : nothing}
    </div>`;
  }

  static override styles = css`
    .ped { display: flex; flex-direction: column; gap: 10px; padding: 8px 4px; }
    .ped-note { color: var(--secondary-text-color); font-size: .9em; }
    .pf { display: flex; flex-direction: column; gap: 3px; font-size: .9em; }
    .pf > span { color: var(--secondary-text-color); }
    .pf select, .pf input { padding: 6px 8px; box-sizing: border-box; width: 100%;
      border: 1px solid var(--divider-color); border-radius: 6px;
      background: var(--card-background-color); color: var(--primary-text-color); font: inherit; }
  `;
}
