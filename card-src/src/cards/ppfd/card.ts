// <ppfd-3d-card>: 3D PPFD visualizer.
//
// Pieces: state.ts (settings, staging, blob), persist.ts (card_options +
// localStorage), scene.ts / scene-build.ts / scene-parts.ts (three.js),
// camera.ts / controls.ts (views and input), lightmap.ts (the canopy field),
// overlay.ts (HTML labels), viewport.ts / view-tab.ts / settings-tab.ts /
// plant-map.ts (markup), model.ts (pure maths).
//
// View-tab fields (model, light/plant height, brightness) save 700 ms after the
// last move; Settings-tab fields are staged until Apply; calibration saves at
// once. Settings load from the local cache first, then once from the server as
// soon as the storage sensor carries card_options (nothing is written before).
// The tent card embeds this card with card_id "ppfd_tab_<panel>".

import { LitElement, html, nothing, type PropertyValues } from "lit";
import { EntityIndex } from "../../core/discovery";
import { HassReader, type HassEntity, type HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { ids, isSfEntity } from "../../core/ids";
import { notifyFrom, ServiceClient } from "../../core/services";
import { notLoadedText } from "../../core/settings/store";
import { onKeyActivate } from "../../ui/a11y";
import { VisibilityController } from "../../ui/visibility";
import { resolveMetric, stubConfig, type PpfdCardConfig } from "./config";
import type { PpfdHost } from "./host";
import { lightOf, PPFD_LIGHTS } from "./lights";
import type { ViewMode } from "./camera";
import { FullscreenToggle } from "./fullscreen";
import { luminance } from "./lightmap";
import { lightPhotoperiod, plantPositions, ppfdGrouped, type Placement } from "./model";
import { PpfdPersistence } from "./persist";
import { PlantMap } from "./plant-map";
import { PpfdScene } from "./scene";
import { fieldFor, type SceneInput } from "./scene-build";
import { renderSettingsTab } from "./settings-tab";
import { PpfdSettings, STAGED_SLIDERS, type SliderField } from "./state";
import { ppfdStyles } from "./styles";
import { loadThree, presentThree, type ThreeLib } from "./three";
import { computeStats, renderViewTab } from "./view-tab";
import { renderViewport } from "./viewport";
import { cmToInches } from "./view-tab";
import { tag } from "../../core/variant";

/** Debounce of the View-tab save. */
export const VIEW_SAVE_MS = 700;

type Tab = "view" | "set";

const lengthUnit = (h: HomeAssistant | undefined): string | undefined => h?.config?.unit_system?.length;
const inputValue = (e: Event): string => (e.target as HTMLInputElement | HTMLSelectElement).value;
const darkModeOf = (h: HomeAssistant | undefined): boolean | undefined => h?.themes?.darkMode;

export class SpiderPpfdCard extends LitElement implements PpfdHost {
  static override styles = ppfdStyles;
  static override properties = { hass: { attribute: false }, layout: { attribute: false } };
  declare hass?: HomeAssistant;
  /** Set by HA: "grid" in a sections view, where the card gets a fixed cell height (grid_options.rows). */
  declare layout?: string;

  readonly settings = new PpfdSettings();
  readonly plantMap: PlantMap = new PlantMap(this);
  private config?: PpfdCardConfig;
  private tab: Tab = "view";
  private readonly r = new HassReader(() => this.hass);
  private readonly get = (id: string): HassEntity | undefined => this.r.get(id);
  private readonly services = new ServiceClient(() => this.hass, notifyFrom(this));
  private readonly persist = new PpfdPersistence(() => this.hass, () => this.config, this.services, this.get);
  private readonly scene = new PpfdScene(() => this.sceneInput(), { changed: () => this.requestUpdate() });
  private readonly vis = new VisibilityController(this, (v) => this.scene.setVisible(v));
  private readonly fs = new FullscreenToggle(() => this.onFullscreen());
 /** HA's dark theme (scene colours); unknown → dark. */
  private dark = true;
  private configChanged = false;
  private serverSynced = false;
  private localApplied = false;
  private saveT: ReturnType<typeof setTimeout> | undefined;
  private resizeObs?: ResizeObserver;

  public setConfig(config: PpfdCardConfig): void {
    if (!config || typeof config !== "object") throw new Error("ppfd-3d-card: invalid configuration");
    this.config = config;
    this.settings.configure(config, resolveMetric(config.unit_system, this.hass));
 // Re-adopt persisted settings for the new config.
    this.serverSynced = false;
    this.localApplied = false;
    this.configChanged = true;
    this.scene.resetFit();
    this.scene.markDirty();
    this.requestUpdate();
  }

  public getCardSize(): number {
    return 11;
  }
  static getStubConfig(hass?: HomeAssistant): PpfdCardConfig {
    return stubConfig(hass);
  }
  static getConfigElement(): HTMLElement {
    return document.createElement(tag("spider-ppfd-card-editor"));
  }

 // ── lifecycle ───────────────────────────────────────────────────────────────
  override connectedCallback(): void {
    super.connectedCallback();
 // Re-attached after a disconnect (tent tab switch, view navigation): build the view again.
    if (this.hasUpdated && !this.scene.attached) this.startThree();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
 // A View-tab save still waiting for its debounce is written now.
    if (this.saveT !== undefined) {
      clearTimeout(this.saveT);
      this.saveT = undefined;
      this.saveView();
    }
    this.fs.exit();
    this.resizeObs?.disconnect();
    this.resizeObs = undefined;
    this.scene.detach();
  }

  protected override shouldUpdate(changed: PropertyValues): boolean {
 // A hass update that touched nothing this card reads: skip the render.
    if (changed.size === 1 && changed.has("hass") && !this.configChanged) {
      const old = changed.get("hass") as HomeAssistant | undefined;
      if (!this.r.touched(old, this.hass) && lengthUnit(old) === lengthUnit(this.hass)
        && darkModeOf(old) === darkModeOf(this.hass)) return false;
    }
    return true;
  }

  protected override willUpdate(changed: PropertyValues): void {
 // In a sections cell the card fills the cell and the 3D view takes the height that is left, so the card
 // never grows past the cell into the section below (4:3 view at 500 px overflowed a 10-row cell by 90 px).
    if (changed.has("layout")) this.toggleAttribute("fill", this.layout === "grid");
    this.r.begin();
    setLanguage(this.hass);
    const st = this.settings;
    if (this.configChanged) {
      this.configChanged = false;
      this.hydrateLocal();
    }
    if (changed.has("hass") && this.hass) {
      const m = resolveMetric(this.config?.unit_system, this.hass);
      if (m !== st.s.metric) { st.s.metric = m; this.scene.markDirty(); }
      this.hydrateLocal();
      this.adoptServer();
      if (st.readLive(this.config?.entities, this.get)) this.scene.markDirty();
      const dark = this.themeDark();
      if (dark !== this.dark) { this.dark = dark; this.scene.markDirty(); }
    }
    this.trackLive();
  }

  protected override firstUpdated(): void {
    this.startThree();
  }

  protected override updated(): void {
    this.scene.setActive(this.tab === "view");
  }

 // ── persistence ─────────────────────────────────────────────────────────────
  private hydrateLocal(): void {
    if (this.localApplied) return;
    this.localApplied = true;
    const b = this.persist.readLocal();
    if (b !== undefined) { this.settings.applyBlob(b); this.scene.markDirty(); }
    this.settings.snapshot();
  }

  /** Server settings, adopted once per config when the storage sensor has its card_options. */
  private adoptServer(): void {
    if (this.serverSynced) return;
    const srv = this.persist.readServer();
    if (srv === undefined) return; // wait for the sensor (and its card_options, absent while offline)
    this.serverSynced = true;
    if (srv) { this.settings.applyBlob(srv.value); this.scene.markDirty(); }
    this.settings.snapshot(); // server is authoritative: nothing staged
  }

  /** Entities whose change must re-render even when this render did not read them. */
  private trackLive(): void {
    const e = this.config?.entities || {};
    if (e.dimmer_percent) this.r.get(e.dimmer_percent);
    if (e.height_inches) this.r.get(e.height_inches);
    if (this.settings.followsLight) this.r.get(this.settings.brightSrc);
    this.persist.alarmEntity();
  }

  private queueSaveView(): void {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => { this.saveT = undefined; this.saveView(); }, VIEW_SAVE_MS);
  }

  /** Persist the View fields; the Settings fields stay at their last-saved values. */
  private saveView(): void {
    const b = this.settings.viewBlob();
    if (!this.mayPersist()) return;
    this.persist.write(b);
    this.settings.saved = b;
  }

  applySettings(): void {
    const b = this.settings.blob();
    if (this.mayPersist()) {
      this.persist.write(b);
      this.settings.saved = b;
    }
    this.requestUpdate();
  }

  /**
 * The storage sensor exists but its stored value was never read (loaded while
 * the controller was offline): a write now would replace it with defaults.
 */
  private mayPersist(): boolean {
    if (this.serverSynced || !this.persist.alarmEntity()) return true;
    this.services.toast(notLoadedText());
    return false;
  }

  discardSettings(): void {
    const st = this.settings;
    if (!st.saved) return;
    if (st.restoreSaved()) st.readLive(this.config?.entities, this.get);
    this.changed();
  }

  /** Dark theme: HA's darkMode, else the text colour's lightness, else dark. */
  private themeDark(): boolean {
    const d = darkModeOf(this.hass);
    if (typeof d === "boolean") return d;
    try {
      const c = getComputedStyle(this).getPropertyValue("--primary-text-color").trim();
      const m = /^#([0-9a-f]{6})$/i.exec(c);
      if (m) return luminance([parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)]) > 0.4;
    } catch { /* no styles */ }
    return true;
  }

 // ── display helpers ─────────────────────────────────────────────────────────
  fmtSmall(inches: number): string {
    return this.settings.s.metric ? `${Math.round(inches * 2.54)} cm` : `${Math.round(inches)}"`;
  }
  fmtTentDim(feet: number): string {
    return this.settings.s.metric ? (feet * 0.3048).toFixed(2) : (+feet).toFixed(1);
  }
  tentUnit(): string {
    return this.settings.s.metric ? "m" : "ft";
  }

  effectivePhoto(): number {
    const st = this.settings;
    if (st.photoFollowsLight && this.hass) {
      const p = lightPhotoperiod(st.brightSrc, (id) => this.r.liveState(id));
      if (p != null) return p;
    }
    return st.s.photo;
  }

  brightOptions(): { id: string; name: string }[] {
    if (!this.hass) return [];
    return EntityIndex.for(this.hass).entityIds
      .filter((id) => isSfEntity(id, "light") || (isSfEntity(id, "number") && /schedule_brightness/i.test(id)))
      .sort()
      .map((id) => ({ id, name: this.friendlyName(id) }));
  }

  friendlyName(id: string): string {
    return String(this.r.get(id)?.attributes.friendly_name || id);
  }

  panelPpfd(): { eid: string; val: number } | null {
    const p = this.persist.panelSlot();
    if (!p || !this.hass) return null;
    const eid = ids.ppfd(p);
    const e = this.r.get(eid);
    const v = e ? parseFloat(e.state) : NaN;
    return Number.isFinite(v) && v > 0 ? { eid, val: v } : null;
  }

  calRefText(): string {
    const r = this.settings.s.calRef;
    if (!r) return "";
    if (typeof r === "string") return r; // unrecognised text from an older card
    if (r.src === "sensor") return loc("panel sensor");
    return r.in.map((h) => this.fmtSmall(h)).join(" + ");
  }

 // ── input handlers ──────────────────────────────────────────────────────────
  /** State changed: rebuild the scene and re-render. */
  changed(): void {
    this.scene.markDirty();
    this.requestUpdate();
  }

  private onModel(e: Event): void {
    const v = inputValue(e);
    if (lightOf(v)) this.settings.s.model = v;
    this.changed();
    this.queueSaveView();
  }

  onSlider(field: SliderField, e: Event): void {
    let v = Number(inputValue(e));
 // The metric height sliders run in whole centimetres; the stored settings stay in inches (2 decimals,
 // 42 cm -> 16.54). Baseline stepped in whole inches, so 42 cm could not be set (owner, 21.11.2026).
    if ((field === "hin" || field === "plantIn") && this.settings.s.metric) v = cmToInches(v);
    this.settings.setSlider(field, v);
    this.changed();
 // Settings-tab fields are staged (Apply commits); View-tab fields save as you drag.
    if (!STAGED_SLIDERS.includes(field)) this.queueSaveView();
  }

  setPlace(m: Placement): void {
    this.settings.setPlace(m);
    this.changed();
  }

  onTent(which: "tW" | "tL" | "tH", e: Event): void {
    this.settings.setTent(which, Number(inputValue(e)));
    this.changed();
  }

  onAuto(e: Event): void {
    const st = this.settings;
    const on = (e.target as HTMLInputElement).checked;
 // Turning auto-read on with nothing chosen picks the first light.
    const first = on && !st.brightSrc ? this.brightOptions()[0]?.id : undefined;
    if (st.setAuto(on, first)) st.readLive(this.config?.entities, this.get);
    this.changed();
  }

  onBrightSrc(e: Event): void {
    const st = this.settings;
    st.brightSrc = inputValue(e);
    if (st.auto) st.readLive(this.config?.entities, this.get);
    this.changed();
  }

  onCalibrateSensor(): void {
    const ps = this.panelPpfd();
    if (!ps || !this.settings.calibrateSensor(ps.val)) return;
    this.changed();
    this.saveView();
  }

  onCalibrate(): void {
    const read = (sel: string): number => {
      const el = this.renderRoot.querySelector<HTMLInputElement>(sel);
      const v = el ? Number(el.value) : NaN;
      return v > 0 ? v : 0;
    };
    if (!this.settings.calibrateMeter(read("#cal12"), read("#cal24"))) return;
    this.changed();
    this.saveView(); // calibration applies at once (not gated by Apply/Discard)
  }

  onCalReset(): void {
    this.settings.resetCal();
    this.changed();
    this.saveView();
  }

  private selectTab(t: Tab): void {
    if (this.tab === t) return;
    this.tab = t;
    this.fs.exit();
    this.requestUpdate();
  }

 // ── three.js ────────────────────────────────────────────────────────────────
  private startThree(): void {
    const T = presentThree();
    if (T) { this.initScene(T); return; }
    loadThree().then((T3) => this.initScene(T3), (err: unknown) => console.warn("ppfd-3d-card:", err));
  }

  private initScene(T: ThreeLib): void {
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>("#c");
    const stage = canvas?.parentElement;
    const ov = stage?.querySelector<HTMLElement>(".ov");
    if (!canvas || !stage || !ov || !this.isConnected || this.scene.attached) return;
    this.scene.setVisible(this.vis.visible);
    this.scene.setActive(this.tab === "view");
    this.scene.attach(T, canvas, stage, ov, stage.offsetWidth, stage.offsetHeight);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObs?.disconnect();
      this.resizeObs = new ResizeObserver((entries) => {
        const r = entries[entries.length - 1]?.contentRect;
        if (r && r.width && r.height) this.scene.resize(r.width, r.height);
      });
      this.resizeObs.observe(stage);
    }
  }

  private sceneInput(): SceneInput {
    const s = this.settings.s;
    const metric = s.metric;
    return {
      tW: s.tW, tL: s.tL, tH: s.tH, model: s.model, hin: s.hin, plantIn: s.plantIn,
      dim: s.dim, cal: s.cal, positions: plantPositions(s), heightLabel: this.fmtSmall(s.hin - s.plantIn),
      plantValues: computeStats(this).perPlant, metric, dark: this.dark,
      fmtLen: (m: number) => (metric ? `${Math.round(m * 100)} cm` : `${Math.round(m / 0.0254)}"`),
    };
  }

 // ── view area: preset views, reset, value grid, full screen ─────────────────
  private readonly viewActions = {
    setView: (m: ViewMode) => this.scene.setView(m),
    resetView: () => this.scene.reset(),
    toggleGrid: () => this.scene.toggleGrid(),
    toggleFullscreen: () => {
      const vw = this.renderRoot.querySelector<HTMLElement>(".vw");
      if (vw) void this.fs.toggle(vw);
    },
    onViewKey: (e: KeyboardEvent) => {
 // Esc leaves the enlarged view (the browser handles native full screen itself).
      if (e.key === "Escape" && this.fs.mode === "fallback") { e.preventDefault(); this.fs.exit(); }
    },
  };

  private onFullscreen(): void {
    this.requestUpdate();
  }

 // ── render ──────────────────────────────────────────────────────────────────
  protected override render(): unknown {
    if (!this.config) return nothing;
    const s = this.settings.s;
    const tabBtn = (t: Tab, label: string) => html`<div class="tab ${this.tab === t ? "on" : ""}" role="tab"
      tabindex="0" aria-selected=${this.tab === t ? "true" : "false"}
      @click=${() => this.selectTab(t)} @keydown=${onKeyActivate(() => this.selectTab(t))}>${label}</div>`;
    return html`
      <div id="w">
        <div class="top">
          <div class="title">${loc(this.config.title || "PPFD visualizer")}</div>
          <select @change=${(e: Event) => this.onModel(e)} style="width:auto" aria-label=${loc("Light model")}>
            ${ppfdGrouped().map((g) => html`<optgroup label=${loc(g.label)}>
              ${g.models.map((m) => html`<option value=${m} ?selected=${s.model === m}>${PPFD_LIGHTS[m].name} ${PPFD_LIGHTS[m].watts}W</option>`)}
            </optgroup>`)}
          </select>
        </div>
        <div class="tabs" role="tablist">
          ${tabBtn("view", loc("View"))}
          ${tabBtn("set", loc("Settings"))}
        </div>
        ${renderViewport({
          shown: this.tab === "view", mode: this.scene.mode, grid: this.scene.gridOn, fs: this.fs.mode,
          interactive: this.scene.interactive, hint: this.scene.hint, dark: this.dark,
          field: fieldFor(this.sceneInput()), plantValues: computeStats(this).perPlant,
        }, this.viewActions)}
        ${this.tab === "view" ? renderViewTab(this) : renderSettingsTab(this)}
      </div>
    `;
  }
}
