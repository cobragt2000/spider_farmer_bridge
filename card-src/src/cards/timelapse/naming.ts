// Time-lapse identity. A card's instance id (tl_id) and
// default folder are "Title_camera_interval", so the SAME camera on two cards at
// different rates are separate time-lapses. The slug must stay byte-identical to
// the backend's slug: existing instances are found by it.
// test/unit/timelapse/naming.test.ts snapshots every helper.
import { TIMELAPSE_FOLDER } from "../../core/variant";

const TL_INTERVAL_TAGS: [number, string][] = [
  [300, "5m"], [600, "10m"], [900, "15m"], [1200, "20m"], [1800, "30m"], [3600, "1h"], [86400, "1d"]];

/** 300 -> "5m", 86400 -> "1d", 7200 -> "2h", 45 -> "45s", 0 -> "". */
export function tlIntervalTag(sec: number): string {
  const m = TL_INTERVAL_TAGS.find(([s]) => s === sec);
  if (m) return m[1];
  if (!sec) return "";
  if (sec % 86400 === 0) return `${sec / 86400}d`;
  if (sec % 3600 === 0) return `${sec / 3600}h`;
  if (sec % 60 === 0) return `${sec / 60}m`;
  return `${sec}s`;
}

/** Folder-friendly base name: Title (spaces -> "-"), camera object id, interval tag. */
export function tlBaseName(title: string | undefined, camera: string | undefined, interval: number): string {
  const t = (title || "").trim().replace(/\s+/g, "-");
  const c = (camera || "").replace(/^camera\./, "");
  const tag = tlIntervalTag(Number(interval) || 0);
  return [t, c, tag].filter(Boolean).join("_") || "timelapse";
}

/** Lower-case slug of the base name: the tl_id. */
export function tlIdFor(title: string | undefined, camera: string | undefined, interval: number): string {
  const slug = tlBaseName(title, camera, interval).toLowerCase().replace(/[^a-z0-9]+/g, "_");
 // Trim "_" with a plain scan (the regex /^_+|_+$/ is quadratic on long runs).
  let i = 0, j = slug.length;
  while (i < j && slug.charCodeAt(i) === 95) i++;
  while (j > i && slug.charCodeAt(j - 1) === 95) j--;
  return slug.slice(i, j) || "timelapse";
}

/** The default capture folder of a card config: /media/sf_timelapse/<base name>. */
export function tlDefaultDir(title: string | undefined, camera: string | undefined, interval: unknown): string {
  return `/media/${TIMELAPSE_FOLDER}/` + tlBaseName(title, camera, Number(interval) || 300);
}
