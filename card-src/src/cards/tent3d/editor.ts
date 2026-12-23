// <spider-tent-3d-card-editor>: which controllers the tent has, title and height.
// The tent itself is set up in the card's own Settings tab.
import { LitElement, html, css, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { editorStyles, emitConfig } from "../../ui/editor";
import { newCardId, type Tent3dConfig } from "./config";
import { allSlots, tentSlots } from "./equipment";

export class SpiderTent3dCardEditor extends LitElement {
  static override styles = [editorStyles, css`input[type="number"] { width: 100%; box-sizing: border-box; font-size: 14px; padding: 8px 10px; border-radius: 8px;
    border: 1px solid var(--divider-color, #ccc); background: var(--card-background-color, #fff); color: var(--primary-text-color); }`];
  static override properties = { hass: { attribute: false }, _config: { state: true } };
  declare hass?: HomeAssistant;
  declare _config: Tent3dConfig;
  constructor() {
    super();
    this._config = { type: "" };
  }
  setConfig(config: Tent3dConfig): void {
    this._config = config || ({} as Tent3dConfig);
  }
  protected override updated(): void {
    if (this.hass && this._config.type && !this._config.card_id) this.emit({ card_id: newCardId() });
  }
  private emit(patch: Partial<Tent3dConfig>): void {
    const next = { ...this._config, ...patch };
    for (const k of Object.keys(next) as (keyof Tent3dConfig)[]) if (next[k] === undefined || next[k] === "") delete next[k];
    this._config = next;
    emitConfig(this, next);
  }
  protected override render(): unknown {
    if (!this.hass) return nothing;
    setLanguage(this.hass);
    const c = this._config, all = allSlots(this.hass), used = tentSlots(this.hass, c);
    const val = (e: Event) => (e.target as HTMLInputElement).value;
    const toggle = (s: string, on: boolean) => {
      const next = all.filter((x) => (x === s ? on : used.includes(x)));
      this.emit({ slots: next.length ? next : undefined });
    };
    return html`<div class="form">
      <label class="field"><span class="flabel">${loc("Title")}</span><input type="text" .value=${live(c.title ?? "")} @change=${(e: Event) => this.emit({ title: val(e) })}></label>
      <label class="field"><span class="flabel">${loc("Main controller")}</span>
        <select .value=${live(c.panel ?? "")} @change=${(e: Event) => this.emit({ panel: val(e) || undefined, slots: undefined })}>
          <option value="" ?selected=${!c.panel}>${loc("Automatic")}</option>
          ${all.map((s) => html`<option value=${s} ?selected=${s === c.panel}>${s.toUpperCase().replace("_", " ")}</option>`)}
          ${c.panel && !all.includes(c.panel) ? html`<option value=${c.panel} selected>${c.panel}</option>` : nothing}
        </select></label>
      <div class="field"><span class="flabel">${loc("Controllers in this tent")}</span>
        <div class="checks">${all.map((s) => html`<label class="check"><input type="checkbox" .checked=${live(used.includes(s))} @change=${(e: Event) => toggle(s, (e.target as HTMLInputElement).checked)}>${s.toUpperCase().replace("_", " ")}</label>`)}</div>
        <span class="hint">${loc("Tent size, plants, lights and other devices are set in the card itself, on its Settings tab.")}</span></div>
      <label class="field"><span class="flabel">${loc("Height of the view (px, empty = automatic)")}</span>
        <input type="number" min="180" max="2000" .value=${live(c.height ? String(c.height) : "")} @change=${(e: Event) => { const n = Number(val(e)); this.emit({ height: n >= 180 ? Math.min(2000, n) : undefined }); }}></label>
    </div>`;
  }
}
