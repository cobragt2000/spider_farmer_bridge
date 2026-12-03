// Environment tab: the Environment editor and,
// on controllers with a planting plan, an Environment / Planting Plan toggle.
// While a plan runs the tab opens on the plan (the manual targets are paused);
// a manual pick holds until the tab is left.
//
// env-body.ts day window, targets, leaf VPD band, VPD readout, Apply bar
// plan-view.ts plan read view (banner, stages, Start/Stop)
// plan-editor.ts single-stage editor
// templates.ts template picker
// plan-state.ts draft, picker, pending Start/Stop, My templates
// plan-codec.ts pure helpers (date codes, units, set_plan payload, presets)

import { html } from "lit";
import { loc } from "../../../../core/i18n";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import { renderEnvBody } from "./env-body";
import { PlanState, type SubView } from "./plan-state";
import { renderPlan } from "./plan-view";

export class EnvironmentTab implements TabModule {
  readonly plan: PlanState;
  private panel = "";

  constructor(private readonly ctx: TentContext) {
    this.plan = new PlanState(ctx);
  }

  willUpdate(): void {
 // Start/Stop "Please Wait" ends as soon as the plan sensor shows the new state.
    if (this.ctx.hass) this.plan.checkPending();
  }

  onTabLeave(): void {
    this.plan.leave();
  }

  onConfig(): void {
 // Another panel: the draft and the picker belonged to the old one.
    if (this.panel !== this.ctx.panel) {
      this.panel = this.ctx.panel;
      this.plan.leave();
    }
  }

  disconnected(): void {
    this.plan.dispose();
  }

  render(): unknown {
    const ctx = this.ctx;
    if (!ctx.model.hasEnv()) {
      return html`<div class="cali-empty">${loc("No environment targets reported for this device yet.")}</div>`;
    }
 // Devices without a planting plan keep the plain Environment view.
    if (!ctx.model.hasPlan()) return renderEnvBody(ctx, true);
    const plan = ctx.model.planInfo();
    const sub: SubView = this.plan.subView ?? (plan.active ? "plan" : "env");
    const acc = ctx.accent();
    const seg = (id: SubView, label: string) => html`
      <button class="env-seg ${sub === id ? "active" : ""}" aria-pressed=${sub === id ? "true" : "false"}
        style=${sub === id ? `color:${acc};border-color:${acc}` : ""}
        @click=${() => this.plan.setSubView(id)}>${loc(label)}</button>`;
    return html`
      <div class="env-seg-row">
        ${seg("env", "Environment")}
        ${seg("plan", "Planting Plan")}
      </div>
      ${sub === "plan" ? renderPlan(ctx, this.plan, plan) : renderEnvBody(ctx, false)}`;
  }
}
