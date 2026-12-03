// Light schedule / plan / DLI reads shared by the device tile and its summary
//: the plan stage's light block while a plan runs, the
// PPFD or Time Slot window otherwise.

import { PPFD_TARGET_MIN } from "../../../core/constants";
import type { TentContext } from "../context";

/**
 * The active plan stage's light block (light1 / light2), or null when no plan
 * runs. While a plan runs, the light's real PPFD target and schedule live there.
 */
export function planActiveLight(ctx: TentContext, suffix: string): Record<string, unknown> | null {
  const stage = ctx.targets.planStageCurrent();
  if (!stage) return null;
  const v = stage[suffix === "light_2" ? "light2" : "light1"];
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

/**
 * The light's on-schedule [start, stop]: the plan stage's window in PPFD - Plan,
 * else the PPFD schedule in PPFD modes (when set), else the Time Slot schedule.
 */
export function lightSchedule(ctx: TentContext, s: string, mode: string): [string, string] {
  const g = (suffix: string) => ctx.r.liveState(ctx.model.eid("text", suffix));
  if (mode === "PPFD - Plan") {
    const L = planActiveLight(ctx, s);
    if (L && L.ppfd_start && L.ppfd_stop) return [String(L.ppfd_start), String(L.ppfd_stop)];
  }
  let a = g(`${s}_schedule_start`), b = g(`${s}_schedule_stop`);
  if (mode === "PPFD" || mode === "PPFD - Plan") {
    const pa = g(`${s}_ppfd_start`), pb = g(`${s}_ppfd_stop`);
    if (pa && pb && (pa !== "00:00" || pb !== "00:00")) { a = pa; b = pb; }
  }
  return [a, b];
}

/** PPFD target and Daily Light Integral of a light in PPFD mode (target × on-hours × 0.0036). */
export function lightDli(ctx: TentContext, d: { domain: string; suffix: string }): { ppfd: number; dli: number } | null {
  if (d.domain !== "light") return null;
  const s = d.suffix;
  const mode = ctx.staging.modeOf(ctx.model.eid("select", `${s}_mode`));
  if (mode !== "PPFD" && mode !== "PPFD - Plan") return null;
  let ppfd = Number(ctx.r.get(ctx.model.eid("number", `${s}_ppfd_target`))?.state);
  if ((!Number.isFinite(ppfd) || ppfd <= 0) && mode === "PPFD - Plan") {
    const L = planActiveLight(ctx, s);
    if (L) ppfd = Math.max(PPFD_TARGET_MIN, Number(L.ppfd_target) || 0);
  }
  if (!Number.isFinite(ppfd) || ppfd <= 0) return null;
  let [a, b] = lightSchedule(ctx, s, mode);
  if (mode === "PPFD - Plan" && (!/^\d/.test(a) || !/^\d/.test(b))) {
    const L = planActiveLight(ctx, s);
    if (L && L.ppfd_start && L.ppfd_stop) { a = String(L.ppfd_start); b = String(L.ppfd_stop); }
  }
  const am = /^(\d{1,2}):(\d{2})/.exec(a), bm = /^(\d{1,2}):(\d{2})/.exec(b);
  if (!am || !bm) return null;
  const hrs = (((+bm[1] * 60 + +bm[2]) - (+am[1] * 60 + +am[2]) + 1440) % 1440) / 60;
  if (hrs <= 0) return null;
  return { ppfd, dli: ppfd * hrs * 0.0036 };
}
