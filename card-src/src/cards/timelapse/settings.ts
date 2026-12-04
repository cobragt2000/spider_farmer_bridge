// The ⚙ settings panel of the time-lapse card:
// a draft of the instance's options applied with sf.timelapse_configure, plus the
// list of all instances with two-tap removal (clear images, then remove).
import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { TL_INTERVALS } from "../../core/constants";
import type { HomeAssistant } from "../../core/hass";
import { loc } from "../../core/i18n";
import type { ServiceClient } from "../../core/services";
import { wsType } from "../../core/variant";
import { fmtSize } from "./format";
import { ColorWheel } from "./overlay";
import type { ListReply, TimelapseConfig, TlDraft, TlInstance, TlStatusAttrs } from "./types";

export interface SettingsHost {
  readonly hass?: HomeAssistant;
  readonly services: ServiceClient;
  requestUpdate(): void;
  config(): TimelapseConfig;
  statusAttrs(): TlStatusAttrs | undefined;
  /** Bytes of the shown session (for the disk estimate). */
  sizeBytes(): number;
  /** Panels with an air temperature sensor (overlay source). */
  panels(): string[];
  camFriendly(cam?: string): string;
  /** Re-fetch the frames after `ms` (timer stops with the card). */
  refetchLater(ms: number): void;
  /** setTimeout that stops with the card. */
  later(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  cancel(t: ReturnType<typeof setTimeout> | null): void;
}

const val = (e: Event) => (e.target as HTMLInputElement).value;
const checked = (e: Event) => (e.target as HTMLInputElement).checked;

const FIELDS: [string, string][] = [
  ["timestamp", "Timestamp"], ["day", "Day"], ["temp", "Temp"], ["humidity", "Humidity"],
  ["vpd", "VPD"], ["co2", "CO2"], ["ppfd", "PPFD"],
];

/** Draft from the status attributes (camera, title and folder are set in the editor, not here). */
export function draftFromStatus(a: TlStatusAttrs, panels: string[]): TlDraft {
  return {
    interval: Number(a.interval_s) || 300,
    retention: Number(a.retention_days) || 7,
    enabled: !!a.capturing,
    overlay: !!a.overlay,
    overlay_burn: !!a.overlay_burn,
    overlay_panel: a.overlay_panel || (panels[0] || ""),
    overlay_fields: Array.isArray(a.overlay_fields) ? [...(a.overlay_fields as string[])]
      : ["temp", "humidity", "vpd", "timestamp"],
    overlay_color: a.overlay_color || "#ffffff",
    overlay_font: Number(a.overlay_font) || 12,
    overlay_grouped: a.overlay_grouped !== false,
    overlay_pos: a.overlay_pos && typeof a.overlay_pos === "object" ? { ...(a.overlay_pos as Record<string, unknown>) } : {},
    overlay_orient: a.overlay_orient === "h" ? "h" : "v",
    overlay_labels: a.overlay_labels !== false,
    align: a.align !== false,
    daily_at: a.daily_at || "00:00",
    capture_window:
      a.capture_window === "day" || a.capture_window === "night" ? a.capture_window : "all",
  };
}

export class TlSettings {
  open = false;
  cfg: Partial<TlDraft> = {};
  instances: TlInstance[] = [];
  /** tl_id armed for removal (second tap within 4 s deletes). */
  rmConfirm: string | null = null;
  private rmTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly wheel = new ColorWheel((hex) => this.setCfg({ overlay_color: hex }));

  constructor(private readonly host: SettingsHost) {}

  toggle(): void {
    if (this.open) this.close();
    else this.openPanel();
  }

  openPanel(): void {
    this.cfg = draftFromStatus(this.host.statusAttrs() || {}, this.host.panels());
    this.open = true;
    this.host.requestUpdate();
    void this.loadInstances();
  }

  close(): void {
    this.open = false;
    this.host.requestUpdate();
  }

  setCfg(patch: Partial<TlDraft>): void {
    this.cfg = { ...this.cfg, ...patch };
    this.host.requestUpdate();
  }

  toggleField(f: string): void {
    const cur = this.cfg.overlay_fields || [];
    this.setCfg({ overlay_fields: cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f] });
  }

  async loadInstances(): Promise<void> {
    const conn = this.host.hass?.connection;
    if (!conn) return;
    try {
      const r = await conn.sendMessagePromise<ListReply>({ type: wsType("timelapse/list") });
      this.instances = (r && r.instances) || [];
    } catch {
      this.instances = [];
    }
    this.host.requestUpdate();
  }

  /** First tap on 🗑: arm for 4 s (reliable where window.confirm is suppressed). */
  armRemove(tl_id: string): void {
    this.rmConfirm = tl_id;
    this.host.cancel(this.rmTimer);
    this.rmTimer = this.host.later(() => {
      this.rmConfirm = null;
      this.rmTimer = null;
      this.host.requestUpdate();
    }, 4000);
    this.host.requestUpdate();
  }

