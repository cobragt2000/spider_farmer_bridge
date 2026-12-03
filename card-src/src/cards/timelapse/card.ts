// <spider-timelapse-card>: plays back the frames the
// integration captured (signed urls over the websocket), starts/stops capture,
// exports/downloads the MP4, deletes images, and edits the instance options in
// the ⚙ panel (overlay placement by drag, colour wheel, instance list).
//
// Modules: player.ts (frames + playback), settings.ts (⚙ panel), overlay.ts
// (overlay items, drag, wheel), status.ts (status sensor lookup), format.ts.
//
// The tent card embeds this card (document.createElement + setConfig) and calls
// setConfig again whenever its tab re-renders with a changed config; an equal
// config is a no-op, a different instance id resets the player.
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { EntityIndex } from "../../core/discovery";
import { HassReader, type HassEntity, type HomeAssistant } from "../../core/hass";
import { sfId } from "../../core/ids";
import { loc, setLanguage } from "../../core/i18n";
import { ServiceClient, notifyFrom } from "../../core/services";
import { onKeyActivate } from "../../ui/a11y";
import { CONFIRM_CSS, ConfirmController } from "../../ui/confirm";
import { VisibilityController } from "../../ui/visibility";
import { ensureOverlayFont } from "./font";
import { dayNumber, fmtInterval, fmtSize, fmtStamp, nowStamp, waitMsg } from "./format";
import { tlIdFor } from "./naming";
import { OverlayDragger, drawWheel, overlayItems, type OverlayItem } from "./overlay";
import { FramePlayer } from "./player";
import { TlSettings } from "./settings";
import { statusEntityId, timelapseSensors } from "./status";
import { timelapseA11yCss, timelapseCss } from "./styles";
import type { ExportUrlReply, OverlaySource, TimelapseConfig, TlFrame, TlStatusAttrs } from "./types";
import { tag, wsType } from "../../core/variant";

/** Re-fetch frames (new captures, fresh signed urls) while the card is visible. */
const REFRESH_MS = 20000;
/** Playback AND export speed when the config sets no `fps` (8 / 15). */
export const DEFAULT_FPS = 15;

/** Overlay field -> panel sensor suffix (live preview while editing). */
const LIVE_SENSORS: [string, string][] = [
  ["temp", "temperature"], ["humidity", "humidity"], ["vpd", "vpd"], ["co2", "co2"], ["ppfd", "ppfd"],
];

type Timer = ReturnType<typeof setTimeout>;

export class SpiderTimelapseCard extends LitElement {
  static override styles = [timelapseCss, CONFIRM_CSS, timelapseA11yCss];
  static override properties = { hass: { attribute: false }, _config: { state: true } };
  declare hass?: HomeAssistant;
  declare _config: TimelapseConfig;

  readonly services: ServiceClient;
  private readonly r: HassReader;
  private readonly confirm: ConfirmController;
  private readonly visibility: VisibilityController;
  private readonly player: FramePlayer;
  private readonly settings: TlSettings;
  private readonly dragger: OverlayDragger;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private waitTick: ReturnType<typeof setInterval> | null = null;
  private readonly timeouts = new Set<Timer>();
  private configKey = "";
  /** 12-hour clock: set by the tent card when this is its embedded tab, else the YAML config's `hour12`. */
  hour12?: boolean;

  /** Effective 12-hour setting: the parent (tent) override when embedded, else this card's config. */
  private clock12(): boolean {
    return this.hour12 ?? !!(this._config as { hour12?: boolean }).hour12;
  }

  constructor() {
    super();
 // `.config=` assigned before this element was defined (old embedding): adopt it.
    const pre = Object.prototype.hasOwnProperty.call(this, "config")
      ? (this as unknown as { config: TimelapseConfig }).config : undefined;
    if (pre !== undefined) delete (this as unknown as { config?: TimelapseConfig }).config;
    this._config = {};
    this.r = new HassReader(() => this.hass);
    this.services = new ServiceClient(() => this.hass, notifyFrom(this));
    this.confirm = new ConfirmController(this);
    this.visibility = new VisibilityController(this, (visible) => {
      if (visible) this.startRefresh();
      else this.stopRefresh();
      this.requestUpdate();
    });
    const host = this;
    this.player = new FramePlayer({
      get hass() { return host.hass; },
      requestUpdate: () => this.requestUpdate(),
      tlId: () => this._config.tl_id,
      fps: () => Number(this._config.fps) || DEFAULT_FPS,
    });
    this.settings = new TlSettings({
      get hass() { return host.hass; },
      services: this.services,
      requestUpdate: () => this.requestUpdate(),
      config: () => this._config,
      statusAttrs: () => this.attrs(),
      sizeBytes: () => this.player.sizeBytes,
      panels: () => this.panels(),
      camFriendly: (cam) => this.camFriendly(cam),
      refetchLater: (ms) => { this.later(() => void this.player.fetch(), ms); },
      later: (fn, ms) => this.later(fn, ms),
      cancel: (t) => this.cancel(t),
    });
    this.dragger = new OverlayDragger(() => this.renderRoot, (key, xy) => {
      this.settings.setCfg({ overlay_pos: { ...(this.settings.cfg.overlay_pos || {}), [key]: xy } });
    });
    if (pre) this.setConfig(pre);
  }

