// Audit: Outlets tab of the tent card.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Driver } from "../harness/driver";
import { st } from "../harness/fake-hass";
import { panelOutletsHass, stationHassLang } from "../harness/fixtures-outlets";
import { mount, unmountAll } from "../harness/driver";
import { load, only } from "./_mount";

const TENT = "spider-farmer-card";
const cfg = { type: "custom:spider-farmer-card", panel: "dp1", outlets: ["ac5"] };
const AS = "sensor.sf_dp1_alarm_settings";

beforeAll(load);
afterEach(() => { document.body.innerHTML = ""; });

async function outletsTab(d: Driver): Promise<void> {
  if (d.has(".tab", "Outlets")) await d.tab("Outlets");
}
/** The panel's alarm_settings sensor goes unavailable (controller offline): HA drops its attributes. */
async function panelOffline(d: Driver): Promise<void> {
  await d.setHass(d.hass.with({ [AS]: st(AS, "unavailable", { friendly_name: "SF Display Panel 4E01 Alarm Settings" }) }));
}

describe("Light Env direction while card_options are missing", () => {
  // AUDIT-K10: oletdir_<slot>_<n> keeps the direction the card last knew even while the
  // panel's alarm_settings sensor is unavailable, so an Apply in the pop of a Light Env
  // outlet that follows NIGHT (here: a rename) re-sends "Night", not the "Day" fallback.
  // Precondition: the nested strip is still online while the panel is not, and the
  // first-paint blob has customNames=true.
  it("rename of a Night Light Env outlet keeps direction Night", async () => {
    const hass = () => {
      localStorage.setItem("sf-colors-dp1", JSON.stringify({ customNames: true }));
      return panelOutletsHass({ custom_outlet_names: "1", oletdir_ac5_4: "Night" }, "en",
        { "select.sf_ac5_outlet_4_mode": "Light Env" });
    };
    const rew = await only(TENT, cfg, hass, async (d) => {
      await outletsTab(d);
      await panelOffline(d);
      await d.click(d.all(".tile-outlet")[3]);
      await d.change(d.find(".toggle-row", "Name").querySelector("input")!, "Night light", ["input"]);
      await d.apply();
    });
    expect(rew).toEqual([
      ["sf", "set_outlet_env", { entity_id: "select.sf_ac5_outlet_4_mode", enabled: true, mode: "Light Env", direction: "Night" }],
      ["sf", "set_card_option", { entity_id: AS, key: "oletdir_ac5_4", value: "Night" }],
      ["sf", "set_card_option", { entity_id: AS, key: "outlet_name_ac5_4", value: "Night light" }],
    ]);
  });
});

describe("Outlet quick-toggle profile consumed before HA echoed it", () => {
  // AUDIT-K13: a quick-off then quick-on before HA echoed the snapshot write sends a
  // clearing write for olq_<slot>_<n>, so the late echo does not restore the consumed
  // profile and the running outlet's quick button does not show a saved profile again.
  it("a consumed outlet profile does not come back with the late echo", async () => {
    const rew = await only(TENT, cfg,
      () => panelOutletsHass({ outlet_quick: "1", outlet_quick_remember: "1" }, "en", { "switch.sf_ac5_outlet_2": "on" }),
      async (d) => {
        await outletsTab(d);
        await d.click(d.all(".oq-row .oq-btn")[1]);                       // quick-off: saves olq_ac5_2
        const sw = d.hass.states["switch.sf_ac5_outlet_2"];
        await d.setHass(d.hass.with({ "switch.sf_ac5_outlet_2": { ...sw, state: "off" } }));
        await d.click(d.all(".oq-row .oq-btn")[1]);                       // quick-on: restores, consumes
        const snap = (d.hass.calls.find((c) => c[2].key === "olq_ac5_2")?.[2].value) as string;
        const as = d.hass.states[AS];
        // HA now echoes the first write (and the outlet runs again).
        await d.setHass(d.hass.with({
          "switch.sf_ac5_outlet_2": { ...sw, state: "on" },
          [AS]: { ...as, attributes: { ...as.attributes, card_options: { ...(as.attributes.card_options as object), olq_ac5_2: snap } } },
        }));
      },
      (d) => ({
        clears: d.hass.calls.filter((c) => c[2].key === "olq_ac5_2" && c[2].value === "").length,
        btn: d.all(".oq-row .oq-btn")[1].className.split(/\s+/).filter(Boolean),
      }));
    expect(rew.clears).toBe(1);
    expect(rew.btn).not.toContain("on");
  });
});

describe("S-Station Light Env direction while card_options are missing", () => {
  // S-Station pop counterpart of the AC-strip case above: with the card settings not
  // loaded, a rename of a Light Env socket sends nothing to the socket (no direction,
  // no Manual re-write) rather than falling back to "Day" and switching a Night socket.
  it("rename of a Light Env socket sends nothing to the socket while the direction is unknown", async () => {
    const SAS = "sensor.sf_st1_alarm_settings";
    const loaded = stationHassLang({ oletdir_st1_1: "Night" }, "en", { "select.sf_st1_outlet_1_mode": "Light Env" });
    const attrs = { ...(loaded.states[SAS]?.attributes ?? {}) } as Record<string, unknown>;
    delete attrs.card_options;                       // card settings not loaded (yet)
    localStorage.setItem("sf-colors-st1", JSON.stringify({ customNames: true }));   // first-paint blob: names on
    const d = await mount(TENT, { type: "custom:spider-farmer-card", panel: "st1" },
      loaded.with({ [SAS]: st(SAS, loaded.states[SAS]?.state ?? "0 on", attrs) }));
    await d.click(d.all(".tile-outlet")[0]);
    await d.change(d.root.querySelector(".soil-pop .toggle-row input[type=text]")!, "Night light", ["input"]);
    await d.apply();
    // Nothing goes to the socket: no Manual re-write, no direction (the name itself waits for the
    // card settings, like every card-option write while they are not loaded).
    const device = d.hass.calls.filter(([, svc, data]) => svc === "set_outlet_env" || svc === "set_outlet_config"
      || (svc === "set_card_option" && String((data as { key?: string }).key).startsWith("oletdir_")));
    expect(device).toEqual([]);
    unmountAll();
  });
});
