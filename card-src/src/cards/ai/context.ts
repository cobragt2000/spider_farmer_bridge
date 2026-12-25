// Everything an AI-card module needs, owned by one card instance.
//
// ctx.r tracked entity reads (ctx.r.get(id)) — render skipping
// ctx.options card_options store of the ACTIVE panel (options.ts)
// ctx.services service calls with error toast + rollback
// ctx.confirm in-card confirmation dialog
// ctx.status busy flag + status line of the Settings actions (actions.ts)
// ctx.panel / tab / viewHidden / regime / rolesOpen / profName view state
//
// After changing view state call ctx.requestUpdate.

import type { ReactiveControllerHost } from "lit";
import { EntityIndex } from "../../core/discovery";
import { HassReader, type HassEntity, type HomeAssistant } from "../../core/hass";
import { ids, sfId } from "../../core/ids";
import { MAX_OUTLETS } from "../../core/constants";
import { ServiceClient, notifyFrom } from "../../core/services";
import { ConfirmController } from "../../ui/confirm";
import {
  ENV_OUTLET_MODES, devKind, devLabel, regimeData, type AiAttributes, type Regime, type RegimeData,
} from "./model";
import { createAiStore, type AiStore } from "./options";
import { tag } from "../../core/variant";

export interface AiConfig {
  type: string;
  /** Panel slot (dp1 …); unset = the first panel with a learning sensor. */
  panel?: string;
  title?: string;
}

export type AiTab = "overview" | "settings" | "control";

export interface AiHost extends ReactiveControllerHost, HTMLElement {
  hass?: HomeAssistant;
}

export interface AiSensorRef { panel: string; eid: string }

export interface AssignableOutlet { key: string; panel: string; n: number; mode: string; env: boolean }

/** The card's accent (themeable through --sf-ai-accent). */
export const AI_ACCENT = "var(--sf-ai-accent, #7c5cff)";

const sortedSensors = new WeakMap<AiSensorRef[], AiSensorRef[]>();

/** Busy flag and the transient status line under "Learning data". */
export class StatusLine {
  busy = false;
  msg = "";
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly host: HTMLElement, private readonly update: () => void) {}

  show(msg: string): void {
    this.stopTimer();
    this.msg = msg;
    this.update();
  }

 /** Clear the line after `ms` (9 s after a reseed, 7 s after a profile action). */
  clearAfter(ms: number): void {
    this.stopTimer();
    if (!this.host.isConnected) {
      this.msg = "";
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.msg = "";
      this.update();
    }, ms);
  }

  /** Card removed: no timer outlives it (and a re-attached card shows no stale line). */
  dispose(): void {
    this.stopTimer();
    if (!this.msg) return;
    this.msg = "";
    this.update();
  }

  private stopTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

export class AiContext {
  config: AiConfig = { type: `custom:${tag("spider-ai-card")}` };
  readonly r: HassReader;
  readonly services: ServiceClient;
  readonly confirm: ConfirmController;
  readonly status: StatusLine;
  /** Configured panel, or the one picked in Settings ("" = first found). */
  panel = "";
  tab: AiTab = "overview";
  /** Title-tap override of the tab bar for this view only (null = follow ai_hide_tabs). */
  viewHidden: boolean | null = null;
  /** Which learned regime the Overview shows. */
  regime: Regime = "all";
  /** Device-roles section (Settings) starts collapsed. */
  rolesOpen = false;
  /** Draft name for saving a learning profile. */
  profName = "";

  private readonly stores = new Map<string, AiStore>();
  private optsPanel: string | null = null;

  constructor(readonly host: AiHost, private readonly update: () => void) {
    this.r = new HassReader(() => host.hass);
    this.services = new ServiceClient(() => host.hass, notifyFrom(host));
    this.confirm = new ConfirmController(host);
    this.status = new StatusLine(host, update);
  }

  get hass(): HomeAssistant | undefined {
    return this.host.hass;
  }
  requestUpdate(): void {
    this.update();
  }

