// TABLE QR, printed where the page's own address is LOCALHOST (= the Android app) → the STAGING menu on a phone
// (Peter 2026-12-17, prod bug: Dozie · Bependa T1/T2 QR codes printed from the tablet held https://localhost/order/…).
//   1. The REAL staff QR sheet (SelfOrderSetup → "Print the table QR codes"), built from this tree with .env.staging
//      exactly as the staging APK is, served at http://localhost:<port> — like the app, its own address is localhost.
//      Its data is the STAGING server's answer for a real test shop (be-orange scripts/qr-staging-e2e.mjs setup).
//   2. Each printed QR image is DECODED (zxing) → must be https://staging.stenamo.com/order/<code>?t=<table>.
//   3. A phone (390 × 844, touch) opens the decoded T2 link on staging: no login, "Continue without login", the menu,
//      one item, Send → the phone shows the order; then T1's link: its menu opens. (The stored rows are checked by
//      qr-staging-e2e.mjs verify: the T2 order went STRAIGHT to the bar.)
// Run: QR_E2E_IN=<setup json> node scripts/qr-apk-origin-fit.mjs
// Teeth: QR_TEETH=1 the sheet's link uses window.location.origin again (the bug) — the decoded QR must FAIL.
import { build } from "esbuild";
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = resolve(ROOT, "src");
const require = createRequire(import.meta.url);
const S = JSON.parse(readFileSync(process.env.QR_E2E_IN, "utf8"));
const TEETH = process.env.QR_TEETH || "";
const SHOTS = resolve(os.tmpdir(), "qr-apk-shots"); mkdirSync(SHOTS, { recursive: true });
let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 400)}]` : ""}`); return !!ok; };
if (TEETH) console.log("!! TEETH 1 — the sheet uses window.location.origin again — must FAIL");

// ── 1. the real QR sheet, .env.staging, served at http://localhost ──
const env = {}; for (const l of readFileSync(resolve(ROOT, ".env.staging"), "utf8").split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim(); }
const API_STUB = `export default { get: async (p) => { if (p === "/bar/${S.loc}/self-order") return { data: { success: true, data: ${JSON.stringify(S.so)} } }; throw new Error("unexpected " + p); },
  patch: async () => ({ data: {} }), post: async () => ({ data: {} }) };`;
