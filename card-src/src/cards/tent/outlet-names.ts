// Outlet and strip display names,
// shared by the Outlets tab and the Outlets Log. Custom names are card_options
// `outlet_name_<slot>_<n>` (shown when custom_outlet_names is on).

import { ids } from "../../core/ids";
import { loc } from "../../core/i18n";
import type { TentContext } from "./context";

/** card_options entries with a dynamic prefix: suffix -> raw (tracks the settings sensor). */
export function optionEntries(ctx: TentContext, prefix: string): Record<string, string> {
  ctx.r.get(ids.alarmSettings(ctx.panel));
  return Object.fromEntries(ctx.options.rawEntries(prefix));
}

/** Custom names: "<slot>_<n>" -> name. */
export function outletNames(ctx: TentContext): Record<string, string> {
  return optionEntries(ctx, "outlet_name_");
}

/** The custom name when enabled and set, else "Outlet N". */
export function outletName(ctx: TentContext, slot: string, n: number): string {
  if (ctx.options.get("customOutletNames")) {
    const nm = outletNames(ctx)[`${slot}_${n}`];
    if (nm && nm.trim()) return nm.trim();
  }
  return loc("Outlet {n}", { n });
}

/** Strip heading: device name, else "S-Station" (station = true) / "<SLOT> Power Strip". */
export function stripLabel(ctx: TentContext, slot: string, station = false): string {
  const dev = ctx.index.slotDeviceName(slot);
  if (dev) return dev;
  return station && slot.startsWith("st") ? loc("S-Station") : loc("{slot} Power Strip", { slot: slot.toUpperCase() });
}
