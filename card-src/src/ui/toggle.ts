// On/off switch with role="switch",
// aria-checked and a label, so screen readers and keyboards can use it.
import { html, nothing } from "lit";

export interface ToggleOpts {
  on: boolean;
  accent: string;
  onToggle: () => void;
  /** Accessible name (usually the row's label text, already translated). */
  label?: string;
  small?: boolean;
  disabled?: boolean;
  title?: string;
}

export function toggle(o: ToggleOpts): unknown {
  return html`<button class="toggle ${o.on ? "on" : ""} ${o.small ? "sm" : ""}"
    role="switch" aria-checked=${o.on ? "true" : "false"}
    aria-label=${o.label ?? nothing} title=${o.title ?? nothing}
    ?disabled=${!!o.disabled}
    style=${o.on ? `background:${o.accent}` : nothing}
    @click=${o.onToggle}></button>`;
}

/** The common Settings row: label left, toggle right. `label` is already translated. */
export function toggleRow(label: string, on: boolean, accent: string, onToggle: () => void, style?: string): unknown {
  return html`<div class="toggle-row" style=${style ?? nothing}>
    <span>${label}</span>
    ${toggle({ on, accent, onToggle, label })}
  </div>`;
}
