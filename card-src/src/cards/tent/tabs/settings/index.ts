// Settings tab: collapsible sections over one staged draft (the options store's
// draft) with one Apply/Discard bar. Apply writes every
// changed card option, then the temperature
// source and smart control services.

import { html } from "lit";
import type { TabModule } from "../../api";
import type { TentContext } from "../../context";
import { saveBar } from "../../controls";
import type { TentValues } from "../../options";
import { colourSection } from "./colours";
import {
  cooldownSection, devicesSection, extrasSection, headerSection, layoutSection, outletsSection,
  overviewSection, soilSection, vpdSection,
} from "./sections";
import type { Draft, SettingsView } from "./shared";
import { commitStrip, smartSection, tempSourceSection } from "./strip";

type SectionId = "colour" | "ts" | "cd" | "overview" | "extras" | "conn" | "vpd" | "dev" | "outlet" | "layout" | "soil" | "smart";

export class SettingsTab implements TabModule {
  /** Open sections (all collapsed by default). */
  private open = new Set<SectionId>();

  constructor(private readonly ctx: TentContext) {}

  private toggle(id: SectionId): () => void {
    return () => {
      if (this.open.has(id)) this.open.delete(id);
      else this.open.add(id);
      this.ctx.requestUpdate();
    };
  }

  /** Apply: card options in registry order, then strip sensor / smart control. */
  apply(): Promise<boolean> {
    return this.ctx.options.apply((d) => commitStrip(this.ctx, d as Draft));
  }

  render(): unknown {
    const ctx = this.ctx;
    const store = ctx.options;
    const sv: SettingsView = {
      ctx,
      accent: ctx.accent(),
      v: <K extends keyof TentValues & string>(name: K) => store.value(name),
      stage: (patch: Draft) => store.stage(patch),
    };
    const o = (id: SectionId) => this.open.has(id);
 // Sections in alphabetical order of their English label.
    const sections: { label: string; tpl: unknown }[] = [
      { label: "Colours & tile appearance", tpl: colourSection(sv, o("colour"), this.toggle("colour")) },
      { label: "Dehumidifier cooldown timer", tpl: cooldownSection(sv, o("cd"), this.toggle("cd")) },
      { label: "Devices", tpl: devicesSection(sv, o("dev"), this.toggle("dev")) },
      { label: "Header connection info", tpl: headerSection(sv, o("conn"), this.toggle("conn")) },
      { label: "Layout", tpl: layoutSection(sv, o("layout"), this.toggle("layout")) },
      { label: "Outlets", tpl: outletsSection(sv, o("outlet"), this.toggle("outlet")) },
      { label: "Overview", tpl: overviewSection(sv, o("overview"), this.toggle("overview")) },
      { label: "Smart control", tpl: smartSection(sv, o("smart"), this.toggle("smart")) },
      { label: "Soil sensors", tpl: soilSection(sv, o("soil"), this.toggle("soil")) },
      { label: "Temperature source", tpl: tempSourceSection(sv, o("ts"), this.toggle("ts")) },
      { label: "Tile extras", tpl: extrasSection(sv, o("extras"), this.toggle("extras")) },
      { label: "VPD graph", tpl: vpdSection(sv, o("vpd"), this.toggle("vpd")) },
    ];
    return html`
      ${sections.sort((a, b) => a.label.localeCompare(b.label)).map((s) => s.tpl)}
      ${saveBar(ctx, store.dirty(), () => {
 // Card settings not loaded yet (controller offline): toast, keep the draft, no "Saving…".
        if (!store.writable()) return false;
        void this.apply();
        return true;
      }, () => store.discard(), "apply-bar")}`;
  }
}
