// Audit: the in-card confirmation (ui/confirm.ts) that replaced
// window.confirm() in the time-lapse and AI cards. CHANGES.md claims
// "Cancel / Escape = no"; the dialog is role="alertdialog" aria-modal="true".
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { tlHass, TL_CFG } from "../harness/fixtures-timelapse";
import { load, mount } from "./_mount";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

describe("in-card confirm: keyboard", () => {
  // AUDIT-K15: focus is moved into the dialog on open, so Escape pressed wherever the
  // focus actually is cancels it (a real keyboard user can dismiss it), not only when
  // dispatched directly on the .sf-confirm element.
  it("AUDIT-K15 Escape pressed where the focus is cancels the dialog", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    await d.settle(100);
    const del = d.find(".tl-ctl", "Delete all images");
    del.focus();
    await d.click(del);
    expect(d.root.querySelector(".sf-confirm")).not.toBeNull();
    const focused = (d.root.activeElement ?? document.activeElement) as HTMLElement;
    focused.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await d.settle();
    expect(d.root.querySelector(".sf-confirm")).toBeNull();
  });

  it("AUDIT-K15 focus starts on Cancel, Tab stays in the dialog, focus returns to the opener", async () => {
    const d = await mount("spider-timelapse-card", TL_CFG, tlHass());
    await d.settle(100);
    const del = d.find(".tl-ctl", "Delete all images");
    del.focus();
    await d.click(del);
    const active = () => (d.root.activeElement ?? document.activeElement) as HTMLElement;
    const key = (k: string, shiftKey = false) =>
      active().dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, composed: true }));
    expect(active().className).toContain("sf-confirm-cancel");
    key("Tab");
    expect(active().className).toContain("sf-confirm-ok");
    key("Tab");
    expect(active().className).toContain("sf-confirm-cancel");
    key("Tab", true);
    expect(active().className).toContain("sf-confirm-ok");
    key("Escape");
    await d.settle();
    expect(d.root.querySelector(".sf-confirm")).toBeNull();
    expect(active()).toBe(del);
    expect(d.hass.calls).toEqual([]);
  });
});
