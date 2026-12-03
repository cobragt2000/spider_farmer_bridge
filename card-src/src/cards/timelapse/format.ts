// Display helpers of the time-lapse card.
import { loc } from "../../core/i18n";

/** "20261120-081500" -> "2026-11-20 08:15:00" (24h) or "2026-11-20 8:15:00 AM" (12h). */
export function fmtStamp(stamp: string | undefined, hour12 = false): string {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(stamp || "");
  if (!m) return stamp || "";
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!hour12) return `${date} ${m[4]}:${m[5]}:${m[6]}`;
  const h = Number(m[4]);
  return `${date} ${((h + 11) % 12) + 1}:${m[5]}:${m[6]} ${h < 12 ? "AM" : "PM"}`;
}

/** 1536 -> "1.5 KB"; 0 -> "". */
export function fmtSize(n: number): string {
  if (!n) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

const INTERVAL_LABELS: Record<number, string> = {
  300: "5 min", 600: "10 min", 900: "15 min", 1800: "30 min", 2700: "45 min", 3600: "1 hr", 86400: "1 day",
};

/** Header interval label: 300 -> "5 min", 7200 -> "2 hr", 45 -> "45s". */
export function fmtInterval(s: unknown): string {
  const n = Number(s) || 0;
  const label = INTERVAL_LABELS[n];
  if (label) return loc(label);
  if (n >= 86400) return loc("{n} day", { n: Math.round(n / 86400) });
  if (n >= 3600) return loc("{n} hr", { n: Math.round(n / 3600) });
  if (n >= 60) return loc("{n} min", { n: Math.round(n / 60) });
  return `${n}s`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local "YYYY-MM-DD HH:MM:SS" of now (overlay preview while editing). */
export function nowStamp(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Local date of a "YYYYMMDD-…" session/frame stamp. */
export function ymdDate(s: string | undefined): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})-/.exec(s || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

/** Grow-day number (1-based calendar days since the session started; the backend's _day_number). */
export function dayNumber(session: string | undefined, frameStamp: string | undefined): number {
  const sd = ymdDate(session);
  if (!sd) return 1;
  const m = /^(\d{4})(\d{2})(\d{2})-/.exec(frameStamp || "");
  const fd = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  const f0 = new Date(fd.getFullYear(), fd.getMonth(), fd.getDate());
  return Math.floor((f0.getTime() - sd.getTime()) / 86400000) + 1;
}

/** Empty-stage text while capturing but before the first frame (live countdown). */
export function waitMsg(nextCapture: string | undefined, hour12 = false): string {
  if (!nextCapture) return loc("Waiting for the first frame…");
  const t = new Date(nextCapture);
  const ms = t.getTime() - Date.now();
  if (ms <= 0) return loc("Capturing…");
  const s = Math.ceil(ms / 1000), m = Math.floor(s / 60), sec = s % 60;
  const h24 = t.getHours(), mm = String(t.getMinutes()).padStart(2, "0");
  const time = hour12 ? `${((h24 + 11) % 12) + 1}:${mm} ${h24 < 12 ? "AM" : "PM"}` : `${String(h24).padStart(2, "0")}:${mm}`;
  const left = m > 0 ? `${m}m ${sec}s` : `${sec}s`;
  return loc("First frame at {time} · in {left}", { time, left });
}
