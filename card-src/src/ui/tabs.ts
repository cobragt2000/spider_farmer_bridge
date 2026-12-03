// Tab bar with role="tablist"/"tab", aria-selected and arrow-key navigation
// (Left/Right/Home/End move and select). Markup and classes unchanged.
import { html } from "lit";

export interface TabDef<T extends string> { id: T; label: string }

export function tabBar<T extends string>(
  tabs: TabDef<T>[], active: T, accent: string, onSelect: (id: T) => void, labelledBy?: string,
): unknown {
  const keydown = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === active);
    let j = -1;
    if (e.key === "ArrowRight") j = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = tabs.length - 1;
    if (j < 0) return;
    e.preventDefault();
    onSelect(tabs[j].id);
    const bar = e.currentTarget as HTMLElement;
    requestAnimationFrame(() => (bar.querySelector(`[data-tab="${tabs[j].id}"]`) as HTMLElement | null)?.focus());
  };
  return html`<div class="tabs" role="tablist" aria-label=${labelledBy ?? ""} @keydown=${keydown}>
    ${tabs.map((t) => html`<button class="tab ${t.id === active ? "active" : ""}" role="tab"
        data-tab=${t.id} aria-selected=${t.id === active ? "true" : "false"}
        tabindex=${t.id === active ? "0" : "-1"}
        style=${t.id === active ? `color:${accent};border-color:${accent}` : ""}
        @click=${() => onSelect(t.id)}>${t.label}</button>`)}
  </div>`;
}
