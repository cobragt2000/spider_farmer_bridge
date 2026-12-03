// Audit: core/services.ts (ServiceClient error toasts).
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ServiceClient } from "../../src/core/services";
import type { HomeAssistant } from "../../src/core/hass";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
});
afterEach(() => { document.body.innerHTML = ""; });

describe("ServiceClient error toast", () => {
  // AUDIT-K14: HA's own hass.callService(…, notifyOnError = true) already fires
  // "hass-notification" ("Failed to call service sf/set_card_option. <msg>") and
  // re-throws. ServiceClient fires a second toast for the same failure, so every
  // rejected call produces two notifications (the second replaces HA's localized
  // one). Service errors are surfaced, not swallowed, and
  // `silent: true` (AI card) does not suppress HA's toast.
  it("raises one toast per failed call when hass.callService already notifies (AUDIT-K14)", async () => {
    const toasts: string[] = [];
    document.addEventListener("hass-notification", (e) => toasts.push((e as CustomEvent).detail.message));
    const root = document.createElement("div");
    document.body.appendChild(root);
    // Behaves like HA's connection-mixin callService (notifyOnError defaults to true).
    const hass = {
      states: {},
      callService(domain: string, service: string) {
        root.dispatchEvent(new CustomEvent("hass-notification", {
          detail: { message: `Failed to call service ${domain}/${service}. Device control is disabled` },
          bubbles: true, composed: true,
        }));
        return Promise.reject({ code: "home_assistant_error", message: "Device control is disabled" });
      },
    } as unknown as HomeAssistant;
    const card = document.createElement("div");
    root.appendChild(card);
    const sc = new ServiceClient(() => hass, (m) => card.dispatchEvent(new CustomEvent("hass-notification", {
      detail: { message: m }, bubbles: true, composed: true,
    })));
    await sc.call("switch", "turn_on", { entity_id: "switch.sf_ac5_outlet_1" });
    expect(toasts).toHaveLength(1);
  });
});

// The in-card confirm's focus finding is pinned card-level in confirm-a11y.test.ts (AUDIT-K15).
