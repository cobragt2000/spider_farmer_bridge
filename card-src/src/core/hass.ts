// Typed view of the Home Assistant frontend object the cards receive as `hass`.
// Only the parts the cards use are declared. Attribute values stay loosely typed
// (the integration publishes many shapes); read them through the attr* helpers.

export interface HassAttributes {
  [key: string]: unknown;
  friendly_name?: string;
  unit_of_measurement?: string;
  device_class?: string;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
}

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: HassAttributes;
  last_changed?: string;
  last_updated?: string;
}

/** One row of `hass.entities` (HA's display registry). It carries no unique_id. */
export interface HassEntityRegistryEntry {
  entity_id?: string;
  device_id?: string | null;
  platform?: string;
  translation_key?: string;
  name?: string | null;
  hidden?: boolean;
}

export interface HassDevice {
  id?: string;
  name?: string | null;
  name_by_user?: string | null;
  via_device_id?: string | null;
  model?: string | null;
}

export interface HassConnection {
  sendMessagePromise<T = unknown>(msg: Record<string, unknown>): Promise<T>;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities?: Record<string, HassEntityRegistryEntry>;
  devices?: Record<string, HassDevice>;
  language?: string;
  locale?: { language?: string; time_format?: string };
  config?: { unit_system?: { temperature?: string; length?: string }; time_zone?: string };
  user?: { is_admin?: boolean; name?: string };
  /** The frontend's theme state (dark mode follows the user's profile / system). */
  themes?: { darkMode?: boolean };
  callService(
    domain: string, service: string, data?: Record<string, unknown>,
    target?: Record<string, unknown>, notifyOnError?: boolean, returnResponse?: boolean,
  ): Promise<unknown> | void;
  callWS?<T = unknown>(msg: Record<string, unknown>): Promise<T>;
  connection?: HassConnection;
  formatEntityState?(entity: HassEntity, state?: string): string;
}

export const isUnavailable = (e?: HassEntity): boolean =>
  !!e && (e.state === "unavailable" || e.state === "unknown");

/** Finite number from a state or attribute value, else null. */
export function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function attrNum(e: HassEntity | undefined, key: string): number | null {
  return e ? toNum(e.attributes[key]) : null;
}
export function attrStr(e: HassEntity | undefined, key: string): string | undefined {
  const v = e?.attributes[key];
  return typeof v === "string" ? v : undefined;
}
export function attrArr<T = unknown>(e: HassEntity | undefined, key: string): T[] {
  const v = e?.attributes[key];
  return Array.isArray(v) ? (v as T[]) : [];
}
export function attrObj(e: HassEntity | undefined, key: string): Record<string, unknown> {
  const v = e?.attributes[key];
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/**
 * Read access to one `hass` object that records which entities a render read.
 * The card skips a `hass` update when none of them changed (the
 * `_used`/`shouldUpdate` optimisation, kept as a reusable piece).
 */
export class HassReader {
  private used = new Set<string>();
  private keyCount = -1;
  constructor(private source: () => HomeAssistant | undefined) {}

  get hass(): HomeAssistant | undefined {
    return this.source();
  }
  /** Start a new render: forget the previous dependency set. */
  begin(): void {
    this.used = new Set();
    const h = this.source();
    this.keyCount = h ? Object.keys(h.states).length : -1;
  }
  get(id: string | undefined | null): HassEntity | undefined {
    if (!id) return undefined;
    this.used.add(id);
    return this.source()?.states[id];
  }
  has(id: string | undefined | null): boolean {
    return !!this.get(id);
  }
  state(id: string): string | undefined {
    return this.get(id)?.state;
  }
 /** Live state, "" while unknown/unavailable. */
  liveState(id: string): string {
    const e = this.get(id);
    return e && e.state !== "unknown" && e.state !== "unavailable" ? e.state : "";
  }
  num(id: string): number | null {
    return toNum(this.get(id)?.state);
  }
  /** True when a hass change touched anything the last render read. */
  touched(oldH: HomeAssistant | undefined, newH: HomeAssistant | undefined): boolean {
    if (!oldH || !newH) return true;
    if (this.used.size === 0) return true;
    if (oldH.locale !== newH.locale || oldH.language !== newH.language) return true;
 // Entities appearing or disappearing change discovery (tabs, probes, outlets).
    if (Object.keys(newH.states).length !== this.keyCount) return true;
    for (const id of this.used) if (oldH.states[id] !== newH.states[id]) return true;
    return false;
  }
  usedCount(): number {
    return this.used.size;
  }
}

/** HA language of the user (profile setting, else server language). */
export function hassLanguage(h: { locale?: { language?: string }; language?: string } | undefined): string {
  return String(h?.locale?.language || h?.language || "en").toLowerCase();
}
