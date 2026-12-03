// Visual check of <ppfd-3d-card> in a real browser (headless Chrome, WebGL via
// SwiftShader). Serves the built bundle (custom_components/sf/cards/) and the
// baseline bundle, mounts the card with the owner's settings (page.html) and
// writes screenshots to test/visual/screens/.
//
//   npm run build && node test/visual/shoot.mjs            # all "after" screens
//   node test/visual/shoot.mjs baseline                    # the baseline card, same settings
//   node test/visual/shoot.mjs one dark 500 top [probe|grid]  # one screen (iterating)
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const OUT = join(here, "screens");
const MOUNTS = {
  "/new/": join(root, "custom_components/sf/cards/"),
  "/base/": join(root, "baseline/custom_components/sf/cards/"),
  "/sf_bridge_frontend/": join(root, "baseline/custom_components/sf/cards/"),
  "/": here + "/",
};
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".png": "image/png", ".json": "application/json" };

function serve() {
  const srv = createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    const pre = Object.keys(MOUNTS).find((p) => url.startsWith(p));
    const file = pre ? join(MOUNTS[pre], url.slice(pre.length)) : null;
    if (!file || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(readFileSync(file));
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One screenshot: mount, choose the view, optional probe / value grid, capture the card. */
async function shot(page, base, { v = "new", theme, w, view = "3d", extra, name, lang = "de" }) {
  // A desktop column (wide window) or a phone (window as wide as the card plus padding).
  const phone = w < 420;
  await page.send("Emulation.setDeviceMetricsOverride", { width: phone ? w + 24 : 1280, height: 1600, deviceScaleFactor: phone ? 3 : 2, mobile: phone });
  await page.goto(`${base}/page.html?v=${v}&theme=${theme}&w=${w}&lang=${lang}`, 300);
  // "stock": the card picker's default config (SE4500, 2 x 4 ft tent, 2 plants, 100 %).
  const cfg = extra === "stock" ? JSON.stringify({
    light_model: "SE4500", unit_system: "metric",
    defaults: { height_inches: 18, plant_height_inches: 12, num_plants: 2, dimmer_percent: 100, photoperiod_hours: 18 },
    tent: { width_ft: 2, length_ft: 4, height_ft: 6.5 },
  }) : "{}";
  const box = await page.eval(`window.mountCard(${cfg})`);
  if (v === "new") {
    if (view !== "3d") await page.eval(`window.clickIn('.vbtn[data-v="${view}"]')`);
    if (extra === "grid") await page.eval(`window.clickIn('.vbtn[data-t="grid"]')`);
    if (extra === "probe") {
      const c = await page.eval("window.rectOf('canvas')");
      // A point on the canopy left-front of the centre.
      const px = c.x + c.width * (view === "top" ? 0.36 : 0.40), py = c.y + c.height * (view === "top" ? 0.62 : 0.70);
      await page.mouse("mouseMoved", px - 20, py - 20);
      await page.mouse("mouseMoved", px, py);
      await sleep(500);
    }
  }
  const full = await page.eval("window.rectOf('#w') || null");
  const clip = full || box;
  const file = join(OUT, `${name}.png`);
  await page.shot(file, { x: Math.max(0, clip.x - 4), y: Math.max(0, clip.y - 4), width: clip.width + 8, height: clip.height + 8 });
  return file;
}

const [, , mode = "after", ...args] = process.argv;
const srv = await serve();
const base = `http://127.0.0.1:${srv.address().port}`;
const page = await launch({ width: 560, height: 1600, dpr: 2 });
const done = [];
try {
  if (mode === "one") {
    const [theme = "dark", w = "500", view = "3d", extra] = args;
    done.push(await shot(page, base, { theme, w: Number(w), view, extra, name: `try-${theme}-${w}-${view}${extra ? "-" + extra : ""}` }));
  } else if (mode === "baseline") {
    for (const theme of ["dark", "light"]) for (const w of [500, 374]) {
      done.push(await shot(page, base, { v: "base", theme, w, name: `baseline-${theme}-${w}` }));
    }
  } else {
    for (const theme of ["dark", "light"]) for (const w of [500, 374]) {
      for (const view of ["3d", "top", "side"]) done.push(await shot(page, base, { theme, w, view, name: `after-${theme}-${w}-${view}` }));
      done.push(await shot(page, base, { theme, w, view: "3d", extra: "probe", name: `after-${theme}-${w}-3d-probe` }));
      done.push(await shot(page, base, { theme, w, view: "top", extra: "probe", name: `after-${theme}-${w}-top-probe` }));
      done.push(await shot(page, base, { theme, w, view: "top", extra: "grid", name: `after-${theme}-${w}-top-grid` }));
    }
  }
  const errs = page.logs.filter((l) => /error|exception|warn/i.test(l));
  if (errs.length) console.log("console:", errs.slice(0, 8));
  console.log(done.join("\n"));
} finally {
  await page.close();
  srv.close();
}
