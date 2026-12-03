// Snapshot scenarios of <ppfd-3d-card> and its editor. Each one installs the fake
// three.js (hass() runs before the card is created) and restores it in result().
// Results: service calls (byte-identical settings JSON), rendered texts and
// input values, the live 3D labels, localStorage.
import type { Scenario } from "../scenario";
import type { Driver } from "../../harness/driver";
import { st, type FakeHass } from "../../harness/fake-hass";
import { dp2States, installFakeThree, liveLabels, ppfdHass, realFrames, restoreFakeThree } from "../../harness/fixtures-ppfd";

const TAG = "ppfd-3d-card";
const CFG = { type: "custom:ppfd-3d-card", card_id: "g1", panel: "dp1", light_model: "SE4500" };

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function cg(d: Driver, label: string): Element {
  const hit = d.all(".cg").find((c) => text(c.querySelector(".cl")).startsWith(label));
  if (!hit) throw new Error(`no .cg "${label}" (have: ${d.all(".cg .cl").map(text).join(" | ")})`);
  return hit;
}
const input = (d: Driver, label: string) => cg(d, label).querySelector("input, select") as HTMLInputElement;
// Heights are given in inches; the card's metric height sliders run in
// whole centimetres (data-unit="cm"), so they get the centimetre the label shows.
const setValue = (d: Driver, label: string, v: string) => {
  const el = input(d, label);
  return d.change(el, el.dataset?.unit === "cm" ? String(Math.round(Number(v) * 2.54)) : v);
};

async function check(d: Driver, sel: string, on: boolean): Promise<void> {
  const el = d.root.querySelector(sel) as HTMLInputElement;
  el.checked = on;
  el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  await d.settle();
}

function fields(d: Driver): unknown[] {
  return d.all(".cg").map((c) => [
    text(c.querySelector(".cl")),
    ...[...c.querySelectorAll("input, select")].map((i) => {
      const el = i as HTMLInputElement;
      return [el.value, el.disabled];
    }),
  ]);
}

function viewSnap(d: Driver): Record<string, unknown> {
  return {
    title: d.texts(".title"),
    model: (d.root.querySelector(".top select option[selected]") as HTMLOptionElement | null)?.value,
    tabs: d.texts(".tab.on"),
    stats: d.texts(".stat"),
    pnote: d.texts(".pnote"),
    zone: d.texts(".zone"),
    fields: fields(d),
  };
}

function setSnap(d: Driver): Record<string, unknown> {
  const apply = d.root.querySelector(".save-btn") as HTMLButtonElement | null;
  return {
    sec: d.texts(".sec"),
    hints: d.texts(".hint"),
    cnote: d.texts(".cnote"),
    placement: d.texts(".pbtn.on"),
    auto: (d.root.querySelector(".setrow input") as HTMLInputElement).checked,
    fields: fields(d),
    dots: d.all(".pmapdot").map((c) => [c.getAttribute("cx"), c.getAttribute("cy")]),
    applyEnabled: apply ? !apply.disabled : null,
  };
}

function storage(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(localStorage).sort()) out[k] = localStorage.getItem(k) ?? "";
  return out;
}

/** Install the fake three.js, then build the hass. */
const withThree = (h: () => FakeHass) => (): FakeHass => {
  installFakeThree();
  return h();
};

/** Collected snapshots of a run (result() adds labels, calls and storage). */
const snaps = new Map<string, unknown[]>();
const snap = (name: string, v: unknown) => { const a = snaps.get(name) ?? []; a.push(v); snaps.set(name, a); };

function result(name: string, extra: (d: Driver) => Record<string, unknown> = () => ({})) {
  return (d: Driver): unknown => {
    const out = { snaps: snaps.get(name) ?? [], labels: liveLabels(), calls: d.hass.calls, ...extra(d) };
    snaps.delete(name);
    restoreFakeThree();
    return out;
  };
}

const SLIDER_BLOB = JSON.stringify({
  model: "SE5000", hin: 30, plantIn: 14, numPlants: 9, photo: 20, dim: 70, placement: "grid", rows: 3, cols: 3,
  margin: 0.2, cal: 1.1, calRef: '12" + 24"', custom: [], tW: 1.2192, tL: 1.2192, tH: 2.1336, auto: false, src: "",
});

