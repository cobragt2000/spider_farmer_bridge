// Holiday decorations: which ones exist and, for "auto", which one a date calls for. Pure.
//
// Fixed dates and Easter are computed. Lunar New Year, Eid al-Fitr and Diwali follow
// calendars that browsers get wrong now and then (the Chinese one is a day off in 2027
// and 2030), so their dates are listed. After the last listed year "auto" simply skips
// them; choosing them by hand always works.

/** In the order of the year. */
export const HOLIDAYS = ["newyear", "lunar", "valentine", "patrick", "easter", "eid", "halloween", "dead", "diwali", "christmas"] as const;
export type Holiday = (typeof HOLIDAYS)[number];
export const DECORS = ["none", "auto", ...HOLIDAYS] as const;
export type Decor = (typeof DECORS)[number];

const LUNAR = [20260217, 20270206, 20280126, 20290213, 20300203, 20310123, 20320211, 20330131, 20340219, 20350208, 20360128, 20370215, 20380204];
const EID = [20260320, 20270309, 20280226, 20290214, 20300204, 20310124, 20320114, 20330103, 20331223, 20341212, 20351201, 20361119, 20371109, 20381029];
const DIWALI = [20261108, 20271029, 20281017, 20291105, 20301026, 20311114, 20321102, 20331022, 20341110, 20351030, 20361018, 20371107, 20381027];

/** Where these are celebrated widely enough to appear on their own. */
const LUNAR_IN = new Set("CN TW HK MO SG MY VN KR ID TH PH".split(" "));
const EID_IN = new Set("SA AE QA KW BH OM YE JO PS LB SY IQ IR EG LY TN DZ MA MR SD SO TR AZ KZ UZ TM KG TJ AF PK BD MV MY BN ID SN ML NE GM GN AL XK BA".split(" "));
/** In these the other "auto" holidays are not customary, except New Year. */
const EID_ONLY = new Set("SA AE QA KW BH OM YE IQ IR LY TN DZ MA MR SD SO AF PK BD MV".split(" "));
const DEAD_IN = new Set("MX GT SV HN NI EC".split(" "));
const DIWALI_IN = new Set("IN NP LK MU FJ GY SR TT SG MY".split(" "));
/** Easter by the Julian calendar. */
const ORTHODOX = new Set("GR CY RO BG RS ME MK MD UA BY RU GE ET ER".split(" "));

const DAY = 864e5;
/** Days since 1970; only whole days are compared, so time zones and summer time do not matter. */
const day = (y: number, m: number, d: number): number => Date.UTC(y, m - 1, d) / DAY;
const listed = (list: readonly number[]): number[] => list.map((n) => day(Math.floor(n / 10000), Math.floor(n / 100) % 100, n % 100));

/** Easter Sunday, as a day number. */
export function easter(y: number, orthodox = false): number {
  if (orthodox) {
    const d = (19 * (y % 19) + 15) % 30, e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7, f = d + e + 114;
    // The Julian date is 13 days behind (until 2099).
    return day(y, Math.floor(f / 31), (f % 31) + 1) + 13;
  }
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return day(y, Math.floor(n / 31), (n % 31) + 1);
}

export interface Season { name: Holiday; from: number; to: number; rank: number }

/** Everything "auto" shows in a year; where two overlap, the higher rank wins. */
export function seasons(y: number, country = ""): Season[] {
  const c = country.toUpperCase(), out: Season[] = [], add = (name: Holiday, from: number, to: number, rank = 1) => { out.push({ name, from, to, rank }); };
  add("newyear", day(y, 12, 31), day(y + 1, 1, 1), 3);
  if (EID_IN.has(c)) for (const d of listed(EID)) add("eid", d, d + 2, 4);
  if (EID_ONLY.has(c)) return out;
  add("christmas", day(y, 12, 1), day(y + 1, 1, ORTHODOX.has(c) ? 7 : 6));
  for (const d of listed(LUNAR)) add("lunar", d - 3, d + 14, LUNAR_IN.has(c) ? 4 : 1);
  add("valentine", day(y, 2, 8), day(y, 2, 14), 2);
  add("patrick", day(y, 3, 14), day(y, 3, 17), 2);
  const e = easter(y, ORTHODOX.has(c));
  add("easter", e - 9, e + 1);
  add("halloween", day(y, 10, 18), day(y, 10, 31));
  if (DEAD_IN.has(c)) add("dead", day(y, 10, 31), day(y, 11, 2), 2);
  if (DIWALI_IN.has(c)) for (const d of listed(DIWALI)) add("diwali", d - 2, d + 2, 3);
  return out;
}

const around = (date: Date, country: string): { today: number; all: Season[] } => {
  const y = date.getFullYear();
  return { today: day(y, date.getMonth() + 1, date.getDate()), all: [...seasons(y - 1, country), ...seasons(y, country), ...seasons(y + 1, country)] };
};

/** What to draw: the chosen holiday, or for "auto" the one of this date ("" = nothing). */
export function decorOn(decor: Decor, date: Date, country = ""): Holiday | "" {
  if (decor === "none") return "";
  if (decor !== "auto") return decor;
  const { today, all } = around(date, country);
  let best: Season | null = null;
  for (const s of all) if (today >= s.from && today <= s.to && (!best || s.rank > best.rank)) best = s;
  return best?.name ?? "";
}

/** The next one "auto" will show and its first day. */
export function decorNext(date: Date, country = ""): { name: Holiday; date: Date } | null {
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate(), now = decorOn("auto", date, country);
  for (let i = 1; i <= 366; i++) {
    const then = new Date(y, m, d + i), name = decorOn("auto", then, country);
    if (name && name !== now) return { name, date: then };
  }
  return null;
}

/** What stands on the floor, the big one first: width, depth and height in cm (drawn in models/festive.ts). */
export const PIECES: Record<Holiday, readonly (readonly [number, number, number])[]> = {
  newyear: [[44, 44, 104], [32, 12, 46]],
  lunar: [[46, 46, 82], [42, 26, 34]],
  valentine: [[42, 42, 98], [24, 28, 34]],
  patrick: [[92, 32, 52], [34, 34, 16]],
  easter: [[24, 28, 46], [27, 27, 26], [35, 35, 13]],
  eid: [[28, 28, 54], [42, 26, 34]],
  halloween: [[54, 36, 46], [26, 26, 27], [27, 27, 50]],
  dead: [[46, 34, 58], [32, 20, 26]],
  diwali: [[30, 30, 60], [52, 52, 6]],
  christmas: [[64, 64, 95], [38, 34, 24], [40, 28, 52]],
};
