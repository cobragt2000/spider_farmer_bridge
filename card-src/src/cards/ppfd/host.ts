// What the View and Settings tab renderers need from <ppfd-3d-card>.
import type { HomeAssistant } from "../../core/hass";
import type { Placement } from "./model";
import type { PlantMap } from "./plant-map";
import type { PpfdSettings, SliderField } from "./state";

export interface PpfdHost {
  readonly hass?: HomeAssistant;
  readonly settings: PpfdSettings;
  readonly plantMap: PlantMap;

 // display helpers
  fmtSmall(inches: number): string;
  fmtTentDim(feet: number): string;
  tentUnit(): string;
  /** Photoperiod in effect: the light's schedule when it follows the light, else the manual value. */
  effectivePhoto(): number;
  /** Auto-read sources: Spider Farmer lights and Schedule Brightness numbers, sorted. */
  brightOptions(): { id: string; name: string }[];
  friendlyName(id: string): string;
  /** The storage panel's own PPFD sensor when present and reading. */
  panelPpfd(): { eid: string; val: number } | null;
  /** Where the calibration came from, in the current language and units. */
  calRefText(): string;

 // actions
  onSlider(field: SliderField, e: Event): void;
  setPlace(m: Placement): void;
  onTent(which: "tW" | "tL" | "tH", e: Event): void;
  onAuto(e: Event): void;
  onBrightSrc(e: Event): void;
  onCalibrate(): void;
  onCalibrateSensor(): void;
  onCalReset(): void;
  applySettings(): void;
  discardSettings(): void;
}
