// What the Overview's sub-modules (params, soil, graphs, AI tile) see of the
// tab: the context, the tab's open/closed state and the shared graph helper.
import type { TentContext } from "../../context";
import type { SoilMetric } from "../../model";
import type { Graphs } from "./graph";
import type { TrendRecorder } from "./trend";

/** Which expansion is open. */
export interface OverviewState {
  /** Param tile whose history graph is open ("temperature", "power" …). */
  paramOpen: string | null;
  /** Soil-average tile whose per-probe breakdown is open. */
  soilOpen: SoilMetric | null;
  /** Soil-average tile whose multi-line probe graph is open. */
  soilGraphOpen: SoilMetric | null;
  /** "All Soil Stats" table open. */
  soilAllOpen: boolean;
  /** Per-sensor tile graph: "soil1" (sensor mode) or "soil1:temperature" (split mode). */
  soilTileGraph: string | null;
  /** Metric picked in a sensor-mode probe graph. */
  soilTileMetric: SoilMetric;
  /** Climate AI tile expanded. */
  aiTileOpen: boolean;
}

export interface OverviewView {
  readonly ctx: TentContext;
  readonly st: OverviewState;
  readonly graphs: Graphs;
  readonly trends: TrendRecorder;
  /** Rearrange mode: tile actions are inert. */
  readonly reorderMode: boolean;
  /** Change one state field and re-render. */
  set<K extends keyof OverviewState>(key: K, value: OverviewState[K]): void;
  toggleParamGraph(suffix: string): void;
  toggleSoilGraph(metric: SoilMetric): void;
  toggleSoilTileGraph(key: string): void;
}
