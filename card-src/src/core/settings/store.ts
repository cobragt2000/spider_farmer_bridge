// Declarative card_options store.
//
// One OptionSpec per card_options key (key, codec, default, legacy cache field);
// from it the store derives parsing, the committed value, the Settings draft,
// the dirty check, the Apply batch and the localStorage first-paint cache. The
// the ~70 settings were once wired by hand in about 12 places.
//
// Layers, highest first:
// draft staged in the Settings tab, not yet applied
// pending written by this card, until the server shows it (or rejects it)
// server attributes.card_options of sensor.sf_<panel>_alarm_settings
// local session-only value when that sensor does not exist yet
//
// cache localStorage "sf-colors-<panel>" blob (instant first paint)
// default spec default, optionally overridden from YAML (alarm_colors)
//
// Rather than adopt server values once per setConfig, the server value
// is followed live, so a change made on another device shows up without a reload.
//
// Controller offline: HA publishes an unavailable entity without its extra
// attributes, so card_options disappears. The store keeps the last card_options
// it saw per sensor and goes on using them.
// When nothing has been seen yet (page loaded while offline), every write is
// refused with a toast instead of writing values derived from defaults.
// Each newly seen server value refreshes the first-paint cache.

import type { HassEntity, HomeAssistant } from "../hass";
import { loc } from "../i18n";
import { ids } from "../ids";
import type { ServiceClient } from "../services";
import { cardOptKey, cardOptView } from "../variant";
import type { Codec } from "./codecs";

export interface OptionSpec<T> {
  /** card_options key. */
  key: string;
  codec: Codec<T>;
  def: T;
 /** Field name in the legacy localStorage blob, when it was cached. */
  cache?: string;
  /** Written by the backend / another service (temp_source, smart …): never set_card_option. */
  readOnly?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Specs = Record<string, OptionSpec<any>>;
export type Values<S extends Specs> = { [K in keyof S]: S[K] extends OptionSpec<infer T> ? T : never };

export function spec<T>(key: string, codec: Codec<T>, def: T, extra: Partial<OptionSpec<T>> = {}): OptionSpec<T> {
  return { key, codec, def, ...extra };
}

export interface StoreDeps {
  hass: () => HomeAssistant | undefined;
  /** Panel slot whose alarm_settings sensor carries card_options. */
  panel: () => string | null | undefined;
  services: ServiceClient;
  onChange: () => void;
  /** localStorage key of the first-paint blob (null = no cache). */
  cacheKey?: () => string | null;
  /** Tracked entity read (the card's HassReader), so card_options changes re-render. */
  read?: (entityId: string) => HassEntity | undefined;
  /** Dynamic-key prefixes mirrored into the blob as a map (outlet_name_ -> outletNames). */
  cachePrefixes?: Record<string, string>;
}

interface Pending {
  raw: string;
  serverAt: string | undefined;
  written: Set<string>;
}

/** Toast of a write refused because the panel's card_options have not been seen yet. */
export function notLoadedText(): string {
  return loc("Not saved: this panel's card settings have not loaded yet (controller offline). Try again when it is back online.");
}

export class OptionsStore<S extends Specs> {
  draft: Partial<Values<S>> | null = null;
  private readonly pending = new Map<string, Pending>();
  private readonly local = new Map<string, string>();
  private cacheBlob: Record<string, unknown> = {};
  /** JSON last written to localStorage (skip identical writes). */
  private cacheJson: string | null = null;
  /** Last card_options seen per alarm_settings entity (kept while it is unavailable). */
  private readonly lastKnown = new Map<string, Record<string, string>>();
  private noticeQueued = false;
  private defaults: Partial<Values<S>> = {};
  private readonly parsed = new Map<string, { raw: string | undefined; v: unknown }>();
  private readonly names: (keyof S & string)[];

  constructor(readonly specs: S, private readonly deps: StoreDeps) {
    this.names = Object.keys(specs) as (keyof S & string)[];
  }

 // ── sources ──────────────────────────────────────────────────────────────
  /** The alarm_settings entity id carrying card_options (null without a panel). */
  targetId(): string | null {
    const p = this.deps.panel();
    return p ? ids.alarmSettings(p) : null;
  }
  private targetExists(): boolean {
    const id = this.targetId();
    return !!id && !!this.deps.hass()?.states[id];
  }
  /**
 * card_options as stored on the server: the live attribute, else (sensor
 * unavailable, attributes dropped) the last value seen; undefined when none
 * was seen yet.
 */
  server(): Record<string, string> | undefined {
    const id = this.targetId();
    if (!id) return undefined;
    const ent = this.deps.read ? this.deps.read(id) : this.deps.hass()?.states[id];
    const co = ent?.attributes.card_options;
    if (co && typeof co === "object") {
      const live = co as Record<string, string>;
      if (this.lastKnown.get(id) !== live) {
        this.lastKnown.set(id, live);
        this.writeCache();
      }
      return cardOptView(live);
    }
    return cardOptView(this.lastKnown.get(id));
  }

