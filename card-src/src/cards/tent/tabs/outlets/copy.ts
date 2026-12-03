// "Copy to…" / "Copy from…" panels of the outlet pop:
// copy an outlet's mode + mode config (+ Time Slot periods) to other outlets of
// any strip in the installation, grouped per strip, the current strip first.

import { html, nothing } from "lit";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { outletKey } from "./detail";
import type { OutletState } from "./state";

interface Target { slot: string; n: number; key: string; name: string; mode: string }
interface Group { slot: string; label: string; current: boolean; items: Target[] }

/** sf.set_outlet_config (+ set_outlet_schedule) of the source's settings on each target. */
export function copyOutletTo(st: OutletState, srcSlot: string, srcN: number, targets: { slot: string; n: number }[]): void {
  const snap = st.snapshot(srcSlot, srcN);
  const periods = snap.mode === "Time Slot" ? st.periods(srcSlot, srcN) : null;
  for (const t of targets) {
    const modeId = ids.outletMode(t.slot, t.n);
    void st.ctx.services.call("sf", "set_outlet_config", { entity_id: modeId, mode: snap.mode, config: snap.config });
    if (periods) void st.ctx.services.call("sf", "set_outlet_schedule", { entity_id: modeId, periods });
 // Copied-in settings supersede a remembered quick-toggle profile.
    st.forgetQuick(t.slot, t.n);
  }
}

/** Every outlet strip of the installation except one outlet, the given strip first. */
function groups(st: OutletState, slot: string, n: number): Group[] {
  const ctx = st.ctx;
  const all = ctx.index.outletSlots();
  const slots = [slot, ...all.filter((s) => s !== slot)].filter((s, i, a) => a.indexOf(s) === i);
  const out: Group[] = [];
  for (const sl of slots) {
    const items: Target[] = [];
    for (const m of ctx.model.outletNums(sl)) {
      if (sl === slot && m === n) continue;
      items.push({
        slot: sl, n: m, key: outletKey(sl, m), name: st.name(sl, m),
        mode: ctx.r.get(ids.outletMode(sl, m))?.state || "",
      });
    }
    if (items.length) out.push({ slot: sl, current: sl === slot, label: st.stripLabel(sl), items });
  }
  return out;
}

const colHead = (g: Group) => html`
    <div class="oc-colhd">${g.label}${g.current ? html`<span class="oc-cur">${loc("current")}</span>` : nothing}</div>`;
const modeTag = (mode: string) => (mode ? html` <span class="oc-mode">· ${loc(mode)}</span>` : nothing);

export function renderCopyToPanel(st: OutletState, srcSlot: string, srcN: number): unknown {
  const ctx = st.ctx;
  const gs = groups(st, srcSlot, srcN);
  const all = gs.flatMap((g) => g.items);
  const chosen = all.filter((t) => st.copySel[t.key]);
  const srcMode = ctx.r.get(ids.outletMode(srcSlot, srcN))?.state || "Manual";
  const apply = () => {
    ctx.saving.run(() => copyOutletTo(st, srcSlot, srcN, chosen.map((t) => ({ slot: t.slot, n: t.n }))));
    st.copyOpen = false;
    st.copySel = {};
    ctx.requestUpdate();
  };
  return html`<div class="oc-panel">
      <div class="oc-title">${loc("Apply {outlet}'s settings", { outlet: st.name(srcSlot, srcN) })}
        (<span style="color:${ctx.accent()}">${loc(srcMode)}</span>${loc(") to:")}</div>
      ${all.length ? html`<div class="oc-cols">
        ${gs.map((g) => html`<div class="oc-col">
          ${colHead(g)}
          ${g.items.map((t) => html`
            <label class="oc-ck">
              <input type="checkbox" .checked=${!!st.copySel[t.key]}
                @change=${(e: Event) => {
                  st.copySel = { ...st.copySel, [t.key]: (e.target as HTMLInputElement).checked };
                  ctx.requestUpdate();
                }}>
              <span>${t.name}${modeTag(t.mode)}</span>
            </label>`)}
        </div>`)}
      </div>` : html`<div class="oc-mode">${loc("No other outlets.")}</div>`}
      <button class="oc-apply" ?disabled=${chosen.length === 0} @click=${apply}>${chosen.length === 1
        ? loc("Apply to {n} outlet", { n: chosen.length })
        : loc("Apply to {n} outlets", { n: chosen.length })}</button>
    </div>`;
}

/** Pick one source outlet and pull its settings into this one (one click applies and closes). */
export function renderCopyFromPanel(st: OutletState, destSlot: string, destN: number): unknown {
  const ctx = st.ctx;
  const gs = groups(st, destSlot, destN);
  return html`<div class="oc-panel">
      <div class="oc-title">${loc("Copy settings into {outlet} from:", { outlet: st.name(destSlot, destN) })}</div>
      ${gs.length ? html`<div class="oc-cols">
        ${gs.map((g) => html`<div class="oc-col">
          ${colHead(g)}
          ${g.items.map((t) => html`
            <button class="oc-fromitem"
              @click=${() => {
                ctx.saving.run(() => copyOutletTo(st, t.slot, t.n, [{ slot: destSlot, n: destN }]));
                st.copyFromOpen = false;
                ctx.requestUpdate();
              }}>${t.name}${modeTag(t.mode)}</button>`)}
        </div>`)}
      </div>` : html`<div class="oc-mode">${loc("No other outlets.")}</div>`}
    </div>`;
}
