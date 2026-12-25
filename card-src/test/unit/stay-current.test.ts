// Cards that bring themselves up to date: when an open page is reloaded, when it waits, and that a
// page which is up to date costs one question and nothing more.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stayCurrent, versionOf } from "../../src/stay-current";

const KEY = "sf-cards-reload";
const BUNDLE = "/sf_bridge_frontend/spider-farmer-card.js";
const at = (version: string) => `${location.origin}${BUNDLE}?v=${version}`;
type Win = Window & Record<string, unknown>;
const win = window as unknown as Win;
const flush = () => vi.advanceTimersByTimeAsync(0);
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

/** Home Assistant as the page sees it: its connection, the installed version and the page it serves. */
class Ha {
  asked: Record<string, unknown>[] = [];
  /** Addresses the page has asked for again. */
  pages: string[] = [];
  /** Version of the cards in the page it serves; null while it starts. */
  serves: string | null;
  online = true;
  private ready: (() => void)[] = [];

  constructor(public installed: string) {
    this.serves = installed;
    win.hassConnection = Promise.resolve({
      conn: {
        sendMessagePromise: async (msg: Record<string, unknown>) => {
          this.asked.push(msg);
          if (!this.online) throw new Error("connection lost");
          return { domain: "sf", version: this.installed };
        },
        addEventListener: (type: string, cb: () => void) => { if (type === "ready") this.ready.push(cb); },
      },
    });
    vi.stubGlobal("fetch", async (url: string) => {
      this.pages.push(url);
      if (!this.online) throw new TypeError("Failed to fetch");
      return { ok: this.serves !== null, text: async () => `<script type="module">import("${BUNDLE}?v=${this.serves}");</script>` };
    });
  }

  /** A restart, with another version if one is given; `serves` is the version in the page it serves then. */
  async restart(version = this.installed, serves: string | null = version): Promise<void> {
    this.installed = version;
    this.serves = serves;
    this.ready.forEach((cb) => cb());
    await flush();
  }
}

let reload: ReturnType<typeof vi.spyOn>;
/** A dashboard with one of our cards; `inside` is what the card shows. */
function dashboard(inside = ""): HTMLElement {
  const card = document.createElement("spider-farmer-card");
  card.attachShadow({ mode: "open" }).innerHTML = inside;
  const view = document.createElement("div");
  view.attachShadow({ mode: "open" }).appendChild(card);
  document.body.appendChild(view);
  return card;
}
/** Go to another view, as Home Assistant's own navigation does. */
function go(path: string, state: unknown = null): Promise<unknown> {
  history.replaceState(state, "", path);
  window.dispatchEvent(new Event("location-changed"));
  return flush();
}

