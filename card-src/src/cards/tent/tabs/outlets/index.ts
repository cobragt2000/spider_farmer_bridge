// Outlets tab: per strip a heading with the operating
// mode / status LED pills, the quick row and the outlet tiles, each opening its
// pop as a full-width row right under it. Outlet-only strips also show the
// Energy section. The same tiles appear on Overview (tileItems, overview_outlets).
//
// state.ts open pop, staged edits, names, Light Env directions, quick snapshots
// tile.ts tile + strip pills quick.ts quick row + quick toggle
// pop.ts pop + AC-strip editor station.ts S-Station device type
// config.ts fresh-mode config, Light Env picker, Time Slot editor
// copy.ts Copy to… / Copy from… detail.ts pure helpers

import { html, nothing } from "lit";
import type { OutletsApi, TabModule, TileItem } from "../../api";
import type { TentContext } from "../../context";
import { outletKey } from "./detail";
import { renderOutletPop } from "./pop";
import { renderQuickRow } from "./quick";
import { OutletState } from "./state";
import { renderTile, stripPills } from "./tile";

export class OutletsTab implements TabModule, OutletsApi {
  readonly state: OutletState;
  private panel?: string;

  constructor(private readonly ctx: TentContext) {
    this.state = new OutletState(ctx);
  }

  onConfig(): void {
    if (this.panel !== this.ctx.panel) {
      if (this.panel !== undefined) {
        this.state.reset();
        this.ctx.pend.dir.clear();
      }
      this.panel = this.ctx.panel;
    }
  }

  /** Leaving any tab abandons staged outlet edits (the pop stays open, as before). */
  onTabLeave(): void {
    this.state.dropDrafts();
  }

  tileItems(): TileItem[] {
    const st = this.state;
    return this.ctx.model.outletSlots().flatMap((slot) => this.ctx.model.outletNums(slot).map((n) => {
      const pop = st.open === outletKey(slot, n) ? renderOutletPop(st) : nothing;
      return { id: `${slot}:${n}`, tpl: renderTile(st, slot, n), pop: pop !== nothing ? pop : undefined };
    }));
  }

  renderQuickRow(slot: string, force = false): unknown {
    return renderQuickRow(this.state, slot, force);
  }

  render(): unknown {
    const ctx = this.ctx;
    const model = ctx.model;
    const st = this.state;
    const slots = model.outletSlots().filter((s) => model.outletNums(s).length > 0);
    if (!slots.length) return nothing;
    return html`
      ${model.outletOnly() ? ctx.overview.renderEnergySection() : nothing}
      ${slots.map((slot) => html`
          <div class="section-label" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span>${st.stripLabel(slot, true)}</span>
            ${stripPills(ctx, slot)}
          </div>
          ${renderQuickRow(st, slot)}
          <div class="grid">
            ${model.outletNums(slot).map((n) => html`${renderTile(st, slot, n)}
              ${st.open === outletKey(slot, n)
                ? html`<div class="rspan tile-exp">${renderOutletPop(st)}</div>`
                : nothing}`)}
          </div>`)}`;
  }
}
