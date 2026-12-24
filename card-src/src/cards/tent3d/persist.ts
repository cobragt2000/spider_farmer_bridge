// Where the 3D tent keeps its settings: like the PPFD card, one JSON value in the
// panel's card_options ("tent3d:<card_id>", via sf.set_card_option) so every
// device shows the same tent, plus a localStorage copy for the first paint and for
// installations without a panel (an SE light alone).
import type { HassEntity, HomeAssistant } from "../../core/hass";
import { ids } from "../../core/ids";
import type { ServiceClient } from "../../core/services";
import { cardOptKey, cardOptView, STORAGE_PREFIX } from "../../core/variant";
import type { Tent3dConfig } from "./config";
import { allSlots } from "./equipment";
import type { Settings } from "./settings";

export const LS_PREFIX = `${STORAGE_PREFIX}tent3d:`;

export class Tent3dPersistence {
  constructor(
    private readonly hass: () => HomeAssistant | undefined,
    private readonly config: () => Tent3dConfig | undefined,
    private readonly services: ServiceClient,
    private readonly get: (id: string) => HassEntity | undefined,
  ) {}

  optKey(): string {
    return "tent3d:" + (this.config()?.card_id || "main");
  }
  /** The panel whose alarm_settings sensor holds the settings. */
  panelSlot(): string | null {
    const h = this.hass();
    if (!h) return null;
    const all = allSlots(h).filter((s) => ids.alarmSettings(s) in h.states), want = this.config()?.panel;
    if (want) return all.includes(want) ? want : null;
    return all[0] ?? null; // display panels sort first
  }
  private alarmEntity(): string | null {
    const slot = this.panelSlot();
    return slot && this.get(ids.alarmSettings(slot)) ? ids.alarmSettings(slot) : null;
  }
  private lsKey(): string {
    return `${LS_PREFIX}${this.config()?.panel || "auto"}:${this.optKey()}`;
  }
  readLocal(): unknown {
    try {
      const j = localStorage.getItem(this.lsKey());
      return j ? (JSON.parse(j) as unknown) : undefined;
    } catch { return undefined; }
  }
  /** card_options as published, undefined while the sensor is missing or offline. */
  private options(): Record<string, unknown> | undefined {
    const e = this.alarmEntity();
    const co = e ? cardOptView(this.get(e)?.attributes.card_options as Record<string, unknown> | undefined) : undefined;
    return co && typeof co === "object" ? co : undefined;
  }
  /** undefined: wait (sensor offline); null: nothing saved yet; else the stored value. */
  readServer(): { value: unknown } | null | undefined {
    const co = this.options();
    if (!co) return undefined;
    const raw = co[this.optKey()];
    if (raw === undefined || raw === null || raw === "") return null;
    try { return { value: JSON.parse(String(raw)) as unknown }; } catch { return null; }
  }
  /** A PPFD card of this panel already knows the tent: its tab's settings, else any. */
  readPpfd(): unknown {
    const co = this.options();
    if (!co) return undefined;
    const keys = Object.keys(co).filter((k) => k.startsWith("ppfd:"));
    const key = keys.find((k) => k === `ppfd:ppfd_tab_${this.panelSlot()}`) ?? keys.sort()[0];
    if (!key) return undefined;
    try { return JSON.parse(String(co[key])) as unknown; } catch { return undefined; }
  }
  /** Is there a sensor to save to whose stored value has not been seen yet? */
  waiting(): boolean {
    return !!this.alarmEntity() && this.options() === undefined;
  }
  write(s: Settings): void {
    const v = JSON.stringify(s), e = this.alarmEntity(), key = this.lsKey();
    if (e) void this.services.call("sf", "set_card_option", { entity_id: e, key: cardOptKey(this.optKey()), value: v });
    try { localStorage.setItem(key, v); } catch {
      try {
        for (const k of Object.keys(localStorage)) if (k.startsWith(LS_PREFIX) && k !== key) localStorage.removeItem(k);
        localStorage.setItem(key, v);
      } catch { /* storage blocked: the server copy still holds */ }
    }
  }
}
