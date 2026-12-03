// Outlet quick-toggle row: numbered on/off buttons per
// strip. With "Remember outlet settings on toggle", quick-off saves the outlet's
// mode + config (olq_<slot>_<n>) and quick-on restores it instead of a bare
// turn_on (which would drop the outlet to Manual).

import { html, nothing } from "lit";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { outletKey } from "./detail";
import type { OutletState } from "./state";

export function quickToggle(st: OutletState, slot: string, n: number): void {
  const ctx = st.ctx;
  const eid = ids.outletSwitch(slot, n);
  const on = ctx.r.get(eid)?.state === "on";
  const rollback = () => ctx.pend.out.delete(eid);
 // Paint the target state at once so the button / tile don't bounce.
  ctx.pend.out.set(eid, !on);
  if (!ctx.options.get("outletQuickRemember")) {
    void ctx.services.call("switch", "toggle", { entity_id: eid }, { rollback });
    return;
  }
  if (on) {
    const snap = st.snapshot(slot, n);
    if (snap.mode === "Time Slot") snap.periods = st.periods(slot, n);
    st.remember(slot, n, snap);
    void ctx.services.call("switch", "turn_off", { entity_id: eid }, { rollback });
    return;
  }
  const snap = st.recall(slot, n);
  if (snap && snap.mode && snap.mode !== "Manual") {
 // Re-applying a scheduled mode re-engages the outlet by itself; a bare
 // turn_on would reset it to Manual.
    const modeId = ids.outletMode(slot, n);
    void ctx.services.call("sf", "set_outlet_config", { entity_id: modeId, mode: snap.mode, config: snap.config }, { rollback });
    if (snap.periods) void ctx.services.call("sf", "set_outlet_schedule", { entity_id: modeId, periods: snap.periods });
    st.forgetQuick(slot, n);
  } else {
    void ctx.services.call("switch", "turn_on", { entity_id: eid }, { rollback });
  }
}

/** One strip's quick row; force = show regardless of the outlet_quick setting. */
export function renderQuickRow(st: OutletState, slot: string, force = false): unknown {
  const ctx = st.ctx;
  const o = ctx.options;
  if (!force && !o.get("showOutletQuick")) return nothing;
  const nums = ctx.model.outletNums(slot);
  if (!nums.length) return nothing;
  const showNames = o.get("outletQuickNames");
  const names = showNames && o.get("customOutletNames") ? st.names() : {};
  return html`<div class="oq-row">
      <span class="oq-lab"><ha-icon icon="mdi:flash"></ha-icon>
        <span class="oq-lab-lines"><b>${loc("Quick")}</b><span>${loc("Outlets")}</span></span></span>
      ${nums.map((n) => {
 // "on" = a saved quick-toggle profile (quick-off'd, restorable); "live" = simply on.
        const active = st.quickActive(slot, n);
        const eid = ids.outletSwitch(slot, n);
        const on = ctx.pend.out.get(eid) ?? ctx.r.get(eid)?.state === "on";
        const cls = active ? "on" : on ? "live" : "";
        const nm = (names[outletKey(slot, n)] || "").trim();
        const name = st.name(slot, n);
        return html`<button class="oq-btn ${cls}" title=${name} aria-label=${name}
          aria-pressed=${on ? "true" : "false"}
          @click=${() => quickToggle(st, slot, n)}>${showNames
            ? html`${nm ? `${n}-${nm}` : String(n)}`
            : html`<span class="oq-dot"></span>${n}`}</button>`;
      })}
    </div>`;
}