const MUT_FROM = "export const guestOrderUrl = (code, tableId) => publicLink(`/order/${encodeURIComponent(code)}${tableId ? `?t=${encodeURIComponent(tableId)}` : \"\"}`);";
const MUT_TO = "export const guestOrderUrl = (code, tableId) => `${window.location.origin}/order/${code}${tableId ? `?t=${tableId}` : \"\"}`;";
const OUT = resolve(HERE, "__qr_apk"); rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
let landed = 0;
await build({
  stdin: { contents: `import { createRoot } from "react-dom/client"; import { createElement as h } from "react";
    import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
    import { SelfOrderSetup } from "./components/bar/SelfOrder";
    const tables = ${JSON.stringify(S.tables.map((t) => ({ id: t.id, label: t.label, is_vip: false })))};
    createRoot(document.getElementById("root")).render(h(QueryClientProvider, { client: new QueryClient() }, h(SelfOrderSetup, { lang: "en", barId: ${JSON.stringify(S.loc)}, tables })));`,
    resolveDir: SRC, loader: "jsx", sourcefile: "qr-apk-entry.jsx" },
  bundle: true, format: "esm", outfile: resolve(OUT, "app.js"), platform: "browser", jsx: "automatic", logLevel: "silent",
  loader: { ".js": "jsx", ".png": "dataurl", ".svg": "dataurl" },
  define: { "import.meta.env": JSON.stringify({ MODE: "staging", DEV: false, PROD: true, ...env }), "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "stub-api", setup(b) {
    b.onResolve({ filter: /^\.\.\/\.\.\/utils\/api$/ }, () => ({ path: "api", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: API_STUB, loader: "js" }));
    if (TEETH) b.onLoad({ filter: /SelfOrder\.jsx$/ }, (a) => { const t = readFileSync(a.path, "utf8"); if (t.split(MUT_FROM).length !== 2) throw new Error("tooth did not land"); landed++; return { contents: t.replace(MUT_FROM, MUT_TO), loader: "jsx" }; });
  } }],
});
if (TEETH && landed !== 1) { console.error("tooth did not land"); process.exit(3); }
writeFileSync(resolve(OUT, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><title>staff QR sheet</title></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`);
const server = createServer((req, res) => {
  const f = req.url.startsWith("/app.js") ? "app.js" : "index.html";
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "text/html" }); res.end(readFileSync(resolve(OUT, f)));
}).listen(0, "127.0.0.1");
await new Promise((r) => server.on("listening", r));
const ORIGIN = `http://localhost:${server.address().port}`;

// ── QR decode ──
const { PNG } = require("pngjs");
const Z = require("@zxing/library");
// The sheet draws 220 px over (modules + 1-module margin × 2) cells — not a whole number of pixels per module, which
// zxing's detector trips on. So, for each QR size (version 1–15: 21, 25 … modules) read the grid the browser drew
// (the centre pixel of each cell), redraw it sharp at 10 px/module with a 4-module quiet zone and decode that; the
// size whose grid decodes with valid error correction is the QR (a wrong size never passes the checksum).
function decode(dataUrl) {
  const png = PNG.sync.read(Buffer.from(dataUrl.split(",")[1], "base64"));
  const W = png.width, dark = (x, y) => png.data[(y * W + x) * 4] < 128;
  let last = null;
  for (let v = 1; v <= 15; v++) {
    const n = 4 * v + 17, m = W / (n + 2);
    const K = 10, Q = 4, S = (n + 2 * Q) * K, lum = new Uint8ClampedArray(S * S).fill(255);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (dark(Math.floor((c + 1.5) * m), Math.floor((r + 1.5) * m)))
      for (let dy = 0; dy < K; dy++) for (let dx = 0; dx < K; dx++) lum[((r + Q) * K + dy) * S + (c + Q) * K + dx] = 0;
    try { return new Z.QRCodeReader().decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(lum, S, S)))).getText(); }
    catch (e) { last = e; }
  }
  throw new Error("no QR size decodes (" + (last && last.constructor.name) + ")");
}