  static getStubConfig(): Record<string, unknown> {
    return {};
  }
  static getConfigElement(): HTMLElement {
    return document.createElement(tag("spider-timelapse-card-editor"));
  }

  /**
 * Resolve the instance id (slug of Title_camera_interval) when absent, so each
 * card targets its own time-lapse. Calling it again with an equal config keeps
 * the playback state; another instance id starts over.
 */
  setConfig(config: TimelapseConfig): void {
    const c: TimelapseConfig = { ...(config || {}) };
    if (!c.tl_id && c.camera) c.tl_id = tlIdFor(c.title, c.camera, Number(c.interval) || 0);
    const key = JSON.stringify(c);
    if (key === this.configKey) return;
    const idChanged = this.configKey !== "" && c.tl_id !== this._config.tl_id;
    this.configKey = key;
    this._config = c;
    if (idChanged) {
      this.player.reset();
      if (this.settings.open) this.settings.close();
      if (this.isConnected && this.visibility.visible) void this.player.fetch();
    }
  }
 /** Compatibility with `.config=` property assignment. */
  set config(c: TimelapseConfig) {
    this.setConfig(c);
  }
  get config(): TimelapseConfig {
    return this._config;
  }

  getCardSize(): number {
    return 6;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.visibility.visible) this.startRefresh();
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.player.halt();
    this.stopRefresh();
    this.stopWaitTick();
    this.settings.dispose();
    this.dragger.dispose();
    for (const t of this.timeouts) clearTimeout(t);
    this.timeouts.clear();
  }

  protected override shouldUpdate(changed: PropertyValues): boolean {
 // A re-render on every hass update is wasteful; skip the ones that touched
 // nothing this card shows.
    if (changed.size === 1 && changed.has("hass")) {
      return this.r.touched(changed.get("hass") as HomeAssistant | undefined, this.hass);
    }
    return true;
  }

  protected override updated(): void {
    drawWheel(this.renderRoot.querySelector<HTMLCanvasElement>(".tl-wheel"));
 // While waiting for the first aligned frame, tick once a second so the countdown stays live.
    const st = this.statusEntity();
    const waiting = !!(st && st.attributes.capturing && !this.player.frames.length && st.attributes.next_capture)
      && this.visibility.visible;
    if (waiting && !this.waitTick) this.waitTick = setInterval(() => this.requestUpdate(), 1000);
    else if (!waiting && this.waitTick) this.stopWaitTick();
  }

 // ── timers ────────────────────────────────────────────────────────────────
  private startRefresh(): void {
    if (this.refreshTimer) return;
    void this.player.fetch();
    this.refreshTimer = setInterval(() => void this.player.fetch(), REFRESH_MS);
  }
  private stopRefresh(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }
  private stopWaitTick(): void {
    if (this.waitTick) clearInterval(this.waitTick);
    this.waitTick = null;
  }
  private later(fn: () => void, ms: number): Timer {
    const t = setTimeout(() => {
      this.timeouts.delete(t);
      fn();
    }, ms);
    this.timeouts.add(t);
    return t;
  }
  private cancel(t: Timer | null): void {
    if (!t) return;
    clearTimeout(t);
    this.timeouts.delete(t);
  }

 // ── reads ─────────────────────────────────────────────────────────────────
  private statusEntity(): HassEntity | undefined {
    const eid = statusEntityId(this.hass, this._config);
    if (eid) return this.r.get(eid);
 // Not set up yet: any time-lapse sensor appearing or changing may be ours.
    if (this.hass) for (const id of timelapseSensors(this.hass).all) this.r.get(id);
    return undefined;
  }
  private attrs(): TlStatusAttrs | undefined {
    return this.statusEntity()?.attributes as TlStatusAttrs | undefined;
  }
  private panels(): string[] {
    return this.hass ? EntityIndex.for(this.hass).temperaturePanels() : [];
  }
  /** Friendly name of a camera (else its id without "camera."). */
  private camFriendly(cam?: string): string {
    const id = cam || this.attrs()?.camera || this._config.camera || "";
    if (!id) return "";
    const fn = this.r.get(id)?.attributes?.friendly_name;
    return (fn ? String(fn) : "") || String(id).replace(/^camera\./, "");
  }
  /** Header: Lovelace title, saved label, camera name, instance name. */
  private displayName(a: TlStatusAttrs): string {
    return this._config.title || a.label || this.camFriendly(a.camera) || a.name || loc("Time-lapse");
  }
  /** Live readings of a panel for the overlay preview while editing. */
  private liveReadings(panel: string | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    if (!this.hass || !panel) return out;
    for (const [k, suf] of LIVE_SENSORS) {
      const e = this.r.get(sfId("sensor", panel, suf));
      if (e && ["unknown", "unavailable", ""].indexOf(e.state) < 0) {
        out[k] = `${e.state}${e.attributes?.unit_of_measurement || ""}`;
      }
    }
    return out;
  }
  /** Overlay config in effect: the draft while the ⚙ panel is open, else the saved status. */
  private ovActive(): OverlaySource {
    return this.settings.open ? this.settings.cfg : this.attrs() || {};
  }
  private overlayOn(a: TlStatusAttrs): boolean {
    if (this.settings.open) return !!this.settings.cfg.overlay;
    return !!(a.overlay && !a.overlay_burn); // a burned frame already carries it
  }
  private overlayFor(cur: TlFrame | undefined): OverlayItem[] {
    const src = this.ovActive();
    const editing = this.settings.open;
    return overlayItems(src, cur, {
      editing,
      live: editing ? this.liveReadings(src.overlay_panel) : null,
      day: () => dayNumber(this.attrs()?.session, cur?.stamp),
      now: () => nowStamp(),
    });
  }

 // ── actions ───────────────────────────────────────────────────────────────
  private startCapture(): void {
    const a = this.attrs();
    const interval = a ? Number(a.interval_s) || 300 : 300;
    void this.services.call("sf", "timelapse_start", { tl_id: this._config.tl_id, interval });
  }
  private stopCapture(): void {
    void this.services.call("sf", "timelapse_stop", { tl_id: this._config.tl_id });
  }
  private exportMp4(): void {
    if (!this.player.session) return;
    void this.services.call("sf", "timelapse_export", {
      tl_id: this._config.tl_id, session: this.player.session, fps: Number(this._config.fps) || DEFAULT_FPS,
    });
  }
  private async download(): Promise<void> {
    try {
      const r = await this.hass?.connection?.sendMessagePromise<ExportUrlReply>(
        { type: wsType("timelapse/export_url"), tl_id: this._config.tl_id, session: this.player.session });
      if (r && r.url) window.open(r.url, "_blank");
    } catch {
      /* no export yet */
    }
  }
  private async clearAll(): Promise<void> {
    const st = this.statusEntity();
    const n = String(st ? st.attributes.frame_count ?? 0 : 0);
    const name = String(this._config.title || (st && st.attributes.name) || loc("this time-lapse"));
    const ok = await this.confirm.ask(
      loc("Delete ALL {n} image(s) and exported videos for {name}? This cannot be undone.", { n, name }),
      { ok: loc("Delete all images") });
    if (!ok) return;
    void this.services.call("sf", "timelapse_clear", { tl_id: this._config.tl_id },
      { rollback: () => void this.player.fetch() });
    this.player.reset();
    this.later(() => void this.player.fetch(), 1500);
  }
  /** Re-create this card's instance from its config (after a delete, or first setup). */
  private setupFromConfig(): void {
    const c = this._config;
    if (!c.camera) return;
    const interval = Number(c.interval) || 300;
    const data: Record<string, unknown> = { tl_id: c.tl_id, camera: c.camera, label: c.title || "", interval };
    if (c.storage_dir) data.storage_dir = c.storage_dir;
    if (interval === 86400 && c.daily_at) data.daily_at = c.daily_at;
    void this.services.call("sf", "timelapse_configure", data);
    this.later(() => void this.player.fetch(), 1500);
  }

 // ── render ────────────────────────────────────────────────────────────────
  protected override render(): unknown {
    setLanguage(this.hass);
    this.r.begin();
    ensureOverlayFont();
    const c = this._config;
    const st = this.statusEntity();
    if (!st) {
 // Camera already chosen in the editor (e.g. after a delete): one-tap re-create.
      if (c.camera) {
        return html`<ha-card><div class="tl-note">${loc("Ready to create this time-lapse.")}
          <div style="margin-top:8px"><button class="tl-ctl" @click=${() => this.setupFromConfig()}>${loc("Set up {name}", { name: c.title || this.camFriendly(c.camera) })}</button></div>
          <div style="margin-top:6px">${loc("This makes its folder and starts the time-lapse. Change the camera, title, interval or folder in the editor (⋮ → Edit) first if needed. To remove this card, edit the dashboard and delete the card.")}</div></div>${this.confirm.render()}</ha-card>`;
      }
      return html`<ha-card><div class="tl-note">${loc("Time-lapse not set up yet. Open this card's editor (⋮ → Edit) and choose a camera. Give it a title and storage folder there too; set the interval and env overlay from the ⚙ settings.")}</div>${this.confirm.render()}</ha-card>`;
    }
    const a = st.attributes as TlStatusAttrs;
    const p = this.player;
    const capturing = !!a.capturing;
    const exporting = !!a.export_running;
    const cur = p.current;
    const total = p.frames.length;
    const open = this.settings.open;
    const toggleSettings = () => this.settings.toggle();
    return html`<ha-card>
      <div class="tl-head">
        <span>${this.displayName(a)}</span>
        <span class="tl-right">
          <span class="tl-sub">${capturing ? loc("● capturing") : loc("idle")} · ${fmtInterval(a.interval_s)} · ${loc("{n} frames", { n: String(a.frame_count ?? 0) })}${p.sizeBytes ? " · " + fmtSize(p.sizeBytes) : ""}</span>
          <ha-icon class="tl-gear" icon="mdi:cog" role="button" tabindex="0" aria-label=${loc("Settings")}
            aria-expanded=${open ? "true" : "false"}
            @click=${toggleSettings} @keydown=${onKeyActivate(toggleSettings)}></ha-icon>
        </span>
      </div>
      <div class="tl-stage">
        ${cur ? html`<img src=${cur.url} alt=${loc("frame")} decoding="sync"
                @error=${() => p.onFrameError()} />`
              : html`<div class="tl-empty">${capturing ? waitMsg(a.next_capture, this.clock12()) : loc("No frames yet")}</div>`}
        ${this.overlayOn(a) ? this.renderOverlay(cur) : nothing}
      </div>
      ${open ? this.settings.render() : nothing}
      <div class="tl-scrub">
        <button class="tl-btn" title=${p.playing ? loc("Pause") : loc("Play")} aria-label=${p.playing ? loc("Pause") : loc("Play")}
          @click=${() => p.toggle()}>${p.playing ? "⏸" : "▶"}</button>
        <input type="range" min="0" max=${Math.max(0, total - 1)} .value=${String(p.idx)} aria-label=${loc("Frame")}
          @input=${(e: Event) => p.seek(Number((e.target as HTMLInputElement).value))} />
        <span class="tl-count">${total ? p.idx + 1 : 0}/${total}</span>
      </div>
      <div class="tl-time">${cur ? fmtStamp(cur.stamp, this.clock12()) : ""}</div>
      <div class="tl-controls">
        ${capturing
          ? html`<button class="tl-ctl" @click=${() => this.stopCapture()}>${loc("Stop capture")}</button>`
          : html`<button class="tl-ctl" @click=${() => this.startCapture()}>${loc("Start capture")}</button>`}
        ${total ? html`<button class="tl-ctl" ?disabled=${exporting}
          @click=${() => this.exportMp4()}>${exporting ? loc("Exporting…") : loc("Export MP4")}</button>` : nothing}
        ${a.last_export ? html`<button class="tl-ctl" @click=${() => void this.download()}>${loc("Download MP4")}</button>` : nothing}
        ${total ? html`<button class="tl-ctl tl-danger" @click=${() => void this.clearAll()}>${loc("Delete all images")}</button>` : nothing}
      </div>
      ${a.last_export_error
        ? html`<div class="tl-err">${loc("Export failed: {error}", { error: String(a.last_export_error) })}</div>` : nothing}
      ${this.confirm.render()}
    </ha-card>`;
  }

  private renderOverlay(cur: TlFrame | undefined): unknown {
    const ov = this.ovActive();
    const font = Number(ov.overlay_font) || 12;
    const color = ov.overlay_color || "#ffffff";
    const editing = this.settings.open;
    return this.overlayFor(cur).map((it) => {
 // Right half: anchor the RIGHT edge (text grows left) so long readings stay on the image.
      const right = it.x > 50;
      const side = right ? `right:${100 - it.x}%` : `left:${it.x}%`;
      return html`
          <div class="tl-ov ${editing ? "drag" : ""}"
            style="${side}; top:${it.y}%; text-align:${right ? "right" : "left"}; font-size:${font}px; color:${color}"
            @pointerdown=${editing ? (e: PointerEvent) => this.dragger.down(e, it.key) : null}>${it.text}</div>`;
    });
  }
}
