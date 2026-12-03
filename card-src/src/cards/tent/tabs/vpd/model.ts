// VPD tab: pure helpers. Bands, plan-stage mapping,
// readings and the custom-band stepper; test/unit/vpd snapshots them.

export type VpdStage = "prop" | "veg" | "flower" | "custom";
export type VpdView = "grid" | "trend";
export type Band = [number, number];

/** VPD phase thresholds (kPa) and the colours between them (ha-vpd-chart look). */
export const VPD_TH = [0.4, 0.8, 1.2, 1.6, 2.0];
export const VPD_COL: [number, number, number][] = [
  [31, 113, 161], [35, 170, 156], [150, 197, 90], [228, 192, 42], [236, 140, 45], [206, 66, 51],
];

/** Saturation vapour pressure in kPa (the formula the VPD tab draws with). */
export const vps = (t: number): number => (610.7 * Math.exp((17.27 * t) / (t + 237.3))) / 1000;

/** Target band of a growth-stage button. */
export function stageBand(stage: VpdStage, custom: Band): Band {
  switch (stage) {
    case "prop": return [0.4, 0.8];
    case "flower": return [1.2, 1.6];
    case "custom": return custom;
    default: return [0.8, 1.2];
  }
}

/** The current plan stage's display name ("" without a plan). */
export function planStageName(stage: Record<string, unknown> | null | undefined): string {
  return String(stage?.name ?? stage?.stageName ?? "");
}

/** Band implied by the current plan stage's name, or null when it names no known phase. */
export function planBand(stage: Record<string, unknown> | null | undefined): Band | null {
  const nm = planStageName(stage).toLowerCase();
  if (!nm) return null;
  if (/seed|clone|prop|germ/.test(nm)) return [0.4, 0.8];
  if (/veg/.test(nm)) return [0.8, 1.2];
  if (/flow|bloom|fruit|dry/.test(nm)) return [1.2, 1.6];
  return null;
}

/** The band in effect: the plan's when it drives the target, else the stage button's. */
export function effectiveBand(planSource: boolean, plan: Band | null, stage: VpdStage, custom: Band): Band {
  if (planSource && plan) return plan;
  return stageBand(stage, custom);
}

export interface VpdReadings {
  /** Air temperature in its display unit. */
  airT: number;
  rh: number;
  isF: boolean;
  unit: string;
  /** Air VPD (kPa). */
  air: number;
  /** Leaf VPD (kPa). */
  leaf: number;
  /** Leaf temperature in the display unit. */
  leafT: number;
}

/**
 * Readings from the panel's air temperature/humidity states and the
 * integration's leaf_vpd sensor (which carries the configured leaf offset); the
 * leaf temperature is recovered by inverting SVP. Without leaf_vpd the legacy
 * fixed −2 °C offset applies. Null when temperature or humidity is missing.
 */
export function computeReadings(
  air: { state: string; unit?: unknown } | undefined,
  rh: { state: string } | undefined,
  leafState: string | undefined,
): VpdReadings | null {
  if (!air || !rh) return null;
  const airT = parseFloat(air.state), hum = parseFloat(rh.state);
  if (!Number.isFinite(airT) || !Number.isFinite(hum)) return null;
  const unit = (typeof air.unit === "string" && air.unit) || "°C";
  const isF = /F/i.test(unit);
  const Tc = isF ? ((airT - 32) * 5) / 9 : airT;
  const vpAir = (vps(Tc) * hum) / 100;
  const leafSensor = leafState !== undefined ? parseFloat(leafState) : NaN;
  let leaf: number, leafC: number;
  if (Number.isFinite(leafSensor)) {
    leaf = leafSensor;
    const u = Math.log((Math.max(0.001, leaf + vpAir) * 1000) / 610.7);
    leafC = (237.3 * u) / (17.27 - u);
  } else {
    leafC = Tc - 2;
    leaf = vps(leafC) - vpAir;
  }
  const leafT = isF ? (leafC * 9) / 5 + 32 : leafC;
  return { airT, rh: hum, isF, unit, air: vps(Tc) - vpAir, leaf, leafT };
}

/** The custom band after one −/+ press on min (idx 0) or max (idx 1): 0.05 steps, 0.2–2.0, ≥ 0.1 apart. */
export function stepCustom(c: Band, dir: -1 | 1, idx: 0 | 1): Band {
  const n: Band = [c[0], c[1]];
  if (idx === 0) n[0] = Math.min(n[1] - 0.1, Math.max(0.2, n[0] + dir * 0.05));
  else n[1] = Math.max(n[0] + 0.1, Math.min(2.0, n[1] + dir * 0.05));
  return [Math.round(n[0] * 100) / 100, Math.round(n[1] * 100) / 100];
}

/** Chip verdict of the air VPD against the band. */
export function bandVerdict(air: number, band: Band): "in" | "above" | "below" {
  if (air >= band[0] && air <= band[1]) return "in";
  return air > band[1] ? "above" : "below";
}
