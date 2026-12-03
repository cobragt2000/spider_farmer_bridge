// Pure tile/graph helpers: bandInfo, renderBand, targetSubline, graph cursor
// sampling and the cleaning time-left text.
import { render, nothing } from "lit";
import { describe, expect, it } from "vitest";
import { fmtCleaningRemaining } from "../../../src/cards/tent/cleaning";
import { bandInfo, sampleAt, withLive } from "../../../src/cards/tent/tabs/overview/graph-math";
import { renderBand, targetSubline } from "../../../src/cards/tent/tabs/overview/params";


/** Lit's comment-marker nodes under `root`, collected so they can be removed. */
function commentNodes(root: Node): Comment[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const out: Comment[] = [];
  while (walker.nextNode()) out.push(walker.currentNode as Comment);
  return out;
}

/** Rendered markup without lit's comment markers. */
function html(tpl: unknown): string {
  const div = document.createElement("div");
  render(tpl, div);
  for (const c of commentNodes(div)) c.remove();
  return div.innerHTML.replace(/\s+/g, " ").trim();
}

const BANDS = [
  null,
  { lo: 25, hi: 27, margin: 1 },
  { lo: 0.8, hi: 1.2, margin: 0.06 },
  { lo: 41.5, hi: 60, margin: 0 },
  { lo: -2, hi: 3, margin: 0.3 },
];

describe("bandInfo", () => {
  for (const b of BANDS) {
    it(JSON.stringify(b), () => {
      expect(bandInfo(b)).toMatchSnapshot();
    });
  }
});

describe("renderBand", () => {
  for (const b of BANDS) {
    for (const v of [NaN, -10, 0.5, 26, 100]) {
      it(`${JSON.stringify(b)} at ${v}`, () => {
        expect(html(renderBand(bandInfo(b), v, "#ffb300", "#4caf7d"))).toMatchSnapshot();
      });
    }
  }
});

describe("targetSubline", () => {
  const units = ["°C", "%", "kPa", "mS/cm", "ppm", "µmol/m²/s", "", "W"];
  const targets = [null, { target: 26, dead: 1 }, { target: 0.9, dead: 0.15 }];
  for (const showTargets of [true, false]) {
    for (const colorSource of ["alarms", "targets", "both"]) {
      for (const suffix of ["temperature", "leaf_vpd", "soil_avg_ec"]) {
        it(`${showTargets} ${colorSource} ${suffix}`, () => {
          for (const unit of units) for (const ti of targets) for (const band of BANDS) {
            const mine = targetSubline({ showTargets, colorSource, target: ti, band }, suffix, unit);
            expect(mine === nothing ? "" : html(mine), `${unit} ${JSON.stringify(ti)} ${JSON.stringify(band)}`)
              .toMatchSnapshot();
          }
        });
      }
    }
  }
});

describe("graph cursor sampling", () => {
  const pts = [{ t: 1000, v: 1 }, { t: 2000, v: 2 }, { t: 2000, v: 2.5 }, { t: 5000, v: 4 }];
  for (const t of [0, 1000, 1500, 2000, 2001, 4999, 5000, 9000]) {
    it(`at ${t}`, () => expect(sampleAt(pts, t)).toMatchSnapshot());
  }
  it("extends to now with the live value", () => {
    expect(withLive([{ t: 0, v: 1 }], 2, 5000)).toEqual([{ t: 0, v: 1 }, { t: 5000, v: 2 }]);
    expect(withLive([{ t: 4500, v: 1 }], 2, 5000)).toEqual([{ t: 4500, v: 1 }]);
    expect(withLive([{ t: 0, v: 1 }], NaN, 5000)).toEqual([{ t: 0, v: 1 }]);
    expect(withLive(undefined, 2, 5000)).toEqual([]);
  });
});

describe("cleaning time left", () => {
  for (const s of [undefined, "", "unknown", "0", "-5", "59", "60", "3599", "3600", "5460", "86399"]) {
    it(String(s), () => {
      expect(fmtCleaningRemaining(s)).toMatchSnapshot();
    });
  }
});
