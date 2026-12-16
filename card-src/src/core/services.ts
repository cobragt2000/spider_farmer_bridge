// Service calls with error handling.
//
// Fire-and-forget calls (most of the card's) are a problem: HA's own
// hass.callService showed its "Failed to call service …" toast, but the
// optimistic state stayed up until it timed out. Every call here starts
// synchronously (same order and payloads, which the snapshot tests
// check), is awaited, and on failure runs the caller's rollback. The error toast
// is HA's (hass.callService notifies by default), so there is exactly one per
// failed call; a `silent` call asks HA not to notify (notifyOnError = false)
// because the card shows the error itself. Only a synchronous throw, which HA
// never reports, raises the card's own toast through `notify`.
//
// Callers name the integration's own services "sf" (`call("sf", "set_plan", …)`);
// that domain is this bundle's DOMAIN (core/variant.ts), so a parallel-test
// variant's cards call their own integration, never the original.

import type { HomeAssistant } from "./hass";
import { loc } from "./i18n";
import { DOMAIN } from "./variant";

export type ServiceData = Record<string, unknown>;

export interface CallOptions {
  /** Undo optimistic UI state when the call fails. */
  rollback?: () => void;
  /** No toast at all, not even HA's (the caller shows the error itself). */
  silent?: boolean;
  /** Receives the rejection (e.g. to show it in the card). */
  onError?: (error: unknown) => void;
}

export function errorText(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as { message?: unknown; error?: { message?: unknown }; code?: unknown };
    if (typeof o.message === "string" && o.message) return o.message;
    if (o.error && typeof o.error.message === "string") return o.error.message;
    if (typeof o.code === "string") return o.code;
  }
  return typeof e === "string" && e ? e : loc("Unknown error");
}

export class ServiceClient {
  constructor(
    private readonly hass: () => HomeAssistant | undefined,
    private readonly notify: (message: string) => void,
  ) {}

  /**
 * Call a service. hass.callService is invoked before this returns (so several
 * calls keep their order). Resolves true on success, false on failure.
 */
  call(domain: string, service: string, data: ServiceData = {}, opts: CallOptions = {}): Promise<boolean> {
    if (domain === "sf") domain = DOMAIN;
    const h = this.hass();
    if (!h) return Promise.resolve(false);
    let p: unknown;
    try {
 // HA's signature: (domain, service, data, target, notifyOnError = true, returnResponse).
      p = opts.silent ? h.callService(domain, service, data, undefined, false) : h.callService(domain, service, data);
    } catch (e) {
      return Promise.resolve(this.fail(domain, service, e, opts, true));
    }
    return Promise.resolve(p).then(
      () => true,
      (e: unknown) => this.fail(domain, service, e, opts, false),
    );
  }

  /**
   * Call a response-returning service (e.g. list_cloud_profiles) and return its
   * `response` payload. Rejects on failure (caller catches); never toasts.
   */
  async callWithResponse(domain: string, service: string, data: ServiceData = {}): Promise<unknown> {
    if (domain === "sf") domain = DOMAIN;
    const h = this.hass();
    if (!h) return null;
    const res = await h.callService(domain, service, data, undefined, false, true);
    return (res as { response?: unknown } | undefined)?.response ?? null;
  }

  /** Raise a toast that is not about a failed call (e.g. a refused write). */
  toast(message: string): void {
    this.notify(message);
  }

  /** Several calls started in order; resolves true only if all succeeded. */
  async all(calls: Promise<boolean>[]): Promise<boolean> {
    const res = await Promise.all(calls);
    return res.every(Boolean);
  }

  private fail(domain: string, service: string, e: unknown, opts: CallOptions, thrown: boolean): false {
    try {
      opts.onError?.(e);
      opts.rollback?.();
    } finally {
 // A rejected call was already reported by HA's callService (notifyOnError).
      if (thrown && !opts.silent) {
        this.notify(loc("{service} failed: {error}", { service: `${domain}.${service}`, error: errorText(e) }));
      }
    }
    return false;
  }
}

/** Raise HA's toast from inside a card (bubbles out of the shadow root). */
export function notifyFrom(el: HTMLElement): (message: string) => void {
  return (message: string) =>
    el.dispatchEvent(new CustomEvent("hass-notification", {
      detail: { message }, bubbles: true, composed: true,
    }));
}
