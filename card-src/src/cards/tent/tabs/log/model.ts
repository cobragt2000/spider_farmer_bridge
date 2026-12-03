// Log tab: pure helpers. Alarm events come from the
// `events` attribute of sensor.<slot>_alarms (backend decode_alarm_entry:
// {id, epoch, time, devType, device, alarmType, alarm}).

export interface AlarmEvent {
  id?: unknown;
  epoch?: number;
  time?: string;
  devType?: unknown;
  device?: string | null;
  alarmType?: number | null;
  alarm?: string | null;
  [k: string]: unknown;
}

export interface LogSource {
  slot: string;
  name: string;
  events: unknown;
}

export interface LogRow extends AlarmEvent {
  /** Device name of the source sensor. */
  _src: string;
}

export interface LogFilter {
  /** YYYY-MM-DD (local). */
  date: string;
  /** Slot or "all". */
  dev: string;
  /** Event device name or "all". */
  type: string;
}

/** Local calendar date as YYYY-MM-DD (recomputed per render, so the view rolls over at midnight). */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Milliseconds until the next local midnight. */
export function msUntilMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * Events of the chosen device(s) on the chosen day, newest first, without
 * rows that read identically at the same second (one physical device can
 * report as two alarm modules, e.g. the 4-in-1 Sensor as devType 17 + 18),
 * at most 50. `types` = every event device name of the chosen device(s), sorted.
 */
export function filterLog(sources: LogSource[], f: LogFilter): { rows: LogRow[]; types: string[] } {
  const all: LogRow[] = [];
  for (const src of sources) {
    if (f.dev !== "all" && f.dev !== src.slot) continue;
    if (Array.isArray(src.events)) {
      for (const e of src.events as AlarmEvent[]) all.push({ ...e, _src: src.name });
    }
  }
  const types = [...new Set(all.map((e) => e.device).filter((d): d is string => !!d))].sort();
  const dayStart = new Date(`${f.date}T00:00:00`).getTime() / 1000;
  const dayEnd = new Date(`${f.date}T23:59:59.999`).getTime() / 1000;
  const seen = new Set<string>();
  const rows = all
    .filter((e) => (e.epoch || 0) >= dayStart && (e.epoch || 0) <= dayEnd && (f.type === "all" || e.device === f.type))
    .sort((a, b) => (b.epoch || 0) - (a.epoch || 0))
    .filter((e) => {
      const key = `${e.epoch}|${e._src}|${e.device || `Device ${e.devType}`}|${e.alarm || ""}|${e.alarmType || 0}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 50);
  return { rows, types };
}

/** Event time in the browser's locale ("" when it cannot be formatted). */
export function formatEpoch(epoch: number): string {
  try {
    return new Date(epoch * 1000).toLocaleString(undefined, {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  } catch {
    return "";
  }
}