const scenarios: Scenario[] = [
  {
    name: "ppfd-view-render",
    tag: TAG, config: CFG,
    hass: withThree(() => ppfdHass()),
    run: async (d) => {
      await realFrames();
      snap("ppfd-view-render", viewSnap(d));
    },
    result: result("ppfd-view-render"),
  },
  {
    name: "ppfd-view-sliders-imperial",
    tag: TAG, config: { ...CFG, title: "Tent A" },
    hass: withThree(() => ppfdHass({}, [], { imperial: true })),
    run: async (d) => {
      const n = "ppfd-view-sliders-imperial";
      snap(n, viewSnap(d));
      await setValue(d, "Light height", "30");
      await setValue(d, "Plant height", "14");
      await setValue(d, "Brightness", "70");
      await d.change(d.root.querySelector(".top select") as HTMLSelectElement, "SF2000", ["change"]);
      await d.settle(300);
      snap(n, { callsBeforeDebounce: d.hass.calls.length });
      await realFrames();
      snap(n, viewSnap(d));
    },
    result: result("ppfd-view-sliders-imperial", () => ({ storage: storage() })),
  },
  {
    name: "ppfd-settings-apply",
    tag: TAG, config: CFG,
    hass: withThree(() => ppfdHass()),
    run: async (d) => {
      const n = "ppfd-settings-apply";
      await d.tab("Settings");
      snap(n, setSnap(d));
      await setValue(d, "Number of plants", "4");
      await setValue(d, "Photoperiod (h)", "12");
      await d.click(d.find(".pbtn", "Perimeter"));
      await setValue(d, "Edge margin", "25");
      await setValue(d, "Width (m)", "1.5");
      await setValue(d, "Height (m)", "1");
      snap(n, setSnap(d));
      snap(n, { callsBeforeApply: d.hass.calls.length });
      await d.apply();
      snap(n, setSnap(d));
      await d.tab("View");
      await realFrames();
      snap(n, viewSnap(d));
    },
    result: result("ppfd-settings-apply"),
  },
  {
    name: "ppfd-settings-grid-discard",
    tag: TAG, config: { ...CFG, unit_system: "imperial" },
    hass: withThree(() => ppfdHass()),
    run: async (d) => {
      const n = "ppfd-settings-grid-discard";
      await d.tab("Settings");
      await d.click(d.find(".pbtn", "Grid"));
      await setValue(d, "Rows", "3");
      await setValue(d, "Columns", "4");
      await setValue(d, "Length (ft)", "8");
      snap(n, setSnap(d));
      await d.click(d.root.querySelector(".discard-btn") as HTMLElement);
      snap(n, setSnap(d));
      await d.click(d.find(".pbtn", "Grid"));
      await setValue(d, "Rows", "12");
      await setValue(d, "Columns", "12");
      await d.click(d.find(".pbtn", "Row"));
      snap(n, setSnap(d));
    },
    result: result("ppfd-settings-grid-discard"),
  },
  {
    name: "ppfd-custom-drag",
    tag: TAG, config: CFG,
    hass: withThree(() => ppfdHass()),
    run: async (d) => {
      const n = "ppfd-custom-drag";
      await d.tab("Settings");
      await setValue(d, "Number of plants", "3");
      await d.click(d.find(".pbtn", "Custom"));
      snap(n, setSnap(d));
      const drag = async (i: number, dx: number, dy: number) => {
        const dot = d.all(".pmapdot")[i];
        const svgEl = d.root.querySelector("svg.pmap") as SVGSVGElement;
        const cx = Number(dot.getAttribute("cx")), cy = Number(dot.getAttribute("cy"));
        dot.dispatchEvent(new PointerEvent("pointerdown", { clientX: cx + 1, clientY: cy - 1, pointerId: 1, bubbles: true, composed: true }));
        svgEl.dispatchEvent(new PointerEvent("pointermove", { clientX: cx + 1 + dx / 2, clientY: cy - 1 + dy / 2, pointerId: 1, bubbles: true, composed: true }));
        svgEl.dispatchEvent(new PointerEvent("pointermove", { clientX: cx + 1 + dx, clientY: cy - 1 + dy, pointerId: 1, bubbles: true, composed: true }));
        svgEl.dispatchEvent(new PointerEvent("pointerup", { clientX: cx + 1 + dx, clientY: cy - 1 + dy, pointerId: 1, bubbles: true, composed: true }));
        await d.settle();
      };
      await drag(0, 20, 5);
      await drag(2, -60, 30);
      snap(n, setSnap(d));
      await d.apply();
      // A staged drag, then a View-tab save: the applied positions are written.
      await drag(1, 10, -10);
      snap(n, setSnap(d));
      await d.tab("View");
      await setValue(d, "Light height", "24");
      await d.settle(800);
      await realFrames();
      snap(n, viewSnap(d));
      await d.tab("Settings");
      await d.click(d.root.querySelector(".discard-btn") as HTMLElement);
      snap(n, setSnap(d));
    },
    result: result("ppfd-custom-drag"),
  },
  {
    name: "ppfd-calibrate-meter",
    tag: TAG, config: { ...CFG, light_model: "SF4000" },
    hass: withThree(() => ppfdHass({}, [], { drop: ["sensor.sf_dp1_ppfd"] })),
    run: async (d) => {
      const n = "ppfd-calibrate-meter";
      await d.tab("Settings");
      snap(n, setSnap(d));
      await d.change(d.root.querySelector("#cal12") as HTMLInputElement, "1500");
      await d.change(d.root.querySelector("#cal24") as HTMLInputElement, "820");
      await d.click(d.find(".pbtn", "Calibrate"));
      snap(n, setSnap(d));
      await d.tab("View");
      await realFrames();
      snap(n, viewSnap(d));
      await d.tab("Settings");
      await d.click(d.find(".pbtn", "Reset"));
      snap(n, setSnap(d));
    },
    result: result("ppfd-calibrate-meter"),
  },
  {
    name: "ppfd-calibrate-sensor",
    tag: TAG, config: CFG,
    hass: withThree(() => ppfdHass()),
    run: async (d) => {
      const n = "ppfd-calibrate-sensor";
      await d.tab("Settings");
      snap(n, setSnap(d));
      await d.click(d.find(".pbtn", "Calibrate from panel sensor"));
      snap(n, setSnap(d));
      await d.tab("View");
      await realFrames();
      snap(n, viewSnap(d));
    },
    result: result("ppfd-calibrate-sensor"),
  },
  {
    name: "ppfd-server-blob",
    tag: TAG, config: CFG,
    hass: withThree(() => ppfdHass({ "ppfd:g1": SLIDER_BLOB })),
    run: async (d) => {
      const n = "ppfd-server-blob";
      await realFrames();
      snap(n, viewSnap(d));
      await d.tab("Settings");
      snap(n, setSnap(d));
      await d.tab("View");
      await setValue(d, "Brightness", "55");
      await d.settle(800);
    },
    result: result("ppfd-server-blob", () => ({ storage: storage() })),
  },
  {
    name: "ppfd-auto-brightness",
    tag: TAG,
    config: {
      type: "custom:ppfd-3d-card", panel: "dp1", card_id: "ppfd_tab_dp1", title: "Grow Tent",
      defaults: { auto_brightness: true, brightness_source: "light.sf_dp1_light_1" },
    },
    hass: withThree(() => ppfdHass()),
    run: async (d) => {
      const n = "ppfd-auto-brightness";
      snap(n, viewSnap(d));
      await d.setHass(d.hass.with({
        "light.sf_dp1_light_1": st("light.sf_dp1_light_1", "on", { brightness: 128, friendly_name: "SF Display Panel 4E01 Light 1" }),
        "select.sf_dp1_light_1_mode": st("select.sf_dp1_light_1_mode", "Time Slot", { options: ["Manual", "Time Slot"] }),
      }));
      await realFrames();
      snap(n, viewSnap(d));
      await d.tab("Settings");
      snap(n, setSnap(d));
      await check(d, ".setrow input", false);
      snap(n, setSnap(d));
      await check(d, ".setrow input", true);
      await d.change(input(d, "Light source"), "number.sf_dp1_light_1_schedule_brightness", ["change"]);
      snap(n, setSnap(d));
      await d.change(input(d, "Light source"), "light.sf_dp1_light_2", ["change"]);
      await d.apply();
      await d.tab("View");
      snap(n, viewSnap(d));
    },
    result: result("ppfd-auto-brightness"),
  },
  {
    name: "ppfd-storage-first-sorted-panel",
    tag: TAG,
    config: { type: "custom:ppfd-3d-card", card_id: "g2", defaults: { auto_brightness: true, brightness_source: "light.sf_dp2_light_1" } },
    hass: withThree(() => ppfdHass({}, [
      ...dp2States(),
      st("sensor.sf_ac10_alarm_settings", "0 on", { settings: {}, card_options: {} }),
    ])),
    run: async (d) => {
      const n = "ppfd-storage-first-sorted-panel";
      snap(n, viewSnap(d));
      await setValue(d, "Light height", "20");
      await d.settle(800);
    },
    result: result("ppfd-storage-first-sorted-panel", () => ({ storage: storage() })),
  },
  {
    name: "ppfd-local-cache-quota",
    tag: TAG, config: CFG,
    hass: withThree(() => {
      localStorage.setItem("ppfd3d:dp1:ppfd:g1", JSON.stringify({ model: "G3000", hin: 26, dim: 60, numPlants: 1, placement: "row", tW: 0.9144, tL: 0.9144, tH: 1.8288 }));
      localStorage.setItem("ppfd3d:dp9:ppfd:other", "{}");
      localStorage.setItem("ppfd3d:nopanel:ppfd:x", "{}");
      localStorage.setItem("sf-colors-dp1", "{}");
      // The first write of our key fails as over quota.
      // (happy-dom binds Storage methods to the instance; defineProperty replaces the bound one.)
      const orig = localStorage.setItem.bind(localStorage);
      let failed = false;
      const put = (fn: Storage["setItem"]) =>
        Object.defineProperty(localStorage, "setItem", { value: fn, configurable: true, writable: true });
      put((k: string, v: string) => {
        if (!failed && k === "ppfd3d:dp1:ppfd:g1") { failed = true; throw new DOMException("full", "QuotaExceededError"); }
        return orig(k, v);
      });
      (globalThis as { __ppfdRestoreStorage?: () => void }).__ppfdRestoreStorage = () => put(orig);
      return ppfdHass({}, [], { drop: ["sensor.sf_dp1_alarm_settings"] });
    }),
    run: async (d) => {
      const n = "ppfd-local-cache-quota";
      await realFrames();
      snap(n, viewSnap(d));
      await setValue(d, "Plant height", "16");
      await d.settle(800);
    },
    result: result("ppfd-local-cache-quota", () => {
      (globalThis as { __ppfdRestoreStorage?: () => void }).__ppfdRestoreStorage?.();
      return { storage: storage() };
    }),
  },
  // ── Controller offline after the load: the stored blob was read, writes keep it ──
  {
    name: "ppfd-offline-view-change",
    tag: TAG, config: CFG,
    hass: withThree(() => ppfdHass({ "ppfd:g1": SLIDER_BLOB })),
    run: async (d) => {
      await d.unavailable("sensor.sf_dp1_alarm_settings");
      await setValue(d, "Light height", "28");
      await d.settle(800);
    },
    result: result("ppfd-offline-view-change"),
  },
];

