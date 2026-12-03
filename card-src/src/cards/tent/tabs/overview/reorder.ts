// Rearrange mode of the Overview: a draft of
// the tile order and hidden set, pointer drag within a section, the eye toggle,
// the Hidden tray and the Reset / Apply / Discard bar. Apply writes tile_order
// then hidden_tiles (set_card_option).
//
// Added: keyboard rearranging — a focused tile moves with the arrow keys
//.
import { html, nothing } from "lit";
import type { TileOrder } from "../../../../core/settings/codecs";
import { loc } from "../../../../core/i18n";
import { commitBar } from "../../../../ui/commit-bar";
import type { TileItem } from "../../api";
import type { TentContext } from "../../context";
import { moveId, orderDirty, type Sec } from "./order";

const isSec = (s: string): s is Sec => s === "params" || s === "devices" || s === "outlets" || s === "all";
/** A tile expansion that renders something (undefined / nothing do not). */
export const hasPop = (pop: unknown): boolean => !!pop && pop !== nothing;

export class Reorder {
  active = false;
  /** Working copy of the order (all present ids per section). */
  draft: TileOrder | null = null;
  /** The order showing on entry (Apply is enabled once the draft differs). */
  base: TileOrder | null = null;
  hiddenDraft: Record<string, boolean> | null = null;
  dragId: string | null = null;
  private dragSec = "";
  /** Tile to re-focus after a keyboard move. */
  private focusId: string | null = null;

  constructor(private readonly ctx: TentContext, private readonly natural: () => TileOrder) {}

  enter(eff: TileOrder): void {
    this.draft = { ...eff };
    this.base = { ...eff };
    this.hiddenDraft = { ...this.ctx.options.get("hiddenTiles") };
    this.active = true;
    this.ctx.requestUpdate();
  }

  /** Leave rearrange mode; apply = save tile_order and hidden_tiles. */
  exit(apply: boolean): void {
 // Card settings not loaded yet (controller offline): stay in rearrange mode with the draft.
    if (apply && (this.draft || this.hiddenDraft) && !this.ctx.options.writable()) return;
    if (apply && this.draft) void this.ctx.options.set("tileOrder", { ...this.draft });
    if (apply && this.hiddenDraft) void this.ctx.options.set("hiddenTiles", { ...this.hiddenDraft });
    this.active = false;
    this.draft = null;
    this.base = null;
    this.hiddenDraft = null;
    this.dragId = null;
    this.dragSec = "";
    this.ctx.requestUpdate();
  }

  /** The order in effect for a section: the draft while rearranging, else the saved one. */
  order(sec: Sec): string[] {
    return this.active && this.draft ? this.draft[sec] : this.ctx.options.get("tileOrder")[sec];
  }
  effHidden(): Record<string, boolean> {
    return this.active && this.hiddenDraft ? this.hiddenDraft : this.ctx.options.get("hiddenTiles");
  }
  isHidden(id: string): boolean {
    return !!this.effHidden()[id];
  }
  toggleHide(id: string): void {
    if (!this.active) return;
    const d = { ...(this.hiddenDraft ?? {}) };
    if (d[id]) delete d[id];
    else d[id] = true;
    this.hiddenDraft = d;
    this.ctx.requestUpdate();
  }
  /** Back to the card's default (natural) order; Apply then saves it. */
  resetOrder(): void {
    const nat = this.natural();
    this.draft = { params: nat.params, devices: nat.devices, outlets: nat.outlets, all: nat.all };
    this.ctx.requestUpdate();
  }
  dirty(): boolean {
    return orderDirty(this.draft, this.base, this.hiddenDraft, this.ctx.options.get("hiddenTiles"));
  }
  /** Move dragId to where targetId sits, within one section's draft list. */
  move(sec: Sec, dragId: string, targetId: string): void {
    if (!this.draft) return;
    const next = moveId(this.draft[sec], dragId, targetId);
    if (!next) return;
    this.draft = { ...this.draft, [sec]: next };
    this.ctx.requestUpdate();
  }

