// Minimal Chrome DevTools Protocol driver (no puppeteer): headless Chrome with
// WebGL through SwiftShader, a page, evaluate, real mouse/touch input, screenshots.
// Adapted from spider_farmer_bridge/audit-3.20.51/browser/cdp.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 900, height = 1400, dpr = 2 } = {}) {
  const port = 9300 + Math.floor(Math.random() * 500);
  const prof = mkdtempSync(join(tmpdir(), "ppfd-cdp-"));
  const chrome = spawn(CHROME, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`,
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    `--window-size=${width},${height}`, "--no-first-run", "--hide-scrollbars", "about:blank",
  ], { stdio: "ignore" });
  let tabs;
  for (let i = 0; i < 60; i++) {
    try { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await sleep(200); }
  }
  const target = tabs.find((t) => t.type === "page");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pend = new Map();
  const logs = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
    else if (d.method === "Runtime.consoleAPICalled") logs.push(d.params.type + ": " + d.params.args.map((a) => a.value ?? a.description).join(" "));
    else if (d.method === "Runtime.exceptionThrown") logs.push("exception: " + JSON.stringify(d.params.exceptionDetails).slice(0, 400));
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false });

  const page = {
    logs,
    send,
    async goto(url, waitMs = 600) { await send("Page.navigate", { url }); await sleep(waitMs); },
    async eval(expression) {
      const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 600));
      return res.result?.result?.value;
    },
    async mouse(type, x, y, extra = {}) {
      await send("Input.dispatchMouseEvent", { type, x, y, button: "none", ...extra });
    },
    async touch(type, points) {
      await send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) });
    },
    async shot(path, clip) {
      const p = { format: "png", captureBeyondViewport: false };
      if (clip) p.clip = { ...clip, scale: 1 };
      const r = await send("Page.captureScreenshot", p);
      writeFileSync(path, Buffer.from(r.result.data, "base64"));
    },
    async close() {
      try { ws.close(); } catch { /* gone */ }
      chrome.kill();
      await sleep(200);
      try { rmSync(prof, { recursive: true, force: true }); } catch { /* busy */ }
    },
  };
  return page;
}
