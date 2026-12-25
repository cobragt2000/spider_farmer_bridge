// Reloads a page that still runs the cards of an older version.
//
// A page loads the cards once. The companion app and a wall tablet keep that page for days, so
// after an update and a restart they go on with the old cards: a new setting is missing, a new card
// is "Custom element not found". Home Assistant's service worker can do the same to the first visit
// after an update, which it answers with the page it had kept.
//
// While all is well this is one small question to Home Assistant when the page opens and when the
// connection comes back: which version is installed? The running one is in the bundle's own address
// (?v=, ha/frontend.py). No timers, and nothing for a state update to do. Only when the two differ
// does it wait for a quiet moment, check that a reload would bring the new cards, and reload the page.
// If that did not help it tries once more, a minute later; then this browser leaves it at that until
// the next version.
import { DOMAIN, FRONTEND_URL, TAG_SUFFIX } from "./core/variant";
import { OUR_TAGS, findAll } from "./self-heal";
import { deepActive } from "./ui/confirm";

interface Connection {
  sendMessagePromise<T>(msg: Record<string, unknown>): Promise<T>;
  addEventListener(type: "ready", callback: () => void): void;
}
type Page = Window & Record<string, unknown> & {
  /** Home Assistant's own connection, there before any card is. */
  hassConnection?: Promise<{ conn: Connection }>;
  /** Home Assistant sets it while one of its editors holds unsaved changes. */
  isDirtyState?: boolean;
};

const BUNDLE = `${FRONTEND_URL}/spider-farmer-card.js`;
/** Marks the page as looked after; in the storage, the version it was reloaded for. */
const KEY = `sf-cards-reload${TAG_SUFFIX}`;
/** Seconds between two looks, the first and the longest. */
const SOON = 1, LATER = 30;
/** For so many seconds after coming to a view the tap that led there does not count as using it. */
const ARRIVED = 4;
/** How often to ask for the new cards: some seven minutes, for a slow start of Home Assistant. */
const ASKS = 20;
/** Reloads for one version, and the seconds before another one: the first may still show a kept page. */
const RELOADS = 2, AGAIN = 60;

/** A card of ours, or the place of one that the old bundle does not know. */
const CARDS = [...OUR_TAGS, "hui-error-card"].join();
/**
 * Work in a card that a reload would lose: edits to apply or on their way, a question, a stage of a
 * plan, an outlet's settings to copy, the time-lapse settings, leaf readings.
 */
const EDITING = ".save-btn:not([disabled]), [aria-busy=true], .sf-confirm, .pe-name, .oc-panel, .tl-settings, .leaf-cal[open]";
const DIALOG = "dialog[open], ha-dialog[open]";
const FIELD = "textarea, select, input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button])";

const page = (): Page => window as unknown as Page;

/** Version in the address of a bundle, written as it is there. */
export const versionOf = (url: string): string | undefined => /[?&]v=([^&#]+)/.exec(url)?.[1];

/** Nobody is in the middle of something, and a card of ours is on the page (elsewhere the old ones do no harm). */
export function quiet(arrived = false): boolean {
  // Tapped or typed in the last seconds.
  const used = (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive;
  if ((used && !arrived) || page().isDirtyState || document.fullscreenElement) return false;
  // The dashboard is being edited, or a dialog is open (some of them leave no note in the history).
  if (/[?&]edit=/.test(location.search) || (history.state as { dialog?: unknown } | null)?.dialog) return false;
  const at = deepActive();
  if (at?.isContentEditable || at?.matches(FIELD)) return false;
  const cards = findAll(CARDS);
  return cards.length > 0 && !cards.some((c) => c.shadowRoot?.querySelector(EDITING)) && !findAll(DIALOG).length;
}

/**
 * Would a reload bring this version? Not yet while Home Assistant starts. Its service worker answers
 * this question like the reload, maybe with the page it had kept; but being asked, it also gets the
 * new page, for the next look.
 */
async function served(version: string): Promise<boolean> {
  try {
    const res = await fetch(location.href, { cache: "no-store" });
    return res.ok && (await res.text()).includes(`${BUNDLE}?v=${version}`);
  } catch {
    return false;
  }
}

/**
 * How often this page was reloaded for this version. After the last time the whole browser is done
 * with the version; and without storage there is no telling, so it counts as done.
 */
function reloads(version: string): number {
  try {
    if (localStorage.getItem(KEY) === version) return RELOADS;
    const [last, count] = (sessionStorage.getItem(KEY) ?? "").split(" ");
    if (last !== version) return 0;
    const done = Number(count) || RELOADS;
    if (done >= RELOADS) localStorage.setItem(KEY, version);
    return done;
  } catch {
    return RELOADS;
  }
}

function reload(version: string): void {
  try {
    sessionStorage.setItem(KEY, `${version} ${reloads(version) + 1}`);
  } catch {
    return;
  }
  location.reload();
}

/** The page is up to date: the next time counts from the start. */
function settled(): void {
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
}

/** Wait some seconds, or until the user goes to another view or away; true when something happened. */
function pause(seconds: number): Promise<boolean> {
  return new Promise((done) => {
    const end = (happened: boolean) => {
      clearTimeout(timer);
      window.removeEventListener("location-changed", moved);
      document.removeEventListener("visibilitychange", moved);
      done(happened);
    };
    const moved = () => end(true), timer = setTimeout(() => end(false), seconds * 1000);
    window.addEventListener("location-changed", moved);
    document.addEventListener("visibilitychange", moved);
  });
}

/** Bring the page to this version, as soon as it can be. */
async function bring(version: string, wanted: () => boolean): Promise<void> {
  const before = reloads(version);
  if (before >= RELOADS) return;
  if (before) await pause(AGAIN);
  let came = 0;
  const arrived = () => Date.now() - came < ARRIVED * 1000;
  for (let wait = SOON, asks = 0; asks < ASKS && wanted();) {
    if (quiet(arrived())) {
      asks++;
      if (await served(version) && wanted() && quiet(arrived())) return reload(version);
    }
    if (await pause(wait)) {
      came = Date.now();
      wait = SOON;
    } else {
      wait = Math.min(wait * 2, LATER);
    }
  }
}

/**
 * @param url address of this copy of the cards
 * @param first was it the first one on the page? If not, the cards in use are those of an older copy
 */
export function stayCurrent(url: string, first: boolean): void {
  const w = page(), mine = versionOf(url);
  // Not loaded from this Home Assistant with a version (a test, Cast, an address set by hand), or another copy is at it.
  if (!mine || !w.hassConnection || w[KEY] || new URL(url).origin !== location.origin) return;
  w[KEY] = mine;
  let turn = 0;
  const check = async (conn: Connection): Promise<void> => {
    const now = ++turn;
    try {
      const { version } = await conn.sendMessagePromise<{ version?: string }>({ type: "manifest/get", integration: DOMAIN });
      if (version === mine && first) settled();
      else if (version) await bring(version, () => now === turn);
    } catch {
      /* connection lost again: the next "ready" asks anew */
    }
  };
  w.hassConnection.then(({ conn }) => {
    conn.addEventListener("ready", () => void check(conn));
    void check(conn);
  }, () => undefined);
}
