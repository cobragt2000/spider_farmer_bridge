// Collapsible section header (Settings / AI card): a focusable button-like row.
import { html, nothing } from "lit";
import { loc } from "../core/i18n";
import { onKeyActivate } from "./a11y";

export function sectionHeader(open: boolean, label: string, onToggle: () => void, style?: string): unknown {
  return html`
      <div class="section-label set-collapse-h" style=${style ?? nothing}
        role="button" tabindex="0" aria-expanded=${open ? "true" : "false"}
        @click=${onToggle} @keydown=${onKeyActivate(onToggle)}>
        <span>${loc(label)}</span>
        <ha-icon icon=${open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
      </div>`;
}
