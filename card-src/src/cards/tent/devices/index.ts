// Device tiles of the tent card (lights, fan, blower, heater, humidifier,
// dehumidifier): the Overview tiles with their pops (level graph and/or
// controls), the quick-toggle row, and the dehumidifier cooldown that outlet
// tiles show too.
//
// tile.ts / summary.ts / light-info.ts the tile and its text
// pop.ts + bodies-*.ts the controls of each device kind
// rows.ts shared pop rows, Apply bar, deviceApply
// quick.ts quick-toggle row + dlq_<suffix> profiles
// cooldown.ts compressor lockout + 1 Hz ticker

import { html, nothing } from "lit";
import { loc } from "../../../core/i18n";
import { VisibilityController } from "../../../ui/visibility";
import type { DevicesApi, TentModule, TileItem } from "../api";
import type { TentContext } from "../context";
import { DehumCooldown } from "./cooldown";
import { renderDevicePop } from "./pop";
import { QuickToggles } from "./quick";
import { type DevHost, type Dev, devKey, deviceLevelSensor } from "./shared";
import { deviceTile } from "./tile";

export class DevicesFeature implements TentModule, DevicesApi, DevHost {
  openKey: string | null = null;
  graphKey: string | null = null;
  readonly cooldown: DehumCooldown;
  readonly quick: QuickToggles;
  private readonly vis: VisibilityController;
  private panel = "";

  constructor(readonly ctx: TentContext) {
    this.cooldown = new DehumCooldown(ctx);
    this.quick = new QuickToggles(ctx);
 // Back on screen: re-render so updated restarts a running countdown.
    this.vis = new VisibilityController(ctx.host, () => ctx.requestUpdate());
  }

  onConfig(): void {
    if (this.ctx.panel === this.panel) return;
    this.panel = this.ctx.panel;
    this.openKey = null;
    this.graphKey = null;
    this.quick.reset();
    this.cooldown.reset();
  }

  willUpdate(hassChanged: boolean): void {
 // Record an on->off before rendering, so the countdown shows at once.
    if (hassChanged && this.ctx.hass) this.cooldown.track();
  }

  updated(): void {
    if (!this.ctx.hass) return;
 // Also registers the cooldown switches as render dependencies (any tab).
    this.cooldown.track();
    this.cooldown.sync(this.vis.visible);
  }

  disconnected(): void {
    this.cooldown.stop();
  }

  toggleDevice(key: string | null): void {
    this.ctx.staging.clear();
    this.ctx.staging.modePick.clear();
    this.openKey = key;
    this.ctx.requestUpdate();
  }

  toggleGraph(key: string): void {
    this.graphKey = this.graphKey === key ? null : key;
    this.ctx.requestUpdate();
  }

  tileItems(): TileItem[] {
    return this.ctx.model.overviewDevices().map((d) => {
      const key = devKey(d);
      return { id: key, tpl: deviceTile(this, d), pop: this.pop(d, key) };
    });
  }

 /** The expansion under a tile: its level graph and/or its controls. */
  private pop(d: Dev, key: string): unknown {
    const parts: unknown[] = [];
    if (this.graphKey === key) {
      const g = this.levelGraph(d);
      if (g !== nothing) parts.push(g);
    }
    if (this.openKey === key) {
      const c = renderDevicePop(this, d);
      if (c !== nothing) parts.push(c);
    }
    return parts.length ? html`${parts}` : undefined;
  }

  private levelGraph(d: Dev): unknown {
    const ls = deviceLevelSensor(this.ctx, d.suffix);
    if (!ls) return nothing;
    return this.ctx.overview.renderSensorGraph({
      eid: ls.eid,
      label: `${loc(d.label)} · ${loc(ls.word)}`,
      onClose: () => {
        this.graphKey = null;
        this.ctx.requestUpdate();
      },
    });
  }

  renderQuickRow(force = false): unknown {
    return this.quick.renderRow(force);
  }

  outletCooldownPill(slot: string, n: number): unknown {
    return this.cooldown.pill(this.cooldown.outlet(slot, n), "cd-outlet");
  }
}
