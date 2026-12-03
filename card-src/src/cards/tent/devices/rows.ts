// The rows every device pop body uses (power, speed, brightness, info, staged
// control, cycle), the pop's Apply bar and deviceApply — the main commit path
//.

import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { loc } from "../../../core/i18n";
import { toggle } from "../../../ui/toggle";
import { saveBar, stagedInput, stagedRangeRow, stagedRow, stagedSwitch } from "../controls";
import type { TentContext } from "../context";
import type { DevHost, Dev } from "./shared";
import { suffixOf } from "./shared";

/** Staged power ("power:<id>"), else the in-flight optimistic target, else live. */
function devOn(ctx: TentContext, id: string, curOn: boolean): boolean {
  const k = `power:${id}`;
  if (k in ctx.staging.draft) return ctx.staging.draft[k] === "on";
  const suffix = suffixOf(ctx, id);
  const pend = suffix ? ctx.pend.dev.get(suffix) : undefined;
  return pend !== undefined ? pend : curOn;
}

export function powerRow(ctx: TentContext, id: string, label: string, on: boolean): unknown {
  const k = `power:${id}`;
  const cur = devOn(ctx, id, on);
  return html`
      <div class="dev-row ${k in ctx.staging.draft ? "staged" : ""}">
        <span class="dev-lbl">${loc("Power")}</span>
        <span class="dev-spacer"></span>
        ${toggle({
          on: cur, accent: ctx.accent(), label: loc("Toggle {name}", { name: loc(label) }),
          onToggle: () => ctx.staging.stage(k, cur ? "off" : "on"),
        })}
      </div>`;
}

interface LevelOpt { value: number; label: string; sel: boolean }

/** Manual speed options: gears 1..levels as % (fan), else Off + min..100 % (blower). */
export function speedOptions(v: number, min: number, levels: number): LevelOpt[] {
  if (levels > 0) {
    return Array.from({ length: levels }, (_, i) => {
      const lv = i + 1;
      return { value: Math.round((lv / levels) * 100), label: String(lv), sel: Math.round((v / 100) * levels) === lv };
    });
  }
  const arr: LevelOpt[] = [];
  if (min <= 0) arr.push({ value: 0, label: "Off", sel: v === 0 });
  for (let p = Math.max(min, 1); p <= 100; p += 1) arr.push({ value: p, label: p + "%", sel: p === v });
  return arr;
}

/** Staged level: the draft, else the just-applied level (until confirmed), else live. */
function levelVal(ctx: TentContext, key: string, id: string, cur: number): number {
  if (key in ctx.staging.draft) return Number(ctx.staging.draft[key]);
  return ctx.pend.level.get(id) ?? cur;
}

/** Staged Manual speed (fan / blower) under "pct:<id>"; the draft holds the percentage. */
export function speedRow(ctx: TentContext, dev: { id: string }, curPct: number, min = 0, levels = 0): unknown {
  const k = `pct:${dev.id}`;
  const v = levelVal(ctx, k, dev.id, curPct);
  const options = speedOptions(v, min, levels);
  const selVal = (options.find((o) => o.sel) || options[0] || { value: v }).value;
  return html`
      <div class="dev-row ${k in ctx.staging.draft ? "staged" : ""}">
        <span class="dev-lbl">${loc("Speed")}</span>
        <span class="ctl-input">
          <select .value=${live(String(selVal))} aria-label=${loc("Speed")}
            @change=${(ev: Event) => ctx.staging.stage(k, (ev.target as HTMLSelectElement).value)}>
            ${options.map((o) => html`<option value=${o.value} ?selected=${o.sel}>${loc(o.label)}</option>`)}
          </select>
        </span>
      </div>`;
}

/** Staged brightness 11-100 % (light) under "bri:<id>". */
export function brightnessRow(ctx: TentContext, dev: { id: string }, curPct: number): unknown {
  const k = `bri:${dev.id}`;
  const v = levelVal(ctx, k, dev.id, curPct);
  const opts: number[] = [];
  for (let p = 11; p <= 100; p += 1) opts.push(p);
  return html`
      <div class="dev-row ${k in ctx.staging.draft ? "staged" : ""}">
        <span class="dev-lbl">${loc("Brightness")}</span>
        <span class="ctl-input">
          <select .value=${live(String(v))} aria-label=${loc("Brightness")}
            @change=${(ev: Event) => ctx.staging.stage(k, (ev.target as HTMLSelectElement).value)}>
            ${opts.map((p) => html`<option value=${p} ?selected=${p === v}>${p + "%"}</option>`)}
          </select>
        </span>
      </div>`;
}

/** Read-only row; `label` is already translated. */
export function infoRow(label: string, value: string): unknown {
  return html`<div class="dev-row">
      <span class="dev-lbl">${label}</span><span class="dev-spacer"></span>
      <span class="dev-val">${value}</span>
    </div>`;
}

