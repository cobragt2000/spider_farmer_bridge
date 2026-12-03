// Staged input controls shared by device tiles, Environment, Calibration and
// Outlets. Same markup/classes.
// Nothing here calls a service except optSelect(live) and the Apply bars.

import { html, nothing } from "lit";
import { RUN_MODE_LABELS } from "../../core/constants";
import { attrNum } from "../../core/hass";
import { loc } from "../../core/i18n";
import { numOpts, type Opt } from "../../core/util";
import { commitBar } from "../../ui/commit-bar";
import { toggle } from "../../ui/toggle";
import type { TentContext } from "./context";

type Kind = "time" | "duration";

/** Draft-only input for an entity: number box, select, time picker, text or duration. */
export function stagedInput(ctx: TentContext, id: string, kind?: Kind): unknown {
  const e = ctx.r.get(id);
  if (!e) return nothing;
  const domain = id.split(".")[0];
  const v = ctx.staging.val(id);
  if (!kind && domain === "number") {
    const min = e.attributes.min ?? 0;
    const max = e.attributes.max ?? 100;
    const step = e.attributes.step ?? 1;
    const unit = e.attributes.unit_of_measurement ?? "";
    return html`<span class="num-box">
        <input type="number" min=${min} max=${max} step=${step} .value=${v}
          @input=${(ev: Event) => ctx.staging.stage(id, (ev.target as HTMLInputElement).value)} />
        <span class="unit">${unit}</span></span>`;
  }
  if (!kind && domain === "select") {
    const options: string[] = Array.isArray(e.attributes.options) ? e.attributes.options : [];
    const optLabel = (o: string) => loc(RUN_MODE_LABELS[o.toLowerCase()] ?? o);
    return html`<select @change=${(ev: Event) => ctx.staging.stage(id, (ev.target as HTMLSelectElement).value)}>
        ${options.map((o) => html`<option value=${o} .selected=${o === v}>${optLabel(o)}</option>`)}
      </select>`;
  }
  if (kind === "duration") return durationInput(ctx, id);
  const isTime = kind === "time" || /^\d{1,2}:\d{2}/.test(v);
  return html`<input type=${isTime ? "time" : "text"} .value=${v}
      @change=${(ev: Event) => ctx.staging.stage(id, (ev.target as HTMLInputElement).value)} />`;
}

/** h / min / s boxes over an "HH:MM:SS" text entity (Cycle run/off durations). */
export function durationInput(ctx: TentContext, id: string): unknown {
  const raw = (ctx.staging.val(id) || "").trim();
  const m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(raw);
  const h = m ? +m[1] : 0;
  const mi = m ? +m[2] : 0;
  const s = m ? +(m[3] ?? 0) : 0;
  const p2 = (n: number) => String(n).padStart(2, "0");
  const emit = (nh: number, nm: number, ns: number) =>
    ctx.staging.stage(id, `${p2(Math.max(0, Math.min(99, nh)))}:${
      p2(Math.max(0, Math.min(59, nm)))}:${p2(Math.max(0, Math.min(59, ns)))}`);
  const box = (val: number, max: number, unit: string, label: string, on: (n: number) => void) => html`
      <span class="dur-box">
        <input type="number" min="0" max=${max} step="1" .value=${String(val)} aria-label=${label}
          @input=${(ev: Event) => on(Math.floor(Number((ev.target as HTMLInputElement).value) || 0))} />
        <span class="dur-unit">${unit}</span>
      </span>`;
  return html`<span class="dur-input">
      ${box(h, 99, "h", loc("Hours"), (n) => emit(n, mi, s))}
      ${box(mi, 59, "min", loc("Minutes"), (n) => emit(h, n, s))}
      ${box(s, 59, "s", loc("Seconds"), (n) => emit(h, mi, n))}
    </span>`;
}

/** Dropdown from an explicit option list (labels are English, shown with loc()). */
export function optSelect(ctx: TentContext, id: string, options: Opt[], live = false): unknown {
  const e = ctx.r.get(id);
  if (!e) return nothing;
  const cur = ctx.staging.val(id);
  const sel = options.find((o) => Number(o.value) === Number(cur))?.value
    ?? options.find((o) => o.value === cur)?.value
    ?? cur;
  const onChange = (ev: Event) => {
    const v = (ev.target as HTMLSelectElement).value;
    if (live) void ctx.services.call("number", "set_value", { entity_id: id, value: Number(v) });
    else ctx.staging.stage(id, v);
  };
  return html`<select @change=${onChange}>
      ${options.map((o) => html`
        <option value=${o.value} .selected=${String(o.value) === String(sel)}>${loc(o.label)}</option>`)}
    </select>`;
}

export function optSelectRow(ctx: TentContext, label: string, id: string, options: Opt[], live = false): unknown {
  if (!ctx.r.get(id)) return nothing;
  const cls = !live && ctx.staging.has(id) ? "dev-row staged" : "dev-row";
  return html`<div class=${cls}>
      <span class="dev-lbl">${loc(label)}</span>
      <div class="ctl-input">${optSelect(ctx, id, options, live)}</div>
    </div>`;
}

export function stagedRow(ctx: TentContext, label: string, id: string, kind?: Kind): unknown {
  if (!ctx.r.get(id)) return nothing;
  const cls = ctx.staging.has(id) ? "dev-row staged" : "dev-row";
  return html`<div class=${cls}>
      <span class="dev-lbl">${loc(label)}</span>
      <div class="ctl-input">${stagedInput(ctx, id, kind)}</div>
    </div>`;
}

