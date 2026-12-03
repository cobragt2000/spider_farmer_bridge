// Codecs for card_options values. card_options is a flat map of string -> string
// stored by sf.set_card_option; every codec reproduces exactly what the controller
// accepted when reading and what it wrote.
//
// parse returns undefined when the raw value must NOT be adopted (absent or
// invalid) — the next layer (local cache, YAML, default) then applies.

export interface Codec<T> {
  parse(raw: string | undefined): T | undefined;
  serialize(value: T): string;
  /** Read a value from the legacy localStorage blob (sf-colors-<panel>). */
  fromCache?(v: unknown): T | undefined;
  /** Value written into the localStorage blob. */
  toCache?(v: T): unknown;
  equals?(a: T, b: T): boolean;
}

export const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
export const isHex6 = (v: unknown): v is string => typeof v === "string" && HEX6_RE.test(v);

/** "1" / "0" booleans. */
export const bool01: Codec<boolean> = {
  parse: (r) => (r === "1" ? true : r === "0" ? false : undefined),
  serialize: (v) => (v ? "1" : "0"),
  fromCache: (v) => (typeof v === "boolean" ? v : undefined),
  toCache: (v) => v,
};

/** One of a fixed set of strings. */
export function oneOf<T extends string>(values: readonly T[]): Codec<T> {
  const ok = (v: unknown): v is T => typeof v === "string" && (values as readonly string[]).includes(v);
  return {
    parse: (r) => (ok(r) ? r : undefined),
    serialize: (v) => v,
    fromCache: (v) => (ok(v) ? v : undefined),
    toCache: (v) => v,
  };
}

/** "#rrggbb" colour. */
export const hex6: Codec<string> = {
  parse: (r) => (isHex6(r) ? r : undefined),
  serialize: (v) => v,
  fromCache: (v) => (isHex6(v) ? v : undefined),
  toCache: (v) => v,
};

/** "#rrggbb" or "" (= theme default). */
export const hex6OrEmpty: Codec<string> = {
  parse: (r) => (isHex6(r) || r === "" ? r : undefined),
  serialize: (v) => v,
};

/** Any string, including "" (adopted whenever the key exists). */
export const str: Codec<string> = {
  parse: (r) => (typeof r === "string" ? r : undefined),
  serialize: (v) => v,
  fromCache: (v) => (typeof v === "string" ? v : undefined),
  toCache: (v) => v,
};

/** A non-empty string (power_metric: `if (co.power_metric)`). */
export const nonEmptyStr: Codec<string> = {
  parse: (r) => (r ? r : undefined),
  serialize: (v) => v,
};

/** parseInt within [min, max] (card_scale 70–150, tile_cols 2–5). */
export function intRange(min: number, max: number): Codec<number> {
  const ok = (n: number) => Number.isFinite(n) && n >= min && n <= max;
  return {
    parse: (r) => {
      const n = parseInt(r ?? "", 10);
      return ok(n) ? n : undefined;
    },
    serialize: (v) => String(v),
    fromCache: (v) => (typeof v === "number" && ok(v) ? v : undefined),
    toCache: (v) => v,
  };
}

/**
 * `Number(raw) || fallback`. With requireTruthy the key is only adopted when the
 * raw string is non-empty (graph_range, olog_range); without, any present value
 * is adopted (tl_interval).
 */
export function numOr(fallback: number, requireTruthy: boolean): Codec<number> {
  return {
    parse: (r) => {
      if (r === undefined || (requireTruthy && !r)) return undefined;
      return Number(r) || fallback;
    },
    serialize: (v) => String(v),
  };
}

/**
 * Number adopted when present and non-empty (tile_radius, tile_border_w,
 * cooldown_secs). A non-numeric value is ignored.
 */
export const numLoose: Codec<number> = {
  parse: (r) => {
    if (r === undefined || r === "") return undefined;
    const n = Number(r);
    return Number.isFinite(n) ? n : undefined;
  },
  serialize: (v) => String(v),
};

/** Any string, adopted when the key exists — the raw string itself (tl_daily_at). */
export const strAny: Codec<string> = {
  parse: (r) => (r !== undefined ? String(r) : undefined),
  serialize: (v) => v,
};

/** JSON value (smart): adopted when it parses. */
export function json<T>(validate?: (v: unknown) => T | undefined): Codec<T> {
  return {
    parse: (r) => {
      if (typeof r !== "string") return undefined;
      try {
        const v = JSON.parse(r) as unknown;
        return validate ? validate(v) : (v as T);
      } catch {
        return undefined;
      }
    },
    serialize: (v) => JSON.stringify(v),
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  };
}

/** vpd_custom: "[lo, hi]". */
export const numPair: Codec<[number, number]> = {
  ...json<[number, number]>((v) =>
    Array.isArray(v) && v.length === 2 ? [Number(v[0]), Number(v[1])] : undefined),
  parse: (r) => {
    if (!r) return undefined;
    try {
      const v = JSON.parse(r) as unknown;
      return Array.isArray(v) && v.length === 2 ? [Number(v[0]), Number(v[1])] : undefined;
    } catch {
      return undefined;
    }
  },
};

export interface TileOrder {
  params: string[];
  devices: string[];
  outlets: string[];
  all: string[];
}
export const emptyTileOrder = (): TileOrder => ({ params: [], devices: [], outlets: [], all: [] });

/** tile_order: {"params":[…],"devices":[…],"outlets":[…],"all":[…]}. */
export const tileOrder: Codec<TileOrder> = {
  parse: (r) => {
    if (!r) return undefined;
    try {
      const t = JSON.parse(r) as Record<string, unknown> | null;
      if (!t || typeof t !== "object") return undefined;
      const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      return { params: arr(t.params), devices: arr(t.devices), outlets: arr(t.outlets), all: arr(t.all) };
    } catch {
      return undefined;
    }
  },
  serialize: (v) => JSON.stringify({ params: v.params, devices: v.devices, outlets: v.outlets, all: v.all }),
  equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
};

/** hidden_tiles: comma list -> set (as a record of true). */
export const csvSet: Codec<Record<string, boolean>> = {
  parse: (r) => {
    if (r === undefined) return undefined;
    const h: Record<string, boolean> = {};
    for (const id of r.split(",").filter(Boolean)) h[id] = true;
    return h;
  },
  serialize: (v) => Object.keys(v).filter((k) => v[k]).join(","),
  equals: (a, b) =>
    Object.keys(a).filter((k) => a[k]).sort().join(",") === Object.keys(b).filter((k) => b[k]).sort().join(","),
};