 // ── pointer drag (mouse + touch, no HTML5 DnD) ───────────────────────────
  private readonly onDown = (e: PointerEvent) => {
    const wrap = (e.target as HTMLElement | null)?.closest?.(".rwrap") as HTMLElement | null;
    if (!wrap) return;
    this.dragId = wrap.dataset.tid || null;
    this.dragSec = wrap.dataset.sec || "";
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ok */ }
    e.preventDefault();
    this.ctx.requestUpdate();
  };
  private readonly onMove = (e: PointerEvent) => {
    if (!this.dragId) return;
    e.preventDefault();
    const root = this.ctx.host.shadowRoot as unknown as { elementFromPoint?: (x: number, y: number) => Element | null } | null;
    const el = root?.elementFromPoint?.(e.clientX, e.clientY) as HTMLElement | null | undefined;
    const over = el?.closest?.(".rwrap") as HTMLElement | null | undefined;
    if (!over) return;
    const sec = over.dataset.sec || "", tid = over.dataset.tid || "";
    if (sec !== this.dragSec || !tid || tid === this.dragId || !isSec(sec)) return;
    this.move(sec, this.dragId, tid);
  };
  private readonly onUp = () => {
    if (this.dragId === null) return;
    this.dragId = null;
    this.ctx.requestUpdate();
  };

  /** Arrow keys on a focused tile: swap places with the previous / next visible tile. */
  private onKey(e: KeyboardEvent, sec: Sec, tiles: TileItem[], id: string): void {
    if (e.target !== e.currentTarget) return;
    const delta = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1
      : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    const i = tiles.findIndex((t) => t.id === id);
    const target = tiles[i + delta];
    if (i < 0 || !target) return;
    this.focusId = id;
    this.move(sec, id, target.id);
  }

  /** After a render: keep keyboard focus on the tile that moved. */
  restoreFocus(): void {
    if (!this.focusId) return;
    const id = this.focusId;
    this.focusId = null;
    const el = [...(this.ctx.host.shadowRoot?.querySelectorAll<HTMLElement>(".rwrap[data-tid]") ?? [])]
      .find((w) => w.dataset.tid === id);
    el?.focus();
  }

 // ── rendering ────────────────────────────────────────────────────────────
  hideBtn(id: string, hidden: boolean): unknown {
    const label = hidden ? loc("Show tile") : loc("Hide tile");
    return html`<button class="rhide" title=${label} aria-label=${label}
      @pointerdown=${(e: Event) => e.stopPropagation()}
      @click=${(e: Event) => { e.stopPropagation(); this.toggleHide(id); }}>
      <ha-icon icon=${hidden ? "mdi:eye-off-outline" : "mdi:eye-outline"}></ha-icon>
    </button>`;
  }

  /** One tile grid: plain tiles (+ expansions), or drag wrappers while rearranging. */
  renderGrid(sec: Sec, tiles: TileItem[]): unknown {
    const ug = sec === "all" ? " ugrid" : "";
    if (!this.active) {
      return html`<div class="grid${ug}">${tiles.map((t) => html`
        ${t.full ? html`<div class="rspan">${t.tpl}</div>` : t.tpl}
        ${hasPop(t.pop) ? html`<div class="rspan tile-exp">${t.pop}</div>` : nothing}`)}</div>`;
    }
    return html`<div class="grid rgrid${ug}"
        @pointerdown=${this.onDown} @pointermove=${this.onMove}
        @pointerup=${this.onUp} @pointercancel=${this.onUp}>
        ${tiles.map((t) => html`
          <div class="rwrap ${this.dragId === t.id ? "dragging" : ""} ${t.full ? "rfull" : ""}"
            data-sec=${sec} data-tid=${t.id} tabindex="0"
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
            @keydown=${(e: KeyboardEvent) => this.onKey(e, sec, tiles, t.id)}>
            <div class="rhandle"><ha-icon icon="mdi:drag"></ha-icon></div>
            ${this.hideBtn(t.id, false)}
            ${t.tpl}
          </div>`)}
      </div>`;
  }

  /** Hidden tiles collected at the bottom of rearrange mode, each with its eye to restore it. */
  renderTray(all: TileItem[]): unknown {
    if (!this.active) return nothing;
    const hid = this.effHidden();
    const hidden = all.filter((t) => hid[t.id]);
    return html`<div class="hidden-tray">
      <div class="section-label">${loc("Hidden tiles")}</div>
      ${hidden.length
        ? html`<div class="grid">${hidden.map((t) => html`
            <div class="rwrap rhidden">${this.hideBtn(t.id, true)}${t.tpl}</div>`)}</div>`
        : html`<div class="ht-note">${loc("Tap the eye icon on any tile above to hide it here.")}</div>`}
    </div>`;
  }

  renderBar(): unknown {
    return html`<div class="reorder-bar">
      <div class="reorder-note">
        <ha-icon icon="mdi:drag-variant"></ha-icon>
        <span>${loc("Drag to rearrange; tap the eye to hide a tile. Changes save on Apply.")}</span>
      </div>
      <button class="reorder-reset" @click=${() => this.resetOrder()}>${loc("Reset order")}</button>
      ${commitBar(this.ctx.accent(), this.dirty(), () => this.exit(true), () => this.exit(false), "apply-bar")}
    </div>`;
  }
}
