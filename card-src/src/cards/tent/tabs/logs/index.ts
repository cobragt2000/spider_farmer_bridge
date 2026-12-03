// Outlets Log and Device Log tabs: an on/off timeline per outlet / device from
// the recorder history (shared HistoryClient), a range picker shared by both
// (olog_range), and the recent switch events of a row when it is opened.

import { html, nothing } from "lit";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import type { Device } from "../../model";
import { outletName, stripLabel } from "../../outlet-names";
import { axis, LogRefresher, logRow, rangeBar } from "./rows";

export class OutletsLogTab implements TabModule {
  /** Expanded outlet ("<slot>_<n>"). */
  private openKey: string | null = null;
  private readonly refresher: LogRefresher;

  constructor(private readonly ctx: TentContext) {
    this.refresher = new LogRefresher(ctx, "olog");
  }

  onTabLeave(): void {
    if (this.ctx.tab !== "olog") this.refresher.stop();
  }
  disconnected(): void {
    this.refresher.stop();
  }

  render(): unknown {
    const ctx = this.ctx;
    const model = ctx.model;
    const slots = model.outletSlots().filter((sl) => model.outletNums(sl).length > 0);
    if (!slots.length) return html`<div class="set-note">${loc("No outlets on this controller.")}</div>`;
    this.refresher.arm();
    const now = Date.now();
    return html`
      ${rangeBar(ctx)}
      ${slots.map((slot) => html`
        ${slots.length > 1 ? html`<div class="section-label">${stripLabel(ctx, slot)}</div>` : nothing}
        ${model.outletNums(slot).map((n) => {
          const key = `${slot}_${n}`;
          const open = this.openKey === key;
          return logRow(ctx, {
            eid: ids.outletSwitch(slot, n), name: outletName(ctx, slot, n), open, now,
            empty: loc("No switch events in this window."),
            onToggle: () => { this.openKey = open ? null : key; ctx.requestUpdate(); },
          });
        })}`)}
      ${axis(ctx.options.get("ologRange"))}`;
  }
}

export class DeviceLogTab implements TabModule {
  /** Expanded device ("<domain>:<suffix>"). */
  private openKey: string | null = null;
  private readonly refresher: LogRefresher;

  constructor(private readonly ctx: TentContext) {
    this.refresher = new LogRefresher(ctx, "dlog");
  }

  onTabLeave(): void {
    if (this.ctx.tab !== "dlog") this.refresher.stop();
  }
  disconnected(): void {
    this.refresher.stop();
  }

  private row(d: Device, now: number): unknown {
    const key = `${d.domain}:${d.suffix}`;
    const open = this.openKey === key;
    return logRow(this.ctx, {
      eid: d.id, open, now,
      name: html`<ha-icon icon=${d.icon} style="--mdc-icon-size:15px;margin-right:5px;vertical-align:-3px"></ha-icon>${loc(d.label)}`,
      empty: loc("No events in this window."),
      onToggle: () => { this.openKey = open ? null : key; this.ctx.requestUpdate(); },
    });
  }

  render(): unknown {
    const ctx = this.ctx;
    const devs = ctx.model.overviewDevices();
    if (!devs.length) return html`<div class="set-note">${loc("No devices on this controller.")}</div>`;
    this.refresher.arm();
    const now = Date.now();
    return html`
      ${rangeBar(ctx)}
      ${devs.map((d) => this.row(d, now))}
      ${axis(ctx.options.get("ologRange"))}`;
  }
}
