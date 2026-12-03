// A fake `hass` that records service calls and websocket messages.
// A failing callService behaves like HA's connection-mixin: it raises HA's own
// toast ("Failed to call service <domain>/<service>. <message>", a
// `hass-notification` event on the document) unless notifyOnError is false,
// and rejects.
import type { HassEntity, HomeAssistant } from "../../src/core/hass";

export type Call = [domain: string, service: string, data: Record<string, unknown>];

export interface FakeHass extends HomeAssistant {
  calls: Call[];
  ws: Record<string, unknown>[];
  /** Make the next calls of domain.service fail with this message. */
  failNext: Map<string, string>;
  /** Replace states (new object, as HA does) and return a new hass object. */
  with(patch: Record<string, HassEntity | null>): FakeHass;
}

/** HA's own toast (fired by <home-assistant>; here on the document). */
function haToast(message: string): void {
  if (typeof document === "undefined") return;
  document.dispatchEvent(new CustomEvent("hass-notification", { detail: { message }, bubbles: true, composed: true }));
}

/** Collect every toast (HA's and the cards' own, which bubble out of the card) until `stop()`. */
export function collectToasts(): { messages: string[]; stop: () => void } {
  const messages: string[] = [];
  const on = (e: Event) => messages.push((e as CustomEvent<{ message: string }>).detail.message);
  document.addEventListener("hass-notification", on);
  return { messages, stop: () => document.removeEventListener("hass-notification", on) };
}

export function st(entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntity {
  return { entity_id, state, attributes, last_changed: "2026-11-20T10:00:00+00:00", last_updated: "2026-11-20T10:00:00+00:00" };
}

export interface HassInit {
  states: HassEntity[] | Record<string, HassEntity>;
  entities?: HomeAssistant["entities"];
  devices?: HomeAssistant["devices"];
  language?: string;
  /** Response for websocket messages (by type). */
  wsReply?: (msg: Record<string, unknown>) => unknown;
}

export function makeHass(init: HassInit, shared?: { calls: Call[]; ws: Record<string, unknown>[]; failNext: Map<string, string> }): FakeHass {
  const states: Record<string, HassEntity> = Array.isArray(init.states)
    ? Object.fromEntries(init.states.map((e) => [e.entity_id, e]))
    : { ...init.states };
  const rec = shared ?? { calls: [] as Call[], ws: [] as Record<string, unknown>[], failNext: new Map<string, string>() };
  const lang = init.language ?? "en";
  // HA keeps hass.locale's identity until the profile changes; so does the fake.
  const locale = (init as HassInit & { _locale?: { language: string } })._locale ?? { language: lang };
  const reply = init.wsReply ?? (() => ({}));
  const h: FakeHass = {
    states,
    entities: init.entities ?? {},
    devices: init.devices ?? {},
    language: lang,
    locale,
    config: { unit_system: { temperature: "°C", length: "cm" } },
    user: { is_admin: true, name: "Test" },
    calls: rec.calls,
    ws: rec.ws,
    failNext: rec.failNext,
    callService(domain: string, service: string, data: Record<string, unknown> = {}, _target?: unknown, notifyOnError = true) {
      rec.calls.push([domain, service, JSON.parse(JSON.stringify(data))]);
      const fail = rec.failNext.get(`${domain}.${service}`);
      if (fail) {
        rec.failNext.delete(`${domain}.${service}`);
        if (notifyOnError) haToast(`Failed to call service ${domain}/${service}. ${fail}`);
        return Promise.reject({ code: "home_assistant_error", message: fail });
      }
      return Promise.resolve();
    },
    callWS<T>(msg: Record<string, unknown>): Promise<T> {
      rec.ws.push(msg);
      return Promise.resolve(reply(msg) as T);
    },
    connection: {
      sendMessagePromise<T>(msg: Record<string, unknown>): Promise<T> {
        rec.ws.push(msg);
        return Promise.resolve(reply(msg) as T);
      },
    },
    formatEntityState(e: HassEntity): string {
      const u = e.attributes.unit_of_measurement;
      return u ? `${e.state} ${u}` : e.state;
    },
    with(patch: Record<string, HassEntity | null>): FakeHass {
      const next = { ...states };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      return makeHass({ ...init, states: next, _locale: locale } as HassInit, rec);
    },
  };
  return h;
}
