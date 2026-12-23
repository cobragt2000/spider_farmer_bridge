// <spider-farmer-card>: the tent card shell. Header, tab bar and routing; every
// tab is a module (tabs/*) that renders into this card's shadow root with the
// shared styles. Tab rules: tabs appear only
// when their entities exist; outlet-only strips land on Outlets.

import { LitElement, html, nothing, type PropertyValues } from "lit";
import type { HomeAssistant } from "../../core/hass";
import { EntityIndex } from "../../core/discovery";
import { loc, setLanguage } from "../../core/i18n";
import { tabBar, type TabDef } from "../../ui/tabs";
import type { TabModule, TentModule } from "./api";
import { TentContext, tabFromConfig, type TabId, type TentConfig } from "./context";
import { renderHeader } from "./header";
import { yamlColorMode } from "./options";
import { tentStyles } from "./styles/index";
import { DevicesFeature } from "./devices/index";
import { OverviewTab } from "./tabs/overview/index";
import { OutletsTab } from "./tabs/outlets/index";
import { DeviceLogTab, OutletsLogTab } from "./tabs/logs/index";
import { EnvironmentTab } from "./tabs/environment/index";
import { VpdTab } from "./tabs/vpd/index";
import { CalibrationTab } from "./tabs/calibration/index";
import { AlertsTab } from "./tabs/alerts/index";
import { LogTab } from "./tabs/log/index";
import { SettingsTab } from "./tabs/settings/index";
import { EmbeddedTabs } from "./tabs/embedded";
import { tag } from "../../core/variant";

export class SpiderFarmerCard extends LitElement {
  static override styles = tentStyles;
  static override properties = { hass: { attribute: false } };
  declare hass?: HomeAssistant;

  readonly ctx: TentContext;
  private readonly devices: DevicesFeature;
  private readonly overview: OverviewTab;
  private readonly outletsTab: OutletsTab;
  private readonly embedded: EmbeddedTabs;
  private readonly tabs: Record<Exclude<TabId, "tlapse" | "ppfd" | "tent3d" | "ai">, TabModule>;
  private readonly modules: TentModule[];
  private configured = false;

  constructor() {
    super();
    this.ctx = new TentContext(this);
    this.devices = new DevicesFeature(this.ctx);
    this.overview = new OverviewTab(this.ctx);
    this.outletsTab = new OutletsTab(this.ctx);
    this.embedded = new EmbeddedTabs(this.ctx);
    this.ctx.devices = this.devices;
    this.ctx.overview = this.overview;
    this.ctx.outlets = this.outletsTab;
    this.tabs = {
      overview: this.overview,
      env: new EnvironmentTab(this.ctx),
      outlets: this.outletsTab,
      olog: new OutletsLogTab(this.ctx),
      dlog: new DeviceLogTab(this.ctx),
      vpd: new VpdTab(this.ctx),
      cali: new CalibrationTab(this.ctx),
      alerts: new AlertsTab(this.ctx),
      log: new LogTab(this.ctx),
      settings: new SettingsTab(this.ctx),
    };
    this.modules = [this.devices, ...Object.values(this.tabs), this.embedded];
    this.ctx.onTabChange = () => {
 // Leaving a tab abandons every unsaved edit (Settings draft, device drafts, plan, alerts …).
      this.ctx.options.discard();
      this.ctx.staging.clear();
      this.ctx.staging.modePick.clear();
      for (const m of this.modules) m.onTabLeave?.();
    };
  }

  public setConfig(config: TentConfig): void {
    if (!config || !config.panel) {
      throw new Error('spider-farmer-card: "panel" is required (e.g. panel: dp1)');
    }
    this.ctx.config = config;
    this.ctx.resetTab(tabFromConfig(config.default_tab));
    this.ctx.options.setDefault("colorMode", yamlColorMode(config.alarm_colors));
    this.ctx.options.loadCache("mode");
    this.configured = true;
    for (const m of this.modules) m.onConfig?.();
    this.requestUpdate();
  }

