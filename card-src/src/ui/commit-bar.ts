// Apply / Discard controls: one
// wording, one order (primary left), disabled until something is staged.
import { html } from "lit";
import { loc } from "../core/i18n";

export function commitButtons(
  accent: string, dirty: boolean, onApply: () => void, onDiscard: () => void, saving = false,
): unknown {
  return html`
  <button class="save-btn" ?disabled=${!dirty || saving}
    style=${dirty && !saving ? `background:${accent}` : ""}
    aria-busy=${saving ? "true" : "false"}
    @click=${onApply}>${saving ? html`<span class="save-spin"></span>${loc("Saving…")}` : loc("Apply")}</button>
  <button class="discard-btn" ?disabled=${!dirty || saving}
    @click=${onDiscard}>${loc("Discard")}</button>`;
}

export function commitBar(
  accent: string, dirty: boolean, onApply: () => void, onDiscard: () => void,
  extraClass = "", saving = false,
): unknown {
  return html`<div class="save-bar ${extraClass}">
  ${commitButtons(accent, dirty, onApply, onDiscard, saving)}
</div>`;
}
