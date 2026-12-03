// Staged device edits shared by the device tiles, Environment, Calibration and
// Outlets tabs: the draft (entity id or
// pseudo-key "power:/bri:/pct:<id>" -> value), optimistic mode picks, the commit
// paths (per-domain services, sf.apply_bundle) and the "Saving…" indicator.
//
// Every commit goes through the ServiceClient: errors show a toast and roll
// back the optimistic overlays they created.

import { OUTLET_SWITCH_RE } from "../../core/ids";
import { Optimistic } from "../../core/optimistic";
import type { TentContext } from "./context";

export class Staging {
  /** entity id (or pseudo-key) -> staged value. */
  draft: Record<string, string> = {};
  /** Optimistic mode-select picks, keyed by mode entity id; held until confirmed. */
  readonly modePick: Optimistic<string>;

  constructor(private readonly ctx: TentContext) {
    this.modePick = new Optimistic<string>(() => ctx.requestUpdate(), Infinity);
  }

  /** Draft value, else the live state ("" while unknown/unavailable). */
  val(id: string): string {
    if (id in this.draft) return this.draft[id];
    return this.ctx.r.liveState(id);
  }
  has(id: string): boolean {
    return id in this.draft;
  }
  stage(id: string, val: string): void {
    this.draft = { ...this.draft, [id]: val };
    this.ctx.requestUpdate();
  }
  /** Replace the whole draft (mode switch drops the old mode's edits). */
  setDraft(d: Record<string, string>): void {
    this.draft = d;
    this.ctx.requestUpdate();
  }
  clear(): void {
    if (Object.keys(this.draft).length) {
      this.draft = {};
      this.ctx.requestUpdate();
    }
  }
  /** Discard button: staged edits and staged mode picks. */
  discardEdits(): void {
    this.clear();
    this.modePick.clear();
  }
  /** Current mode, honouring an optimistic pick over the entity state. */
  modeOf(id: string, fallback = "Manual"): string {
    return this.modePick.get(id) ?? this.ctx.r.get(id)?.state ?? fallback;
  }
 /** Drop modePicks the entity has confirmed. */
  confirmModePicks(): void {
    if (this.modePick.size) this.modePick.confirm((id, v) => this.ctx.hass?.states[id]?.state === v);
  }

  discardIds(ids: string[]): void {
    const rest = { ...this.draft };
    let changed = false;
    for (const id of ids) if (id in rest) { delete rest[id]; changed = true; }
    if (changed) this.setDraft(rest);
  }

  /**
 * Commit every staged id in `ids` with the service of its domain (number,
 * text, select, switch), then drop them from the draft.
 */
  applyIds(ids: string[]): Promise<boolean> {
    const s = this.ctx.services;
    const calls: Promise<boolean>[] = [];
    for (const id of ids) {
      if (!(id in this.draft)) continue;
      const raw = this.draft[id];
      switch (id.split(".")[0]) {
        case "number":
          calls.push(s.call("number", "set_value", { entity_id: id, value: Number(raw) }));
          break;
        case "text":
          calls.push(s.call("text", "set_value", { entity_id: id, value: raw }));
          break;
        case "select":
          calls.push(s.call("select", "select_option", { entity_id: id, option: raw }));
          break;
        case "switch": {
          const on = raw === "on";
          const outlet = OUTLET_SWITCH_RE.test(id);
          calls.push(s.call("switch", on ? "turn_on" : "turn_off", { entity_id: id }, {
            rollback: outlet ? () => this.ctx.pend.out.delete(id) : undefined,
          }));
          if (outlet) this.ctx.pend.out.set(id, on);
          break;
        }
      }
    }
    const rest = { ...this.draft };
    for (const id of ids) delete rest[id];
    this.setDraft(rest);
    return Promise.all(calls).then((r) => r.every(Boolean));
  }

  /**
 * Commit staged entries of `map` (entity id -> device sub-field) as one
 * sf.apply_bundle (module from the "<X>_apply" id), or through the legacy
 * text.<X>_apply entity when it still exists (old integrations).
 */
  commitBundle(applyId: string, map: Record<string, string>): Promise<boolean> {
    const bundle: Record<string, string | number> = {};
    for (const [id, sub] of Object.entries(map)) {
      if (id in this.draft) {
        const raw = this.draft[id];
        bundle[sub] = id.split(".")[0] === "number" ? Number(raw) : raw;
      }
    }
    if (!Object.keys(bundle).length) return Promise.resolve(true);
    const m = applyId.match(/_(light_1|light_2|fan|blower|heater|humidifier|dehumidifier)_apply$/);
    const mod = m ? (m[1] === "light_1" ? "light" : m[1] === "light_2" ? "light2" : m[1]) : null;
    const p = mod && !this.ctx.r.get(applyId)
      ? this.ctx.services.call("sf", "apply_bundle", { entity_id: Object.keys(map)[0], module: mod, settings: bundle })
      : this.ctx.services.call("text", "set_value", { entity_id: applyId, value: JSON.stringify(bundle) });
    const rest = { ...this.draft };
    for (const id of Object.keys(map)) delete rest[id];
    this.setDraft(rest);
    return p;
  }
}

/**
 * "Saving…" on an Apply bar until the write lands: held until one of the
 * watched entities changes (after 300 ms), else 3.5 s / 5 s grace, 12 s cap.
 * The cap stops with the card (dispose) and runs on after a re-attach (resume).
 */
export class SavingIndicator {
  static CAP_MS = 12000;
  saving = false;
  private at = 0;
  private watch: { id: string; was: string }[] = [];
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly ctx: TentContext) {}

  /** Run `fn` (the commit) and show "Saving…", watching the staged entities. `fn` returns false when it sent nothing. */
  run(fn: () => void | boolean, watchId?: string): void {
    const watch: { id: string; was: string }[] = [];
    const add = (id?: string) => {
      if (id && this.ctx.r.get(id) && !watch.some((w) => w.id === id))
        watch.push({ id, was: this.ctx.r.get(id)?.state ?? "" });
    };
    if (watchId) add(watchId);
    for (const k of Object.keys(this.ctx.staging.draft)) {
      const pseudo = k.match(/^(?:power|bri|pct):(.+)$/);
      if (pseudo) { add(pseudo[1]); continue; }
      if (k.includes(":")) continue;
      if (/^(number|text|switch|light|fan)\./.test(k)) add(k);
    }
    if (fn() === false) return;
    this.saving = true;
    this.at = Date.now();
    this.watch = watch;
    this.arm(SavingIndicator.CAP_MS);
    this.ctx.requestUpdate();
  }

  /** The hard cap: "Saving…" ends after CAP_MS even when no update arrives. */
  private arm(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.saving = false;
      this.ctx.requestUpdate();
    }, ms);
  }

  /** Called on every hass update. */
  check(): void {
    if (!this.saving) return;
    const elapsed = Date.now() - this.at;
    const moved = this.watch.some((w) => (this.ctx.hass?.states[w.id]?.state ?? "") !== w.was);
    const done = this.watch.length ? (moved && elapsed > 300) || elapsed > 5000 : elapsed > 3500;
    if (done) {
      this.saving = false;
      this.watch = [];
      if (this.timer) clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

 /** Card attached again: the cap runs on from where it was. */
  resume(): void {
    if (!this.saving || this.timer) return;
    const left = SavingIndicator.CAP_MS - (Date.now() - this.at);
    if (left > 0) {
      this.arm(left);
      return;
    }
    this.saving = false;
    this.watch = [];
    this.ctx.requestUpdate();
  }
}
