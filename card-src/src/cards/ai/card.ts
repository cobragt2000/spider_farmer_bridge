// <spider-ai-card>: "AI Climate Stats". Visualises the adaptive-climate learning
// the integration publishes on sensor.sf_<panel>_ai_confidence — overall
// confidence, per-metric response models (drift + per-device gains), the
// cross-coupling grid, day/night models, the forecast self-test — and holds its
// Settings tab (outlet roles, intake sensors, learning speed, profiles, reseed).
// Observe-only: it never controls a device..
//
// The tent card embeds this card on its "Climate AI" tab (tent/tabs/embedded.ts).

import { LitElement, html, nothing, type PropertyValues } from "lit";
import type { HassEntity, HomeAssistant } from "../../core/hass";
import { loc, setLanguage } from "../../core/i18n";
import { ids } from "../../core/ids";
import { onKeyActivate } from "../../ui/a11y";
import { bluetoothMark, overBluetooth } from "../../ui/bluetooth";
import { tabBar } from "../../ui/tabs";
import { AI_ACCENT, AiContext, type AiConfig, type AiTab } from "./context";
import { renderControl } from "./control";
import { renderOverview } from "./overview";
import { renderSettings } from "./settings";
import { aiStyles } from "./styles";
import { tag } from "../../core/variant";

export class SpiderAiStatsCard extends LitElement {
  static override styles = aiStyles;
  static override properties = { hass: { attribute: false }, _rev: { state: true } };
  declare hass?: HomeAssistant;
  /** Bumped by every internal state change, so such a render is never skipped. */
  declare _rev: number;

  readonly ctx: AiContext;
  /** Learning-sensor panels and AI card_options seen by the last render. */
  private renderedPanels = "";
  private renderedOpts = "";

  constructor() {
    super();
    this._rev = 0;
    this.ctx = new AiContext(this, () => { this._rev++; });
  }

  public setConfig(config: AiConfig): void {
    const c = config || ({ type: `custom:${tag("spider-ai-card")}` } as AiConfig);
    this.ctx.config = c;
    this.ctx.panel = c.panel ? String(c.panel) : "";
    this._rev++;
  }

  public getCardSize(): number {
    return 8;
  }
  static getConfigElement(): HTMLElement {
    return document.createElement(tag("spider-ai-card-editor"));
  }
  static getStubConfig(): AiConfig {
    return { type: `custom:${tag("spider-ai-card")}` };
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ctx.dispose();
  }

  /**
 * On the Overview a hass update that touched no rendered entity, added or
 * removed no learning sensor and left the AI card_options alone is skipped
 *. The Settings tab always renders (its
 * entity pickers want the live hass).
 */
  protected override shouldUpdate(changed: PropertyValues): boolean {
    if (changed.size !== 1 || !changed.has("hass") || this.ctx.tab !== "overview") return true;
    const oldH = changed.get("hass") as HomeAssistant | undefined;
    if (!oldH || !this.hass) return true;
    if (this.panelsKey() !== this.renderedPanels) return true;
    if (this.ctx.options.signature() !== this.renderedOpts) return true;
    if (overBluetooth(this.linkState(oldH)) !== overBluetooth(this.linkState())) return true;
    return this.ctx.r.touched(oldH, this.hass);
  }

  protected override willUpdate(): void {
    if (this.hass) this.ctx.syncPanel();
  }

  /** Read past the reader: the sensor changes for reasons this card does not show. */
  private linkState(hass = this.hass): HassEntity | undefined {
    return this.ctx.panel ? hass?.states[ids.alarmSettings(this.ctx.panel)] : undefined;
  }

  private panelsKey(): string {
    return this.ctx.sensors().map((x) => x.panel).join();
  }

  private selectTab(id: AiTab): void {
    if (id === this.ctx.tab) return;
    this.ctx.tab = id;
    this._rev++;
  }

  /** Title tap: collapse/expand the tab bar for this view only (never saved). */
  private toggleViewTabs(): void {
    this.ctx.viewHidden = this.ctx.tabsShown();
    this._rev++;
  }

  protected override render(): unknown {
    setLanguage(this.hass);
    if (!this.hass) return nothing;
    const ctx = this.ctx;
    ctx.r.begin();
    this.renderedPanels = this.panelsKey();
    this.renderedOpts = ctx.options.signature();
    const title = ctx.config.title || loc("AI Climate Stats");
    const hasTabs = ctx.tabsShown();
    const toggleTabs = () => this.toggleViewTabs();
    return html`<ha-card>
      <div class="header">
        <span class="title" style="cursor:pointer" title=${hasTabs ? loc("Hide the tabs") : loc("Show the tabs")}
          role="button" tabindex="0" aria-expanded=${hasTabs ? "true" : "false"}
          @click=${toggleTabs} @keydown=${onKeyActivate(toggleTabs)}><ha-icon icon="mdi:brain"></ha-icon>${title}</span>
        ${bluetoothMark(this.linkState())}
      </div>
      ${hasTabs ? tabBar<AiTab>([
        { id: "overview", label: loc("Overview") },
        { id: "control", label: loc("Control") },
        { id: "settings", label: loc("Settings") },
      ], ctx.tab, AI_ACCENT, (id) => this.selectTab(id), loc("Tabs")) : nothing}
      <div role="tabpanel">${ctx.tab === "overview" ? renderOverview(ctx)
        : ctx.tab === "control" ? renderControl(ctx)
        : renderSettings(ctx)}</div>
      ${ctx.confirm.render()}
    </ha-card>`;
  }
}
