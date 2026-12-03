// Where the PPFD card keeps its settings.
//
// - Server: card_options key "ppfd:<card_id || light_model || main>" on the
// storage panel's sensor.sf_<panel>_alarm_settings, via sf.set_card_option.
// The storage panel is config.panel, else the FIRST SORTED panel with an
// alarm_settings sensor — never the brightness source (a fresh load must find
// what was saved).
// - localStorage "ppfd3d:<panel|nopanel>:<key>": instant-paint cache. When the
// origin is over quota, the card's other ppfd3d:* keys are pruned and the write
// retried once; failing that, the server copy still holds.

import { EntityIndex } from "../../core/discovery";
import type { HassEntity, HomeAssistant } from "../../core/hass";
import { ids } from "../../core/ids";
import type { ServiceClient } from "../../core/services";
import { cardOptKey, cardOptView, STORAGE_PREFIX } from "../../core/variant";
import type { PpfdCardConfig } from "./config";
import type { PpfdBlob } from "./state";

export const LS_PREFIX = `${STORAGE_PREFIX}ppfd3d:`;

export class PpfdPersistence {
  constructor(
    private readonly hass: () => HomeAssistant | undefined,
    private readonly config: () => PpfdCardConfig | undefined,
    private readonly services: ServiceClient,
    /** Tracked entity read (the card's HassReader), so the card re-renders when it changes. */
    private readonly get: (id: string) => HassEntity | undefined,
  ) {}

  /** card_options key of this card. */
  optKey(): string {
    const c = this.config() || ({} as Partial<PpfdCardConfig>);
    return "ppfd:" + (c.card_id || c.light_model || "main");
  }

  /** The panel whose alarm_settings sensor stores the settings. */
  panelSlot(): string | null {
    const c = this.config();
    if (c?.panel) return c.panel;
    const h = this.hass();
    return (h && EntityIndex.for(h).alarmPanels()[0]) || null;
  }

  /** sensor.sf_<panel>_alarm_settings when it exists. */
  alarmEntity(): string | null {
    const slot = this.panelSlot();
    if (!slot || !this.hass()) return null;
    const id = ids.alarmSettings(slot);
    return this.get(id) ? id : null;
  }

  lsKey(): string {
    return `${LS_PREFIX}${this.panelSlot() || "nopanel"}:${this.optKey()}`;
  }

  /** The cached blob (parsed), undefined when absent, unreadable or storage is blocked. */
  readLocal(): unknown {
    try {
      const j = localStorage.getItem(this.lsKey());
      return j ? (JSON.parse(j) as unknown) : undefined;
    } catch {
      return undefined;
    }
  }

  /**
 * The server copy: undefined while the storage sensor does not exist or has
 * no card_options (unavailable: controller offline; the caller waits), null
 * when card_options has no value for this card.
 */
  readServer(): { value: unknown } | null | undefined {
    const ae = this.alarmEntity();
    if (!ae) return undefined;
    const co = cardOptView(this.get(ae)?.attributes.card_options as Record<string, unknown> | undefined);
    if (!co || typeof co !== "object") return undefined;
    const raw = (co as Record<string, unknown>)[this.optKey()];
    if (raw === undefined) return null;
    try {
      return { value: JSON.parse(String(raw)) as unknown };
    } catch {
      return null; // bad JSON: keep the current values
    }
  }

  /** Persist a blob: server (when the storage sensor exists) and the local cache. */
  write(b: PpfdBlob): void {
    const s = JSON.stringify(b);
    const ae = this.alarmEntity();
    if (ae) void this.services.call("sf", "set_card_option", { entity_id: ae, key: cardOptKey(this.optKey()), value: s });
    const key = this.lsKey();
    try {
      localStorage.setItem(key, s);
    } catch {
      try {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith(LS_PREFIX) && k !== key) localStorage.removeItem(k);
        }
        localStorage.setItem(key, s);
      } catch { /* storage full or blocked: the server copy still holds */ }
    }
  }
}
