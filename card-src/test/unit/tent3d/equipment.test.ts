import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { allSlots, commonName, EquipmentReader, forgetVerdicts, isHidden, tentSlots, type Equipment } from "../../../src/cards/tent3d/equipment";
import { buildSpec } from "../../../src/cards/tent3d/layout";
import { guessLoad } from "../../../src/cards/tent3d/guess";
import { sanitize } from "../../../src/cards/tent3d/settings";
import { st } from "../../harness/fake-hass";
import { hassOf, SETUPS, slot, type Setup } from "../../harness/fixtures-tent3d";

const read = (s: Setup): Equipment => new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, sanitize(s.config.defaults));
const ids = (e: Equipment) => e.devices.map((d) => d.id);
const by = (e: Equipment, id: string) => e.devices.find((d) => d.id === id)!;

describe("tent3d equipment", () => {
  it("finds second strips of a type (ac5_2)", () => {
    const h = hassOf([...slot("ac5", { outlets: ["a"] }), ...slot("ac5_2", { outlets: ["b", "c"] })]);
    expect(allSlots(h)).toEqual(["ac5", "ac5_2"]);
    const e = new EquipmentReader(h, (id) => h.states[id]).read({ type: "x" }, sanitize({}));
    expect(by(e, "strip:ac5").outlets).toHaveLength(1);
    expect(by(e, "strip:ac5_2").outlets).toHaveLength(2);
  });
  it("one panel takes everything, two panels only what hangs under them", () => {
    expect(tentSlots(SETUPS.full().hass, { type: "x" })).toEqual(["dp1", "ac10", "st1"]);
    const two = SETUPS.second().hass;
    expect(tentSlots(two, { type: "x", panel: "dp2" })).toEqual(["dp2", "ac10"]);
    expect(tentSlots(two, { type: "x" })).toEqual(["dp1", "ac5"]);
    expect(tentSlots(two, { type: "x", slots: ["ac5", "gone"] })).toEqual(["ac5"]);
    expect(tentSlots(two, { type: "x", panel: "dp9" })).toEqual([]);
  });
  it("a lone SE light, S-Station or nothing at all still work", () => {
    expect(ids(read(SETUPS.light()))).toEqual(["light:se1:1"]);
    expect(ids(read(SETUPS.station()))).toEqual(["strip:st1", "load:st1:1"]);
    expect(read(SETUPS.empty())).toEqual({ slots: [], devices: [], plan: null });
  });
  it("reads states, levels and faults", () => {
    const e = read(SETUPS.full());
    expect(by(e, "light:dp1:1")).toMatchObject({ on: true, value: "90 %" });
    expect(by(e, "fan:dp1")).toMatchObject({ level: 0.6, swing: 0.5 });
    expect(by(e, "dehumidifier:dp1").alert).toBe("Tank full");
    expect(by(e, "strip:ac10").value).toBe("412 W");
    expect(by(e, "strip:ac10").outlets).toHaveLength(10);
    expect(e.plan).toBeCloseTo(5 / 7);
    expect(by(e, "camera:sf_timelapse_tent")).toMatchObject({ on: true, entity: "camera.tent" });
    expect(by(read(SETUPS.tiny()), "heater:dp1")).toMatchObject({ on: false, standby: true, value: "Standby" });
  });
  it("leaves out ports with nothing plugged in, names only what could be confused, and lets the user overrule it", () => {
    const s = SETUPS.ports(), e = read(s), seen = (set: ReturnType<typeof sanitize>) => new EquipmentReader(s.hass, (id) => s.hass.states[id]).read(s.config as never, set).devices.filter((d) => !isHidden(set, d));
    expect(e.devices.filter((d) => d.absent).map((d) => d.id)).toEqual(["light:dp1:2", "light:ac5:1", "light:ac5:2", "blower:ac5"]);
    const names = seen(sanitize({})).filter((d) => ["light", "fan", "blower", "air"].includes(d.kind)).map((d) => d.name);
    expect(names).toEqual(["Light 1", "Fan · DP1", "Exhaust fan", "Air sensor · DP1", "Fan · AC5", "Air sensor · AC5"]);
    expect(seen(sanitize({ shown: ["light:ac5:1"] })).filter((d) => d.kind === "light").map((d) => d.name)).toEqual(["Light 1 · DP1", "Light 1 · AC5"]);
    expect(seen(sanitize({ shown: ["light:ac5:1"], hidden: ["light:ac5:1", "fan:dp1"] })).filter((d) => d.kind === "light" || d.kind === "fan").map((d) => d.name)).toEqual(["Light 1", "Fan"]);
    const items = buildSpec(sanitize({}), e).items.map((i) => i.id);
    expect(items).toContain("light:dp1:1"); expect(items).not.toContain("light:dp1:2"); expect(items).not.toContain("blower:ac5");
  });
  it("two real lights stay, whatever their state", () => {
    const m = (n: number, mode: string) => st(`select.sf_dp1_light_${n}_mode`, mode), lit = (l2: number, a: string, b: string, options = {}) => {
      const h = hassOf([...slot("dp1", { light1: 0, light2: l2, options }), m(1, a), m(2, b)]);
      return new EquipmentReader(h, (id) => h.states[id]).read({ type: "x" }, sanitize({})).devices.filter((d) => d.kind === "light" && !d.absent).length;
    };
    expect(lit(0, "Manual", "Manual")).toBe(2);       // switched by Home Assistant, off for the night
    expect(lit(0, "Time Slot", "Time Slot")).toBe(2);
    expect(lit(40, "Time Slot", "Manual")).toBe(2);
    expect(lit(0, "Time Slot", "Manual")).toBe(1);
    expect(lit(40, "Time Slot", "Time Slot", { hide_light2: "1" })).toBe(1); // hidden in the tent card
  });
  it("an offline controller keeps what is known about its ports", () => {
    forgetVerdicts();
    const s = SETUPS.ports(), before = read(s).devices.map((d) => [d.id, !!d.absent]), off: Record<string, ReturnType<typeof st>> = {};
    for (const id of Object.keys(s.hass.states)) off[id] = st(id, "unavailable", {});
    const h = s.hass.with(off), after = new EquipmentReader(h, (id) => h.states[id]).read({ type: "x" }, sanitize({})).devices;
    for (const [id, absent] of before) { const d = after.find((x) => x.id === id); if (d) expect(!!d.absent, String(id)).toBe(absent); }
    expect(after.filter((d) => d.kind === "light" && !d.absent)).toHaveLength(1);
    forgetVerdicts();
  });
  it("probe and outlet names in every language of the integration", () => {
    for (const lang of ["en", "de", "es", "fr", "it", "pl"]) {
      const t = (JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), `../../../../custom_components/sf/translations/${lang}.json`), "utf8")) as { entity: Record<string, Record<string, { name: string }>> }).entity;
      const states = [...slot("dp1"), ...slot("ac5", { outlets: ["", ""] })], put = (p: number, key: "named" | "probe", label: string) => {
        for (const q of ["moisture", "ec", "temperature"]) states.push(st(`sensor.sf_dp1_soil${p}_${q}`, "40", { friendly_name: `SF Display Panel 0001 ${t.sensor[`soil_${key}_${q}`].name.replace(/\{(label|probe)\}/, label)}` }));
      };
      put(1, "probe", "1"); put(2, "named", "Back left"); put(3, "named", "OG Kush 2");
      for (const n of [1, 2]) states.push(st(`switch.sf_ac5_outlet_${n}`, "on", { friendly_name: `SF Power Strip AC5 0A01 ${n === 1 ? t.switch.outlet_n.name.replace("{n}", "1") : "Kettle 2"}` }));
      const h = hassOf(states), e = new EquipmentReader(h, (id) => h.states[id]).read({ type: "x" }, sanitize({}));
      expect(e.devices.filter((d) => d.kind === "soil").map((d) => d.name), lang).toEqual(["Soil 1", "Back left", "OG Kush 2"]);
      expect(by(e, "strip:ac5").outlets!.map((o) => o.name), lang).toEqual(["Outlet 1", "Kettle 2"]);
    }
    expect(commonName(["Only moisture"])).toBe("Only"); expect(commonName(["A", "B"])).toBe("A"); expect(commonName([])).toBe("");
  });
  it("offline devices show no values and never run", () => {
    for (const d of read(SETUPS.offline()).devices) expect(d, d.id).toMatchObject({ on: false, offline: true, value: "Offline", alert: "" });
  });
  it("loads: the user's choice, then the AI role, the mode, the name", () => {
    const states = [
      ...slot("dp1", { probes: 2, options: { ai_outlet_roles: '{"ac5:outlet_1":"heater"}', custom_outlet_names: "1", outlet_name_ac5_4: "Water pump" } }),
      ...slot("ac5", { outlets: ["Pump", "", "", "", "Thing"], modes: { 2: "Drip Irrigation", 3: "Temperature" } }),
      st("select.sf_ac5_outlet_2_drip_soil", "Soil 2"), st("select.sf_ac5_outlet_3_temp_device", "Heating"),
    ];
    const h = hassOf(states, { ac5: "dp1" }), r = new EquipmentReader(h, (id) => h.states[id]);
    let e = r.read({ type: "x" }, sanitize({}));
    expect(e.devices.filter((d) => d.kind === "load").map((d) => [d.outlet, d.load, d.pots])).toEqual([[1, "heater", []], [2, "pump", [2]], [3, "heater", []], [4, "pump", []]]);
    e = r.read({ type: "x" }, sanitize({ outlets: { "ac5:1": { kind: "none" }, "ac5:5": { kind: "co2" } } }));
    expect(e.devices.filter((d) => d.kind === "load").map((d) => [d.outlet, d.load])).toEqual([[2, "pump"], [3, "heater"], [4, "pump"], [5, "co2"]]);
  });
  it("extra devices follow any entity", () => {
    const h = hassOf([...slot("dp1"), st("climate.ac", "cool", { hvac_action: "idle", friendly_name: "AC" }), st("humidifier.x", "on"), st("switch.gone", "unavailable")]);
    const s = sanitize({ extras: [{ id: "a", kind: "ac", entity: "climate.ac" }, { id: "b", kind: "humidifier", entity: "humidifier.x" }, { id: "c", kind: "pump", entity: "switch.gone" }, { id: "d", kind: "other", entity: "" }, { id: "e", kind: "fan", entity: "fan.never_existed" }] });
    const e = new EquipmentReader(h, (id) => h.states[id]).read({ type: "x" }, s);
    expect(by(e, "extra:a")).toMatchObject({ on: false, standby: true, name: "AC" });
    expect(by(e, "extra:b").on).toBe(true);
    expect(by(e, "extra:c").offline).toBe(true);
    expect(by(e, "extra:d")).toMatchObject({ offline: false, on: false, value: "" });
    expect(by(e, "extra:e").offline).toBe(true);
  });
  it("guesses what an outlet feeds in the card's languages", () => {
    const list: [string, string | null][] = [
      ["Dehumidifier", "dehumidifier"], ["Humidifier", "humidifier"], ["Deshumidificador", "dehumidifier"], ["Humidificador", "humidifier"], ["Entfeuchter", "dehumidifier"], ["Luftbefeuchter", "humidifier"],
      ["Air pump", "airpump"], ["Bomba riego 1", "pump"], ["Pompe d'arrosage", "pump"], ["Heizung", "heater"], ["Calefactor", "heater"], ["Grzejnik", "heater"], ["Extractor", "exhaust"],
      ["AC", "ac"], ["Clip fan", "fan"], ["Ventilador", "fan"], ["UV light", "light"], ["Luz inferior", "light"], ["CO2", "co2"], ["Outlet 3", null], ["Enchufe 3", null], ["Steckdose 2", null], ["", null],
    ];
    for (const [n, k] of list) expect(guessLoad(n), n).toBe(k);
  });
  it("knows the helpers of a hydro grow by name, in every language", () => {
    const list: [string, string | null][] = [
      ["Water chiller", "chiller"], ["Chiller", "chiller"], ["Enfriador de agua", "chiller"], ["Refroidisseur", "chiller"], ["Refrigeratore d'acqua", "chiller"], ["Wasserkühler", "chiller"], ["Chłodziarka", "chiller"],
      ["Doser", "doser"], ["Dosing pump", "doser"], ["Bomba dosificadora", "doser"], ["Pompe doseuse", "doser"], ["Pompa dosatrice", "doser"], ["Dosierpumpe", "doser"], ["Pompa dozująca", "doser"], ["Peristaltic 1", "doser"], ["pH down", "doser"], ["pH+", "doser"],
      ["RDWC", "pump"], ["DWC top feed", "pump"], ["Flood", "pump"], ["Flood table", "pump"], ["Nutrient pump", "pump"], ["Recirculation", "pump"], ["Aerator", "airpump"], ["Air stone", "airpump"], ["Oxigenador", "airpump"],
      // Must not be taken for one of them.
      ["Floodlight", "light"], ["Flood light", "light"], ["Air cooler", "ac"], ["Kühlschrank", null], ["Phone charger", null], ["Graph display", null], ["Photo lamp", "light"],
    ];
    for (const [n, k] of list) expect(guessLoad(n), n).toBe(k);
  });
  it("knows the rest of the gear by name, in every language", () => {
    const list: [string, string | null][] = [
      ["Sulfur burner", "sulfur"], ["Sublimador de azufre", "sulfur"], ["Lampe à soufre", "sulfur"], ["Schwefelverdampfer", "sulfur"], ["Vaporizzatore di zolfo", "sulfur"], ["Odparowywacz siarki", "sulfur"],
      ["RO osmosis", "osmosis"], ["Ósmosis inversa", "osmosis"], ["Osmose inverse", "osmosis"], ["Umkehrosmose", "osmosis"], ["Osmosi inversa", "osmosis"], ["Odwrócona osmoza", "osmosis"],
      ["Water heater", "waterheater"], ["Reservoir heater", "waterheater"], ["Calentador de agua", "waterheater"], ["Calentador depósito", "waterheater"], ["Chauffe-eau", "waterheater"], ["Heizstab", "waterheater"], ["Riscaldatore acquario", "waterheater"], ["Grzałka do wody", "waterheater"],
      ["Auto top-off", "valve"], ["Tank refill", "valve"], ["Auto-fill", "valve"], ["Llenado depósito", "valve"], ["Bomba de relleno", "valve"], ["Remplissage", "valve"], ["Nachfüllpumpe", "valve"], ["Rabbocco", "valve"], ["Napełnianie", "valve"],
      ["Mixing pump", "mixer"], ["Stirrer", "mixer"], ["Agitador", "mixer"], ["Mélangeur", "mixer"], ["Rührwerk", "mixer"], ["Mescolatore", "mixer"], ["Mieszadło", "mixer"],
      ["UV sterilizer", "uv"], ["UV bar", "light"], ["Esterilizador", "uv"], ["Stérilisateur", "uv"], ["Ozone", "purifier"],
      ["Cloner", "cloner"], ["Esquejera", "cloner"], ["Propagator", "propagator"], ["Germinador", "propagator"], ["Mini-serre", "propagator"], ["Anzuchtbox", "propagator"],
      ["Compost tea", "brewer"], ["Té de compost", "brewer"], ["Komposttee", "brewer"], ["Biofilter", "fishfilter"], ["Fish feeder", "feeder"], ["Comedero", "feeder"], ["Aquarium", "fishtank"], ["Pecera", "fishtank"], ["Trimmer", "trimmer"],
      // Must not be taken for one of them.
      ["Aquarium light", "light"], ["Aquarium pump", "pump"], ["Propagation heat mat", "heater"], ["Clone light", "light"], ["Seedling light", "light"], ["Desktop", null], ["Laptop offline", null], ["Nutrient feeder", null], ["Remix", null], ["Compost bin", null],
    ];
    for (const [n, k] of list) expect(guessLoad(n), n).toBe(k);
  });
  it("reads the water: bare numbers get their name, missing sensors say so", () => {
    const e = read(SETUPS.rdwc()).devices.filter((d) => d.kind === "water");
    expect(e.map((d) => d.value)).toEqual(["pH 5.9", "1.8 mS/cm", "19.5 °C", "Level 76 %"]);
    expect(e.map((d) => d.entity)).toEqual(["sensor.tank_ph", "sensor.tank_ec", "sensor.tank_temperature", "sensor.tank_level"]);
    const s = SETUPS.rdwc(), h = s.hass.with({ "sensor.tank_ph": st("sensor.tank_ph", "unavailable"), "sensor.tank_ec": st("sensor.tank_ec", "850", { unit_of_measurement: "ppm" }) }); delete (h.states as Record<string, unknown>)["sensor.tank_level"];
    const w = read({ ...s, hass: h }).devices.filter((d) => d.kind === "water");
    expect(w.map((d) => [d.value, d.offline])).toEqual([["Offline", true], ["850 ppm", false], ["19.5 °C", false], ["Offline", true]]);
    expect(read(SETUPS.watering()).devices.some((d) => d.kind === "water")).toBe(false);
  });
});