 // ── panels ───────────────────────────────────────────────────────────────
 /** Every learning sensor, sorted by panel. */
  sensors(): AiSensorRef[] {
    const h = this.host.hass;
    if (!h) return [];
    const list = EntityIndex.for(h).aiSensors();
    let sorted = sortedSensors.get(list);
    if (!sorted) {
      sorted = [...list].sort((a, b) => a.panel.localeCompare(b.panel));
      sortedSensors.set(list, sorted);
    }
    return sorted;
  }

  /** The configured panel, even without a learning sensor; unset = first found. */
  activePanel(): string {
    if (this.panel) return this.panel;
    const list = this.sensors();
    return list.length ? list[0].panel : "";
  }

  /** A configured panel without a learning sensor while other panels have one. */
  noPanelData(): boolean {
    const list = this.sensors();
    return !!this.panel && list.length > 0 && !list.some((s) => s.panel === this.panel);
  }

 /** willUpdate: a new active panel drops the draft staged on the old one. */
  syncPanel(): void {
    const p = this.activePanel();
    if (p === this.optsPanel) return;
    if (this.optsPanel !== null) this.stores.get(this.optsPanel)?.discard();
    this.optsPanel = p;
    this.viewHidden = null;
  }

  /** card_options of the active panel. */
  get options(): AiStore {
    const p = this.activePanel();
    let s = this.stores.get(p);
    if (!s) {
      s = createAiStore({
        hass: () => this.host.hass, panel: () => p, services: this.services, onChange: () => this.update(),
      });
      this.stores.set(p, s);
    }
    return s;
  }

  /** 12-hour clock: the parent tent card's setting when this card is embedded as a tab (the tent
 * card sets ``hour12`` on the host element), else this card's own toggle. */
  hour12(): boolean {
    const parent = (this.host as { hour12?: boolean }).hour12;
    return parent !== undefined ? parent : this.options.get("hour12");
  }

  /** Is the tab bar shown? The title-tap override wins over the saved default. */
  tabsShown(): boolean {
    return !(this.viewHidden ?? this.options.get("hideTabs"));
  }

 // ── the learning sensor ──────────────────────────────────────────────────
  entity(): HassEntity | undefined {
    const p = this.activePanel();
    return p ? this.r.get(ids.aiConfidence(p)) : undefined;
  }
  attrs(): AiAttributes {
    return (this.entity()?.attributes ?? {}) as AiAttributes;
  }
  regimeData(): RegimeData {
    const e = this.entity();
    return regimeData(e?.state, (e?.attributes ?? {}) as AiAttributes, this.regime);
  }

  /** Label of a device key (external entities by their friendly name). */
  devLabel(dev: string): string {
    return devLabel(dev, this.attrs().device_meta?.[dev], (eid) =>
      String(this.r.get(eid)?.attributes.friendly_name || ""));
  }
 /** Physical kind of a device; staged outlet roles count. */
  devKind(dev: string): string {
    return devKind(dev, this.attrs().device_meta?.[dev], this.options.value("outletRoles"));
  }

  /** A tent reading of the active panel (temperature / humidity). */
  tentReading(metric: string): HassEntity | undefined {
    return this.r.get(sfId("sensor", this.activePanel(), metric));
  }

 // ── outlets that can be given a learning role ───────────────────────────
  /** The zone's controllers when this panel is a zone sensor, else the active panel. */
  zonePanels(): string[] {
    const z = this.attrs().zone;
    const ps = z && Array.isArray(z.panels)
      ? z.panels.map((p) => p?.slot).filter((s): s is string => !!s) : [];
    return ps.length ? ps : [this.activePanel()].filter(Boolean);
  }

  /** Every plug outlet of those panels with its SF mode; env-mode outlets are auto-detected. */
  assignableOutlets(): AssignableOutlet[] {
    if (!this.hass) return [];
    const out: AssignableOutlet[] = [];
    for (const panel of this.zonePanels()) {
      for (let n = 1; n <= MAX_OUTLETS; n++) {
        if (!this.r.get(ids.outletSwitch(panel, n))) continue;
        const mode = String(this.r.get(ids.outletMode(panel, n))?.state || "").trim();
        out.push({ key: `${panel}:outlet_${n}`, panel, n, mode, env: ENV_OUTLET_MODES.has(mode) });
      }
    }
    return out;
  }

  dispose(): void {
    this.status.dispose();
  }
}