  /** Second tap: delete the images (clear), then the instance (remove). */
  removeInstance(tl_id: string): void {
    this.rmConfirm = null;
    this.host.cancel(this.rmTimer);
    this.rmTimer = null;
    const reload = () => void this.loadInstances();
    void this.host.services.call("sf", "timelapse_clear", { tl_id }, { rollback: reload });
    void this.host.services.call("sf", "timelapse_remove", { tl_id }, { rollback: reload });
    this.instances = this.instances.filter((i) => i.tl_id !== tl_id);
    this.host.later(reload, 1200);
    this.host.requestUpdate();
  }

  /** Apply: one sf.timelapse_configure with the whole draft. */
  apply(): void {
    const config = this.host.config();
    const saved = this.cfg;
    void this.host.services.call("sf", "timelapse_configure", { tl_id: config.tl_id, name: config.name, ...saved }, {
 // Failed (e.g. not an admin): reopen with the edits so they are not lost.
      rollback: () => { this.cfg = saved; this.open = true; this.host.requestUpdate(); },
    });
    this.open = false;
    this.host.refetchLater(1500);
    this.host.requestUpdate();
  }

  dispose(): void {
    this.host.cancel(this.rmTimer);
    this.rmTimer = null;
    this.rmConfirm = null;
    this.wheel.dispose();
  }

  render(): unknown {
    const c = this.cfg;
    const st = this.host.statusAttrs();
    const curIv = Number(c.interval ?? st?.interval_s) || 300;
 // Disk estimate: this lapse's average frame size × frames/day × keep days.
    const frames = st ? Number(st.frame_count) || 0 : 0;
    const keep = Math.max(1, Number(c.retention ?? 7) || 7);
    const perDay = 86400 / curIv;
    const size = this.host.sizeBytes();
    const estNote = size > 0 && frames > 0
      ? loc("≈ {size} at full retention", { size: fmtSize((size / frames) * perDay * keep) })
      : loc("size estimate appears after the first frames");
    const set = (patch: Partial<TlDraft>) => this.setCfg(patch);
    const font = Number(c.overlay_font) || 12;
    return html`<div class="tl-settings">
      <div class="tl-grid" style="grid-template-columns:${curIv === 86400 ? "1fr 1fr 1fr" : "1fr 1fr"}">
        <label class="tl-field"><span>${loc("Snapshot interval")}</span>
          <select .value=${live(String(curIv))} @change=${(e: Event) => set({ interval: Number(val(e)) })}>
            ${TL_INTERVALS.map(([v, lbl]) => html`<option value=${v} ?selected=${v === curIv}>${loc(lbl)}</option>`)}
          </select></label>
        <label class="tl-field"><span>${loc("Keep (days)")}</span>
          <input type="number" min="1" .value=${String(c.retention ?? 7)} @change=${(e: Event) => set({ retention: Number(val(e)) })} />
          <span style="font-size:.68em;color:var(--secondary-text-color);margin-top:3px;line-height:1.2">${estNote}</span></label>
        ${curIv === 86400 ? html`<label class="tl-field"><span>${loc("Capture daily at")}</span>
          <input type="time" .value=${live(c.daily_at || "00:00")}
            @change=${(e: Event) => set({ daily_at: val(e) })} /></label>` : nothing}
      </div>
      <div class="tl-checks">
        <label class="tl-check"><input type="checkbox" .checked=${!!c.enabled} @change=${(e: Event) => set({ enabled: checked(e) })} />${loc("Enable capture")}</label>
        <label class="tl-check"><input type="checkbox" .checked=${!!c.overlay} @change=${(e: Event) => set({ overlay: checked(e) })} />${loc("Env overlay")}</label>
        <label class="tl-check"><input type="checkbox" .checked=${!!c.overlay_burn} @change=${(e: Event) => set({ overlay_burn: checked(e) })} />${loc("Burn into video")}</label>
        <label class="tl-check" title=${loc("On: first frame lands on the next 5/10/15… clock mark. Off: start right away.")}>
          <input type="checkbox" .checked=${c.align !== false} @change=${(e: Event) => set({ align: checked(e) })} />${loc("Start on the mark")}</label>
        <span class="tl-inline">
          <span>${loc("Capture window")}</span>
          <select
            class="tl-narrow"
            aria-label=${loc("Capture window")}
            .value=${live(c.capture_window || "all")}
            @change=${(e: Event) => set({ capture_window: val(e) === "day" ? "day" : val(e) === "night" ? "night" : "all" })}
          >
            <option value="all" ?selected=${(c.capture_window || "all") === "all"}>${loc("All (24 h)")}</option>
            <option value="day" ?selected=${c.capture_window === "day"}>${loc("Daytime only")}</option>
            <option value="night" ?selected=${c.capture_window === "night"}>${loc("Night only")}</option>
          </select></span>
      </div>
      ${c.overlay ? this.renderOverlayOptions(c, font) : nothing}
      ${this.instances.length ? this.renderInstances() : nothing}
      <div class="tl-apply">
        <button class="tl-ctl" @click=${() => this.apply()}>${loc("Apply")}</button>
        <button class="tl-ctl" @click=${() => this.close()}>${loc("Cancel")}</button>
      </div>
    </div>`;
  }

