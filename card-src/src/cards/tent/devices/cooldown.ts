// Dehumidifier compressor cooldown.
//
// The unit enforces a lockout of `cooldown_secs` from the moment it turns OFF and
// cannot be bypassed, so the countdown runs from the WITNESSED on->off time even
// if the switch flips back "on" during the window. When the card did not see the
// off (opened mid-lockout), last_changed is used — but only while the switch is
// off and the unit is demanded (RH above target + dead band), because a reboot
// resets last_changed. A 1 Hz ticker re-renders only while a countdown runs and
// the card is visible.

import { html, nothing } from "lit";
import { ids, sfId } from "../../../core/ids";
import { loc } from "../../../core/i18n";
import type { TentContext } from "../context";
import { fmtMMSS } from "./format";

export interface Cooldown {
  remaining: number;
  /** Demanded (wants to run) but locked out: "Starts in" instead of "Cooldown". */
  waiting: boolean;
}

export class DehumCooldown {
  /** switch id -> epoch ms of the witnessed on->off. */
  private offAt: Record<string, number> = {};
  private lastState: Record<string, string> = {};
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly ctx: TentContext) {}

  private get secs(): number {
    return this.ctx.options.get("cooldownSecs");
  }
  private state(id: string): string | undefined {
    return this.ctx.r.get(id)?.state;
  }

  /** Day by the strip's env day window (defaults 05:00-20:00), as the integration's _env_is_day. */
  envIsDay(prefix: string): boolean {
    const mins = (id: string, dflt: number) => {
      const m = /^(\d{1,2}):(\d{2})/.exec(this.state(id) || "");
      return m ? (+m[1]) * 60 + (+m[2]) : dflt;
    };
    const start = mins(sfId("text", prefix, "env_day_start"), 5 * 60);
    const end = mins(sfId("text", prefix, "env_day_end"), 20 * 60);
    const d = new Date();
    const cur = d.getHours() * 60 + d.getMinutes();
    return start <= end ? (cur >= start && cur < end) : (cur >= start || cur < end);
  }

  /** Active (day/night) humidity target of a panel or strip. */
  humiTarget(prefix: string = this.ctx.panel): number {
    const day = Number(this.state(sfId("number", prefix, "env_humi_day")));
    const night = Number(this.state(sfId("number", prefix, "env_humi_night")));
    const bin = this.state(sfId("binary_sensor", prefix, "is_day"));
    const env = this.state(sfId("sensor", prefix, "is_day_env_target"));
    const isDay = (bin === "on" || env === "1") ? true
      : (bin === "off" || env === "0") ? false
      : this.envIsDay(prefix);
    return isDay ? (Number.isFinite(day) ? day : night) : (Number.isFinite(night) ? night : day);
  }

  humiDeadband(prefix: string): number {
    const dz = Number(this.state(sfId("number", prefix, "env_humi_deadband")));
    return Number.isFinite(dz) ? dz : 0;
  }

  /** Remaining lockout of a switch, null when none. */
  from(activeId: string, demand: boolean): Cooldown | null {
    const e = this.ctx.r.get(activeId);
    if (!e) return null;
    const witnessed = this.offAt[activeId];
    const baseMs = witnessed != null ? witnessed
      : (demand && e.state === "off" && e.last_changed ? Date.parse(e.last_changed) : null);
    if (baseMs == null) return null;
    const offFor = (Date.now() - baseMs) / 1000;
    const remaining = Math.ceil(this.secs - offFor);
    if (remaining <= 0) return null;
    return { remaining, waiting: demand };
  }

  /** The panel dehumidifier plus every outlet running as a dehumidifier. */
  switchIds(): string[] {
    const out: string[] = [];
    const m = this.ctx.model;
    const p = this.ctx.panel;
    if (this.ctx.r.get(ids.dehumidifier(p))) out.push(ids.dehumidifier(p));
    for (const sl of m.outletSlots()) {
      for (const n of m.outletNums(sl)) {
        const mode = this.state(ids.outletMode(sl, n));
        const dir = this.state(ids.outletField("select", sl, n, "humidity_device"));
        if (mode === "Humidity" && dir === "Dehumidifying") out.push(ids.outletSwitch(sl, n));
      }
    }
    return out;
  }

  /** Record live on->off transitions (a reboot never yields one). */
  track(): void {
    for (const id of this.switchIds()) {
      const s = this.state(id);
      if (s == null) continue;
      const prev = this.lastState[id];
      if (prev === s) continue;
      if (s === "off" && prev === "on") this.offAt[id] = Date.now();
      this.lastState[id] = s;
    }
  }

  /** Device-tile cooldown of the panel dehumidifier (Settings gates it). */
  device(suffix: string): Cooldown | null {
    const o = this.ctx.options;
    if (suffix !== "dehumidifier" || !o.get("cooldownShow") || !o.get("cooldownDevice")) return null;
    const p = this.ctx.panel;
    const rh = Number(this.state(ids.humidity(p)));
    const tgt = this.humiTarget();
    const demand = Number.isFinite(rh) && Number.isFinite(tgt) && rh > tgt + this.humiDeadband(p);
    return this.from(ids.dehumidifier(p), demand);
  }

  /** Outlet-tile cooldown, only for an outlet in Humidity / Dehumidifying. */
  outlet(slot: string, n: number): Cooldown | null {
    const o = this.ctx.options;
    if (!o.get("cooldownShow") || !o.get("cooldownOutlet")) return null;
    const dir = this.state(ids.outletField("select", slot, n, "humidity_device"));
    const mode = this.state(ids.outletMode(slot, n));
    if (mode !== "Humidity" || dir !== "Dehumidifying") return null;
    const rh = Number(this.state(ids.humidity(slot)));
    const tgt = this.humiTarget(slot);
    const demand = Number.isFinite(rh) && Number.isFinite(tgt) && rh > tgt + this.humiDeadband(slot);
    return this.from(ids.outletSwitch(slot, n), demand);
  }

  anyActive(): boolean {
    const o = this.ctx.options;
    if (!o.get("cooldownShow")) return false;
    if (o.get("cooldownDevice") && this.device("dehumidifier")) return true;
    if (o.get("cooldownOutlet")) {
      for (const sl of this.ctx.model.outletSlots())
        for (const n of this.ctx.model.outletNums(sl))
          if (this.outlet(sl, n)) return true;
    }
    return false;
  }

  /** Countdown pill: "cd-device" centres it in a device tile, "cd-outlet" in an outlet tile. */
  pill(cd: Cooldown | null, cls = ""): unknown {
    if (!cd) return nothing;
    const pct = Math.max(0, Math.min(100, (cd.remaining / this.secs) * 100));
    const warn = "var(--warning-color,#ff9800)";
    return html`
      <div class="cd-pill ${cls}" role="timer"
        title=${loc("Compressor lockout after turning off — it can't restart until this reaches 0:00")}>
        <span class="cd-txt" style="color:${warn}">
          <ha-icon icon="mdi:timer-sand" style="--mdc-icon-size:14px"></ha-icon>
          ${cd.waiting ? loc("Starts in") : loc("Cooldown")} ${fmtMMSS(cd.remaining)}
        </span>
        <div class="cd-bar"><div class="cd-fill" style="width:${pct.toFixed(1)}%;background:${warn}"></div></div>
      </div>`;
  }

  /** Run the 1 Hz re-render only while a countdown is active and the card is visible. */
  sync(visible: boolean): void {
    const want = visible && this.anyActive();
    if (want && this.timer === undefined) {
      this.timer = setInterval(() => this.ctx.requestUpdate(), 1000);
    } else if (!want) {
      this.stop();
    }
  }

  stop(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /** Panel changed: forget the witnessed transitions. */
  reset(): void {
    this.stop();
    this.offAt = {};
    this.lastState = {};
  }
}
