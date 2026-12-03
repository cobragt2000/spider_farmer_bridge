// Device quick-toggle row and the remembered quick-toggle
// profiles: card option dlq_<suffix> = JSON {mode}, plus an in-memory copy.

import { html, nothing } from "lit";
import { ids } from "../../../core/ids";
import { loc } from "../../../core/i18n";
import type { TentContext } from "../context";
import { type Dev, deviceMode } from "./shared";

interface Snap { mode: string }

export class QuickToggles {
  /** Fast-path copy of the snapshots this card wrote (durable copy: dlq_<suffix>). */
  private mem: Record<string, Snap> = {};

  constructor(private readonly ctx: TentContext) {}

  reset(): void {
    this.mem = {};
  }

  /** The stored snapshot of a device, or null. */
  read(suffix: string): Snap | null {
 // Track the card_options carrier so an echoed snapshot re-renders the tile.
    this.ctx.r.get(ids.alarmSettings(this.ctx.panel));
    const raw = this.ctx.options.raw(`dlq_${suffix}`);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as unknown;
      const mode = v && typeof v === "object" ? (v as { mode?: unknown }).mode : undefined;
      return mode ? { mode: String(mode) } : null;
    } catch {
      return null;
    }
  }

  /** A non-Manual profile is saved: quick-on restores that mode. */
  has(suffix: string): boolean {
    const s = this.mem[suffix] || this.read(suffix);
    return !!(s && s.mode && s.mode !== "Manual");
  }

  /** Drop the profile (consumed, or superseded by a manual change in the pop). */
  clear(suffix: string): void {
    delete this.mem[suffix];
    const key = `dlq_${suffix}`;
    if (this.ctx.options.raw(key)) void this.ctx.options.setRaw(key, "");
  }

  /** Running, or sitting in a non-Manual (auto/scheduled) mode — so an idle auto device can be toggled off. */
  enabled(d: Dev): boolean {
    const on = this.ctx.r.get(d.id)?.state === "on";
    const mode = deviceMode(this.ctx, d) || "Manual";
    const scheduled = mode !== "Manual" && !!this.ctx.r.get(this.ctx.model.deviceModeSelectId(d));
    return on || scheduled;
  }

  toggle(d: Dev): void {
    const ctx = this.ctx;
    const on = ctx.r.get(d.id)?.state === "on";
    const svc = d.domain;
    const mode = deviceMode(ctx, d) || "Manual";
    const modeSel = ctx.model.deviceModeSelectId(d);
    const scheduled = mode !== "Manual" && !!ctx.r.get(modeSel);
    const remember = ctx.options.get("deviceQuickRemember");
    const undo = () => ctx.pend.dev.delete(d.suffix);
    if (on || scheduled) {
      if (remember && scheduled) {
        const snap = { mode };
        this.mem[d.suffix] = snap;
        void ctx.options.setRaw(`dlq_${d.suffix}`, JSON.stringify(snap));
      }
 // Paint OFF at once so the intermediate Manual step never flashes.
      ctx.pend.dev.set(d.suffix, false);
      if (scheduled) {
 // A scheduled device ignores a bare turn_off (the schedule turns it back on): Manual first.
        void ctx.services.call("select", "select_option", { entity_id: modeSel, option: "Manual" }, { rollback: undo });
 // One-shot completion of the command, deliberately not cancelled on disconnect.
        setTimeout(() => void ctx.services.call(svc, "turn_off", { entity_id: d.id }, { rollback: undo }), 400);
      } else {
        void ctx.services.call(svc, "turn_off", { entity_id: d.id }, { rollback: undo });
      }
    } else {
      ctx.pend.dev.set(d.suffix, true);
 // Restore the saved mode (the controller re-applies its stored settings); a bare turn_on lands in Manual.
      const snap = remember ? (this.mem[d.suffix] || this.read(d.suffix)) : null;
      if (snap && snap.mode && snap.mode !== "Manual" && ctx.r.get(modeSel)) {
        void ctx.services.call("select", "select_option", { entity_id: modeSel, option: snap.mode }, { rollback: undo });
        this.clear(d.suffix);
      } else {
        void ctx.services.call(svc, "turn_on", { entity_id: d.id }, { rollback: undo });
      }
    }
  }

  renderRow(force = false): unknown {
    const ctx = this.ctx;
    if (!force && !ctx.options.get("showDeviceQuick")) return nothing;
    const devs = ctx.model.overviewDevices();
    if (!devs.length) return nothing;
    return html`<div class="oq-row">
      <span class="oq-lab"><ha-icon icon="mdi:flash"></ha-icon>
        <span class="oq-lab-lines"><b>${loc("Quick")}</b><span>${loc("Devices")}</span></span></span>
      ${devs.map((d) => {
        const active = this.has(d.suffix);
 // Lit when enabled; an in-flight optimistic toggle wins so the button doesn't bounce.
        const pend = ctx.pend.dev.get(d.suffix);
        const on = pend !== undefined ? pend : this.enabled(d);
        const cls = active ? "on" : on ? "live" : "";
        return html`<button class="oq-btn ${cls}"
          title=${loc(d.label)} aria-label=${loc(d.label)} aria-pressed=${on ? "true" : "false"}
          @click=${() => this.toggle(d)}>
          <ha-icon icon=${d.icon} style="--mdc-icon-size:14px"></ha-icon>${loc(d.label)}</button>`;
      })}
    </div>`;
  }
}
