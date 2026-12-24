// <spider-farmer-card-editor>.
import { LitElement, html, nothing } from "lit";
import { EntityIndex } from "../../core/discovery";
import type { HomeAssistant } from "../../core/hass";
import { ids } from "../../core/ids";
import { loc, setLanguage } from "../../core/i18n";
import { editorStyles, emitConfig } from "../../ui/editor";
import type { TentConfig } from "./context";
import { cardOptView, tag } from "../../core/variant";

export class SpiderFarmerCardEditor extends LitElement {
  static override styles = editorStyles;
  static override properties = { hass: { attribute: false }, _config: { state: true } };
  declare hass?: HomeAssistant;
  declare _config: TentConfig;

  constructor() {
    super();
    this._config = { type: `custom:${tag("spider-farmer-card")}` } as TentConfig;
  }

  public setConfig(config: TentConfig): void {
    this._config = { ...config };
  }

  private emit(next: TentConfig): void {
    this._config = next;
    emitConfig(this, next);
  }

  private panelChanged(ev: Event): void {
    const panel = (ev.target as HTMLSelectElement).value;
    const next = { ...this._config };
    if (panel) next.panel = panel;
    else delete (next as Partial<TentConfig>).panel;
    this.emit(next);
  }

  private titleChanged(ev: Event): void {
    const title = (ev.target as HTMLInputElement).value.trim();
    const next = { ...this._config };
    if (title) next.title = title;
    else delete next.title;
    this.emit(next);
  }

  private tabChanged(ev: Event): void {
    this.emit({ ...this._config, default_tab: (ev.target as HTMLSelectElement).value });
  }

  private outletToggled(slot: string, ev: Event): void {
    const on = (ev.target as HTMLInputElement).checked;
    const set = new Set(this._config.outlets ?? []);
    if (on) set.add(slot);
    else set.delete(slot);
    const outlets = [...set].sort();
    const next = { ...this._config };
    if (outlets.length) next.outlets = outlets;
    else delete next.outlets;
    this.emit(next);
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    if (!this.hass) return nothing;
    const cur = this._config;
    const dt = cur.default_tab;
    const idx = EntityIndex.for(this.hass);
    const panels = idx.panelSlots();
    const outs = idx.nestedOutletSlots(cur.panel);
    const isStrip = /^(ac|st)\d+/.test(cur.panel || "");
    const hasOutlets = isStrip || outs.length > 0;
    const co = cur.panel
      ? cardOptView(this.hass.states[ids.alarmSettings(cur.panel)]?.attributes.card_options as Record<string, string> | undefined)
      : undefined;
    const outletsLogOn = co?.outlets_log === "1";
    const vpdOn = co?.vpd_graph === "1";
    const tent3dOn = co?.tent3d_tab === "1";
    const deviceLogOn = co?.device_log === "1";
    const label = (slot: string): string => {
      const name = idx.slotDeviceName(slot);
      return name ? `${slot} — ${name}` : slot;
    };
    return html`
      <div class="form">
        <label class="field">
          <span class="flabel">${loc("Panel device")}</span>
          <select @change=${this.panelChanged}>
            ${panels.length ? nothing : html`<option value="">${loc("(no devices found yet)")}</option>`}
            ${!cur.panel ? html`<option value="" selected>${loc("— choose a device —")}</option>` : nothing}
            ${panels.map((s) => html`<option value=${s} ?selected=${s === cur.panel}>${label(s)}</option>`)}
            ${cur.panel && !panels.includes(cur.panel)
              ? html`<option value=${cur.panel} selected>${loc("{panel} (not found)", { panel: cur.panel })}</option>`
              : nothing}
          </select>
          <span class="hint">${loc("Which display panel this card shows.")}</span>
        </label>

        <label class="field">
          <span class="flabel">${loc("Title")}</span>
          <input type="text" .value=${cur.title ?? ""} placeholder=${loc("Spider Farmer")}
            @change=${this.titleChanged} />
        </label>

        <label class="field">
          <span class="flabel">${loc("Default tab")}</span>
          <select @change=${this.tabChanged}>
            <option value="overview" ?selected=${!dt || dt === "overview"}>${loc("Overview")}</option>
            <option value="environment" ?selected=${dt === "environment" || dt === "config"}>${loc("Environment")}</option>
            ${hasOutlets ? html`<option value="outlets" ?selected=${dt === "outlets"}>${loc("Outlets")}</option>` : nothing}
            ${hasOutlets && outletsLogOn ? html`<option value="outlets_log" ?selected=${dt === "outlets_log"}>${loc("Outlets Log")}</option>` : nothing}
            ${deviceLogOn ? html`<option value="device_log" ?selected=${dt === "device_log"}>${loc("Device Log")}</option>` : nothing}
            ${tent3dOn ? html`<option value="3d" ?selected=${dt === "3d"}>${loc("3D")}</option>` : nothing}
            ${vpdOn ? html`<option value="vpd" ?selected=${dt === "vpd"}>VPD</option>` : nothing}
            <option value="calibration" ?selected=${dt === "calibration" || dt === "cali"}>${loc("Calibration")}</option>
            <option value="alerts" ?selected=${dt === "alerts"}>${loc("Alerts")}</option>
            <option value="log" ?selected=${dt === "log"}>${loc("Log")}</option>
          </select>
        </label>

        ${outs.length ? html`
              <div class="field">
                <span class="flabel">${loc("Outlet devices (Outlets tab)")}</span>
                <div class="checks">
                  ${outs.map((s) => html`
                      <label class="check">
                        <input type="checkbox"
                          .checked=${(cur.outlets ?? []).includes(s)}
                          @change=${(ev: Event) => this.outletToggled(s, ev)} />
                        <span>${label(s)}</span>
                      </label>`)}
                </div>
                <span class="hint">${loc("Power strips nested under this panel. Standalone strips are controlled from their own card.")}</span>
              </div>` : nothing}
      </div>`;
  }
}
