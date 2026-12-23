// Everything a tent-card module needs, owned by one card instance.
//
// ctx.r tracked entity reads (ctx.r.get(id)) — use for everything rendered
// ctx.index discovery for the current hass (cached per states object)
// ctx.model panel presence logic (outlets, devices, plan, soil probes …)
// ctx.targets targets / ranges / highlight colours (Overview, Environment, VPD)
// ctx.options card_options store (settings registry, see options.ts)
// ctx.services service calls with error toast + rollback
// ctx.history recorder history (graphs, timelines, trends)
// ctx.staging staged device edits (draft, modePick, commit paths)
// ctx.saving "Saving…" indicator of Apply bars
// ctx.pend optimistic overlays: dev (suffix -> on), out (switch id -> on),
// level (entity id -> pct), dir ("slot_n" -> direction)
// ctx.confirm in-card confirmation dialog
// ctx.overview / ctx.devices / ctx.outlets cross-module APIs (api.ts)

import type { ReactiveControllerHost } from "lit";
import { ACCENT_DEFAULT } from "../../core/constants";
import { EntityIndex } from "../../core/discovery";
import { HassReader, type HomeAssistant } from "../../core/hass";
import { HistoryClient } from "../../core/history";
import { Optimistic } from "../../core/optimistic";
import { ServiceClient, notifyFrom } from "../../core/services";
import { ConfirmController } from "../../ui/confirm";
import type { DevicesApi, OutletsApi, OverviewApi } from "./api";
import { PanelModel } from "./model";
import { createTentStore, type TentStore } from "./options";
import { SavingIndicator, Staging } from "./staging";
import { Targets } from "./targets";
import { STORAGE_PREFIX, tag } from "../../core/variant";

export type TabId =
  | "overview" | "env" | "outlets" | "olog" | "dlog" | "tlapse" | "ppfd" | "tent3d" | "ai"
  | "vpd" | "cali" | "alerts" | "log" | "settings";

export interface TentConfig {
  type: string;
  panel: string;
  outlets?: string[];
  title?: string;
  /** YAML only. */
  accent?: string;
  /** overview, environment (legacy: config), outlets, outlets_log, device_log, timelapse, 3d, vpd,
 * calibration (legacy: cali), alerts, log */
  default_tab?: string;
  /** Undocumented legacy default for the out-of-range colour mode: off | tile | text. */
  alarm_colors?: string;
}

export interface TentHost extends ReactiveControllerHost, HTMLElement {
  hass?: HomeAssistant;
}

/** default_tab -> internal tab id. */
export function tabFromConfig(dt: string | undefined): TabId {
  return dt === "environment" || dt === "config" ? "env"
    : dt === "outlets" ? "outlets"
    : dt === "outlets_log" ? "olog"
    : dt === "device_log" ? "dlog"
    : dt === "timelapse" ? "tlapse"
    : dt === "3d" ? "tent3d"
    : dt === "vpd" ? "vpd"
    : dt === "calibration" || dt === "cali" ? "cali"
    : dt === "alerts" ? "alerts"
    : dt === "log" ? "log"
    : "overview";
}

export class TentContext {
  config: TentConfig = { type: `custom:${tag("spider-farmer-card")}`, panel: "" };
  readonly r: HassReader;
  readonly services: ServiceClient;
  readonly options: TentStore;
  readonly history: HistoryClient;
  readonly staging: Staging;
  readonly saving: SavingIndicator;
  readonly model: PanelModel;
  /** Targets, ranges and highlight colours (targets.ts). */
  readonly targets: Targets;
  readonly confirm: ConfirmController;
  readonly pend: {
    dev: Optimistic<boolean>;
    out: Optimistic<boolean>;
    level: Optimistic<number>;
    dir: Optimistic<string>;
  };
  overview!: OverviewApi;
  devices!: DevicesApi;
  outlets!: OutletsApi;

  private currentTab: TabId = "overview";
  /** Set by the card: runs the tab-leave hooks. */
  onTabChange: (from: TabId, to: TabId) => void = () => {};

  constructor(readonly host: TentHost) {
    const update = () => host.requestUpdate();
    this.r = new HassReader(() => host.hass);
    this.services = new ServiceClient(() => host.hass, notifyFrom(host));
    this.options = createTentStore({
      hass: () => host.hass,
      read: (id) => this.r.get(id),
      panel: () => this.config.panel,
      services: this.services,
      onChange: update,
      cacheKey: () => (this.config.panel ? `${STORAGE_PREFIX}sf-colors-${this.config.panel}` : null),
    });
    this.history = new HistoryClient(() => host.hass, update);
    this.staging = new Staging(this);
    this.saving = new SavingIndicator(this);
    this.model = new PanelModel(this);
    this.targets = new Targets(this);
    this.confirm = new ConfirmController(host);
    this.pend = {
      dev: new Optimistic<boolean>(update),
      out: new Optimistic<boolean>(update),
      level: new Optimistic<number>(update),
      dir: new Optimistic<string>(update, Infinity),
    };
  }

  get hass(): HomeAssistant | undefined {
    return this.host.hass;
  }
  get panel(): string {
    return this.config.panel;
  }
  /** Discovery for the current hass (only call while hass is set). */
  get index(): EntityIndex {
    return EntityIndex.for(this.host.hass as HomeAssistant);
  }
  accent(): string {
    return this.config.accent || ACCENT_DEFAULT;
  }
  requestUpdate(): void {
    this.host.requestUpdate();
  }

  get tab(): TabId {
    return this.currentTab;
  }
 /** Switch tab; leaving a tab abandons its unsaved edits. */
  setTab(id: TabId): void {
    if (id === this.currentTab) return;
    const from = this.currentTab;
    this.currentTab = id;
    this.onTabChange(from, id);
    this.requestUpdate();
  }
  /** setConfig: set the initial tab without leave hooks. */
  resetTab(id: TabId): void {
    this.currentTab = id;
  }

  dispose(): void {
    this.saving.dispose();
    for (const p of Object.values(this.pend)) p.dispose();
    this.staging.modePick.dispose();
  }

  /** Card attached again (HA view switch, masonry re-layout): re-arm what dispose() stopped. */
  resume(): void {
    this.saving.resume();
    for (const p of Object.values(this.pend)) p.resume();
  }
}