  /** Writes are possible: card_options are known (live or last seen), or there is no sensor (session-local). */
  known(): boolean {
    return !this.targetExists() || this.server() !== undefined;
  }

  /**
 * For callers that write several values at once (rearrange Apply): true when
 * a write may go out; otherwise shows the "not loaded" toast and returns false.
 */
  writable(): boolean {
    if (this.known()) return true;
    if (!this.noticeQueued) {
 // One toast per user action, however many writes it tried.
      this.noticeQueued = true;
      queueMicrotask(() => {
        this.noticeQueued = false;
        this.deps.services.toast(notLoadedText());
      });
    }
    return false;
  }

  /** Effective raw string of a key: pending > server > session-local. */
  raw(key: string): string | undefined {
    const srv = this.server()?.[key];
    const p = this.pending.get(key);
    if (p) {
      const foreign = srv !== p.serverAt && !p.written.has(srv as string);
      if (srv === p.raw || foreign) this.pending.delete(key);
      else return p.raw;
    }
    if (srv !== undefined) return srv;
    return this.local.get(key);
  }

  /** [suffix, raw] of every key starting with prefix (outlet_name_, oletdir_, olq_ …). */
  rawEntries(prefix: string): [string, string][] {
    const keys = new Set<string>();
    for (const k of Object.keys(this.server() ?? {})) if (k.startsWith(prefix)) keys.add(k);
    for (const k of this.local.keys()) if (k.startsWith(prefix)) keys.add(k);
    for (const k of this.pending.keys()) if (k.startsWith(prefix)) keys.add(k);
    const out: [string, string][] = [];
    for (const k of keys) {
      const v = this.raw(k);
      if (typeof v === "string") out.push([k.slice(prefix.length), v]);
    }
    if (!out.length && this.deps.cachePrefixes?.[prefix]) {
      const m = this.cacheBlob[this.deps.cachePrefixes[prefix]];
      if (m && typeof m === "object") {
        for (const [k, v] of Object.entries(m as Record<string, unknown>))
          if (typeof v === "string") out.push([k, v]);
      }
    }
    return out;
  }

 // ── values ───────────────────────────────────────────────────────────────
  /** Committed value (no draft). */
  get<K extends keyof S & string>(name: K): Values<S>[K] {
    const sp = this.specs[name];
    const raw = this.raw(sp.key);
    let v: unknown;
    const memo = this.parsed.get(sp.key);
    if (memo && memo.raw === raw) v = memo.v;
    else {
      v = raw === undefined ? undefined : sp.codec.parse(raw);
      this.parsed.set(sp.key, { raw, v });
    }
    if (v !== undefined) return v as Values<S>[K];
    if (sp.cache && sp.codec.fromCache) {
      const c = sp.codec.fromCache(this.cacheBlob[sp.cache]);
      if (c !== undefined) return c as Values<S>[K];
    }
    if (name in this.defaults) return this.defaults[name] as Values<S>[K];
    return sp.def as Values<S>[K];
  }

  /** Draft-aware value (what the Settings tab shows). */
  value<K extends keyof S & string>(name: K): Values<S>[K] {
    if (this.draft && this.draft[name] !== undefined) return this.draft[name] as Values<S>[K];
    return this.get(name);
  }

  isStaged<K extends keyof S & string>(name: K): boolean {
    return !!this.draft && this.draft[name] !== undefined && !this.same(name, this.draft[name] as Values<S>[K], this.get(name));
  }

  /** Override a spec default (YAML `alarm_colors`). */
  setDefault<K extends keyof S & string>(name: K, v: Values<S>[K]): void {
    this.defaults[name] = v;
  }

 // ── draft ────────────────────────────────────────────────────────────────
  stage(patch: Partial<Values<S>>): void {
    this.draft = { ...(this.draft ?? {}), ...patch };
    this.deps.onChange();
  }
  discard(): void {
    if (this.draft === null) return;
    this.draft = null;
    this.deps.onChange();
  }
  /** Draft differs from the committed values (drives the Apply button). */
  dirty(only?: (keyof S & string)[]): boolean {
    const d = this.draft;
    if (!d) return false;
    return (only ?? this.names).some((n) => d[n] !== undefined && !this.same(n, d[n] as Values<S>[typeof n], this.get(n)));
  }
 /** Draft entries that differ, in registry order. */
  changes(): { name: keyof S & string; value: unknown }[] {
    const d = this.draft;
    if (!d) return [];
    return this.names
      .filter((n) => d[n] !== undefined && !this.same(n, d[n] as Values<S>[typeof n], this.get(n)))
      .map((n) => ({ name: n, value: d[n] }));
  }

