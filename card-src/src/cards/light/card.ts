// <spider-light-card>: an SE-series light with a
// brightness dial, power switch, brightness slider, mode buttons and the
// schedule editor (schedule.ts). Every edit is staged and committed together by
// Apply (ui/commit-bar.ts); Discard drops it. While the light is "Linked" (driven
// by a controller over RJ12) the card is a read-only reflection.
import { LitElement, html, nothing, svg, type PropertyValues } from "lit";
import { ACCENT_DEFAULT } from "../../core/constants";
import { EntityIndex } from "../../core/discovery";
import { HassReader, type HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { ServiceClient, notifyFrom, type CallOptions } from "../../core/services";
import { arcPath, polar } from "../../core/util";
import { commitBar } from "../../ui/commit-bar";
import { SLIDER_BUBBLE_CSS } from "../../ui/slider";
import { rangeField, renderSchedule, seIds, type ScheduleHost, type SePeriod } from "./schedule";
import { bluetoothMark } from "../../ui/bluetooth";
import { lightA11yCss, lightCss } from "./styles";
import { tag } from "../../core/variant";

export interface LightCardConfig {
  type: string;
  /** SE slot, e.g. "se1" (default: the first SE light found). */
  light?: string;
  title?: string;
  /** YAML / editor accent colour. */
  accent?: string;
}

/** Mode values that mean "slaved to a controller" (the select rejects them, the sensor keeps them). */
const LINKED_MODES = ["Linked", "Automatic (Standby)"];

export class SpiderLightCard extends LitElement implements ScheduleHost {
  static override styles = [SLIDER_BUBBLE_CSS, lightCss, lightA11yCss];
  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _draft: { state: true },
    _ctl: { state: true },
  };
  declare hass?: HomeAssistant;
  declare _config?: LightCardConfig;
  /** Working copy of the schedule while editing (null = in sync with the device). */
  declare _draft: SePeriod[] | null;
  /** Staged "power" / "bri" / "mode" and legacy schedule fields (by entity id). */
  declare _ctl: Record<string, string>;

  readonly r: HassReader;
  private readonly services: ServiceClient;

  constructor() {
    super();
    this._draft = null;
    this._ctl = {};
    this.r = new HassReader(() => this.hass);
    this.services = new ServiceClient(() => this.hass, notifyFrom(this));
  }

  public setConfig(config: LightCardConfig): void {
    this._config = config;
  }
  public getCardSize(): number {
    return 7;
  }
  static getStubConfig(hass?: HomeAssistant): LightCardConfig {
    const slots = hass ? EntityIndex.for(hass).seLightSlots() : [];
    return { type: `custom:${tag("spider-light-card")}`, ...(slots[0] ? { light: slots[0] } : {}) };
  }
  static getConfigElement(): HTMLElement {
    return document.createElement(tag("spider-light-card-editor"));
  }

  accent(): string {
    return this._config?.accent || ACCENT_DEFAULT;
  }
  private seSlot(): string {
    return this._config?.light || (this.hass ? EntityIndex.for(this.hass).seLightSlots()[0] : "") || "se1";
  }

  protected override shouldUpdate(changed: PropertyValues): boolean {
 // A re-render on every hass update is wasteful; skip the ones that touched
 // nothing this card shows (the device name also depends on the registry).
    if (changed.size === 1 && changed.has("hass")) {
      const old = changed.get("hass") as HomeAssistant | undefined;
      if (old && this.hass && (old.entities !== this.hass.entities || old.devices !== this.hass.devices)) return true;
      return this.r.touched(old, this.hass);
    }
    return true;
  }

 // ── staging ───────────────────────────────────────────────────────────────
  cur(key: string, fallback: string): string {
    return key in this._ctl ? this._ctl[key] : fallback;
  }
  stageCtl(key: string, val: string): void {
    this._ctl = { ...this._ctl, [key]: val };
  }
  private isDirty(): boolean {
    return Object.keys(this._ctl).length > 0 || this._draft !== null;
  }
  periods(slot: string): SePeriod[] {
    if (this._draft) return this._draft;
    const a = this.r.get(seIds(slot).schedule)?.attributes.periods;
    return Array.isArray(a) ? (a as SePeriod[]) : [];
  }
  edit(slot: string, fn: (periods: SePeriod[]) => void): void {
    const copy = JSON.parse(JSON.stringify(this._draft ?? this.periods(slot))) as SePeriod[];
    fn(copy);
    this._draft = copy;
  }

  /**
 * Commit every staged edit at once, in a fixed order: brightness, mode,
 * legacy schedule fields, power (last, so an explicit off wins), schedule.
 * A failed call puts the edits back (unless something new was staged meanwhile).
 */
  private applyAll(slot: string): void {
    const d = this._ctl;
    const draft = this._draft;
    const e = seIds(slot);
    let restored = false;
    const opts: CallOptions = {
      rollback: () => {
        if (restored || this.isDirty()) return;
        restored = true;
        this._ctl = d;
        this._draft = draft;
      },
    };
    const call = (domain: string, service: string, data: Record<string, unknown>) =>
      void this.services.call(domain, service, data, opts);
    if ("bri" in d) {
      const pct = Number(d.bri);
      if (pct > 0) call("light", "turn_on", { entity_id: e.light, brightness_pct: pct });
      else call("light", "turn_off", { entity_id: e.light }); // dragged to 0
    }
    if ("mode" in d) call("select", "select_option", { entity_id: e.modeSelect, option: d.mode });
    for (const k of Object.keys(d)) {
      if (!k.includes(".")) continue; // legacy schedule entities
      if (k.startsWith("number.")) call("number", "set_value", { entity_id: k, value: Number(d[k]) });
      else if (k.startsWith("text.")) call("text", "set_value", { entity_id: k, value: d[k] });
    }
    if ("power" in d) {
      const on = d.power === "on";
      if (!(on && "bri" in d)) call("light", on ? "turn_on" : "turn_off", { entity_id: e.light });
    }
    if (draft) call("sf", "set_se_schedule", { entity_id: e.light, periods: draft });
    this._draft = null; // re-sync from the device on its next report
    this._ctl = {};
  }
  private discardAll(): void {
    if (Object.keys(this._ctl).length) this._ctl = {};
    if (this._draft !== null) this._draft = null;
  }

 // ── render ────────────────────────────────────────────────────────────────
  protected override render(): unknown {
    setLanguage(this.hass);
    if (!this.hass || !this._config) return nothing;
    this.r.begin();
    const idx = EntityIndex.for(this.hass);
    const slot = this.seSlot();
    const e = seIds(slot);
    const light = this.r.get(e.light);
    if (!light) {
      return html`<ha-card>
        <div class="empty">
          ${this._config.light
            ? loc('No Spider Farmer SE light found for "{light}".', { light: this._config.light })
            : loc("No Spider Farmer SE light found.")}
        </div>
      </ha-card>`;
    }
    const liveOn = light.state === "on";
    const liveBri = liveOn
      ? Math.max(0, Math.min(100, Math.round((Number(light.attributes.brightness ?? 0) / 255) * 100)))
      : 0;
    const modeE = this.r.get(e.modeSelect);
    const mode = this.cur("mode", modeE?.state ?? "");
 // Linked: the select rejects the linked value and shows a stale option; the
 // read-only mode sensor keeps the true value, so detect it from either.
    const modeSensor = this.r.get(e.modeSensor)?.state ?? "";
    const linked = [mode, modeSensor].some((m) => LINKED_MODES.includes(m));
    const modeOpts = (modeE?.attributes.options as string[] | undefined) ?? ["Manual", "Automatic"];
 // A staged brightness implies "on" on the dial.
    const briStaged = "bri" in this._ctl;
    const on = this.cur("power", liveOn ? "on" : "off") === "on";
    const bri = briStaged ? Number(this._ctl.bri) : on ? liveBri : 0;
    const showOn = briStaged ? bri > 0 : on;
    const devName = idx.slotDeviceName(slot);
    const accent = this.accent();
    const f = bri / 100;
    const cx = 100, cy = 100, r = 78;
    const [tx, ty] = polar(cx, cy, r, 135 + f * 270);
    return html`
      <ha-card>
        <div class="header">
          <span class="title">${this._config.title || loc("Spider Light")}</span>
          ${devName ? html`<span class="device">${devName}</span>` : nothing}
          ${bluetoothMark(light)}
        </div>

        <div class="gauge">
          <svg viewBox="0 0 200 190" aria-hidden="true">
            <path d=${arcPath(cx, cy, r, 0, 1)} class="track" fill="none"
              stroke-linecap="round"></path>
            ${showOn && f > 0
              ? svg`<path d=${arcPath(cx, cy, r, 0, f)} fill="none"
                  stroke-linecap="round" stroke=${accent} stroke-width="15"></path>`
              : nothing}
            ${showOn
              ? svg`<circle cx=${tx.toFixed(2)} cy=${ty.toFixed(2)} r="10"
                  fill="#fff" stroke=${accent} stroke-width="3"></circle>`
              : nothing}
            <text x="100" y="102" text-anchor="middle" class="gval"
              fill=${showOn ? accent : "var(--secondary-text-color)"}>
              ${showOn ? bri + "%" : loc("Off")}
            </text>
          </svg>
          <button class="power ${on ? "on" : ""} ${linked ? "ro" : ""}"
            style=${on ? `background:${accent}` : ""}
            ?disabled=${linked} aria-pressed=${on ? "true" : "false"}
            @click=${linked ? null : () => this.stageCtl("power", on ? "off" : "on")}
            aria-label=${loc("Toggle light")}></button>
        </div>

        ${rangeField({
          min: 0, max: 100, value: bri, unit: "%", accent, label: loc("Brightness"), cls: "bri", disabled: linked,
          onChange: (v) => this.stageCtl("bri", v),
        })}

        ${modeE || linked
          ? html`<div class="modes" role="group" aria-label=${loc("Mode")}>
              ${modeOpts.map((m: string) => {
 // Active = the Linked option while linked, else the current mode.
                const active = linked ? m === "Linked" : mode === m;
                return html`<button
                  class="mode ${active ? "active" : ""} ${linked ? "ro" : ""}"
                  style=${active ? `color:${accent};border-color:${accent}` : ""}
                  ?disabled=${linked} aria-pressed=${active ? "true" : "false"}
                  @click=${linked ? null : () => this.stageCtl("mode", m)}>${loc(m)}</button>`;
              })}
              ${linked && !modeOpts.includes("Linked")
                ? html`<button class="mode active ro"
                    style=${`color:${accent};border-color:${accent}`} disabled aria-pressed="true">${loc("Linked")}</button>`
                : nothing}
            </div>`
          : nothing}

        ${linked
          ? html`<div class="linked-note">${loc("Linked — a controller (cb/ac) connected by RJ12 is driving this light.")}</div>`
          : nothing}

        ${!linked && mode === "Automatic" ? renderSchedule(this, slot) : nothing}
        ${linked
          ? nothing
          : commitBar(accent, this.isDirty(), () => this.applyAll(slot), () => this.discardAll(), "apply-bar")}
      </ha-card>`;
  }
}
