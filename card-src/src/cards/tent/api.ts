// Interfaces between the tent card's modules. Each module gets the TentContext;
// cross-module calls go through these narrow APIs (wired by card.ts), never
// through another module's internals.

/** One Overview tile with a stable id (ordering / hiding) and its expansion. */
export interface TileItem {
  id: string;
  tpl: unknown;
  /** Spans the whole grid width (quick rows in the unified layout). */
  full?: boolean;
  /** Expansion (graph / controls) rendered full-width under the tile. */
  pop?: unknown;
}

/** Lifecycle hooks every module may implement (all optional). */
export interface TentModule {
  /** Before each render; hassChanged = a new hass arrived (confirm optimistic state …). */
  willUpdate?(hassChanged: boolean): void;
  /** After each render (canvas drawing, timers). */
  updated?(): void;
  /** The user switched to another tab: drop this module's staged edits. */
  onTabLeave?(): void;
  /** setConfig ran (panel may have changed): reset per-panel state. */
  onConfig?(): void;
  connected?(): void;
  disconnected?(): void;
}

export interface TabModule extends TentModule {
  render(): unknown;
}

/** Overview tab (tiles, graphs, soil, energy, AI tile, rearrange). */
export interface OverviewApi {
  /** Settings → Layout → "Rearrange / Hide Tiles": opens Overview in rearrange mode. */
  enterReorder(): void;
  readonly reorderMode: boolean;
  /** Energy Usage section (label + tile + its open graph); the outlet-only Outlets tab shows it. */
  renderEnergySection(): unknown;
  /** Single-line history graph for any sensor (device level graphs use it). `label` is display text, already translated. */
  renderSensorGraph(src: { eid: string; label: string; onClose: () => void }): unknown;
}

/** Device tiles (lights, fan, blower, heater, humidifier, dehumidifier). */
export interface DevicesApi {
  /** Overview device tiles in natural order, each with its open pop. */
  tileItems(): TileItem[];
  /** Device quick-toggle row; force = show regardless of the device_quick setting. */
  renderQuickRow(force?: boolean): unknown;
  /** Dehumidifier cooldown overlay for an outlet tile (or nothing). */
  outletCooldownPill(slot: string, n: number): unknown;
}

/** Outlet tiles (Outlets tab, also on Overview). */
export interface OutletsApi {
  /** All outlet tiles of the card's strips, id "<slot>:<n>", with the open pop. */
  tileItems(): TileItem[];
  /** One strip's quick-toggle row; force = show regardless of the outlet_quick setting. */
  renderQuickRow(slot: string, force?: boolean): unknown;
}
