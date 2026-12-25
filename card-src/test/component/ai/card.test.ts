// <spider-ai-card>: render skipping, live card_options, error handling, in-card
// confirm, status-line timers, keyboard + ARIA, config changes, editor.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mount, unmountAll, type Driver } from "../../harness/driver";
import { st } from "../../harness/fake-hass";
import { THERMAL_OK, aiAttributes, aiHass, aiSensor, dp2States } from "../../harness/fixtures-ai";

function commentNodes(root: Node): Comment[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const out: Comment[] = [];
  while (walker.nextNode()) out.push(walker.currentNode as Comment);
  return out;
}

beforeAll(async () => {
  await import("../../../src/index");
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const cfg = { type: "custom:spider-ai-card", panel: "dp1" };
const alarmSettings = (co: Record<string, string>, rssi = -58) =>
  st("sensor.sf_dp1_alarm_settings", "3 on", { settings: {}, card_options: co, wifi_rssi: rssi });
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
const toasts = (d: Driver): string[] => {
  const out: string[] = [];
  document.addEventListener("hass-notification", (e) => out.push((e as CustomEvent<{ message: string }>).detail.message));
  return out;
};
const learningSelect = (d: Driver) =>
  d.find(".toggle-row", "Learning speed", { prefix: true }).querySelector("select") as HTMLSelectElement;
const flush = async (d: Driver) => { for (let i = 0; i < 4; i++) await d.settle(); };

describe("spider-ai-card", () => {
  it("skips Overview renders for hass updates that touched nothing it shows", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    const spy = vi.spyOn(d.el as unknown as { render: () => unknown }, "render");
    await d.setHass(d.hass.with({ "sensor.router_signal": st("sensor.router_signal", "-70") }));
    // alarm_settings changing only its wifi_rssi: no AI option changed
    await d.setHass(d.hass.with({ "sensor.sf_dp1_alarm_settings": alarmSettings({}, -61) }));
    expect(spy).not.toHaveBeenCalled();
    await d.setHass(d.hass.with({ "sensor.sf_dp1_ai_confidence": aiSensor("dp1", aiAttributes(), "52.0") }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(d.root.querySelector(".gauge")!.getAttribute("aria-label")).toBe("AI learning confidence 52%");
    // a new learning sensor (panel list changed) renders
    await d.setHass(d.hass.with(Object.fromEntries(dp2States().map((e) => [e.entity_id, e]))));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("follows AI card_options changed on another device", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    await d.setHass(d.hass.with({ "sensor.sf_dp1_alarm_settings": alarmSettings({ ai_closed_models: "{\"vpd\":true}" }) }));
    expect(d.all(".model.closed")).toHaveLength(1);
    await d.setHass(d.hass.with({ "sensor.sf_dp1_alarm_settings": alarmSettings({ ai_hide_tabs: "1" }) }));
    expect(d.all(".tab")).toHaveLength(0);
  });

  it("always renders the Settings tab and shows a server value live", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    await d.tab("Settings");
    expect(learningSelect(d).value).toBe("slow");
    await d.setHass(d.hass.with({ "sensor.sf_dp1_alarm_settings": alarmSettings({ dev_ai_learn_level: "medium" }) }));
    expect(learningSelect(d).value).toBe("medium");
  });

  it("a failed immediate write raises a toast and rolls the collapse back", async () => {
    const h = aiHass();
    h.failNext.set("sf.set_card_option", "Device control is disabled");
    const d = await mount("spider-ai-card", cfg, h);
    const msgs = toasts(d);
    await d.click(d.find(".model-h", "VPD", { prefix: true }));
    await flush(d);
    expect(h.calls).toHaveLength(1);
    expect(msgs[0]).toContain("Device control is disabled");
    expect(d.all(".model.closed")).toHaveLength(0);
  });

  it("Apply writes only keys whose staged value differs", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    await d.tab("Settings");
    await d.change(learningSelect(d), "fast", ["change"]);
    await d.change(learningSelect(d), "slow", ["change"]);
    expect(d.all(".save-btn")[0].hasAttribute("disabled")).toBe(true);
    await d.toggle("Hide the tab bar — tap the card title to show it again");
    await d.apply();
    expect(d.hass.calls.map((c) => c[2].key)).toEqual(["ai_hide_tabs"]);
  });

  it("cancelling the in-card confirm calls nothing (button and Escape)", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    await d.tab("Settings");
    await d.click(d.find(".reseed", "Clean learning data"));
    const dialog = d.root.querySelector(".sf-confirm")!;
    expect(dialog.getAttribute("role")).toBe("alertdialog");
    expect(d.texts(".sf-confirm-msg")[0]).toContain("Clean learning data — start over?");
    await d.click(d.root.querySelector(".sf-confirm-cancel")!);
    await d.click(d.find("button.pseg", "Load", { root: d.find(".prof-row", "Old tent", { prefix: true }) }));
    expect(d.texts(".sf-confirm-msg")[0]).toContain("Profile: blower, fan, light_1");
    key(d.root.querySelector(".sf-confirm")!, "Escape");
    await flush(d);
    expect(d.root.querySelector(".sf-confirm")).toBeNull();
    expect(d.hass.calls).toEqual([]);
  });

  it("clears the status line after 9 s and leaves no timer behind on removal", async () => {
    vi.useFakeTimers();
    const d = await mount("spider-ai-card", cfg, aiHass());
    const msgs = toasts(d);
    await d.tab("Settings");
    await d.click(d.find(".reseed", "Clean learning data"));
    await d.confirmYes();
    await flush(d);
    expect(d.texts(".msg")).toEqual(["Wiped — learning fresh from live capture. Saved profiles kept."]);
    expect(msgs).toEqual([]);
    await vi.advanceTimersByTimeAsync(8900);
    await d.settle();
    expect(d.texts(".msg")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    await d.settle();
    expect(d.texts(".msg")).toEqual([]);

    // The profile action's 7 s clear timer must not outlive the card. Checked on that timer itself: the
    // global timer count also sees happy-dom's own timers, which under load were sometimes still pending.
    const setSpy = vi.spyOn(globalThis, "setTimeout");
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    await d.change(d.all(".prof-save input")[0], "Keep", ["input"]);
    await d.click(d.find(".prof-btn", "Save"));
    await flush(d);
    const at = setSpy.mock.calls.findIndex((c) => c[1] === 7000);
    expect(at).toBeGreaterThanOrEqual(0);
    const id = setSpy.mock.results[at].value;
    expect(clearSpy.mock.calls.some((c) => c[0] === id)).toBe(false);
    d.el.remove();
    expect(clearSpy.mock.calls.some((c) => c[0] === id)).toBe(true);
  });

  it("a newer message is not cleared by an older action's timer", async () => {
    vi.useFakeTimers();
    const d = await mount("spider-ai-card", cfg, aiHass());
    await d.tab("Settings");
    await d.change(d.all(".prof-save input")[0], "One", ["input"]);
    await d.click(d.find(".prof-btn", "Save"));
    await flush(d);
    await vi.advanceTimersByTimeAsync(5000);
    await d.click(d.find(".reseed", "Clean learning data"));
    await d.confirmYes();
    await flush(d);
    await vi.advanceTimersByTimeAsync(3000); // the save's 7 s would have passed
    await d.settle();
    expect(d.texts(".msg")).toEqual(["Wiped — learning fresh from live capture. Saved profiles kept."]);
  });

  it("a failed profile delete shows HA's toast", async () => {
    const h = aiHass();
    h.failNext.set("sf.ai_delete_profile", "not admin");
    const d = await mount("spider-ai-card", cfg, h);
    const msgs = toasts(d);
    await d.tab("Settings");
    await d.click(d.find(".prof-row", "Old tent", { prefix: true }).querySelector(".pdel")!);
    await d.confirmYes();
    await flush(d);
    expect(h.calls).toEqual([["sf", "ai_delete_profile", { id: 1 }]]);
    expect(msgs[0]).toContain("not admin");
  });

  it("is keyboard-operable with tab / switch / expander semantics", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    const list = d.root.querySelector("[role=tablist]")!;
    expect(d.root.querySelector(".tab.active")!.getAttribute("aria-selected")).toBe("true");
    expect(d.root.querySelector("[role=tabpanel]")).toBeTruthy();
    const head = d.find(".model-h", "Temperature", { prefix: true });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    key(head, "Enter");
    await flush(d);
    expect(d.hass.calls[0][2]).toMatchObject({ key: "ai_closed_models", value: "{\"temperature\":true}" });
    expect(d.root.querySelector(".reg.on")!.getAttribute("aria-pressed")).toBe("true");

    key(list, "ArrowRight");   // Overview -> Control
    await d.settle();
    key(list, "ArrowRight");   // Control -> Settings
    await d.settle();
    expect(d.texts(".tab.active")).toEqual(["Settings"]);
    const roles = d.find(".set-collapse-h", "Device roles");
    expect(roles.getAttribute("aria-expanded")).toBe("false");
    key(roles, " ");
    await d.settle();
    expect(d.find(".set-collapse-h", "Device roles").getAttribute("aria-expanded")).toBe("true");
    const sw = d.toggleIn("Hide the tab bar — tap the card title to show it again");
    expect(sw.getAttribute("role")).toBe("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");

    const title = d.root.querySelector(".title")!;
    expect(title.getAttribute("aria-expanded")).toBe("true");
    key(title, "Enter");
    await d.settle();
    expect(d.all(".tab")).toHaveLength(0);
    expect(d.root.querySelector(".title")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("a new config without a panel follows the first learning sensor again", async () => {
    const d = await mount("spider-ai-card", { ...cfg, panel: "dp2" }, aiHass({}, { secondPanel: true }));
    expect(d.texts(".ms")[0]).toMatch(/^812/);
    d.el.setConfig({ type: "custom:spider-ai-card" });
    await d.settle();
    expect(d.texts(".ms")[0]).toMatch(/^18.234/);
  });

  it("speaks German, with whole sentences around the bold words", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass({}, { language: "de" }));
    expect(d.texts(".countdown")).toEqual(["Aktualisiert live"]);
    await d.click(d.all(".tab")[2]);   // Overview, Control, Settings
    expect(d.texts(".note").join(" ")).toContain("Mittel ≈ 7 Tage, Schnell ≈ 3 Tage, Sofort ≈ 1 Tag. Wähle nach");
  });
});

describe("spider-ai-card: heat model and uncertainty (backend additions)", () => {
  const withNew = (o: Record<string, unknown> = {}) => aiHass({}, { thermal: "ok", uncertainty: true, ...o });
  const thRow = (d: Driver, key: string) => {
    const r = d.all(".th-row").find((e) => e.querySelector(".th-k")?.textContent?.replace(/\s+/g, " ").trim().startsWith(key));
    if (!r) throw new Error(`no heat-model row ${key}`);
    return { v: r.querySelector(".th-v")!.textContent!.trim(), title: r.getAttribute("title") };
  };
  /** Gain rows of one metric's response model (not the heat model's input rows). */
  const gainsOf = (d: Driver, metric: string) =>
    d.all(".gain-row:not(.sr-row)", d.find(".model:not(.th)", metric, { prefix: true }));
  const sensorWith = (patch: Record<string, unknown>) =>
    ({ "sensor.sf_dp1_ai_confidence": aiSensor("dp1", { ...aiAttributes(), ...patch }) });

  it("shows the heat model after the response models and before the grid", async () => {
    const d = await mount("spider-ai-card", cfg, withNew());
    expect(d.texts(".sec-h")).toEqual([
      "Per-Metric Response Models", "Heat model 47% conf 12.4 days", "Cross-coupling grid device → metric gain",
    ]);
    expect(d.find(".sec-h", "Heat model", { prefix: true }).querySelector(".chip")!.getAttribute("style"))
      .toBe("background:#e0a53b22;color:#e0a53b");
    expect(thRow(d, "Loss to the surroundings")).toEqual({ v: "3.2 ± 0.4 W/K", title: "Time constants: fast 18 min · slow 6.5 h" });
    expect(thRow(d, "Heater max.").v).toBe("+2.6 ± 0.6 K");
    expect(d.find(".th-row", "Night forecast", { prefix: true }).querySelector(".th-sub")!.textContent).toBe("06:00");
    expect(thRow(d, "Night forecast")).toEqual({ v: "with heater 19.1°C · without 16.8°C", title: "As last night: 18.3°C" });
    expect(d.texts(".th-fc > span")).toEqual([
      "", "+15 min", "+1 h", "+3 h", "+6 h",
      "Forecast", "22.4°C", "22.9°C", "23.5°C", "21.0°C",
      "Forecast skill", "62%", "48%", "30%", "—",
    ]);
    expect(d.all(".th-fc > span[title]").map((e) => e.getAttribute("title"))[1]).toBe("±0.21 K (no change ±0.41 K)");
    expect(d.texts(".th-in")).toEqual([
      "Light 1 at 240 W +4.8 K",
      "Heater at 100 % +2.1 K",
      "Space Heater · Heater at 93 W +0.4 ± 0.4 K",
      "Blower + Fan at 47 % -1.6 K",
      "AC5-O1 · Humidifier at 25 W +0.2 K",
    ]);
    expect(d.all(".th-in.unsure").map((e) => e.querySelector(".gain-dev")!.textContent)).toEqual(["Space Heater · Heater", "AC5-O1 · Humidifier"]);
    expect(d.all(".th-in").map((e) => e.getAttribute("title"))[4]).toBe("+0.2 K · uncertainty not determined yet · 5 switchings");
    expect(d.texts(".th-inact")).toEqual(["Too few switchings: Dehumidifier"]);
    expect(d.texts(".th-anom .chip")).toEqual(["Light 1: on, but no warming", "Space Heater · Heater: on, but no effect"]);
  });

  it("speaks German in the heat model", async () => {
    const d = await mount("spider-ai-card", cfg, withNew({ language: "de" }));
    expect(d.texts(".sec-h")[1]).toBe("Wärmemodell 47 % sicher 12.4 Tage");
    expect(thRow(d, "Verlust an die Umgebung")).toEqual({ v: "3.2 ± 0.4 W/K", title: "Zeitkonstanten: schnell 18 Min. · langsam 6.5 h" });
    expect(thRow(d, "Heizung max.").v).toBe("+2.6 ± 0.6 K");
    expect(thRow(d, "Nacht-Prognose")).toEqual({ v: "mit Heizung 19.1°C · ohne 16.8°C", title: "Wie letzte Nacht: 18.3°C" });
    expect(d.texts(".th-fc > span").filter((t, i) => i % 5 === 0)).toEqual(["", "Prognose", "Vorhersagegüte"]);
    expect(d.texts(".th-fc > span")[1]).toBe("+15 Min.");
    expect(d.texts(".th-in")[3]).toBe("Abluft + Umluft bei 47 % -1.6 K");
    expect(d.texts(".th-inact")).toEqual(["Zu wenige Schaltvorgänge: Luftentfeuchter"]);
    expect(d.texts(".th-anom .chip")).toEqual(["Licht 1: an, aber keine Erwärmung", "Space Heater · Heizung: an, aber keine Wirkung"]);
    expect(d.texts(".countdown")).toEqual(["Stündlich neu berechnet · zuletzt 11:59"]);
  });

  it("without the new attributes the Overview is unchanged", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass());
    expect(d.all(".th, .th-row, .th-fc, .th-in, .unsure")).toHaveLength(0);
    expect(d.texts(".sec-h")).toEqual(["Per-Metric Response Models", "Cross-coupling grid device → metric gain"]);
    expect(d.texts(".countdown")).toEqual(["Updating live"]);
    expect(d.root.querySelector(".countdown")!.getAttribute("title")).toBe("Model re-fits continuously");
    expect(d.root.querySelector(".gauge title")).toBeNull();
    expect(d.texts(".fc-note")[0]).toBe("Forecast test passed — predicts 15 min ahead better than assuming no change (skill 31%).");
    expect(d.texts(".fc-note")[1]).toBe("Forecast test failed — can't yet beat assuming no change 15 min ahead (skill -5%). Learning % is halved until it passes.");
    // the conditional parts leave no trace: a non-object `thermal` renders the same markup as none
    const markup = () => {
      const ov = d.root.querySelector(".ov")!.cloneNode(true) as Element;
      for (const c of commentNodes(ov)) c.remove();
      return ov.innerHTML;
    };
    const before = markup();
    await d.setHass(d.hass.with(sensorWith({ thermal: null, confidence_parts: null })));
    expect(markup()).toBe(before);
    await d.setHass(d.hass.with(sensorWith({ thermal: "x" })));
    expect(markup()).toBe(before);
  });

  it("a pending heat model shows one line", async () => {
    const d = await mount("spider-ai-card", cfg, aiHass({}, { thermal: "pending" }));
    expect(d.texts(".sec-h")[1]).toBe("Heat model");
    const note = d.find(".note", "Collecting data · 1.6 days");
    expect(note.getAttribute("title")).toBe("Too few days of data yet");
    expect(d.all(".th, .th-row, .th-fc, .th-anom")).toHaveLength(0);
  });

  it("falls back to K/h per K without a metered input and uses °F differences", async () => {
    const t = { ...THERMAL_OK, unit: "°F", loss_w_per_k: null, loss_w_per_k_se: null, heater_rise: 4.6, heater_rise_se: null,
      night: { ...THERMAL_OK.night, with_heater: null }, anomalies: [] };
    const d = await mount("spider-ai-card", cfg, aiHass());
    await d.setHass(d.hass.with(sensorWith({ thermal: t })));
    expect(thRow(d, "Loss to the surroundings").v).toBe("0.35 °F/h per °F");
    expect(thRow(d, "Heater max.").v).toBe("+4.6 °F");
    expect(thRow(d, "Night forecast").v).toBe("16.8°F");
    expect(d.texts(".th-in")[0]).toBe("Light 1 at 240 W +4.8 °F");
    expect(d.all(".th-anom")).toHaveLength(0);
  });

  it("merges devices that always switch together into one row", async () => {
    const d = await mount("spider-ai-card", cfg, withNew());
    const temp = gainsOf(d, "Temperature").map((e) => e.textContent!.replace(/\s+/g, " ").trim());
    expect(temp.slice(0, 5)).toEqual([
      "Blower + Fan -0.003", "Heater +0.019", "Light 1 +0.009", "Dehumidifier +0.003", "Space Heater · Heater +0.006",
    ]);
    // inactive (too few switchings) is left out of that model, kept where it is active
    expect(temp.some((t) => t.startsWith("AC5-O1"))).toBe(false);
    expect(gainsOf(d, "Humidity").map((e) => e.textContent!.replace(/\s+/g, " ").trim())).toContain("AC5-O1 · Humidifier +0.029");
    expect(d.texts(".gc-dev")).toEqual([
      "Blower + Fan", "Heater", "Light 1", "Dehumidifier", "AC5-O1 · Humidifier", "Space Heater · Heater",
    ]);
    const cell = d.all(".gc-cell")[12];
    expect([cell.textContent, cell.getAttribute("title")]).toEqual(["·", "AC5-O1 · Humidifier → Temperature: too few switchings"]);
  });

  it("draws effects not yet told from noise neutral, with their error in the title", async () => {
    const d = await mount("spider-ai-card", cfg, withNew());
    const rows = gainsOf(d, "Temperature");
    const fill = (r: Element) => r.querySelectorAll(".gb-fill").length;
    expect(rows.map((r) => [r.className, fill(r), r.getAttribute("title")]).slice(0, 5)).toEqual([
      ["gain-row", 1, "-0.003 ± 0.001"],
      ["gain-row", 1, "+0.019 ± 0.002"],
      ["gain-row", 1, "+0.009 ± 0.002"],
      ["gain-row unsure", 0, "+0.003 ± 0.004 · not significant"],
      ["gain-row unsure", 0, "+0.006 · uncertainty not determined yet"],
    ]);
    // the largest significant gain sets the bar scale
    expect(rows[1].querySelector(".gb-fill")!.getAttribute("style")).toContain("width:50%");
    const grid = d.all(".gc-cell");
    expect(grid[9].getAttribute("style")).toBe("background:rgba(209,73,91,0.00)");
    expect(grid[9].getAttribute("title")).toBe("Dehumidifier → Temperature: 0.003 ± 0.004 · not significant");
    expect(d.texts(".fc-note").slice(0, 2)).toEqual([
      "Forecast test passed — predicts 15 min ahead better than assuming no change (skill 31%). Skill 1 h 24% · 3 h 12%",
      "Forecast test failed — can't yet beat assuming no change 15 min ahead (skill -5%). Skill 1 h — · 3 h —",
    ]);
  });

  it("shows the hourly refit with the time of the last fit, and the confidence parts on the gauge", async () => {
    const d = await mount("spider-ai-card", cfg, withNew());
    expect(d.texts(".countdown")).toEqual(["Refits hourly · last 11:59"]);
    expect(d.root.querySelector(".gauge title")!.textContent).toBe("Temperature 47% (heat model)\nHumidity 31%\nVPD 12%");
    await d.setHass(d.hass.with(sensorWith({ refit_s: 900 })));
    expect(d.texts(".countdown")).toEqual(["Refits every 15 min · last 11:59"]);
    await d.setHass(d.hass.with(sensorWith({ refit_s: 3600, last_fit: null })));
    expect(d.texts(".countdown")).toEqual(["Refits hourly"]);
    // the parts belong to the combined state: not shown on the day / night gauge
    await d.setHass(withNew());
    await d.click(d.find(".reg", "☀ Day"));
    expect(d.root.querySelector(".gauge title")).toBeNull();
  });
});

describe("spider-ai-card-editor", () => {
  it("renders without hass and lists learning panels with hass", async () => {
    const el = document.createElement("spider-ai-card-editor") as HTMLElement & {
      setConfig(c: unknown): void; hass?: unknown; updateComplete: Promise<boolean>;
    };
    el.setConfig({ type: "custom:spider-ai-card" });
    document.body.appendChild(el);
    await el.updateComplete;
    const texts = () => [...el.shadowRoot!.querySelectorAll("option")].map((o) => o.textContent?.trim());
    expect(texts()).toEqual(["Auto (first found)"]);
    expect(el.shadowRoot!.querySelectorAll(".ped-note")).toHaveLength(2);
    el.hass = aiHass({}, { secondPanel: true });
    await el.updateComplete;
    expect(texts()).toEqual(["Auto (first found)", "dp1", "dp2"]);
  });

  it("card exposes the editor and a stub config", async () => {
    const C = customElements.get("spider-ai-card") as unknown as {
      getConfigElement(): HTMLElement; getStubConfig(): unknown;
    };
    expect(C.getConfigElement().tagName.toLowerCase()).toBe("spider-ai-card-editor");
    expect(C.getStubConfig()).toEqual({ type: "custom:spider-ai-card" });
  });
});