  public getCardSize(): number {
    return 8;
  }
  static getConfigElement(): HTMLElement {
    return document.createElement(tag("spider-farmer-card-editor"));
  }
  static getStubConfig(hass?: HomeAssistant): TentConfig {
    const idx = hass ? EntityIndex.for(hass) : undefined;
    const panel = idx?.panelSlots()[0] || "dp1";
    const outs = idx ? idx.nestedOutletSlots(panel) : [];
    return { type: `custom:${tag("spider-farmer-card")}`, panel, ...(outs.length ? { outlets: outs } : {}) };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.ctx.resume();
    for (const m of this.modules) m.connected?.();
 // Re-attached: timers stopped in disconnectedCallback (log refresh, cooldown
 // ticker, graph refresh) are re-armed by the next render.
    if (this.hasUpdated) this.requestUpdate();
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const m of this.modules) m.disconnected?.();
    this.ctx.dispose();
  }

  protected override shouldUpdate(changed: PropertyValues): boolean {
 // A hass change that touched nothing this card rendered: skip the render,
 // but hand the new hass to the embedded PPFD / 3D / Climate AI cards.
    if (changed.size === 1 && changed.has("hass")
        && !this.ctx.r.touched(changed.get("hass") as HomeAssistant | undefined, this.hass)) {
      this.embedded.passHass();
      return false;
    }
    return true;
  }

  protected override willUpdate(changed: PropertyValues): void {
    const hassChanged = changed.has("hass");
    if (hassChanged && this.hass) {
      const ctx = this.ctx;
      ctx.saving.check();
      ctx.staging.confirmModePicks();
      ctx.pend.dev.confirm((suffix, on) => {
        const live = ctx.model.deviceLiveOn(suffix);
        return live !== null && live === on;
      });
      ctx.pend.level.confirm((id, pct) => {
        const live = ctx.model.liveLevelPct(id);
        return live >= 0 && Math.abs(live - pct) <= 1;
      });
      ctx.pend.out.confirm((id, on) => {
        const e = this.hass?.states[id];
        return !!e && (e.state === "on") === on;
      });
    }
    for (const m of this.modules) m.willUpdate?.(hassChanged);
  }

  protected override updated(): void {
    for (const m of this.modules) m.updated?.();
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    if (!this.hass || !this.configured) return nothing;
    const ctx = this.ctx;
    ctx.r.begin();
    const model = ctx.model;
    const o = ctx.options;
    const showOutlets = model.hasOutlets();
    const outletOnly = model.outletOnly();
    const showEnv = model.hasEnv();
    const showCali = model.hasCalibration();
    const showAlerts = !outletOnly;
    const showVpdTab = o.get("showVpd") && !outletOnly;
    const showOverview = !outletOnly;
    const hasDevices = model.overviewDevices().length > 0;
    const fallback: TabId = outletOnly ? "outlets" : "overview";
    let tab = ctx.tab;
    if (outletOnly && (tab === "overview" || tab === "alerts" || tab === "vpd")) tab = "outlets";
    if (tab === "env" && !showEnv) tab = fallback;
    if (tab === "cali" && !showCali) tab = fallback;
    if (tab === "outlets" && !showOutlets) tab = "overview";
    if (tab === "olog" && !(showOutlets && o.get("showOutletsLog"))) tab = "overview";
    if (tab === "vpd" && !showVpdTab) tab = fallback;
    if (tab === "dlog" && !(o.get("showDeviceLog") && hasDevices)) tab = fallback;
    if (tab === "tlapse" && !o.get("showTimelapseTab")) tab = fallback;
    if (tab === "ppfd" && !o.get("showPpfdTab")) tab = fallback;
    if (tab === "tent3d" && !o.get("showTent3dTab")) tab = fallback;
    if (tab === "ai" && !o.get("showAiTab") && !o.get("showAiTile")) tab = fallback;
    const hasTabs = !o.get("hideTabs");

    const defs: TabDef<TabId>[] = [];
    const add = (cond: boolean, id: TabId, label: string) => { if (cond) defs.push({ id, label: loc(label) }); };
    add(showOverview, "overview", "Overview");
    add(showEnv, "env", "Environment");
    add(showOutlets, "outlets", "Outlets");
    add(showOutlets && o.get("showOutletsLog"), "olog", "Outlets Log");
    add(o.get("showDeviceLog") && hasDevices, "dlog", "Device Log");
    add(o.get("showTimelapseTab"), "tlapse", "Time-lapse");
    add(o.get("showPpfdTab"), "ppfd", "PPFD");
    add(o.get("showTent3dTab"), "tent3d", "3D");
    add(o.get("showAiTab"), "ai", "Climate AI");
    add(showVpdTab, "vpd", "VPD");
    add(showCali, "cali", "Calibration");
    add(showAlerts, "alerts", "Alerts");
    add(true, "log", "Log");
    add(true, "settings", "Settings");

    const taScope = [
      o.get("taTiles") ? "" : "ta-x-t",
      o.get("taDevices") ? "" : "ta-x-d",
      o.get("taOutlets") ? "" : "ta-x-o",
    ].filter(Boolean).join(" ");
    const body = tab === "tlapse" ? this.embedded.renderTimelapse()
      : tab === "ppfd" ? this.embedded.renderPpfd()
      : tab === "tent3d" ? this.embedded.renderTent3d()
      : tab === "ai" ? this.embedded.renderAi()
      : this.tabs[tab].render();
    return html`
      <ha-card class=${taScope || nothing} style=${this.layoutStyle() || nothing}>
        ${renderHeader(ctx, hasTabs, () => this.toggleTabs())}
        ${hasTabs ? tabBar(defs, tab, ctx.accent(), (id) => ctx.setTab(id), loc("Tabs")) : nothing}
        <div role="tabpanel">${body}</div>
        ${ctx.confirm.render()}
      </ha-card>`;
  }

  /** Tap on the title: show/hide the tab bar, saved at once (hide_tabs). */
  private toggleTabs(): void {
    void this.ctx.options.set("hideTabs", !this.ctx.options.get("hideTabs"));
  }

 /** Root style: custom layout zoom + tiles per row, tile appearance vars. */
  private layoutStyle(): string {
    const o = this.ctx.options;
    const parts: string[] = [];
    if (o.get("customLayout")) {
      parts.push(`--sf-cols:${o.get("tileCols")}`);
      const scale = o.get("cardScale");
      if (scale !== 100) parts.push(`zoom:${(scale / 100).toFixed(2)}`);
    }
    const radius = o.get("tileRadius");
    if (radius !== 12) parts.push(`--sf-tile-radius:${radius}px`);
    const bw = o.get("tileBorderW");
    if (bw > 0) parts.push(`--sf-tile-bw:${bw}px`);
    const bc = o.get("tileBorderCol");
    if (bc) parts.push(`--sf-tile-bc:${bc}`);
    const bg = o.get("tileBg");
    if (bg) parts.push(`--sf-tile-bg:${bg}`);
    return parts.join(";");
  }
}