  private renderOverlayOptions(c: Partial<TlDraft>, font: number): unknown {
    const set = (patch: Partial<TlDraft>) => this.setCfg(patch);
    const grouped = c.overlay_grouped !== false;
    const sel = c.overlay_fields || [];
    return html`
        <div class="tl-row tl-adj">
          <span>${loc("Read env from")}</span>
          <select class="tl-xnarrow" aria-label=${loc("Read env from")} .value=${live(c.overlay_panel || "")}
            @change=${(e: Event) => set({ overlay_panel: val(e) })}>
            ${this.host.panels().map((p) => html`<option value=${p} ?selected=${c.overlay_panel === p}>${p}</option>`)}
          </select>
          <span class="tl-gap">${loc("Text size")}</span>
          <select class="tl-xnarrow" aria-label=${loc("Text size")} .value=${live(String(font))}
            @change=${(e: Event) => set({ overlay_font: Number(val(e)) })}>
            ${Array.from({ length: 16 }, (_, i) => i + 5).map((f) => html`<option value=${String(f)} ?selected=${font === f}>${f}</option>`)}
          </select>
        </div>
        <div class="tl-checks">
          <label class="tl-check"><input type="checkbox" .checked=${grouped}
            @change=${(e: Event) => set({ overlay_grouped: checked(e) })} />${loc("All together")}</label>
          <label class="tl-check" title=${loc("Off: show just the values (e.g. 72°F) without the Temp/RH labels")}>
            <input type="checkbox" .checked=${c.overlay_labels !== false}
              @change=${(e: Event) => set({ overlay_labels: checked(e) })} />${loc("Show labels")}</label>
          ${grouped ? html`<span class="tl-inline"><span>${loc("Layout")}</span>
            <select class="tl-narrow" aria-label=${loc("Layout")} .value=${live(c.overlay_orient === "h" ? "h" : "v")}
              @change=${(e: Event) => set({ overlay_orient: val(e) === "h" ? "h" : "v" })}>
              <option value="v" ?selected=${c.overlay_orient !== "h"}>${loc("Vertical")}</option>
              <option value="h" ?selected=${c.overlay_orient === "h"}>${loc("Horizontal")}</option>
            </select></span>` : nothing}
        </div>
        <div class="tl-hint">${grouped
          ? loc("Readings stack in one box, in the order selected. Drag the box on the image to place it.")
          : loc("Drag each reading on the image to place it independently.")}</div>
        <div class="tl-fields">${FIELDS.map(([k, lab]) => html`
          <button class="tl-chip ${sel.includes(k) ? "on" : ""}" aria-pressed=${sel.includes(k) ? "true" : "false"}
            @click=${() => this.toggleField(k)}>${loc(lab)}</button>`)}</div>
        <label class="tl-row"><span>${loc("Text colour")}</span>
          <span class="tl-wheelwrap">
            <canvas class="tl-wheel" width="104" height="104" aria-label=${loc("Text colour")}
              @pointerdown=${this.wheel.down}></canvas>
            <span class="tl-swatch" style="background:${c.overlay_color || "#ffffff"}"></span>
          </span></label>`;
  }

  private renderInstances(): unknown {
    const own = this.host.config().tl_id;
    return html`
        <div class="tl-manage">
          <div class="tl-manage-h">${loc("Time-lapses (tap 🗑, then confirm, to delete — images included)")}</div>
          ${this.instances.map((it) => {
            const nm = it.label || this.host.camFriendly(it.camera) || it.name;
            const arm = this.rmConfirm === it.tl_id;
            return html`
            <div class="tl-manage-row">
              <span class="tl-manage-name">${nm}${it.tl_id === own ? loc(" (this card)") : ""}
                <span class="tl-manage-sub">${(it.camera || "—").replace("camera.", "")} · ${loc("{n} frames", { n: (it.status && it.status.frame_count) || 0 })}</span></span>
              <button class="tl-xbtn ${arm ? "danger" : ""}" title=${loc("Delete this time-lapse and its images")}
                aria-label=${arm ? nothing : loc("Delete this time-lapse and its images")}
                @click=${() => (arm ? this.removeInstance(it.tl_id) : this.armRemove(it.tl_id))}>${arm ? loc("Delete?") : "🗑"}</button>
            </div>`;
          })}
        </div>`;
  }
}
