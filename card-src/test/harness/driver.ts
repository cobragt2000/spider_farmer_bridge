// DOM driver for the card:
// it only uses rendered markup (class names and visible English text).
import { vi } from "vitest";
import type { HassEntity } from "../../src/core/hass";
import type { FakeHass } from "./fake-hass";

export interface CardEl extends HTMLElement {
  hass?: unknown;
  setConfig(c: Record<string, unknown>): void;
  updateComplete: Promise<boolean>;
}

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

export class Driver {
  /** States replaced by unavailable(), for available(). */
  private readonly saved = new Map<string, HassEntity>();
  /** How many recorded calls echoCardOptions() has already applied. */
  private echoed = 0;

  constructor(readonly el: CardEl, public hass: FakeHass) {}

  get root(): ShadowRoot {
    return this.el.shadowRoot as ShadowRoot;
  }

  /** Let Lit render, run timers due within `ms`, and settle promises. */
  async settle(ms = 0): Promise<void> {
    await this.el.updateComplete;
    // Advance exactly `ms` (in whole-millisecond steps so no fraction is lost),
    // letting renders and promises run in between.
    if (ms && vi.isFakeTimers()) {
      const step = Math.max(1, Math.floor(ms / 3));
      let left = ms;
      while (left > 0) {
        const n = Math.min(step, left);
        await vi.advanceTimersByTimeAsync(n);
        left -= n;
        await this.el.updateComplete;
      }
    }
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      await this.el.updateComplete;
    }
  }

  setHass(h: FakeHass): Promise<void> {
    this.hass = h;
    this.el.hass = h;
    return this.settle();
  }

  // ── hass changing over time (controller offline, HA echoing writes) ─────
  /**
   * The entities go unavailable the way HA publishes it: state "unavailable",
   * only friendly_name kept (extra_state_attributes such as card_options are
   * dropped). For an alarm_settings sensor this is the controller going offline.
   */
  async unavailable(...ids: string[]): Promise<void> {
    const patch: Record<string, HassEntity> = {};
    for (const id of ids) {
      const e = this.hass.states[id];
      if (!e) throw new Error(`unavailable(): no entity ${id}`);
      if (!this.saved.has(id)) this.saved.set(id, e);
      const name = e.attributes.friendly_name;
      patch[id] = { ...e, state: "unavailable", attributes: name === undefined ? {} : { friendly_name: name } };
    }
    await this.setHass(this.hass.with(patch));
  }
  /** Entities made unavailable() come back with their previous state and attributes. */
  async available(...ids: string[]): Promise<void> {
    const patch: Record<string, HassEntity> = {};
    for (const id of ids.length ? ids : [...this.saved.keys()]) {
      const e = this.saved.get(id);
      if (!e) throw new Error(`available(): ${id} was not made unavailable`);
      this.saved.delete(id);
      patch[id] = { ...e, attributes: { ...e.attributes } };
    }
    await this.setHass(this.hass.with(patch));
  }
  /**
   * HA echoes the sf.set_card_option writes recorded since the last echo: the
   * values appear in the sensor's card_options (a new state object, as HA
   * publishes it). The fake hass never does this on its own.
   */
  async echoCardOptions(): Promise<void> {
    const patch: Record<string, HassEntity> = {};
    for (const [dom, svc, data] of this.hass.calls.slice(this.echoed)) {
      if (dom !== "sf" || svc !== "set_card_option") continue;
      const id = String(data.entity_id);
      const cur = patch[id] ?? this.hass.states[id];
      if (!cur) continue;
      const co = (cur.attributes.card_options ?? {}) as Record<string, unknown>;
      patch[id] = { ...cur, attributes: { ...cur.attributes, card_options: { ...co, [String(data.key)]: data.value } } };
    }
    this.echoed = this.hass.calls.length;
    if (Object.keys(patch).length) await this.setHass(this.hass.with(patch));
  }
  /**
   * HA detaches the card and attaches it again (dashboard view switch and back,
   * masonry re-layout), optionally `awayMs` later.
   */
  async reattach(awayMs = 0): Promise<void> {
    const parent = this.el.parentNode ?? document.body;
    this.el.remove();
    await this.settle(awayMs);
    parent.appendChild(this.el);
    await this.settle();
  }

  all(sel: string, root: ParentNode = this.root): Element[] {
    return [...root.querySelectorAll(sel)];
  }
  /** First element matching `sel` whose normalised text equals (or starts with) `label`. */
  find(sel: string, label: string, opts: { prefix?: boolean; root?: ParentNode } = {}): HTMLElement {
    const hit = this.all(sel, opts.root).find((e) => (opts.prefix ? text(e).startsWith(label) : text(e) === label));
    if (!hit) throw new Error(`no ${sel} with text "${label}" (have: ${this.all(sel, opts.root).map(text).join(" | ")})`);
    return hit as HTMLElement;
  }
  has(sel: string, label?: string): boolean {
    return this.all(sel).some((e) => label === undefined || text(e) === label);
  }
  texts(sel: string): string[] {
    return this.all(sel).map(text);
  }

  async click(el: Element): Promise<void> {
    (el as HTMLElement).click();
    await this.settle();
  }
  async tab(label: string): Promise<void> {
    await this.click(this.find(".tab", label));
  }
  /** Open a collapsible Settings section by its label. */
  async section(label: string): Promise<void> {
    await this.click(this.find(".set-collapse-h", label));
  }
  /** The toggle button in the .toggle-row whose label is `label`. */
  toggleIn(label: string): HTMLElement {
    const row = this.all(".toggle-row").find((r) => text(r.querySelector("span")) === label);
    if (!row) throw new Error(`no toggle row "${label}"`);
    const btn = row.querySelector("button.toggle");
    if (!btn) throw new Error(`row "${label}" has no toggle`);
    return btn as HTMLElement;
  }
  async toggle(label: string): Promise<void> {
    await this.click(this.toggleIn(label));
  }
  /** A .seg button by its text, optionally inside the n-th .seg-row. */
  async seg(label: string, rowIndex?: number): Promise<void> {
    const root = rowIndex === undefined ? this.root : (this.all(".seg-row")[rowIndex] as ParentNode);
    await this.click(this.find(".seg", label, { root }));
  }
  async apply(): Promise<void> {
    const btns = this.all(".save-btn").filter((b) => !(b as HTMLButtonElement).disabled);
    if (!btns.length) throw new Error("no enabled Apply button");
    await this.click(btns[btns.length - 1]);
  }
  /**
   * Accept a confirmation: the card shows an in-card dialog (.sf-confirm-ok),
   * so click its OK button.
   * Searches nested shadow roots (embedded cards).
   */
  async confirmYes(): Promise<void> {
    const find = (root: ParentNode): HTMLElement | null => {
      const hit = root.querySelector(".sf-confirm-ok") as HTMLElement | null;
      if (hit) return hit;
      for (const el of root.querySelectorAll("*")) {
        const sr = (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
        const h = sr ? find(sr) : null;
        if (h) return h;
      }
      return null;
    };
    await this.settle();
    const ok = find(this.root);
    if (ok) await this.click(ok);
  }
  /** Set a <select>/<input> value and fire change (and input). */
  async change(el: Element, value: string, events: string[] = ["input", "change"]): Promise<void> {
    (el as HTMLInputElement).value = value;
    for (const ev of events) el.dispatchEvent(new Event(ev, { bubbles: true, composed: true }));
    await this.settle();
  }
}

/** Create, configure and attach a card; returns its driver. */
export async function mount(tag: string, config: Record<string, unknown>, hass: FakeHass): Promise<Driver> {
  const el = document.createElement(tag) as CardEl;
  el.setConfig(config);
  el.hass = hass;
  document.body.appendChild(el);
  const d = new Driver(el, hass);
  await d.settle();
  return d;
}

export function unmountAll(): void {
  document.body.innerHTML = "";
}
