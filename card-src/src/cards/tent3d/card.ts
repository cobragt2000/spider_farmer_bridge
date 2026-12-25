// <spider-tent-3d-card>: the whole tent in 3D, live.
//
// config.ts YAML · settings.ts what the user chose (always sanitised) · persist.ts
// where it is kept · equipment.ts what the installation has · layout.ts where it
// stands · engine.ts + models/ how it looks. The card only reads: a tap opens Home
// Assistant's own dialog of the device; it never switches anything itself.
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { EntityIndex } from "../../core/discovery";
import { HassReader, toNum, type HassEntity, type HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { notifyFrom, ServiceClient } from "../../core/services";
import { ids } from "../../core/ids";
import { notLoadedText } from "../../core/settings/store";
import { tag } from "../../core/variant";
import { bluetoothMark } from "../../ui/bluetooth";
import { RangeGuard } from "../../ui/range-guard";
import { VisibilityController } from "../../ui/visibility";
import type { ViewMode } from "../ppfd/camera";
import { resolveMetric } from "../ppfd/config";
import type { HintKind } from "../ppfd/controls";
import { FullscreenToggle } from "../ppfd/fullscreen";
import { loadThree } from "../ppfd/three";
import { stubConfig, type Tent3dConfig } from "./config";
import { READS } from "./catalog";
import { TentEngine } from "./engine";
import { EquipmentReader, type Device, type Equipment } from "./equipment";
import type { Three } from "./kit";
import type { LabelText } from "./labels";
import { decorOn } from "./decor";
import { buildSpec, type Item, type Spec } from "./layout";
import { Tent3dPersistence } from "./persist";
import { defaultSettings, fromPpfd, OVERHEAD, sanitize, type LoadKind, type Place, type Settings } from "./settings";
import { holidayName, lengthSlider, renderSettings, systemName, type Reading } from "./settings-tab";
import { tent3dStyles } from "./styles";

export const SAVE_MS = 700;
/** Settings being dragged reach the models at most this often. */
export const SCENE_MS = 90;
/** How long a lost WebGL context may take to come back before a new one is made. */
export const REVIVE_MS = 2000;
/** Below this width the labels are short and the details go under the picture. */
const NARROW_PX = 560;
type Tab = "view" | "set";
type Problem = "" | "webgl" | "load";

const EXTRA_DOMAINS: Record<string, readonly string[]> = {
  camera: ["camera"], fan: ["fan", "switch", "input_boolean"], exhaust: ["fan", "switch", "input_boolean"], light: ["light", "switch", "input_boolean"],
  heater: ["climate", "switch", "input_boolean", "binary_sensor"], ac: ["climate", "switch", "fan", "input_boolean", "binary_sensor"],
  humidifier: ["humidifier", "switch", "input_boolean", "binary_sensor"], dehumidifier: ["humidifier", "switch", "climate", "input_boolean", "binary_sensor"],
  co2: ["switch", "valve", "input_boolean", "binary_sensor"], valve: ["valve", "switch", "input_boolean", "binary_sensor"], safety: ["binary_sensor", "sensor"],
};
const ANY = ["switch", "input_boolean", "binary_sensor", "fan", "light", "valve", "humidifier", "climate"] as const;

/** Which sensors can be a reading of the water: by class or unit, else by name. */
const SENSORS = /^(sensor|input_number|number)\./;
const READINGS: Record<Reading, (cls: string, unit: string, text: string) => boolean> = {
  level: (cls, unit) => unit === "%" && cls !== "battery",
  ph: (cls, unit, text) => cls === "ph" || /^ph$/i.test(unit) || (!cls && /(^|[^a-z])ph([^a-z]|$)/i.test(text)),
  ec: (cls, unit, text) => cls === "conductivity" || /s\/(cm|m)$/i.test(unit) || (!cls && !/co2/i.test(text) && (/^(ppm|ppt|mg\/l)$/i.test(unit) || /(^|[^a-z])(ec|tds|conduct\w*|conduc\w*|leitf\w*|salin\w*)([^a-z]|$)/i.test(text))),
  temp: (cls, unit) => cls === "temperature" || /^°/.test(unit),
};

export class SpiderTent3dCard extends LitElement {
  static override styles = tent3dStyles;
  static override properties = { hass: { attribute: false }, layout: { attribute: false }, embedded: { type: Boolean, reflect: true } };
  declare hass?: HomeAssistant;
  /** Shown as a tab of the tent card: no frame of its own. */
  declare embedded?: boolean;
  /** Set by HA: "grid" in a sections view (fixed cell height). */
  declare layout?: string;

  settings: Settings = defaultSettings();
  eq: Equipment = { slots: [], devices: [], plan: null };
  private spec: Spec | null = null;
  private config?: Tent3dConfig;
  private tab: Tab = "view";
  private problem: Problem = "";
  private hint: HintKind | null = null;
  private hintT: ReturnType<typeof setTimeout> | undefined;
  private lostT: ReturnType<typeof setTimeout> | undefined;
  private saveT: ReturnType<typeof setTimeout> | undefined;
  private sceneT: ReturnType<typeof setTimeout> | undefined;
  /** Time of the last settings change (0 = none yet). */
  private editedAt = 0;
  private sel: string | null = null;
  private arrange = false;
  private synced = false;
  private localRead = false;
  /** Nothing was ever saved: the PPFD card's tent may serve as a start. */
  private fresh = true;
  private confirmReset = false;
  /** Phone width: the item's details go under the picture instead of over it. */
  private narrow = false;
  private resizeObs?: ResizeObserver;
  private readonly r = new HassReader(() => this.hass);
  private readonly get = (id: string): HassEntity | undefined => this.r.get(id);
  private readonly services = new ServiceClient(() => this.hass, notifyFrom(this));
  private readonly persist = new Tent3dPersistence(() => this.hass, () => this.config, this.services, this.get);
  private readonly fs = new FullscreenToggle(() => this.requestUpdate());
  readonly engine = new TentEngine({
    select: (id) => { this.sel = id; this.requestUpdate(); },
    placed: (id, p) => this.change((s) => { s.pos[id] = p; }),
    hint: (k) => this.showHint(k),
    view: () => this.requestUpdate(),
    label: (i) => this.labelOf(i),
    lost: () => this.reviveSoon(),
  });
  /** Scrolling the settings with a finger must not move their sliders. */
  protected readonly sliders = new RangeGuard(this);
  private readonly vis = new VisibilityController(this, (v) => { this.engine.setVisible(v); if (v && this.engine.lost) this.reviveSoon(); });

  public setConfig(config: Tent3dConfig): void {
    if (!config || typeof config !== "object") throw new Error("spider-tent-3d-card: invalid configuration");
    const same = (k: "panel" | "card_id" | "defaults") => JSON.stringify(this.config?.[k]) === JSON.stringify(config[k]);
    const other = !this.config || !same("panel") || !same("card_id") || !same("defaults");
    this.config = config;
    if (other) {
      this.flush();
      this.settings = sanitize(config.defaults);
      this.synced = false; this.localRead = false; this.fresh = true; this.sel = null;
    }
    this.requestUpdate();
  }
  public getCardSize(): number {
    return 9;
  }
  public getGridOptions(): Record<string, number> {
    return { columns: 12, rows: 9, min_columns: 6, min_rows: 5 };
  }
  static getStubConfig(hass?: HomeAssistant): Tent3dConfig {
    return stubConfig(hass);
  }
  static getConfigElement(): HTMLElement {
    return document.createElement(tag("spider-tent-3d-card-editor"));
  }

  // ── life cycle ──────────────────────────────────────────────────────────────
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated && !this.engine.attached) this.start();
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.flush();
    clearTimeout(this.hintT); clearTimeout(this.lostT);
    clearTimeout(this.sceneT); this.sceneT = undefined;
    this.fs.exit();
    this.resizeObs?.disconnect(); this.resizeObs = undefined;
    this.engine.detach();
  }
  protected override shouldUpdate(ch: PropertyValues): boolean {
    if (ch.size === 1 && ch.has("hass")) {
      const old = ch.get("hass") as HomeAssistant | undefined;
      return this.r.touched(old, this.hass) || old?.themes?.darkMode !== this.hass?.themes?.darkMode || old?.config?.unit_system?.length !== this.hass?.config?.unit_system?.length;
    }
    return true;
  }
  protected override willUpdate(ch: PropertyValues): void {
    if (ch.has("layout")) this.toggleAttribute("fill", this.layout === "grid");
    this.r.begin();
    setLanguage(this.hass);
    if (!this.config || !this.hass) return;
    this.load();
    try {
      const eq = new EquipmentReader(this.hass, this.get).read(this.config, this.settings);
      this.spec = buildSpec(this.settings, eq, decorOn(this.settings.decor, new Date(), this.country));
      this.eq = eq;
    } catch (e) {
      // Keep the last good picture; the card must never take the dashboard with it.
      console.error("spider-tent-3d-card:", e);
    }
    if (this.sel && !this.spec?.items.some((i) => i.id === this.sel)) this.sel = null;
  }
  protected override firstUpdated(): void {
    this.start();
  }
  protected override updated(): void {
    // A slider sends dozens of changes a second: the models follow a few times a second.
    if (this.editedAt && performance.now() - this.editedAt < 1000) {
      if (this.sceneT === undefined) this.sceneT = setTimeout(() => { this.sceneT = undefined; this.pushScene(); }, SCENE_MS);
    } else this.pushScene();
  }
  private pushScene(): void {
    if (!this.spec || !this.engine.attached) return;
    this.engine.describe(this.summary());
    const lv = this.settings.tank.level ? toNum(this.get(this.settings.tank.level)?.state) : null;
    this.engine.select(this.sel);
    this.engine.update(this.spec, {
      labels: this.settings.labels, air: this.settings.air, quality: this.settings.quality, dark: this.dark(),
      tankLevel: lv === null ? null : Math.max(0, Math.min(1, lv / 100)),
    });
  }
  private dark(): boolean {
    return this.hass?.themes?.darkMode !== false;
  }

  private start(): void {
    loadThree().then((T) => this.attach(T as unknown as Three), (e: unknown) => {
      console.warn("spider-tent-3d-card:", e);
      this.problem = "load"; this.requestUpdate();
    });
  }
  private attach(T: Three): void {
    const stage = this.renderRoot.querySelector<HTMLElement>(".stage"), cv = stage?.querySelector<HTMLElement>(".cv"), ov = stage?.querySelector<HTMLElement>(".ov");
    if (!stage || !cv || !ov || !this.isConnected || this.engine.attached) return;
    try {
      this.engine.attach(T, cv, stage, ov, stage.offsetWidth, stage.offsetHeight);
      this.problem = "";
    } catch (e) {
      console.warn("spider-tent-3d-card:", e);
      this.engine.detach();
      this.problem = "webgl"; this.requestUpdate();
      return;
    }
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObs?.disconnect();
      this.resizeObs = new ResizeObserver((es) => { const q = es[es.length - 1]?.contentRect; if (q?.width && q.height) { this.engine.resize(q.width, q.height); this.fit(q.width); } });
      this.resizeObs.observe(stage);
    }
    this.fit(stage.offsetWidth);
    this.pushScene();
    this.engine.setVisible(this.vis.visible);
  }
  /**
   * Browsers keep about 16 WebGL contexts and drop the oldest for good; phones drop them
   * in the background. When ours is not given back, a visible card starts over.
   */
  private reviveSoon(): void {
    clearTimeout(this.lostT);
    this.lostT = setTimeout(() => {
      if (!this.engine.lost || !this.vis.visible) return;
      this.engine.detach();
      this.start();
    }, REVIVE_MS);
  }
  private fit(width: number): void {
    const n = width < NARROW_PX;
    if (n !== this.narrow) { this.narrow = n; this.requestUpdate(); }
  }

  // ── settings ────────────────────────────────────────────────────────────────
  /** Local copy first, then once the server's; a first-time user starts from the PPFD card's tent. */
  private load(): void {
    const base = sanitize(this.config?.defaults);
    if (!this.localRead) {
      this.localRead = true;
      const v = this.persist.readLocal();
      if (v !== undefined) { this.settings = sanitize(v, base); this.fresh = false; }
    }
    if (this.synced) return;
    const srv = this.persist.readServer();
    if (srv === undefined) return;
    this.synced = true;
    if (srv) { this.settings = sanitize(srv.value, base); this.fresh = false; }
    else if (this.fresh && !this.config?.defaults) this.settings = fromPpfd(this.persist.readPpfd(), base);
  }
  readonly change = (edit: (s: Settings) => void): void => {
    const next = structuredCloneSafe(this.settings);
    edit(next);
    this.settings = sanitize(next);
    this.fresh = false;
    this.editedAt = performance.now();
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => { this.saveT = undefined; this.save(); }, SAVE_MS);
    this.requestUpdate();
  };
  private save(): void {
    // Never replace stored settings that were not read yet (panel offline at load).
    if (this.persist.waiting() && !this.synced) { this.services.toast(notLoadedText()); return; }
    this.persist.write(this.settings);
  }
  private flush(): void {
    if (this.saveT === undefined) return;
    clearTimeout(this.saveT); this.saveT = undefined;
    this.save();
  }
  resetAll(): void {
    if (!this.confirmReset) { this.confirmReset = true; this.requestUpdate(); return; }
    this.confirmReset = false;
    this.change((s) => { Object.assign(s, sanitize(this.config?.defaults)); });
  }
  get country(): string {
    return String((this.hass?.config as { country?: string | null } | undefined)?.country ?? "");
  }
  get metric(): boolean {
    return resolveMetric(this.config?.unit_system, this.hass);
  }
  get plants(): number {
    return this.spec?.items.filter((i) => i.kind === "pot").length ?? 0;
  }
  get channels(): number {
    return this.spec?.items.find((i) => i.bed)?.bed?.lanes.length ?? 0;
  }
  entities(kind: LoadKind | Reading): { id: string; name: string }[] {
    const h = this.hass;
    if (!h) return [];
    const list = EntityIndex.for(h).entityIds;
    const reading = READINGS[kind as Reading] as (typeof READINGS)[Reading] | undefined;
    const ok = reading
      ? list.filter((id) => { const a = h.states[id].attributes; return SENSORS.test(id) && reading(String(a.device_class ?? ""), String(a.unit_of_measurement ?? ""), `${id.split(".")[1].replace(/_/g, " ")} ${String(a.friendly_name ?? "")}`); })
      : list.filter((id) => {
        const domain = id.split(".")[0];
        return !h.entities?.[id]?.hidden && ((EXTRA_DOMAINS[kind as LoadKind] ?? ANY).includes(domain)
          // Of the sensors only those that give a number.
          || (READS.includes(kind as LoadKind) && ["sensor", "number", "input_number"].includes(domain) && (toNum(h.states[id].state) !== null || !!h.states[id].attributes.unit_of_measurement)));
      });
    return ok.map((id) => ({ id, name: String(h.states[id].attributes.friendly_name || id) })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // ── labels and info ─────────────────────────────────────────────────────────
  private labelOf(i: Item): LabelText | null {
    const water = i.devices.filter((x) => x.kind === "water");
    if (water.length) {
      const soil = i.devices.filter((x) => x.kind !== "water").map((x) => x.value);
      return {
        name: i.kind === "tank" ? loc("Water tank") : loc("Water"), value: water.slice(0, 2).map((x) => x.value).join(" · "), priority: 85, tone: water.every((x) => x.offline) ? "off" : "data",
        more: [[...water.slice(2).map((x) => x.value), ...soil].join(" · ")].filter(Boolean),
      };
    }
    const d = i.devices[0], plain = (priority: number, more: string[] = []): LabelText => ({
      name: d.name, value: d.alert || d.value, more, priority: d.alert ? 100 : priority,
      tone: d.alert ? "alert" : d.offline ? "off" : i.kind === "air" || i.kind === "ppfd" || i.kind === "pot" ? "data" : d.on ? "on" : "off",
    });
    if (!d || i.kind === "duct" || i.kind === "ring") return null;
    if (i.model === "pump") {
      // Several pumps in their row share one label; their own ones would cover each other.
      const row = (this.spec?.items ?? []).filter((x) => x.model === "pump" && !this.settings.pos[x.id]).sort((a, b) => a.place.x - b.place.x);
      if (row.length > 2 && row.includes(i)) return row[row.length >> 1] === i ? this.pumpsLabel(row.map((x) => x.devices[0])) : null;
    }
    switch (i.kind) {
      case "pot": return plain(60);
      case "air": return plain(80, [d.rows.slice(2).map((q) => q.value).join(" · ")].filter(Boolean));
      case "light": return plain(70);
      // The panel's own screen shows its values.
      case "panel": return d.offline ? { ...plain(90), name: d.slot.toUpperCase() } : null;
      case "strip": case "station": return { ...plain(30), name: d.kind === "station" ? "S-Station" : d.slot.toUpperCase().replace("_", " ") };
      case "camera": return d.value ? plain(20) : null;
      default: return plain(d.on ? 55 : 40);
    }
  }
  private pumpsLabel(all: Device[]): LabelText {
    const on = all.filter((d) => d.on && !d.offline), dead = all.every((d) => d.offline);
    return {
      name: loc("Water pumps"), tone: on.length ? "on" : "off", priority: on.length ? 75 : 45,
      value: on.length ? on.slice(0, 2).map((d) => d.name).join(" · ") + (on.length > 2 ? ` +${on.length - 2}` : "") : dead ? loc("Offline") : loc("Off"),
      more: on.length ? [loc("{n} of {total} on", { n: on.length, total: all.length })] : [],
    };
  }
  private titleOf(i: Item): string {
    if (i.kind === "tank") return loc("Water tank");
    if (i.kind === "duct") return `${i.devices[0]?.name ?? ""} · ${i.mouth ? (i.mouth.sucks ? loc("Duct, air in") : loc("Duct, air out")) : loc("Duct")}`;
    if (i.kind === "ring") return `${i.devices[0]?.name ?? ""} · ${loc("Ring")}`;
    if (i.bed) return systemName(i.bed.system);
    if (i.decor) return `${holidayName(i.decor.name)} ${i.decor.n}`;
    if (i.kind === "pot") return loc("Plant {n}", { n: i.pot!.n });
    return i.devices[0]?.name ?? "";
  }
  private more(entity: string): void {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: entity }, bubbles: true, composed: true }));
  }
  private showHint(k: HintKind | null): void {
    if (k === this.hint) return;
    this.hint = k;
    clearTimeout(this.hintT);
    if (k) this.hintT = setTimeout(() => { this.hint = null; this.requestUpdate(); }, 1800);
    this.requestUpdate();
  }

  // ── markup ──────────────────────────────────────────────────────────────────
  private readonly pickTab = (t: Tab): void => {
    if (this.tab === t) return;
    this.tab = t; this.confirmReset = false;
    this.fs.exit();
    this.requestUpdate();
  };
  private setArrange(on: boolean): void {
    this.arrange = on;
    this.engine.setEditing(on);
    if (!on) this.sel = null;
    this.requestUpdate();
  }

  protected override render(): unknown {
    if (!this.config) return nothing;
    const tab = (t: Tab, label: string) => html`<button class="tab ${this.tab === t ? "on" : ""}" role="tab" aria-selected=${this.tab === t ? "true" : "false"}
      @click=${() => this.pickTab(t)}>${label}</button>`;
    const h = Number(this.config.height), height = Number.isFinite(h) && h >= 180 ? `height:${Math.min(2000, h)}px` : "height:clamp(320px, 62vw, 560px)";
    const slot = this.persist.panelSlot();
    const under = this.narrow && !this.fs.on;
    return html`<div class="card">
      <div class="top"><div class="title">${this.config.title || loc("Tent in 3D")}</div>${bluetoothMark(slot ? this.get(ids.alarmSettings(slot)) : undefined)}
        <div class="tabs" role="tablist">${tab("view", loc("View"))}${tab("set", loc("Settings"))}</div></div>
      <div class="stage ${this.dark() ? "" : "light"} ${this.fs.mode === "fallback" ? "fs" : ""} ${this.tab === "set" ? "mini" : ""}" style=${this.tab === "view" ? height : ""} @keydown=${this.onKey}>
        <div class="cv"></div>
        <div class="ov"></div>
        ${this.toolbar()}${this.message()}${under ? nothing : this.info()}
      </div>
      ${under ? this.info() : nothing}
      ${this.tab === "set" ? html`${renderSettings(this)}${this.confirmReset ? html`<div class="note" style="padding:0 14px 14px" role="alert">${loc("Press “Reset all settings” again to confirm.")}</div>` : nothing}` : nothing}
    </div>`;
  }
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    if (this.fs.mode === "fallback") { e.preventDefault(); this.fs.exit(); } else if (this.sel) { this.sel = null; this.requestUpdate(); }
  };
  /** Text alternative of the picture. */
  private summary(): string {
    return [loc("Tent in 3D"), ...this.eq.devices.filter((d) => d.value).slice(0, 12).map((d) => (d.kind === "water" ? d.value : `${d.name}: ${d.alert || d.value}`))].join(". ");
  }
  private toolbar(): unknown {
    const e = this.engine, view = (m: ViewMode, t: string) => html`<button class="vb ${e.mode === m && !this.arrange ? "on" : ""}" data-v=${m} aria-pressed=${e.mode === m ? "true" : "false"} @click=${() => e.setView(m)}>${t}</button>`;
    return html`<div class="bar">
      ${view("3d", loc("3D"))}${view("top", loc("Top"))}${view("side", loc("Side"))}
      <button class="vb ${e.spinning ? "on" : ""}" data-v="spin" aria-pressed=${e.spinning ? "true" : "false"} title=${loc("Turn slowly")} aria-label=${loc("Turn slowly")} @click=${() => e.toggleSpin()}>⟳</button>
      <span class="sp"></span>
      <button class="vb ${this.arrange ? "on" : ""}" data-v="arrange" aria-pressed=${this.arrange ? "true" : "false"} @click=${() => this.setArrange(!this.arrange)}>${this.arrange ? loc("Done") : loc("Arrange")}</button>
      <button class="vb ${this.fs.on ? "on" : ""}" data-v="fs" title=${loc("Full screen")} aria-label=${loc("Full screen")} @click=${() => { const s = this.renderRoot.querySelector<HTMLElement>(".stage"); if (s) void this.fs.toggle(s); }}>⛶</button>
    </div>`;
  }
  private message(): unknown {
    if (this.problem === "webgl") return html`<div class="msg">${loc("This browser cannot show 3D graphics (WebGL is off or not supported).")}</div>`;
    if (this.problem === "load") return html`<div class="msg">${loc("The 3D library could not be loaded. Reload the page to try again.")}</div>`;
    if (this.hass && !this.eq.slots.length && !this.settings.extras.length) {
      return html`<div class="msg low"><span>${this.config?.panel ? loc("The controller {slot} was not found. Choose another one in the card's editor.", { slot: this.config.panel }) : loc("No Spider Farmer devices found yet. They appear here as soon as they report.")}</span></div>`;
    }
    if (this.arrange && !this.sel) {
      const items = [...(this.spec?.items ?? [])].map((i) => ({ id: i.id, t: this.titleOf(i) })).sort((a, b) => a.t.localeCompare(b.t, undefined, { numeric: true }));
      return html`<div class="msg low"><span>${loc("Drag anything to where it really stands, or tap it for exact values.")}
        <select class="pick" aria-label=${loc("Choose …")} @change=${(e: Event) => { this.sel = (e.target as HTMLSelectElement).value || null; this.requestUpdate(); }}>
          <option value="">${loc("Choose …")}</option>${items.map((i) => html`<option value=${i.id}>${i.t}</option>`)}</select></span></div>`;
    }
    if (this.hint) return html`<div class="msg low"><span>${this.hint === "touch" ? loc("Use two fingers to turn and zoom") : loc("Click the view to zoom with the wheel")}</span></div>`;
    return nothing;
  }
  private info(): unknown {
    const i = this.spec?.items.find((x) => x.id === this.sel);
    if (!i) return nothing;
    const close = () => { this.sel = null; this.requestUpdate(); };
    const rows = i.devices.flatMap((d) => (d.kind !== "water" && (i.devices.length > 1 || i.kind === "pot") ? [{ label: d.name, value: d.rows.length ? "" : d.value }] : []).concat(
      d.rows.length ? d.rows : i.kind === "pot" ? [] : [{ label: loc("State"), value: d.alert ? `${d.value} · ${d.alert}` : d.value }]).filter((q) => q.label || q.value));
    if (i.kind === "light" && i.light) rows.push({ label: loc("Light model"), value: i.light.model });
    const ents = i.devices.filter((d) => d.entity);
    return html`<div class="info ${this.narrow && !this.fs.on ? "under" : ""}" role="dialog" aria-label=${this.titleOf(i)}>
      <div class="ih"><span>${this.titleOf(i)}</span><button aria-label=${loc("Close")} @click=${close}>✕</button></div>
      ${this.arrange ? this.placeForm(i) : html`
        ${rows.length ? html`<div class="rows">${rows.map((q) => html`<span>${q.label}</span><span>${q.value}</span>`)}</div>` : nothing}
        <div class="act">${ents.slice(0, 4).map((d) => html`<button class="btn" @click=${() => this.more(d.entity)}>${ents.length > 1 ? loc("Open {name}", { name: d.name }) : loc("Open in Home Assistant")}</button>`)}</div>`}
    </div>`;
  }
  private placeForm(i: Item): unknown {
    const p = i.place, t = this.settings.tent, m = this.metric, saved = !!this.settings.pos[i.id];
    const set = (patch: Partial<Place>) => { const q = { ...p, ...patch }; this.engine.place(i.id, q); this.change((s) => { s.pos[i.id] = q; }); };
    const far = (half: number) => Math.round(half + 150);
    const len = (label: string, v: number, lo: number, hi: number, f: (v: number) => void) => lengthSlider(label, v, Math.min(lo, v), Math.max(hi, v), m, f);
    const deg = Math.round((((p.ry * 180) / Math.PI + 540) % 360) - 180);
    return html`
      ${i.moves.xz ? nothing : html`<div class="note">${loc("Its place follows the growing system (Settings).")}</div>`}
      ${i.duct ? html`<div class="note">${loc("Put its end where you want it: the duct stretches and bends by itself.")}</div>` : nothing}
      ${i.moves.xz ? html`${len(loc("Left / right"), p.x, -far(t.w / 2), far(t.w / 2), (v) => set({ x: v }))}${len(loc("Back / front"), p.z, -far(t.d / 2), far(t.d / 2), (v) => set({ z: v }))}` : nothing}
      ${i.moves.y ? len(loc("Height"), p.y, 0, i.duct ? t.h + OVERHEAD : t.h, (v) => set({ y: v })) : nothing}
      ${i.moves.turn ? html`<label class="f sl"><span>${loc("Turn")}</span><input type="range" min="-180" max="180" step="5" .value=${String(deg)} @input=${(e: Event) => set({ ry: (Number((e.target as HTMLInputElement).value) * Math.PI) / 180 })}><b>${deg}°</b></label>` : nothing}
      ${i.pot && i.pot.plant !== "none" ? len(loc("Plant height"), this.settings.plants.heights[String(i.pot.n)] ?? this.settings.plants.height, 5, 250, (v) => this.change((s) => { s.plants.heights[String(i.pot!.n)] = v; })) : nothing}
      <div class="act">
        ${saved ? html`<button class="btn" @click=${() => this.change((s) => { delete s.pos[i.id]; })}>${loc("Back to its place")}</button>` : nothing}
        ${i.kind === "pot" || i.bed ? nothing : html`<button class="btn" @click=${() => { this.sel = null; this.change((s) => { s.hidden.push(i.id); }); }}>${loc("Hide")}</button>`}
      </div>`;
  }
  /** Devices on show (tests). */
  get devices(): Device[] {
    return this.eq.devices;
  }
}

function structuredCloneSafe(s: Settings): Settings {
  return JSON.parse(JSON.stringify(s)) as Settings;
}
