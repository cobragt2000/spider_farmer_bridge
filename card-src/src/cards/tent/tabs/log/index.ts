// Log tab: alarm / notification history of the panel and its nested strips
//, filtered by device, event type and day.
//
// Added: while the tab shows "today", a timer re-renders it at local midnight,
// so a card left open overnight rolls over even without a sensor update.

import { html, nothing } from "lit";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import { filterLog, formatEpoch, localDate, msUntilMidnight, type LogSource } from "./model";

export class LogTab implements TabModule {
  private logDate: string | null = null;
  private logDev = "all";
  private logType = "all";
  private midnight?: ReturnType<typeof setTimeout>;

  constructor(private readonly ctx: TentContext) {}

  /** The panel, then the strips on this card that have an Alarms sensor. */
  sources(): LogSource[] {
    const ctx = this.ctx;
    const out: LogSource[] = [];
    const add = (slot: string) => {
      const ent = ctx.r.get(ids.alarms(slot));
      if (ent) out.push({ slot, name: ctx.index.slotDeviceName(slot) || slot, events: ent.attributes.events });
    };
    if (ctx.panel) add(ctx.panel);
    for (const slot of ctx.model.outletSlots()) if (slot !== ctx.panel) add(slot);
    return out;
  }

  private pick(patch: { logDate?: string | null; logDev?: string; logType?: string }): void {
    if (patch.logDate !== undefined) this.logDate = patch.logDate;
    if (patch.logDev !== undefined) this.logDev = patch.logDev;
    if (patch.logType !== undefined) this.logType = patch.logType;
    this.ctx.requestUpdate();
  }

  render(): unknown {
    const sources = this.sources();
    const date = this.logDate || localDate();
    const dev = this.logDev || "all";
    const type = this.logType || "all";
    this.armMidnight();
    const { rows, types } = filterLog(sources, { date, dev, type });
    const many = sources.length > 1;
    const n = rows.length;
    return html`
      <div class="log-filters">
        ${many
          ? html`<div class="ctl">
              <div class="ctl-label">${loc("Device")}</div>
              <div class="ctl-input">
                <select aria-label=${loc("Device")}
                  @change=${(e: Event) => this.pick({ logDev: (e.target as HTMLSelectElement).value })}>
                  <option value="all" ?selected=${dev === "all"}>${loc("All")}</option>
                  ${sources.map((src) => html`
                    <option value=${src.slot} ?selected=${dev === src.slot}>${src.name}</option>`)}
                </select>
              </div>
            </div>`
          : nothing}
        <div class="ctl">
          <div class="ctl-label">${loc("Type")}</div>
          <div class="ctl-input">
            <select aria-label=${loc("Type")}
              @change=${(e: Event) => this.pick({ logType: (e.target as HTMLSelectElement).value })}>
              <option value="all" ?selected=${type === "all"}>${loc("All")}</option>
              ${types.map((t) => html`
                <option value=${t} ?selected=${type === t}>${loc(t)}</option>`)}
            </select>
          </div>
        </div>
        <div class="ctl">
          <div class="ctl-label">${loc("Date")}</div>
          <div class="ctl-input">
            <input type="date" aria-label=${loc("Date")} .value=${date}
              @change=${(e: Event) => this.pick({ logDate: (e.target as HTMLInputElement).value || null })} />
          </div>
        </div>
      </div>
      ${n
        ? html`
            <div class="log-count">${loc(n === 1 ? "{n} entry" : n > 10 ? "{n} entries — scroll for more" : "{n} entries", { n })}</div>
            <div class="log-list">
              ${rows.map((e) => html`
                <div class="log-row ${e.alarmType ? "raise" : "restore"}">
                  <div class="log-title">${many && dev === "all" ? `${e._src} ` : ""}${e.device || loc("Device {n}", { n: String(e.devType) })} ${e.alarm || ""}</div>
                  <div class="log-time">${e.epoch ? formatEpoch(e.epoch) : e.time || ""}</div>
                </div>`)}
            </div>`
        : html`<div class="cali-empty">${loc("No log entries on this date.")}</div>`}`;
  }

  /** Re-render at local midnight while "today" is shown (cleared on tab leave / disconnect). */
  private armMidnight(): void {
    if (this.logDate || this.midnight) return;
    this.midnight = setTimeout(() => {
      this.midnight = undefined;
      this.ctx.requestUpdate();
    }, msUntilMidnight());
  }
  private disarm(): void {
    if (this.midnight) {
      clearTimeout(this.midnight);
      this.midnight = undefined;
    }
  }

  onTabLeave(): void {
    this.disarm();
  }
  disconnected(): void {
    this.disarm();
  }
}