/** Staged control row: a switch toggle, else the entity's number/select/text input. */
export function ctlRow(ctx: TentContext, label: string, id: string): unknown {
  if (!ctx.r.get(id)) return nothing;
  const control = id.split(".")[0] === "switch" ? stagedSwitch(ctx, id, loc(label)) : stagedInput(ctx, id);
  return html`<div class="dev-row ${ctx.staging.has(id) ? "staged" : ""}">
      <span class="dev-lbl">${loc(label)}</span>
      <div class="ctl-input">${control}</div>
    </div>`;
}

/**
 * Cycle-mode rows (Start Time, run / off duration, Execution Times) pushed onto
 * `rows`; returns their apply_bundle fields in a fixed order.
 */
export function cycleRows(
  ctx: TentContext, s: string, rows: unknown[],
  runLabel: "Run Time" | "Run Duration", offLabel: "Closing Time" | "Off Duration",
): Record<string, string> {
  const cStart = ctx.model.eid("text", `${s}_cycle_start`);
  const cRun = ctx.model.eid("text", `${s}_cycle_run`);
  const cOff = ctx.model.eid("text", `${s}_cycle_off`);
  const cTimes = ctx.model.eid("number", `${s}_cycle_times`);
  rows.push(stagedRow(ctx, "Start Time", cStart, "time"));
  rows.push(stagedRow(ctx, runLabel, cRun, "duration"));
  rows.push(stagedRow(ctx, offLabel, cOff, "duration"));
  rows.push(stagedRangeRow(ctx, "Execution Times", cTimes));
  return { [cStart]: "cycle_start", [cRun]: "cycle_run", [cOff]: "cycle_off", [cTimes]: "cycle_times" };
}

/** Apply/Discard of a device pop; "Saving…" holds until the device entity moves. */
export function deviceBar(h: DevHost, applyId: string, map: Record<string, string>, dev: Dev): unknown {
  const ctx = h.ctx;
  const dirty = Object.keys(ctx.staging.draft).length > 0;
  return saveBar(ctx, dirty, () => deviceApply(h, applyId, map, dev), () => ctx.staging.discardEdits(), "", dev.id);
}

/**
 * Commit a device pop, in a fixed order:
 * 1. module settings in `map` as one sf.apply_bundle,
 * 2. Manual brightness (light.turn_on) / speed (fan.set_percentage),
 * 3. remaining plain entity edits (oscillation, natural wind, Close CO2 …),
 * 4. power last (an explicit off wins; a staged level already turns it on),
 * 5. clear the draft, drop a remembered quick-toggle profile, paint power optimistically.
 * Optimistic state set here is rolled back when its call fails.
 */
export function deviceApply(h: DevHost, applyId: string, map: Record<string, string>, dev: { domain: string; id: string }): void {
  const ctx = h.ctx;
  const st = ctx.staging;
  const suffix = suffixOf(ctx, dev.id);
  const picks = Object.keys(map).filter((id) => st.modePick.has(id));
  void st.commitBundle(applyId, map).then((ok) => {
    if (!ok) for (const id of picks) st.modePick.delete(id);
  });
  const draft = st.draft;
  const bk = `bri:${dev.id}`, ck = `pct:${dev.id}`, pk = `power:${dev.id}`;
  const undoDev = () => { if (suffix) ctx.pend.dev.delete(suffix); };
  const undoLevel = () => { ctx.pend.level.delete(dev.id); undoDev(); };
  if (bk in draft) {
    void ctx.services.call("light", "turn_on", { entity_id: dev.id, brightness_pct: Number(draft[bk]) }, { rollback: undoLevel });
  }
  if (ck in draft) {
    void ctx.services.call("fan", "set_percentage", { entity_id: dev.id, percentage: Number(draft[ck]) }, { rollback: undoLevel });
  }
  void st.applyIds(Object.keys(draft).filter((id) => !id.includes(":") && !(id in map)));
  if (pk in draft) {
    const on = draft[pk] === "on";
    const levelStaged = (dev.domain === "light" && bk in draft) || (dev.domain === "fan" && ck in draft);
    if (!(on && levelStaged)) {
      const svc = dev.domain === "fan" ? "fan" : dev.domain === "light" ? "light" : "switch";
      void ctx.services.call(svc, on ? "turn_on" : "turn_off", { entity_id: dev.id }, { rollback: undoDev });
    }
  }
  const poweringOff = draft[pk] === "off";
  const poweringOn = draft[pk] === "on";
  const lvK = ck in draft ? ck : bk in draft ? bk : null;
  if (lvK) ctx.pend.level.set(dev.id, Number(draft[lvK]));
  st.setDraft({});
  if (suffix) h.quick.clear(suffix);
  if (suffix && poweringOff) ctx.pend.dev.set(suffix, false);
  else if (suffix && poweringOn) ctx.pend.dev.set(suffix, true);
}
