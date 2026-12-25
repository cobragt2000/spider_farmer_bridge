// In-card confirmation instead of window.confirm, which some HA webviews
// suppress.
// const ok = await this.confirm.ask(loc("Delete …?"));
// Render `${this.confirm.render}` inside the card (it overlays the ha-card).
// Keyboard: focus moves to Cancel when the dialog opens, Tab / Shift+Tab stay
// on its two buttons, Escape cancels, and focus returns to the control that
// opened it when it closes.
import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { loc } from "../core/i18n";

interface Pending { message: string; ok: string; danger: boolean; resolve: (v: boolean) => void }

type Host = ReactiveControllerHost & { renderRoot?: ParentNode };

/** The focused element, looking into shadow roots. */
export function deepActive(): HTMLElement | null {
  let a = document.activeElement as HTMLElement | null;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement as HTMLElement;
  return a;
}

export class ConfirmController implements ReactiveController {
  private pending: Pending | null = null;
  /** Focus Cancel after the next render (dialog just opened). */
  private focusDialog = false;
  /** Where focus was when the dialog opened; restored after it closes. */
  private returnTo: HTMLElement | null = null;
  private restore = false;

  constructor(private readonly host: Host) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.returnTo = null;
    this.settle(false);
    this.restore = false;
  }

  hostUpdated(): void {
    if (this.focusDialog && this.pending) {
      this.focusDialog = false;
      (this.host.renderRoot?.querySelector(".sf-confirm-cancel") as HTMLElement | null)?.focus();
    } else if (this.restore) {
      this.restore = false;
      const back = this.returnTo;
      this.returnTo = null;
      if (back?.isConnected) back.focus();
    }
  }

  get open(): boolean {
    return !!this.pending;
  }

  ask(message: string, opts: { ok?: string; danger?: boolean } = {}): Promise<boolean> {
    const opener = this.pending ? this.returnTo : deepActive();
    this.settle(false);
    this.returnTo = opener;
    this.restore = false;
    this.focusDialog = true;
    return new Promise<boolean>((resolve) => {
      this.pending = { message, ok: opts.ok ?? loc("OK"), danger: opts.danger ?? true, resolve };
      this.host.requestUpdate();
    });
  }

  private settle(v: boolean): void {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.focusDialog = false;
    this.restore = true;
    p.resolve(v);
    this.host.requestUpdate();
  }

  render(): unknown {
    const p = this.pending;
    if (!p) return nothing;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.settle(false);
      } else if (e.key === "Tab") {
 // Keep focus on the dialog's buttons (aria-modal).
        const box = e.currentTarget as HTMLElement;
        const btns = [...box.querySelectorAll("button")];
        const active = (box.getRootNode() as ShadowRoot | Document).activeElement as HTMLButtonElement | null;
        const i = active ? btns.indexOf(active) : -1;
        e.preventDefault();
        const next = i < 0 ? 0 : (i + (e.shiftKey ? btns.length - 1 : 1)) % btns.length;
        btns[next]?.focus();
      }
    };
    return html`<div class="sf-confirm" role="alertdialog" aria-modal="true" aria-label=${p.message}
        @keydown=${key}>
      <div class="sf-confirm-box">
        <div class="sf-confirm-msg">${p.message}</div>
        <div class="sf-confirm-btns">
          <button class="sf-confirm-ok ${p.danger ? "danger" : ""}" @click=${() => this.settle(true)}>${p.ok}</button>
          <button class="sf-confirm-cancel" @click=${() => this.settle(false)}>${loc("Cancel")}</button>
        </div>
      </div>
    </div>`;
  }
}

export const CONFIRM_CSS = css`
  .sf-confirm {
    position: absolute; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center;
    background: rgba(0, 0, 0, 0.45); border-radius: var(--ha-card-border-radius, 12px);
  }
  .sf-confirm-box {
    max-width: 320px; margin: 16px; padding: 16px; border-radius: 12px;
    background: var(--card-background-color, #1e1e1e); color: var(--primary-text-color);
    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45);
  }
  .sf-confirm-msg { font-size: 14px; line-height: 1.45; white-space: pre-line; }
  .sf-confirm-btns { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
  .sf-confirm-btns button {
    font: inherit; font-size: 13px; padding: 6px 14px; border-radius: 8px; cursor: pointer;
    border: 1px solid var(--divider-color, #444); background: transparent; color: var(--primary-text-color);
  }
  .sf-confirm-ok.danger { background: var(--error-color, #db4437); border-color: transparent; color: #fff; }
  .sf-confirm-ok:not(.danger) { background: var(--primary-color, #03a9f4); border-color: transparent; color: #fff; }
`;
