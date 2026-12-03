// <spider-timelapse-card-editor>: camera, title,
// interval (+ daily time) and storage folder. Every edit recomputes the tl_id and
// the default folder (Title_camera_interval); nothing is written to the server
// here — the card's "Set up" button creates the instance once.
import { LitElement, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { TL_INTERVALS } from "../../core/constants";
import type { HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { TIMELAPSE_FOLDER } from "../../core/variant";
import { emitConfig } from "../../ui/editor";
import { timelapseEditorCss } from "./editor-styles";
import { tlDefaultDir, tlIdFor } from "./naming";
import type { TimelapseConfig } from "./types";

const CUSTOM = "__custom__";

export class SpiderTimelapseCardEditor extends LitElement {
  static override styles = timelapseEditorCss;
  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _storageCustom: { state: true },
    _typing: { state: true },
  };
  declare hass?: HomeAssistant;
  declare _config: TimelapseConfig;
  /** The folder is not this card's computed default (a preset or a typed path). */
  declare _storageCustom: boolean;
  /** "Custom…" picked: show the path field. */
  declare _typing: boolean;

  constructor() {
    super();
    this._config = {};
    this._storageCustom = false;
    this._typing = false;
  }

  setConfig(config: TimelapseConfig): void {
    this._config = config || {};
    this._storageCustom = !!this._config.storage_dir && this._config.storage_dir !== this.defDir();
    this._typing = false;
  }

  private interval(): number {
    return Number(this._config.interval) || 300;
  }
  private camFriendly(): string {
    const id = this._config.camera || "";
    if (!id) return "";
    const fn = this.hass?.states[id]?.attributes?.friendly_name;
    return (fn ? String(fn) : "") || String(id).replace(/^camera\./, "");
  }
  private defDir(cfg: TimelapseConfig = this._config): string {
    return tlDefaultDir(cfg.title, cfg.camera, cfg.interval);
  }
  private storagePresets(): string[] {
    const base = [this.defDir(), ...["/media", "/share", "/config"].map((r) => `${r}/${TIMELAPSE_FOLDER}`)];
    return base.filter((p, i) => base.indexOf(p) === i);
  }

  /** Merge a change, recompute tl_id and the default folder, emit config-changed. */
  private apply(patch: Partial<TimelapseConfig>): void {
    const cfg: TimelapseConfig = { ...this._config, ...patch };
    const interval = Number(cfg.interval) || 300;
    if (cfg.camera) cfg.tl_id = tlIdFor(cfg.title, cfg.camera, interval);
    cfg.storage_dir = this._storageCustom && cfg.storage_dir ? cfg.storage_dir : this.defDir(cfg);
    this._config = cfg;
    emitConfig(this, cfg);
  }

  private storageChanged(v: string): void {
    if (v === CUSTOM) {
      this._storageCustom = true;
      this._typing = true;
    } else {
 // A preset other than the default is kept like a typed folder, so it stays
 // choosable.
      this._typing = false;
      this._storageCustom = v !== this.defDir();
      this.apply({ storage_dir: v });
    }
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    const c = this._config;
    const curIv = this.interval();
    const presets = this.storagePresets();
    const isCustom = this._storageCustom;
    const curDir = isCustom && c.storage_dir ? c.storage_dir : this.defDir();
    const preset = isCustom && !this._typing && presets.includes(curDir);
    const typed = isCustom && !preset;
    const val = (e: Event) => (e.target as HTMLInputElement).value;
    return html`<div class="ed">
      <div class="ed-note">${loc("Set up the time-lapse: camera, a title, the capture interval and a secure storage folder. The folder is named Title_camera_interval, so the same camera on two cards at different intervals are separate time-lapses. Retention and the env overlay are on the card's ⚙ settings.")}</div>
      <label class="ed-field"><span>${loc("Camera")}</span>
        <ha-entity-picker .hass=${this.hass} .value=${c.camera || ""}
          .includeDomains=${["camera"]} allow-custom-entity
          @value-changed=${(e: CustomEvent<{ value?: string }>) => this.apply({ camera: e.detail.value })}></ha-entity-picker></label>
      <label class="ed-field"><span>${loc("Title (optional — defaults to the camera name)")}</span>
        <input type="text" class="ed-input" .value=${c.title || ""}
          placeholder=${this.camFriendly() || loc("camera name")}
          @change=${(e: Event) => this.apply({ title: val(e) })}></label>
      <label class="ed-field"><span>${loc("Interval")}</span>
        <select class="ed-input" .value=${live(String(curIv))}
          @change=${(e: Event) => this.apply({ interval: Number(val(e)) })}>
          ${TL_INTERVALS.map(([s, lab]) => html`<option value=${String(s)} ?selected=${curIv === s}>${loc(lab)}</option>`)}
        </select></label>
      ${curIv === 86400 ? html`<label class="ed-field"><span>${loc("Capture daily at (time of day)")}</span>
        <input type="time" class="ed-input" .value=${c.daily_at || "00:00"}
          @change=${(e: Event) => this.apply({ daily_at: val(e) })}></label>` : nothing}
      <label class="ed-field"><span>${loc("Storage folder (secure — never /www)")}</span>
        <select class="ed-input" .value=${live(typed ? CUSTOM : curDir)}
          @change=${(e: Event) => this.storageChanged(val(e))}>
          ${presets.map((p) => html`<option value=${p} ?selected=${!typed && curDir === p}>${p}</option>`)}
          <option value=${CUSTOM} ?selected=${typed}>${loc("Custom…")}</option>
        </select></label>
      ${typed ? html`<label class="ed-field"><span>${loc("Custom folder")}</span>
        <input type="text" class="ed-input" .value=${c.storage_dir || curDir} placeholder=${loc("/media/… (never /www)")}
          @change=${(e: Event) => this.apply({ storage_dir: val(e) })}></label>` : nothing}
    </div>`;
  }
}
