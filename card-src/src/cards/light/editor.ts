// <spider-light-card-editor>: title, SE light (or Auto)
// and accent colour.
import { LitElement, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { ACCENT_DEFAULT } from "../../core/constants";
import { EntityIndex } from "../../core/discovery";
import type { HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { emitConfig } from "../../ui/editor";
import type { LightCardConfig } from "./card";
import { lightEditorCss } from "./editor-styles";

export class SpiderLightCardEditor extends LitElement {
  static override styles = lightEditorCss;
  static override properties = { hass: { attribute: false }, _config: { state: true } };
  declare hass?: HomeAssistant;
  declare _config: Partial<LightCardConfig>;

  constructor() {
    super();
    this._config = {};
  }

  setConfig(config: Partial<LightCardConfig>): void {
    this._config = config || {};
  }

 /** Set one key and emit config-changed. An empty value is kept as "" (light: "" = Auto),. */
  private set(key: keyof LightCardConfig, value: string): void {
    const config = { ...this._config, [key]: value };
    this._config = config;
    emitConfig(this, config);
  }

  private seLights(): { slot: string; name: string }[] {
    const h = this.hass;
    if (!h) return [];
    const idx = EntityIndex.for(h);
    return idx.seLightSlots().map((slot) => ({ slot, name: idx.slotDeviceName(slot) || loc("SE light ({slot})", { slot }) }));
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    const c = this._config || {};
    const lights = this.seLights();
    const val = (e: Event) => (e.target as HTMLInputElement).value;
    return html`<div class="ped">
      <div class="ped-note">${loc("Set up the Spider Farmer SE light card. Each card keeps its own settings.")}</div>
      <label class="pf"><span>${loc("Title")}</span>
        <input type="text" .value=${c.title || ""} placeholder=${loc("Spider Light")}
          @change=${(e: Event) => this.set("title", val(e))}></label>
      <label class="pf"><span>${loc("SE light")}</span>
        <select .value=${live(c.light || "")} @change=${(e: Event) => this.set("light", val(e))}>
          <option value="" ?selected=${!c.light}>${loc("Auto (first found)")}</option>
          ${lights.map((l) => html`<option value=${l.slot} ?selected=${c.light === l.slot}>${l.name}</option>`)}
        </select></label>
      ${lights.length === 0
        ? html`<div class="ped-note">${loc("No Spider Farmer SE light found yet — add the card once the light is online, or leave it on Auto.")}</div>`
        : nothing}
      <label class="pf"><span>${loc("Accent colour")}</span>
        <input type="color" .value=${c.accent || ACCENT_DEFAULT}
          @change=${(e: Event) => this.set("accent", val(e))}></label>
    </div>`;
  }
}
