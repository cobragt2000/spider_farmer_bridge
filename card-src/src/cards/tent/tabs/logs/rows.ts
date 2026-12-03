// Shared pieces of the Outlets Log and Device Log tabs (
// 6513-6529, 6697-6742): range buttons, one timeline row with its expandable
// event list, the time axis, and a refresher that re-reads the history while
// the tab is open and the card visible.

import { html, nothing } from "lit";
import { ids } from "../../../../core/ids";
import { loc } from "../../../../core/i18n";
import { onKeyActivate } from "../../../../ui/a11y";
import { VisibilityController } from "../../../../ui/visibility";
import type { TabId, TentContext } from "../../context";
import { LOG_RANGES, ago, axisMarks, duration, eventTime, events, segments, tickStyle } from "./timeline";

/** Re-render interval while a log tab is shown; history older than MAX_AGE is topped up. */
export const REFRESH_MS = 60_000;
export const MAX_AGE_MS = 30_000;

/** Range buttons (1h … 7d); the choice is saved at once (olog_range). */
export function rangeBar(ctx: TentContext): unknown {
  ctx.r.get(ids.alarmSettings(ctx.panel)); // olog_range lives in its card_options
  const accent = ctx.accent();
  const cur = ctx.options.get("ologRange");
  return html`<div class="olog-range">${LOG_RANGES.map(([h, label]) => html`<button
      class="olog-rb ${cur === h ? "on" : ""}" aria-pressed=${cur === h ? "true" : "false"}
      style=${cur === h ? `background:${accent};border-color:transparent;color:#fff` : ""}
      @click=${() => void ctx.options.set("ologRange", h)}>${loc(label)}</button>`)}</div>`;
}

export function axis(range: number): unknown {
  return html`<div class="olog-axis">${axisMarks(range).map((m) => html`<span>${m}</span>`)}</div>`;
}

export interface LogRowOpts {
  eid: string;
  /** Name cell content (outlet name, or icon + device label). */
  name: unknown;
  open: boolean;
  onToggle: () => void;
  /** Shown in the expansion when the window has no transitions. */
  empty: string;
  now: number;
}

/** One on/off timeline row (+ its event list when open). */
export function logRow(ctx: TentContext, o: LogRowOpts): unknown {
  const range = ctx.options.get("ologRange");
  const start = o.now - range * 3600 * 1000;
  ctx.history.ensure(o.eid, range, MAX_AGE_MS);
  const series = ctx.history.onoff(o.eid, range);
  const tr = series.data ?? [];
  const onNow = ctx.r.get(o.eid)?.state === "on";
  const last = tr.length ? tr[tr.length - 1].t : null;
  const cur = onNow ? loc("On now") : last ? loc("Off · {ago}", { ago: ago(o.now - last) }) : loc("Off");
  const loading = series.loading && !tr.length;
  const failed = !!series.error && !series.loading && !tr.length;
  const evs = o.open ? events(tr, o.now) : [];
  return html`
      <div class="olog-row" role="button" tabindex="0" aria-expanded=${o.open ? "true" : "false"}
        @click=${o.onToggle} @keydown=${onKeyActivate(o.onToggle)}>
        <div class="olog-nm">${o.name}<span class="olog-cur">${cur}</span></div>
        <div class="olog-tl" style=${tickStyle(range)}>
          ${loading ? html`<span class="olog-load">${loc("Loading…")}</span>`
            : failed ? html`<span class="olog-load">${loc("History unavailable")}</span>`
            : segments(tr, start, o.now).map((g) => html`<span class="olog-seg"
                style="left:${g.left.toFixed(2)}%;width:${Math.max(0.4, g.width).toFixed(2)}%"></span>`)}
        </div>
        <ha-icon class="olog-chev" icon=${o.open ? "mdi:chevron-up" : "mdi:chevron-down"}></ha-icon>
      </div>
      ${o.open ? html`<div class="olog-exp">
        ${evs.length ? evs.map((ev) => html`<div class="olog-ev">
            <span><span class=${ev.on ? "on" : "off"}>${ev.on ? loc("On") : loc("Off")}</span> · ${eventTime(ev.t, ctx.options.get("hour12"))}</span>
            <span class="dur">${ev.dur != null ? duration(ev.dur) : "—"}</span>
          </div>`)
        : html`<div class="olog-ev" style="color:var(--secondary-text-color)">${o.empty}</div>`}
      </div>` : nothing}`;
}

/**
 * Re-renders a log tab every REFRESH_MS while it is the active tab and the card
 * is visible, so the timeline moves and new switch events are fetched.
 */
export class LogRefresher {
  private timer?: ReturnType<typeof setInterval>;
  private readonly vis: VisibilityController;

  constructor(private readonly ctx: TentContext, private readonly tab: TabId) {
    this.vis = new VisibilityController(ctx.host, (visible) => {
      if (visible && this.ctx.tab === this.tab) this.ctx.requestUpdate();
      else this.stop();
    });
  }

  /** Called from render: keep ticking while shown. */
  arm(): void {
    if (this.timer || !this.vis.visible) return;
    this.timer = setInterval(() => {
      if (this.ctx.tab !== this.tab || !this.vis.visible) this.stop();
      else this.ctx.requestUpdate();
    }, REFRESH_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