/** Staged dropdown over a number entity's own range, whole numbers only. */
export function stagedRangeRow(ctx: TentContext, label: string, id: string, fmt?: (n: number) => string): unknown {
  const e = ctx.r.get(id);
  if (!e) return nothing;
  const min = Math.round(Number(e.attributes.min ?? 1));
  const max = Math.round(Number(e.attributes.max ?? 100));
  const step = Math.max(1, Math.round(Number(e.attributes.step ?? 1)));
  return optSelectRow(ctx, label, id, numOpts(min, max, step, fmt));
}

export function stagedPeriodRow(ctx: TentContext, startId: string, stopId: string, label: string): unknown {
  const se = ctx.r.get(startId);
  const ee = ctx.r.get(stopId);
  if (!se && !ee) return nothing;
  const dirty = ctx.staging.has(startId) || ctx.staging.has(stopId);
  return html`<div class="dev-row period-row ${dirty ? "staged" : ""}">
      <span class="dev-lbl">${loc(label)}</span>
      <div class="period-times">
        ${se ? stagedInput(ctx, startId, "time") : nothing}
        <span class="dash">–</span>
        ${ee ? stagedInput(ctx, stopId, "time") : nothing}
      </div>
    </div>`;
}

/**
 * Staged mode select: picking a mode shows its body at once (modePick) and
 * replaces the draft (the old mode's edits no longer apply). Picking Manual on a
 * device with a power toggle stages power off.
 */
export function liveModeRow(ctx: TentContext, label: string, id: string, powerId?: string, optionsOverride?: string[]): unknown {
  const e = ctx.r.get(id);
  if (!e) return nothing;
  const options: string[] = optionsOverride ?? (Array.isArray(e.attributes.options) ? e.attributes.options : []);
  const cur = ctx.staging.modeOf(id, e.state);
  return html`<div class="dev-row ${ctx.staging.has(id) ? "staged" : ""}">
      <span class="dev-lbl">${loc(label)}</span>
      <div class="ctl-input">
        <select @change=${(ev: Event) => {
          const val = (ev.target as HTMLSelectElement).value;
          ctx.staging.modePick.set(id, val);
          ctx.staging.setDraft(powerId && val === "Manual" ? { [id]: val, [`power:${powerId}`]: "off" } : { [id]: val });
        }}>
          ${options.map((o) => html`<option value=${o} .selected=${o === cur}>${loc(o)}</option>`)}
        </select>
      </div>
    </div>`;
}

/** Staged on/off toggle (draft first, then an in-flight outlet toggle, then live). */
export function stagedSwitch(ctx: TentContext, id: string, label?: string): unknown {
  const on = ctx.staging.has(id)
    ? ctx.staging.draft[id] === "on"
    : (ctx.pend.out.get(id) ?? ctx.r.get(id)?.state === "on");
  return toggle({
    on, accent: ctx.accent(), label: label ?? loc("Toggle"),
    onToggle: () => ctx.staging.stage(id, on ? "off" : "on"),
  });
}

/** Label + staged input in the ".ctl" layout. */
export function stagedCtl(ctx: TentContext, id: string, label?: string, kind?: Kind): unknown {
  const e = ctx.r.get(id);
  if (!e) return nothing;
  const lbl = label ?? String(e.attributes.friendly_name ?? id.split(".")[1]);
  const input = id.split(".")[0] === "switch" ? stagedSwitch(ctx, id, loc(lbl)) : stagedInput(ctx, id, kind);
  return html`
      <div class="ctl ${ctx.staging.has(id) ? "staged" : ""}">
        <div class="ctl-label">${loc(lbl)}</div>
        <div class="ctl-input">${input}</div>
      </div>`;
}

/** Dropdown over a number entity built from its min/max/step/unit (staged). */
export function rangeSelect(ctx: TentContext, id: string): unknown {
  const en = ctx.r.get(id);
  if (!en) return nothing;
  const min = attrNum(en, "min") ?? 0;
  const max = attrNum(en, "max") ?? 100;
  const step = attrNum(en, "step") || 1;
  const unit = en.attributes.unit_of_measurement ?? "";
  return optSelect(ctx, id, numOpts(min, max, step, (n) => `${n}${unit}`), false);
}

export function envControl(ctx: TentContext, id: string, label: string): unknown {
  if (!ctx.r.get(id)) return nothing;
  return html`
      <div class="ctl">
        <div class="ctl-label">${loc(label)}</div>
        <div class="ctl-input">${rangeSelect(ctx, id)}</div>
      </div>`;
}

/** Apply/Discard with "Saving…" until the write lands. */
export function saveBar(
  ctx: TentContext, dirty: boolean, onApply: () => void | boolean, onDiscard: () => void, extraClass = "", watchId?: string,
): unknown {
  return commitBar(ctx.accent(), dirty, () => ctx.saving.run(onApply, watchId), onDiscard, extraClass, ctx.saving.saving);
}

/** Tab-level Apply bar for a set of staged entity ids (+ extra dirty/commit). */
export function applyBar(
  ctx: TentContext, ids: string[],
  opts: { extraDirty?: boolean; onApply?: () => void; onDiscard?: () => void } = {},
): unknown {
  const dirty = !!opts.extraDirty || ids.some((id) => ctx.staging.has(id));
  return saveBar(ctx, dirty,
    () => { void ctx.staging.applyIds(ids); opts.onApply?.(); },
    () => { ctx.staging.discardIds(ids); opts.onDiscard?.(); },
    "apply-bar");
}