const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--js-flags=--max-old-space-size=384", "--renderer-process-limit=1"] });
const links = {};
try {
  const staff = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  await staff.goto(ORIGIN + "/");
  check(`the staff page's own address is localhost (${await staff.evaluate(() => location.origin)}) — the Android app's condition`, /^http:\/\/localhost:/.test(await staff.evaluate(() => location.origin)));
  await staff.click("#so-qr-sheet", { timeout: 15000 });
  for (const t of S.tables.filter((x) => x.label !== "T3")) {
    const img = staff.locator(`[data-qr-table="${t.label}"] img`);
    await img.waitFor({ timeout: 15000 });
    const src = await img.getAttribute("src");
    if (process.env.QR_DUMP) writeFileSync(resolve(SHOTS, `qr-${t.label}.txt`), src);
    let got = null; try { got = decode(src); } catch (e) { got = "decode failed: " + e.message; }
    const want = `https://staging.stenamo.com/order/${S.so.code}?t=${t.id}`;
    links[t.label] = got;
    check(`${t.label}: the printed QR decodes to the STAGING public menu (…/order/${S.so.code.slice(0, 4)}…?t=${t.id.slice(0, 8)}…), not localhost`, got === want, got);
  }
  await staff.screenshot({ path: resolve(SHOTS, `qr-sheet${TEETH ? "-teeth" : ""}.png`) });
  await staff.close();

  const ONLY = process.env.QR_ONLY || "";   // QR_ONLY=T1: the T1 phone only (the guest page allows 5 table claims per IP per 10 min)
  if (!TEETH && ONLY !== "T1") {
    // ── 3. a phone scans T2 → staging menu, no login → orders → straight to the bar ──
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "fr-FR",
      userAgent: "Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
    const p = await phone.newPage();
    const r = await p.goto(links.T2, { waitUntil: "domcontentloaded" });
    check(`T2 link opens on staging: HTTP ${r && r.status()} at ${new URL(p.url()).host}`, r && r.status() === 200 && new URL(p.url()).host === "staging.stenamo.com");
    await p.locator("#atTable").waitFor({ timeout: 20000 });
    check(`T2: the page says the guest is at table T2 ("${(await p.locator("#atTable").innerText()).trim()}")`, /T2/.test(await p.locator("#atTable").innerText()));
    check("T2: no login asked — \"Continuer sans connexion\" is offered", await p.locator("#go").isVisible());
    await p.click("#go");
    await p.locator(".plus, #note, #taken, #bad").first().waitFor({ timeout: 20000 }).catch(() => {});
    if (!(await p.locator(".plus").count())) { await p.screenshot({ path: resolve(SHOTS, "t2-after-go.png") }); throw new Error("T2: no menu after Continue — the page says: " + (await p.locator("#app").innerText()).replace(/\s+/g, " ").slice(0, 300)); }
    const items = await p.locator("[data-item]").count();
    check(`T2: the menu opened (${items} items)`, items >= 1);
    await p.locator(".plus").first().click();
    const t0 = Date.now();
    await p.locator("#send").click();
    await p.locator("#send").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});   // the cart empties once the server answers
    console.log(`  (Send answered in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await p.screenshot({ path: resolve(SHOTS, "t2-after-send.png") });
    const note = (await p.locator("#note").count()) ? (await p.locator("#note").innerText()).trim() : "";
    check(`T2: Send accepted on the phone (${JSON.stringify(note)})`, note === "" || !/(err|refus|erreur|impossible)/i.test(note), note);
    await p.click("#tabMine").catch(() => {});
    await p.locator("[data-req], [data-round]").first().waitFor({ timeout: 20000 }).catch(() => {});
    const mine = await p.locator("[data-req], [data-round]").count();
    check(`T2: "My orders" lists the order (${mine})`, mine >= 1);
    await p.screenshot({ path: resolve(SHOTS, "t2-my-orders.png") });
  }
  if (!TEETH) {
    // T1
    const p1 = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "en-GB" })).newPage();
    const r1 = await p1.goto(links.T1, { waitUntil: "domcontentloaded" });
    await p1.locator("#atTable").waitFor({ timeout: 20000 });
    check(`T1 link opens on staging (HTTP ${r1 && r1.status()}), table T1 shown`, r1 && r1.status() === 200 && /T1/.test(await p1.locator("#atTable").innerText()));
    await p1.click("#go");
    await p1.locator(".plus, #note").first().waitFor({ timeout: 20000 }).catch(() => {});
    if (!(await p1.locator(".plus").count())) { await p1.screenshot({ path: resolve(SHOTS, "t1-after-go.png") }); throw new Error("T1: no menu after Continue — the page says: " + (await p1.locator("#app").innerText()).replace(/\s+/g, " ").slice(0, 300)); }
    await p1.locator(".plus").first().waitFor({ timeout: 20000 });
    check(`T1: the menu opened without login (${await p1.locator("[data-item]").count()} items)`, (await p1.locator("[data-item]").count()) >= 1);
    await p1.screenshot({ path: resolve(SHOTS, "t1-menu.png") });
  }
} catch (e) { check("ran to the end", false, e.stack || e.message); }
finally { await browser.close(); server.close(); rmSync(OUT, { recursive: true, force: true }); }
console.log(`  screenshots: ${SHOTS}`);
if (TEETH) { console.log(`\nTEETH 1: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes}`);
process.exit(fails ? 1 : 0);
