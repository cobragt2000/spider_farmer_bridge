// <spider-ppfd-card-editor>.
// Plain inputs (ha-textfield did not render reliably in the editor context).
// Gives a card without card_id a random one on first open, so two PPFD cards
// never share saved settings. Lengths are stored imperial (inches / feet) and
// shown in the chosen units.
import { LitElement, html } from "lit";
import { live } from "lit/directives/live.js";
import { EntityIndex } from "../../core/discovery";
import type { HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { isSfEntity } from "../../core/ids";
import { emitConfig } from "../../ui/editor";
import { newCardId, resolveMetric, type PpfdCardConfig, type PpfdDefaults } from "./config";
import { ppfdGrouped } from "./model";
import { ppfdEditorStyles } from "./styles";

type Tent = NonNullable<PpfdCardConfig["tent"]>;
const val = (e: Event): string => (e.target as HTMLInputElement | HTMLSelectElement).value;
const numVal = (e: Event): number => Number(val(e));

export class SpiderPpfdCardEditor extends LitElement {
  static override styles = ppfdEditorStyles;
  static override properties = { hass: { attribute: false }, _config: { state: true } };
  declare hass?: HomeAssistant;
  declare _config: PpfdCardConfig;

  constructor() {
    super();
    this._config = { type: "" };
  }

  setConfig(config: PpfdCardConfig): void {
    this._config = config || ({} as PpfdCardConfig);
  }

  protected override updated(): void {
    if (this.hass && this._config && this._config.type && !this._config.card_id) {
      this.emit({ card_id: newCardId() });
    }
  }

  private emit(patch: Partial<PpfdCardConfig>): void {
    const config = { ...this._config, ...patch };
    this._config = config;
    emitConfig(this, config);
  }
  private setDefault<K extends keyof PpfdDefaults>(key: K, v: PpfdDefaults[K]): void {
    this.emit({ defaults: { ...(this._config.defaults || {}), [key]: v } });
  }
  private setTent<K extends keyof Tent>(key: K, v: number): void {
    this.emit({ tent: { ...(this._config.tent || {}), [key]: v } });
  }

  /** Same sources as the card's Settings tab: SF lights + Schedule Brightness numbers. */
  private brightOptions(): { id: string; name: string }[] {
    const h = this.hass;
    if (!h) return [];
    return EntityIndex.for(h).entityIds
      .filter((id) => isSfEntity(id, "light") || (isSfEntity(id, "number") && /schedule_brightness/i.test(id)))
      .sort()
      .map((id) => ({ id, name: String(h.states[id].attributes.friendly_name || id) }));
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    const c = this._config || ({} as PpfdCardConfig);
    const d = c.defaults || {}, tent = c.tent || {};
    const n = (v: number | undefined, dv: number): number => (v == null ? dv : v);
 // Units-aware display; storage stays imperial (inches / feet).
    const metric = resolveMetric(c.unit_system, this.hass);
    const lenU = metric ? "cm" : "in", tentU = metric ? "m" : "ft";
    const inDisp = (inch: number) => (metric ? Math.round(inch * 2.54) : inch);
    const toIn = (v: number) => (metric ? +(v / 2.54).toFixed(2) : v);
    const ftDisp = (ft: number) => (metric ? +(ft * 0.3048).toFixed(2) : +(+ft).toFixed(1));
    const toFt = (v: number) => (metric ? +(v / 0.3048).toFixed(3) : v);
    const tentStep = metric ? "0.05" : "0.1";
    return html`<div class="ped">
      <div class="ped-note">${loc("Set up the PPFD visualizer. Each card keeps its own settings.")}</div>
      <label class="pf"><span>${loc("Title")}</span>
        <input type="text" .value=${c.title || ""} @change=${(e: Event) => this.emit({ title: val(e) })}></label>
      <label class="pf"><span>${loc("Light model")}</span>
        <select .value=${live(c.light_model || "SE4500")} @change=${(e: Event) => this.emit({ light_model: val(e) })}>
          ${ppfdGrouped().map((g) => html`<optgroup label=${loc(g.label)}>
            ${g.models.map((m) => html`<option value=${m} ?selected=${c.light_model === m}>${m}</option>`)}
          </optgroup>`)}
        </select></label>
      <label class="pf"><span>${loc("Units")}</span>
        <select .value=${live(c.unit_system || "auto")} @change=${(e: Event) => this.emit({ unit_system: val(e) })}>
          <option value="auto">${loc("Auto (follow HA)")}</option>
          <option value="imperial">${loc("Imperial (in / ft)")}</option>
          <option value="metric">${loc("Metric (cm / m)")}</option>
        </select></label>
      <div class="ped-h">${loc("Brightness")}</div>
      <label class="pf pf-row"><input type="checkbox" .checked=${!!d.auto_brightness}
          @change=${(e: Event) => this.setDefault("auto_brightness", (e.target as HTMLInputElement).checked)}>
        <span>${loc("Auto-read brightness from a light")}</span></label>
      <label class="pf"><span>${loc("Light source")}</span>
        <select .value=${live(d.brightness_source || "")} @change=${(e: Event) => this.setDefault("brightness_source", val(e))}>
          <option value="" ?selected=${!d.brightness_source}>${loc("— none —")}</option>
          ${this.brightOptions().map((o) => html`<option value=${o.id} ?selected=${d.brightness_source === o.id}>${o.name}</option>`)}
        </select></label>
      <div class="ped-note">${loc("Pick a Spider Farmer light (live brightness) or a Schedule Brightness (target). This is the card's default — the card's own Settings tab can change it live.")}</div>
      <div class="ped-h">${loc("Defaults")}</div>
      <div class="pgrid">
        <label class="pf"><span>${loc("Light height ({unit})", { unit: lenU })}</span><input type="number" min="0" .value=${String(inDisp(n(d.height_inches, 18)))} @change=${(e: Event) => this.setDefault("height_inches", toIn(numVal(e)))}></label>
        <label class="pf"><span>${loc("Plant height ({unit})", { unit: lenU })}</span><input type="number" min="0" .value=${String(inDisp(n(d.plant_height_inches, 12)))} @change=${(e: Event) => this.setDefault("plant_height_inches", toIn(numVal(e)))}></label>
        <label class="pf"><span>${loc("Plants")}</span><input type="number" min="1" .value=${String(n(d.num_plants, 2))} @change=${(e: Event) => this.setDefault("num_plants", numVal(e))}></label>
        <label class="pf"><span>${loc("Brightness (%)")}</span><input type="number" min="0" max="100" .value=${String(n(d.dimmer_percent, 100))} @change=${(e: Event) => this.setDefault("dimmer_percent", numVal(e))}></label>
        <label class="pf"><span>${loc("Photoperiod (h)")}</span><input type="number" min="0" max="24" .value=${String(n(d.photoperiod_hours, 18))} @change=${(e: Event) => this.setDefault("photoperiod_hours", numVal(e))}></label>
      </div>
      <div class="ped-h">${loc("Tent size ({unit})", { unit: tentU })}</div>
      <div class="pgrid">
        <label class="pf"><span>${loc("Width")}</span><input type="number" min="0" step=${tentStep} .value=${String(ftDisp(n(tent.width_ft, 2)))} @change=${(e: Event) => this.setTent("width_ft", toFt(numVal(e)))}></label>
        <label class="pf"><span>${loc("Length")}</span><input type="number" min="0" step=${tentStep} .value=${String(ftDisp(n(tent.length_ft, 4)))} @change=${(e: Event) => this.setTent("length_ft", toFt(numVal(e)))}></label>
        <label class="pf"><span>${loc("Height")}</span><input type="number" min="0" step=${tentStep} .value=${String(ftDisp(n(tent.height_ft, 6.5)))} @change=${(e: Event) => this.setTent("height_ft", toFt(numVal(e)))}></label>
      </div>
    </div>`;
  }
}
