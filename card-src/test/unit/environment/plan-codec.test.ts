// Planting-plan helpers: date codes, thresholds, durations, drafts and the set_plan payload.
import { describe, expect, it } from "vitest";
import {
  PLAN_PRESETS, blankStage, cloneStages, codeToInputDate, decodePlanDate, defaultPlanLight, draftFromStages,
  durText, encodePlanCode, epochToLocalInput, localInputToEpoch, offPlanLight, parseTemplates, planStageDates,
  presetDraftStage, stagesForSave, threshOpts, threshToC, threshToDisp, type DraftStage, type PlanCaps,
} from "../../../src/cards/tent/tabs/environment/plan-codec";
import { planCode, planStages, storedTemplates } from "../../harness/fixtures-environment";

const ALL: PlanCaps = { temp: true, humi: true, co2: true, light1: true, light2: true };

const CODES: unknown[] = [
  planCode(2026, 1, 1), planCode(2026, 12, 31), planCode(2027, 2, 30), planCode(2024, 2, 29), planCode(2026, 6, 0),
  0, -5, "", null, undefined, "abc", 494344 << 8, String(planCode(2026, 10, 21)),
];

describe("date codes", () => {
  it("decode / encode / input date", () => {
    for (const c of CODES) {
      expect(decodePlanDate(c), String(c)).toMatchSnapshot();
      expect(codeToInputDate(c), String(c)).toMatchSnapshot();
    }
    for (const s of ["2026-11-20", "2026-13-01", "2026-00-10", "2026-02-31", "26-1-1", "", "2027-01-01"]) {
      expect(encodePlanCode(s), s).toMatchSnapshot();
    }
  });

  it("stage date text (English)", () => {
    const pairs = [
      [planCode(2026, 10, 1), planCode(2026, 10, 20)], [planCode(2026, 12, 11), planCode(2027, 2, 15)],
      [planCode(2026, 5, 3), planCode(2026, 5, 3)], [0, planCode(2026, 1, 1)], [planCode(2026, 1, 1), "x"],
    ];
    for (const [start, end] of pairs) {
      expect(planStageDates({ start, end })).toMatchSnapshot();
    }
  });

  it("alarm epoch <-> datetime-local", () => {
    for (const e of [1790843400, 1792584000, 0, -1, "1790843400", null, "x"]) {
      expect(epochToLocalInput(e), String(e)).toMatchSnapshot();
    }
    for (const s of ["2026-10-01T08:30", "2026-10-01T08:30:15", "2026-10-01", "", "bad"]) {
      expect(localInputToEpoch(s), s).toMatchSnapshot();
    }
  });
});

describe("thresholds and durations", () => {
  it("threshold display / parse in °C and °F", () => {
    for (const isF of [false, true]) {
      for (const v of [0, "0", 35, "40.5", 95, "", null, "x", -3]) {
        expect(threshToDisp(v, isF), `${isF} ${String(v)}`).toMatchSnapshot();
        expect(threshToC(v, isF), `${isF} ${String(v)}`).toMatchSnapshot();
      }
      expect(threshOpts(isF)).toMatchSnapshot();
    }
  });

  it("durText", () => {
    for (const [a, c] of [["05:00", "23:00"], ["06:00", "00:00"], ["00:00", "00:00"], ["23:30", "01:15"], ["5:00", "23:00"], ["", "23:00"]]) {
      expect(durText(a, c), `${a}-${c}`).toMatchSnapshot();
    }
  });
});

describe("draft", () => {
  it("default / off lights and a blank stage", () => {
    expect(defaultPlanLight()).toMatchSnapshot();
    expect(offPlanLight()).toMatchSnapshot();
    expect([blankStage(defaultPlanLight())]).toMatchSnapshot();
  });

  it("draft from the plan sensor", () => {
    const odd = [{ stageId: 5, label: "", start: 0, end: "x", alarm: null, temp_day: "", temp_night: null, humi_day: null,
      co2_dz: 0, light1: null, light2: { mode: "PPFD", go_dark: 30 } }];
    for (const isF of [false, true]) {
      for (const stages of [planStages(), odd]) {
        expect(draftFromStages(stages, isF)).toMatchSnapshot();
      }
    }
  });

  it("built-in templates", () => {
    expect(PLAN_PRESETS).toMatchSnapshot();
    for (const isF of [false, true]) {
      for (const p of PLAN_PRESETS) {
        expect(presetDraftStage(p, isF), p.key).toMatchSnapshot();
      }
    }
  });
});

describe("set_plan payload", () => {
  const drafts = (isF: boolean): DraftStage[] => {
    const d = draftFromStages(planStages(), isF);
    // values as the editor's <select>s and inputs leave them (strings)
    d[1] = { ...d[1], temp_day: isF ? "81" : "27", humi_dz: "8", alarm: "", end: "2026-12-15",
      light1: { ...(d[1].light1 ?? {}), mode: "Time Slot", ts_bri: "85", go_dark: isF ? "95" : "35" } };
    return [...d, blankStage(null), presetDraftStage(PLAN_PRESETS[4], isF), presetDraftStage(PLAN_PRESETS[1], isF)];
  };
  const capsList: PlanCaps[] = [
    ALL,
    { temp: true, humi: true, co2: false, light1: true, light2: false },
    { temp: false, humi: false, co2: false, light1: false, light2: false },
  ];

  it("stages for save across °C/°F and every capability mix", () => {
    for (const isF of [false, true]) {
      for (const caps of capsList) {
        const draft = drafts(isF);
        const data = { entity_id: "sensor.sf_dp1_plan", stages: stagesForSave(draft, isF, caps), enabled: true };
        expect(data).toMatchSnapshot();
      }
    }
  });
});

describe("My templates", () => {
  it("parse the stored templates (server value)", () => {
    for (const raw of [storedTemplates(), "[]", "{}", "not json", "", undefined]) {
      localStorage.clear();
      expect(parseTemplates(raw) ?? [], String(raw)).toMatchSnapshot();
    }
  });

  it("clone keeps the JSON", () => {
    const d = draftFromStages(planStages(), false);
    expect(JSON.stringify(cloneStages(d))).toBe(JSON.stringify(d));
    expect(cloneStages(undefined)).toEqual([]);
  });
});
