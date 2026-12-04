// Shapes of the time-lapse card: YAML config, status sensor attributes, the
// websocket replies and the ⚙ settings draft (= the sf.timelapse_configure fields).

export interface TimelapseConfig {
  type?: string;
  camera?: string;
  title?: string;
  /** Seconds between snapshots (editor default 300). */
  interval?: number | string;
  /** "HH:MM" for interval 86400. */
  daily_at?: string;
  storage_dir?: string;
  /** Instance id; derived from title/camera/interval when absent. */
  tl_id?: string;
  /** Playback and export frames per second. */
  fps?: number | string;
  /** Legacy: explicit status sensor. */
  entity?: string;
  /** Passed to timelapse_configure on Apply. */
  name?: string;
  /** Set by the tent card when embedded (unused here). */
  panel?: string;
  [key: string]: unknown;
}

/** Attributes of sensor.sf_timelapse_* (the backend's status()). Values arrive loosely typed. */
export interface TlStatusAttrs {
  tl_id?: unknown;
  name?: string;
  label?: string;
  camera?: string;
  capturing?: unknown;
  interval_s?: unknown;
  frame_count?: number;
  session?: string;
  export_running?: unknown;
  last_export?: unknown;
  last_export_error?: unknown;
  next_capture?: string;
  retention_days?: unknown;
  overlay?: unknown;
  overlay_burn?: unknown;
  overlay_panel?: string;
  overlay_fields?: unknown;
  overlay_color?: string;
  overlay_font?: unknown;
  overlay_grouped?: unknown;
  overlay_pos?: unknown;
  overlay_orient?: string;
  overlay_labels?: unknown;
  align?: unknown;
  daily_at?: string;
  capture_window?: string;
  window_open?: unknown;
}

export interface TlFrame {
  name: string;
  stamp: string;
  url: string;
  /** Env readings stored with the frame ({temp: "24.6°C", …}). */
  data?: Record<string, unknown>;
}

export interface TlSession { session: string; bytes?: number }
export interface SessionsReply { sessions?: TlSession[]; status?: { session?: string } }
export interface FramesReply { frames?: TlFrame[] }
export interface ExportUrlReply { url?: string }

export interface TlInstance {
  tl_id: string;
  label?: string;
  camera?: string;
  name?: string;
  status?: { frame_count?: number };
}
export interface ListReply { instances?: TlInstance[] }

export type OverlayPos = Record<string, unknown>;

/** The ⚙ draft; every key is sent to sf.timelapse_configure on Apply. */
export interface TlDraft {
  interval: number;
  retention: number;
  enabled: boolean;
  overlay: boolean;
  overlay_burn: boolean;
  overlay_panel: string;
  overlay_fields: string[];
  overlay_color: string;
  overlay_font: number;
  overlay_grouped: boolean;
  overlay_pos: OverlayPos;
  overlay_orient: "h" | "v";
  overlay_labels: boolean;
  align: boolean;
  daily_at: string;
  capture_window: "all" | "day" | "night";
}

/** What the overlay reads (the draft while editing, else the status attributes). */
export interface OverlaySource {
  overlay_fields?: unknown;
  overlay_panel?: string;
  overlay_labels?: unknown;
  overlay_pos?: unknown;
  overlay_grouped?: unknown;
  overlay_orient?: string;
  overlay_font?: unknown;
  overlay_color?: string;
}