// ── editor ──────────────────────────────────────────────────────────────────
const EDITOR_EVENTS: unknown[] = [];
const maskId = (c: Record<string, unknown>) =>
  ({ ...c, card_id: typeof c.card_id === "string" && /^ppfd_[a-z0-9]{1,6}$/.test(c.card_id) ? "ppfd_<random>" : c.card_id });

scenarios.push({
  name: "ppfd-editor",
  tag: "spider-ppfd-card-editor",
  config: { type: "custom:ppfd-3d-card", title: "PPFD", unit_system: "metric", defaults: { height_inches: 20 } },
  hass: () => {
    EDITOR_EVENTS.length = 0;
    document.addEventListener("config-changed", (e) => {
      EDITOR_EVENTS.push(maskId((e as CustomEvent<{ config: Record<string, unknown> }>).detail.config));
    });
    return ppfdHass();
  },
  run: async (d) => {
    const lbl = (t: string) => d.all("label.pf").find((l) => text(l.querySelector("span")) === t)!;
    const field = (t: string) => lbl(t).querySelector("input, select") as HTMLInputElement;
    snap("ppfd-editor", d.all("label.pf").map((l) => [text(l.querySelector("span")), (l.querySelector("input, select") as HTMLInputElement).value]));
    await d.change(field("Title"), "My PPFD", ["change"]);
    await d.change(field("Light model"), "G1000W", ["change"]);
    await d.change(field("Light height (cm)"), "61", ["change"]);
    await d.change(field("Width"), "1.2", ["change"]);
    await d.change(field("Plants"), "4", ["change"]);
    const cb = lbl("Auto-read brightness from a light").querySelector("input") as HTMLInputElement;
    cb.checked = true;
    cb.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await d.settle();
    await d.change(field("Light source"), "light.sf_dp1_light_1", ["change"]);
    await d.change(field("Units"), "imperial", ["change"]);
    snap("ppfd-editor", d.all("label.pf").map((l) => [text(l.querySelector("span")), (l.querySelector("input, select") as HTMLInputElement).value]));
    await d.change(field("Height"), "7", ["change"]);
  },
  result: () => {
    const out = { snaps: snaps.get("ppfd-editor") ?? [], events: [...EDITOR_EVENTS] };
    snaps.delete("ppfd-editor");
    return out;
  },
});

export default scenarios;