  /**
 * Apply the draft: one set_card_option per changed writable key, in registry
 * order. Read-only entries are left to `extra`, which
 * runs before the draft is cleared (temperature source, smart control).
 */
  apply(extra?: (draft: Partial<Values<S>>) => Promise<boolean>[] | void): Promise<boolean> {
    const d = this.draft;
 // Nothing known about the stored values yet: keep the draft, write nothing.
    if (d && this.changes().length && !this.writable()) return Promise.resolve(false);
    const calls: Promise<boolean>[] = [];
    if (d) {
      for (const { name, value } of this.changes()) {
        const sp = this.specs[name];
        if (sp.readOnly) continue;
        calls.push(this.writeRaw(sp.key, sp.codec.serialize(value)));
      }
      const more = extra?.(d);
      if (more) calls.push(...more);
    }
    this.draft = null;
    this.deps.onChange();
    return Promise.all(calls).then((r) => r.every(Boolean));
  }

  /** Persist one value immediately (hide_tabs, graph_range, tl_cam …). */
  set<K extends keyof S & string>(name: K, value: Values<S>[K]): Promise<boolean> {
    if (!this.writable()) return Promise.resolve(false);
    const sp = this.specs[name];
    const p = this.writeRaw(sp.key, sp.codec.serialize(value));
    this.deps.onChange();
    return p;
  }

  /** Persist a dynamic key (outlet_name_<slot>_<n>, olq_*, ppfd:<id>, plan_templates …). */
  setRaw(key: string, raw: string): Promise<boolean> {
    if (!this.writable()) return Promise.resolve(false);
    const p = this.writeRaw(key, raw);
    this.deps.onChange();
    return p;
  }

  /**
 * Show a value the backend will publish (temp_source, smart …) before it does.
 * Not written via set_card_option; dropped when the server value changes.
 */
  override<K extends keyof S & string>(name: K, value: Values<S>[K]): void {
    const sp = this.specs[name];
    this.markPending(sp.key, sp.codec.serialize(value));
  }

  private markPending(key: string, raw: string): void {
    const srv = this.server()?.[key];
    const prev = this.pending.get(key);
    const written = prev ? prev.written : new Set<string>();
    written.add(raw);
    this.pending.set(key, { raw, serverAt: prev ? prev.serverAt : srv, written });
  }

  private writeRaw(key: string, raw: string): Promise<boolean> {
    const id = this.targetId();
    if (!id || !this.targetExists()) {
 // No alarm_settings sensor yet: keep it for this session.
      this.local.set(key, raw);
      this.writeCache();
      return Promise.resolve(true);
    }
    this.markPending(key, raw);
 // The first-paint cache is updated only once the server accepted the value,
 // so a rejected write cannot come back from localStorage.
    return this.deps.services.call("sf", "set_card_option", { entity_id: id, key: cardOptKey(key), value: raw }, {
      rollback: () => {
        const p = this.pending.get(key);
        if (p && p.raw === raw) this.pending.delete(key);
 // A server change during the call may have mirrored the rejected value.
        this.writeCache();
        this.deps.onChange();
      },
    }).then((ok) => {
      if (ok) this.writeCache();
      return ok;
    });
  }

  private same<K extends keyof S & string>(name: K, a: Values<S>[K], b: Values<S>[K]): boolean {
    const eq = this.specs[name].codec.equals;
    return eq ? eq(a, b) : a === b;
  }

 // ── localStorage first-paint cache ──────────────────────────────────────
  /** Load the blob (call from setConfig). Accepts the legacy plain "off|tile|text" string. */
  loadCache(legacyStringField?: string): void {
    this.cacheBlob = {};
    this.cacheJson = null;
    const key = this.deps.cacheKey?.();
    if (!key) return;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      if (legacyStringField && (raw === "off" || raw === "tile" || raw === "text")) {
        this.cacheBlob = { [legacyStringField]: raw };
        return;
      }
      const j = JSON.parse(raw) as unknown;
      if (j && typeof j === "object") this.cacheBlob = j as Record<string, unknown>;
    } catch {
      /* storage blocked / bad JSON: use defaults */
    }
  }

  /** Mirror the current committed values into the blob. */
  writeCache(): void {
    const key = this.deps.cacheKey?.();
    if (!key) return;
    const out: Record<string, unknown> = {};
    for (const n of this.names) {
      const sp = this.specs[n];
      if (!sp.cache) continue;
      const v = this.get(n);
      out[sp.cache] = sp.codec.toCache ? sp.codec.toCache(v) : v;
    }
    for (const [prefix, field] of Object.entries(this.deps.cachePrefixes ?? {})) {
      out[field] = Object.fromEntries(this.rawEntries(prefix));
    }
    this.cacheBlob = out;
    const json = JSON.stringify(out);
    if (json === this.cacheJson) return;
    this.cacheJson = json;
    try {
      localStorage.setItem(key, json);
    } catch {
      /* ignore */
    }
  }
}
