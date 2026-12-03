// Alerts tab: the controller's alarm thresholds. Edits
// go into one draft (a deep copy of the alarm block); Apply sends the whole
// block with sf.set_alarm_settings {entity_id, settings}.
//
// Added: after Apply the saved block stays on screen until the sensor reports
// a change (8 s at most) instead of flashing back to the old values, and a
// failed call restores the draft.

import { html, nothing } from "lit";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { Optimistic } from "../../../../core/optimistic";
import { numOpts } from "../../../../core/util";
import { toggle } from "../../../../ui/toggle";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import { saveBar } from "../../controls";
import type { AlarmSettings } from "../../targets";
import {
  alertBounds, editSettings, groupRows, minPickerTop, tempUnit, toggleEnabled,
  type AlarmGroup, type AlarmRow,
} from "./model";

const SAVED = "s";

/** Metric label from the backend ("Air Temp", "Device Offline" …), translated for display. */
const rowLabel = (m: AlarmRow): string => (typeof m.label === "string" ? loc(m.label) : "");

export class AlertsTab implements TabModule {
 /** Unsaved edits. */
  private draft: AlarmSettings | null = null;
  /** The block just applied, shown until the sensor reports a change. */
  private readonly saved: Optimistic<AlarmSettings>;
  private savedFrom = "";

  constructor(private readonly ctx: TentContext) {
    this.saved = new Optimistic<AlarmSettings>(() => ctx.requestUpdate(), 8000);
  }

  /** The alarm block as the server reports it (untracked read). */
  private serverJson(): string {
    const s = this.ctx.hass?.states[ids.alarmSettings(this.ctx.panel)]?.attributes.settings;
    return JSON.stringify(s ?? null);
  }

  /** Draft, else the block just applied, else the server's. */
  settings(): AlarmSettings | null {
    return this.draft ?? this.saved.get(SAVED) ?? this.ctx.targets.alarmSettings();
  }

  private edit(fn: (s: AlarmSettings) => void): void {
    this.draft = editSettings(this.settings() ?? {}, fn);
    this.ctx.requestUpdate();
  }

  private discard(): void {
    this.draft = null;
    this.ctx.requestUpdate();
  }

  save(): void {
    const d = this.draft;
    if (!d) return;
    const ctx = this.ctx;
    this.savedFrom = this.serverJson();
    void ctx.services.call("sf", "set_alarm_settings", { entity_id: ids.alarmSettings(ctx.panel), settings: d }, {
      rollback: () => {
        this.saved.delete(SAVED);
        if (this.draft === null) this.draft = d;
        ctx.requestUpdate();
      },
    });
    this.draft = null;
    this.saved.set(SAVED, d);
  }

  willUpdate(hassChanged: boolean): void {
    if (hassChanged && this.saved.size) this.saved.confirm(() => this.serverJson() !== this.savedFrom);
  }

 /** Leaving the tab abandons the edits. */
  onTabLeave(): void {
    this.draft = null;
  }
  onConfig(): void {
    this.draft = null;
    this.saved.clear();
  }
  disconnected(): void {
    this.saved.dispose();
  }

  render(): unknown {
    const s = this.settings();
    if (!s) {
      return html`<div class="cali-empty">${loc("No alerts reported for this device yet. Turn on alerts for it in the Spider Farmer app, and they'll appear here.")}</div>`;
    }
    const ctx = this.ctx;
    return html`
      <div class="alert-note">${loc("Alarm when the reading leaves the set range.")}</div>
      ${this.group(s, "climate", "Climate")}
      ${this.group(s, "substrate", "Substrate")}
      ${this.other(s)}
      ${saveBar(ctx, this.draft !== null, () => this.save(), () => this.discard(), "apply-bar")}`;
  }

  private group(s: AlarmSettings, grp: "climate" | "substrate", title: string): unknown {
    const metrics = groupRows(s, grp);
    if (!metrics.length) return nothing;
    return html`
      <div class="section-label">${loc(title)}</div>
      ${metrics.map((m, i) => this.metric(grp, i, m))}`;
  }

  private rowOf(x: AlarmSettings, grp: AlarmGroup, i: number): AlarmRow {
    return groupRows(x, grp)[i];
  }

  private metric(grp: "climate" | "substrate", i: number, m: AlarmRow): unknown {
    const ctx = this.ctx;
    const accent = ctx.accent();
    const celsius = tempUnit(ctx.hass).includes("C");
    const [lo, hi] = alertBounds(m.key, celsius);
    const step = Number(m.step ?? 1) || 1;
    const minHi = minPickerTop(m.key, lo, hi);
    const label = rowLabel(m);
    const numField = (fieldLabel: string, key: "max" | "min") => {
      const opts = numOpts(lo, key === "min" ? minHi : hi, step);
      const cur = String(m[key] ?? "");
      return html`
      <label class="av">
        <span class="av-lbl">${loc(fieldLabel)}</span>
        <span class="num-box">
          <select @change=${(e: Event) => {
            const v = Number((e.target as HTMLSelectElement).value);
            this.edit((x) => { this.rowOf(x, grp, i)[key] = v; });
          }}>
            ${opts.map((o) => html`
              <option value=${o.value} .selected=${o.value === cur}>${o.label}</option>`)}
          </select>
          <span class="unit">${m.unit ?? ""}</span>
        </span>
      </label>`;
    };
    return html`
      <div class="alert-row ${m.enabled ? "" : "off"}">
        <div class="alert-head">
          <span class="alert-name">${label} <span class="unit">${m.unit ?? ""}</span></span>
          ${toggle({
            on: !!m.enabled, accent, label: loc("Toggle {name} alarm", { name: label }),
            onToggle: () => this.edit((x) => toggleEnabled(this.rowOf(x, grp, i))),
          })}
        </div>
        <div class="alert-vals">
          ${m.kind === "range" ? numField("Min", "min") : nothing}
          ${numField("Max", "max")}
        </div>
      </div>`;
  }

  private other(s: AlarmSettings): unknown {
    const metrics = groupRows(s, "other");
    if (!metrics.length) return nothing;
    const accent = this.ctx.accent();
    return html`
      <div class="section-label">${loc("Other Device")}</div>
      ${metrics.map((m, i) => {
        const label = rowLabel(m);
        return html`<div class="alert-bool">
          <span class="alert-name">${label}</span>
          ${toggle({
            on: !!m.enabled, accent, label: loc("Toggle {name} alarm", { name: label }),
            onToggle: () => this.edit((x) => toggleEnabled(this.rowOf(x, "other", i))),
          })}
        </div>`;
      })}`;
  }
}
