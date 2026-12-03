// Audit: device tiles / pops of the tent card.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Driver } from "../harness/driver";
import { devicesHass } from "../harness/fixtures-devices";
import { load, only } from "./_mount";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const norm = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const tile = (d: Driver, label: string) =>
  d.all(".tile-device").find((t) => norm(t.querySelector(".tl-name")) === label) as HTMLElement;
const row = (d: Driver, label: string) =>
  d.all(".soil-pop .dev-row").find((r) => norm(r.querySelector(".dev-lbl")) === label) as HTMLElement;

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

describe("Saving… indicator across a re-attach", () => {
  // AUDIT-K11: disconnectedCallback -> ctx.dispose() -> SavingIndicator.dispose()
  // clears the 12 s safety cap but leaves `saving = true`. HA re-attaches cards
  // (switching dashboard views and back, masonry column re-layout); after that the
  // pop's Apply/Discard stay disabled with "Saving…" until some hass update that
  // passes shouldUpdate happens to run check(). A cap timer that survived
  // the detach would wrongly re-enable the bar after 12 s.
  it("the Apply bar recovers 12 s after Apply even when the card was re-attached", async () => {
    const rew = await only(TENT, cfg, () => devicesHass(), async (d) => {
      await d.click(tile(d, "Fan"));
      await d.change(row(d, "Speed").querySelector("select")!, "70", ["change"]);
      await d.apply();
      const el = d.el;
      el.remove();
      document.body.appendChild(el);
      await d.settle(13_000);
    }, (d) => d.texts(".soil-pop .save-btn"));
    // The 12 s safety cap survives the detach: the bar goes back to "Apply", not stuck "Saving…".
    expect(rew).toEqual(["Apply"]);
  });
});

describe("German device pops", () => {
  // Both dehumidifier wind speeds are translated (Low -> Niedrig, High -> Hoch).
  it("translate both dehumidifier wind speeds", async () => {
    const rew = await only(TENT, cfg, () => devicesHass({}, {}, "de"), async (d) => {
      await d.click(tile(d, "Luftentfeuchter"));
    }, (d) => [...(row(d, "Windstärke")?.querySelectorAll("option") ?? [])].map((o) => norm(o)));
    expect(rew).toEqual(["Niedrig", "Hoch"]);
  });

  // The tile value (dehumidifier running at level High) is translated to "Hoch".
  it("translate the dehumidifier level on the tile", async () => {
    const rew = await only(TENT, cfg, () => devicesHass({}, {}, "de"), async () => undefined,
      (d) => norm(tile(d, "Luftentfeuchter").querySelector(".tile-val")));
    expect(rew).toBe("Hoch");
  });
});