let ha: Ha;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
  localStorage.clear();
  sessionStorage.clear();
  delete win[KEY];
  history.replaceState(null, "", "/lovelace/tent");
  reload = vi.spyOn(location, "reload").mockImplementation(() => undefined);
  ha = new Ha("1.0.0");
});
afterEach(async () => {
  // Nothing of this test may still be waiting in the next one.
  ha.online = false;
  await ha.restart();
  window.dispatchEvent(new Event("location-changed"));
  await flush();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const start = async (mine = "1.0.0", first = true) => {
  stayCurrent(at(mine), first);
  await flush();
};

describe("versionOf", () => {
  it("reads the version out of a bundle's address", () => {
    expect(versionOf(at("4.6.0"))).toBe("4.6.0");
    expect(versionOf("http://ha:8123/x.js?hacstag=1&v=4.6.0-beta.2#a")).toBe("4.6.0-beta.2");
    expect(versionOf("http://ha:8123/local/spider-farmer-card.js")).toBeUndefined();
    expect(versionOf("file:///src/index.ts")).toBeUndefined();
  });
});

describe("up to date", () => {
  it("costs one question when the page opens and one when the connection is back, nothing else", async () => {
    dashboard();
    const listen = [vi.spyOn(window, "addEventListener"), vi.spyOn(document, "addEventListener")];
    await start();
    expect(ha.asked).toEqual([{ type: "manifest/get", integration: "sf" }]);
    await ha.restart();
    expect(ha.asked).toHaveLength(2);
    await seconds(24 * 3600);
    expect(ha.asked).toHaveLength(2);
    expect(ha.pages).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    for (const spy of listen) expect(spy).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
    expect(localStorage).toHaveLength(0);
    expect(reload).not.toHaveBeenCalled();
  });

  it("the answer without a version, or an error, changes nothing", async () => {
    dashboard();
    ha.installed = "";
    await start();
    ha.online = false;
    await ha.restart("2.0.0");
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("another version is installed", () => {
  it("reloads the page, once", async () => {
    dashboard();
    await start();
    await ha.restart("2.0.0");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ha.pages).toEqual([location.href]);
    await seconds(3600);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("an older one counts too (the update was taken back)", async () => {
    dashboard();
    await start("2.0.0");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads when an older copy was loaded first, though this one is the installed version", async () => {
    dashboard();
    await start("1.0.0", false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("waits for Home Assistant to serve the new cards, asking less and less", async () => {
    dashboard();
    await start();
    await ha.restart("2.0.0", null);
    const asks: number[] = [];
    for (let s = 0; s < 120; s++) {
      asks.push(ha.pages.length);
      await seconds(1);
    }
    expect([0, 1, 3, 7, 15, 31, 61, 91].map((s) => asks[s])).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(reload).not.toHaveBeenCalled();
    ha.serves = "2.0.0";
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("gives up after some minutes when the new cards never come, until the next restart", async () => {
    dashboard();
    await start();
    await ha.restart("2.0.0", "1.0.0"); // a proxy that keeps old pages
    await seconds(3600);
    expect(ha.pages).toHaveLength(20);
    expect(vi.getTimerCount()).toBe(0);
    ha.serves = "2.0.0";
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
    await ha.restart();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a page the service worker had kept: asks again until the new one is there", async () => {
    // Home Assistant's worker answers with its copy and gets the new page meanwhile.
    let kept = "1.0.0";
    vi.stubGlobal("fetch", async (url: string) => {
      ha.pages.push(url);
      const answer = kept;
      kept = ha.serves!;
      return { ok: true, text: async () => `import("${BUNDLE}?v=${answer}")` };
    });
    dashboard();
    await start();
    await ha.restart("2.0.0");
    expect(ha.pages).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    await seconds(1);
    expect(ha.pages).toHaveLength(2);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a second restart in the middle takes over from the first", async () => {
    dashboard();
    await start();
    await ha.restart("2.0.0", null);
    await seconds(5);
    await ha.restart("3.0.0", null);
    ha.serves = "2.0.0"; // not that one any more
    await seconds(60);
    expect(reload).not.toHaveBeenCalled();
    ha.serves = "3.0.0";
    await seconds(60);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(KEY)).toBe("3.0.0 1");
  });

  it("back to the version of this page: no reload after all", async () => {
    dashboard();
    await start();
    await ha.restart("2.0.0", null);
    await ha.restart("1.0.0");
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("no loop", () => {
  /** The page after a reload: the same storage, a new run of the module. */
  const again = async (mine: string, first = true) => {
    delete win[KEY];
    await start(mine, first);
  };

  it("a reload that did not help is repeated once, a minute later; then never, in this tab or another, until the next version", async () => {
    dashboard();
    await start("1.0.0", false);
    expect(reload).toHaveBeenCalledTimes(1);
    await again("1.0.0", false);
    await seconds(59);
    expect(reload).toHaveBeenCalledTimes(1);
    await seconds(1);
    expect(reload).toHaveBeenCalledTimes(2);
    for (const tab of ["this", "this", "another"]) {
      if (tab === "another") sessionStorage.clear();
      await again("1.0.0", false);
      await seconds(3600);
      expect(vi.getTimerCount(), tab).toBe(0);
    }
    expect(reload).toHaveBeenCalledTimes(2);
    ha = new Ha("2.0.0");
    await again("2.0.0", false);
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it("a reload that helped leaves the way free: for later versions, and for another page kept from before", async () => {
    dashboard();
    for (const [i, v] of ["2.0.0", "3.0.0", "2.0.0", "3.0.0"].entries()) {
      ha = new Ha(v);
      await again(["1.0.0", "2.0.0", "3.0.0", "2.0.0"][i]);
      expect(reload).toHaveBeenCalledTimes(i + 1);
      await again(v);
      await seconds(3600);
      expect(reload).toHaveBeenCalledTimes(i + 1);
      expect([sessionStorage.length, localStorage.length]).toEqual([0, 0]);
    }
    await again("2.0.0"); // the user opens an address of which the old page is still kept
    expect(reload).toHaveBeenCalledTimes(5);
  });

  it("a note nobody can read counts as done", async () => {
    dashboard();
    sessionStorage.setItem(KEY, "2.0.0");
    ha = new Ha("2.0.0");
    await again("1.0.0");
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(["localStorage", "sessionStorage"] as const)("never reloads when %s is blocked", async (name) => {
    vi.stubGlobal(name, new Proxy({}, { get: () => { throw new Error("denied"); } }));
    dashboard();
    await start();
    await ha.restart("2.0.0");
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never reloads when the storage is full", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
    dashboard();
    await start();
    await ha.restart("2.0.0");
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("waits for a quiet moment", () => {
  const outdated = async () => {
    await start();
    await ha.restart("2.0.0");
  };

  it.each([
    ["edits to apply", `<button class="save-btn">Apply</button>`],
    ["edits on their way", `<button class="save-btn" disabled aria-busy="true">Saving…</button>`],
    ["a question", `<div class="sf-confirm"></div>`],
    ["a stage of a plan", `<input class="pe-name">`],
    ["an outlet's settings to copy", `<div class="oc-panel"></div>`],
    ["the time-lapse settings", `<div class="tl-settings"></div>`],
    ["leaf readings", `<details class="leaf-cal" open></details>`],
  ])("%s in the card", async (_, inside) => {
    const card = dashboard(inside);
    dashboard(); // another card, with nothing going on
    await outdated();
    await seconds(600);
    expect(reload).not.toHaveBeenCalled();
    expect(ha.pages).toEqual([]);
    card.shadowRoot!.innerHTML = `<button class="save-btn" disabled aria-busy="false">Apply</button><details class="leaf-cal"></details>`;
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(["<input type=text>", "<input>", "<input type=number>", "<textarea></textarea>", "<select></select>"])("the cursor in %s", async (field) => {
    const card = dashboard(field);
    (card.shadowRoot!.firstElementChild as HTMLElement).focus();
    await outdated();
    await seconds(600);
    expect(reload).not.toHaveBeenCalled();
    (card.shadowRoot!.firstElementChild as HTMLElement).blur();
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(["<button>x</button>", "<input type=range>", "<input type=checkbox>"])("but not for the focus a tap leaves on %s", async (field) => {
    const card = dashboard(field);
    (card.shadowRoot!.firstElementChild as HTMLElement).focus();
    await outdated();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(["dialog", "ha-dialog"])("an open <%s>", async (tag) => {
    dashboard();
    const host = document.createElement("div"), box = document.createElement(tag);
    host.attachShadow({ mode: "open" }).appendChild(box);
    document.body.appendChild(host);
    box.setAttribute("open", "");
    await outdated();
    await seconds(600);
    expect(reload).not.toHaveBeenCalled();
    box.removeAttribute("open"); // Home Assistant leaves the closed one in the page
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a dialog in Home Assistant's history, the dashboard being edited, unsaved work in one of its editors", async () => {
    dashboard();
    await go("/lovelace/tent", { dialog: "ha-more-info-dialog", open: true });
    await outdated();
    await seconds(600);
    await go("/lovelace/tent?edit=1");
    await seconds(600);
    win.isDirtyState = true;
    await go("/lovelace/tent");
    await seconds(600);
    expect(reload).not.toHaveBeenCalled();
    win.isDirtyState = false;
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  /** The browser's own note of a tap or a key in the last seconds. */
  const activation = (isActive: boolean) => {
    const active = { isActive };
    vi.stubGlobal("navigator", new Proxy(navigator, { get: (t, k) => (k === "userActivation" ? active : Reflect.get(t, k)) }));
    return active;
  };

  it("a tap some seconds ago, and full screen", async () => {
    dashboard();
    const active = activation(true);
    const full = (el: Element | null) => Object.defineProperty(document, "fullscreenElement", { value: el, configurable: true });
    full(document.body);
    await outdated();
    await seconds(60);
    active.isActive = false;
    await seconds(60);
    expect(reload).not.toHaveBeenCalled();
    full(null);
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a page without our cards, until the user comes to one: then soon, before anything is begun there", async () => {
    await go("/config/dashboard");
    await outdated();
    await seconds(3600);
    expect(reload).not.toHaveBeenCalled();
    expect(ha.pages).toEqual([]);
    activation(true); // the tap that leads to the dashboard
    await go("/lovelace/tent");
    await seconds(0.5);
    dashboard();
    await seconds(0.5);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("the taps after that count again", async () => {
    await go("/config/dashboard");
    await outdated();
    const active = activation(true);
    await go("/lovelace/tent");
    await seconds(5);
    dashboard();
    await seconds(60);
    expect(reload).not.toHaveBeenCalled();
    active.isActive = false;
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("the place of a card the old copy does not know is reason enough", async () => {
    document.body.appendChild(document.createElement("hui-error-card"));
    await outdated();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("looks once more after the new page has come: the user may have started something", async () => {
    const card = dashboard();
    await start();
    const get = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string) => {
      card.shadowRoot!.innerHTML = `<button class="save-btn">Apply</button>`;
      return get(url);
    });
    await ha.restart("2.0.0");
    await seconds(60);
    expect(reload).not.toHaveBeenCalled();
    card.shadowRoot!.innerHTML = "";
    vi.stubGlobal("fetch", get);
    await seconds(30);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("keeps out of it", () => {
  it.each([
    ["without a version in the address", () => `${location.origin}/local/spider-farmer-card.js`],
    ["from another place (Cast)", () => `https://ha.example${BUNDLE}?v=1.0.0`],
  ])("%s", async (_, url) => {
    dashboard();
    ha.installed = "2.0.0";
    stayCurrent(url(), true);
    await seconds(60);
    expect(ha.asked).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("without Home Assistant around it", async () => {
    dashboard();
    delete win.hassConnection;
    await start();
    expect(win[KEY]).toBeUndefined();
  });

  it("when a login fails", async () => {
    dashboard();
    win.hassConnection = Promise.reject(new Error("invalid auth"));
    await start();
    await seconds(60);
    expect(reload).not.toHaveBeenCalled();
  });

  it("when another copy of the cards is at it already", async () => {
    dashboard();
    await start("1.0.0");
    await start("2.0.0", false);
    expect(ha.asked).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
  });
});
