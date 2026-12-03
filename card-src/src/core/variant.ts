// Names a second copy of the integration (a parallel-test variant, docs/PARALLEL-TEST.md)
// must not share with the original. The values below are the default build's, i.e. the
// external contract (tags, service domain, entity ids, frontend URL). A variant is built by
// scripts/build_variant.py, which hands rollup SF_VARIANT={"DOMAIN": "sf_neu",...};
// rollup.config.js then rewrites the literals of this module, by constant name. Tests and the
// default build see these defaults. Keep every value a plain string literal.

/** Service domain (`sf.set_card_option`) and websocket prefix (`sf/timelapse/list`). */
export const DOMAIN = "sf";
/** Entity object ids: `sf_<slot>_<suffix>` (see ids.ts). */
export const ENTITY_PREFIX = "sf";
/** Appended to every custom element tag and card type (`spider-farmer-card` + suffix). */
export const TAG_SUFFIX = "";
/** The integration's static route and three.js beside the bundle. */
export const FRONTEND_URL = "/sf_bridge_frontend";
export const THREE_URL = "/sf_bridge_frontend/three.min.js";
/** Default time-lapse capture folder name (`/media/sf_timelapse`). */
export const TIMELAPSE_FOLDER = "sf_timelapse";
/** Prefix of this bundle's own localStorage keys, so two bundles never share a cache. */
export const STORAGE_PREFIX = "";
/** Appended to the card-picker names, so the two bundles' cards can be told apart. */
export const PICKER_LABEL = "";
/** Prefix for this bundle's server card_options keys. A dev build namespaces them (e.g. "dev_")
 * so it never overwrites the production card's settings; "" (default build) is a no-op. */
export const CARD_OPT_PREFIX = "";

/** A custom element tag / card type of this bundle. */
export const tag = (name: string): string => name + TAG_SUFFIX;

/** A websocket command type of this integration (`sf/timelapse/list`). */
export const wsType = (command: string): string => `${DOMAIN}/${command}`;

/** The server card_options key this bundle writes (a dev build namespaces it under CARD_OPT_PREFIX). */
export const cardOptKey = (key: string): string => CARD_OPT_PREFIX + key;

/** card_options as this bundle reads them. The default build returns them unchanged. A dev build
 * inherits the shared (prod + backend-written) values and lets its own CARD_OPT_PREFIX-prefixed
 * keys override, so dev reflects prod's current settings yet its writes never touch prod's keys. */
export function cardOptView<T>(co: Record<string, T> | undefined): Record<string, T> | undefined {
  const prefix: string = CARD_OPT_PREFIX;   // widened: the build swaps the "" literal for a variant
  if (!co || !prefix) return co;
  const out: Record<string, T> = { ...co };
  for (const k in co) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = co[k];
  return out;
}
