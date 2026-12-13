// PAY-RETURN FIT (2026-12-13) — the public /pay-return page an APP payer sees in the phone's browser after PayPal /
// Flutterwave (when the App Link did not open the app). The REAL PayReturnPage + payReturn / paypalPending / flwPending,
// the app's own CSS (esbuild + PostCSS, as settings-fit); ONLY utils/api is an in-page mock that records the calls.
// Cases: 360 · 430 · 1024 × EN + FR × PayPal approved / cancelled / not paid yet · Flutterwave approved / server error ·
// no params; phone sizes with an Android browser user agent, 1024 desktop.
// Checks: the status + wording; the ONE server call (PayPal → /subscriptions/paypal/capture {order_id}; cancel → none;
// Flutterwave → /subscriptions/flw/confirm-return {tx_ref, transaction_id}); the provider params are stripped from the
// address bar; "Open the Stenamo app" only in an Android browser, launching com.partenaire.monpartenaire; "Continue on
// the website" → /; no page wider than the screen; no page error.
// Teeth: PRF_TEETH=1 the cancel captures anyway · 2 the params stay in the address bar · 3 the card has a 480 px MIN width (a plain width: 480 shrinks in the flex row — harmless)
// Run: node scripts/pay-return-fit.mjs — SPLIT by default (one child per size) · PRF_NOSPLIT=1 = one process
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import autoprefixer from "autoprefixer";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEETH = process.env.PRF_TEETH || "";
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const TMP = resolve(ROOT, "scripts", "__payreturnfit");
const OUT = resolve(os.tmpdir(), `pay-return-fit${TEETH ? "-teeth" + TEETH : ""}`);
const SHOTS = resolve(os.tmpdir(), "pay-return-shots");
const MUTATIONS = {
  1: [{ file: /utils\/payReturn\.js$/, from: 'if (ret.cancelled) { forgetPaypalOrder(); return "cancelled"; }', to: "" }],
  2: [{ file: /pages\/PayReturnPage\.jsx$/, from: "try { window.history.replaceState({}, document.title, window.location.pathname); } catch { /* noop */ }", to: "" }],
  3: [{ file: /pages\/PayReturnPage\.jsx$/, from: 'style={{ width: "100%", maxWidth: 420,', to: 'style={{ width: "100%", minWidth: 480, maxWidth: 480,' }],
};
if (TEETH && !MUTATIONS[TEETH]) { console.error(`unknown PRF_TEETH=${TEETH}`); process.exit(2); }

const PHASE = process.env.SPLIT_PHASE || "all";
const SIZES = [["360", 360, 740], ["430", 430, 932], ["1024", 1024, 768]];
if (!process.env.SPLIT_CHILD && !process.env.PRF_NOSPLIT) {
  const { splitRun } = await import("./lib/splitRun.mjs");
  await splitRun({ name: "Pay return page: status, server call, params stripped, app button, fits — 360/430/1024, EN + FR",
    script: fileURLToPath(import.meta.url), cases: SIZES.map(([s]) => ({ label: s, env: { PRF_SIZE: s } })), teeth: !!TEETH });
}

let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 300)}]` : ""}`); };

if (PHASE !== "run") {
  mkdirSync(TMP, { recursive: true });
  writeFileSync(resolve(TMP, "api-mock.js"), `
window.__calls = [];
const P = new URLSearchParams(location.search);
const mode = P.get("__mode") || "approved";
const api = {
  post: async (url, body) => {
    window.__calls.push({ url, body });
    if (mode === "error") { const e = new Error("Network Error"); e.response = undefined; throw e; }
    return { data: { success: mode === "approved", status: mode } };
  },
  get: async () => ({ data: {} }), interceptors: { request: { use() {} }, response: { use() {} } }, defaults: { headers: { common: {} } },
};
export default api;`);
  writeFileSync(resolve(TMP, "entry.jsx"), `
import "../../src/index.css";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { useLangStore } from "../../src/store";
import PayReturnPage from "../../src/pages/PayReturnPage";
useLangStore.setState({ lang: new URLSearchParams(location.search).get("__lang") || "en" });
createRoot(document.getElementById("root")).render(
  <MemoryRouter initialEntries={["/pay-return"]}><Routes>
    <Route path="/pay-return" element={<PayReturnPage />} />
    <Route path="*" element={<div data-went-elsewhere>elsewhere</div>} />
  </Routes></MemoryRouter>);`);
  const mutate = MUTATIONS[TEETH] || []; const hits = mutate.map(() => 0);
  await build({
    entryPoints: { bundle: resolve(TMP, "entry.jsx") }, outdir: OUT, bundle: true, format: "esm", jsx: "automatic",
    loader: { ".js": "jsx", ".png": "file", ".svg": "file", ".woff2": "file", ".jpg": "file", ".webp": "file", ".mp3": "file" },
    define: { "import.meta.env": JSON.stringify({ MODE: "pay-return-fit", DEV: false, PROD: true, VITE_API_URL: "/api" }), "process.env.NODE_ENV": '"production"' },
    logLevel: "error", external: ["https://*"], publicPath: "/",
    plugins: [{ name: "prf", setup(b) {
      const API = resolve(ROOT, "src/utils/api");
      b.onResolve({ filter: /(^|\/)api(\.js)?$/ }, (a) => { const p = resolve(a.resolveDir, a.path).replace(/\.js$/, ""); return p === API ? { path: resolve(TMP, "api-mock.js") } : undefined; });
      b.onLoad({ filter: /src[\\/]index\.css$/ }, async (a) => ({ loader: "css",
        contents: (await postcss([tailwind({ config: resolve(ROOT, "tailwind.config.js") }), autoprefixer]).process(readFileSync(a.path, "utf8"), { from: a.path })).css }));
      if (mutate.length) b.onLoad({ filter: /src[\\/].*\.jsx?$/ }, (a) => {
        const norm = a.path.split("\\").join("/"); const idx = mutate.map((m, i) => (m.file.test(norm) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) return undefined;
        let src = readFileSync(a.path, "utf8");
        for (const i of idx) { const n = src.split(mutate[i].from).length - 1; if (n !== 1) throw new Error(`teeth mutation ${i}: ${n} copies in ${norm}`); src = src.replace(mutate[i].from, mutate[i].to); hits[i]++; }
        return { contents: src, loader: "jsx" };
      });
    } }],
  });
  rmSync(TMP, { recursive: true, force: true });
  if (hits.some((h) => h !== 1)) { console.error("teeth mutation did not land exactly once"); process.exit(3); }
  writeFileSync(resolve(OUT, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/bundle.css"></head><body style="height:100%"><div id="root" style="height:100%"></div><script type="module" src="/bundle.js"></script></body></html>`);
}
if (PHASE === "build") { console.log(`built ${OUT}`); process.exit(0); }
if (PHASE === "run" && !existsSync(resolve(OUT, "bundle.js"))) { console.error(`no build at ${OUT}`); process.exit(3); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer((q, s) => { const path = q.url.split("?")[0]; const p = resolve(OUT, "." + (path === "/" || path === "/pay-return" ? "/index.html" : path));
  if (!p.startsWith(OUT) || !existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); s.end(readFileSync(p)); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;
mkdirSync(SHOTS, { recursive: true });
const { chromium } = await import(pathToFileURL(PW).href);
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--js-flags=--max-old-space-size=384", "--renderer-process-limit=1"] });
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const CASES = [
  { name: "pp-approved", q: "pp_return=1&token=ORDERAAA11122&PayerID=P1", mode: "approved", status: "approved", call: { url: "/subscriptions/paypal/capture", order_id: "ORDERAAA11122" }, en: /PayPal payment confirmed/, fr: /Paiement PayPal confirmé/ },
  { name: "pp-cancel", q: "pp_cancel=1&token=ORDERBBB11122", mode: "approved", status: "cancelled", call: null, en: /cancelled — nothing was charged/, fr: /annulé — rien n'a été débité/ },
  { name: "pp-notpaid", q: "pp_return=1&token=ORDERCCC11122", mode: "not_paid_yet", status: "not_paid_yet", call: { url: "/subscriptions/paypal/capture", order_id: "ORDERCCC11122" }, en: /has not confirmed/, fr: /n'a pas confirmé/ },
  { name: "flw-approved", q: "flw_tx=MPFLW-9-lite-1&status=successful&tx_ref=MPFLW-9-lite-1&transaction_id=4242", mode: "approved", status: "approved", call: { url: "/subscriptions/flw/confirm-return", tx_ref: "MPFLW-9-lite-1", transaction_id: "4242" }, en: /Flutterwave payment confirmed/, fr: /Paiement Flutterwave confirmé/ },
  { name: "flw-error", q: "flw_tx=MPFLW-9-lite-2&status=successful&transaction_id=4243", mode: "error", status: "error", call: { url: "/subscriptions/flw/confirm-return", tx_ref: "MPFLW-9-lite-2" }, en: /still being confirmed/, fr: /en cours de confirmation/ },
  { name: "none", q: "", mode: "approved", status: "unknown", call: null, en: /No payment to confirm/, fr: /Aucun paiement à confirmer/ },
];

for (const [size, W, H] of SIZES.filter(([n]) => !process.env.PRF_SIZE || process.env.PRF_SIZE === n))
for (const lang of ["en", "fr"])
for (const c of CASES) {
  const android = W < 800;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: android, ...(android ? { userAgent: ANDROID_UA } : {}) });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e.message || e).slice(0, 200)));
  const tag = `${size} ${lang} ${c.name}`;
  try {
    // waitUntil DOM only: index.css @imports Google Fonts and a slow fonts.googleapis.com held the load event past 30 s
    await page.goto(`${BASE}/pay-return?${c.q}${c.q ? "&" : ""}__mode=${c.mode}&__lang=${lang}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction((want) => { const el = document.querySelector("[data-pay-return-status]"); return el && el.getAttribute("data-pay-return-status") === want; }, c.status, { timeout: 8000 })
      .catch(() => {});
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))])); // the real fonts when they arrive, for the width check
    const st = await page.evaluate(() => ({
      status: document.querySelector("[data-pay-return-status]")?.getAttribute("data-pay-return-status"),
      text: document.querySelector("[data-pay-return-status]")?.textContent || "",
      calls: window.__calls || [], search: location.search,
      openApp: document.querySelector("[data-open-app]")?.getAttribute("href") || null,
      web: [...document.querySelectorAll("a")].some((a) => a.getAttribute("href") === "/"),
      elsewhere: !!document.querySelector("[data-went-elsewhere]"),
      W: document.documentElement.clientWidth, sw: document.scrollingElement.scrollWidth,
      // every box inside the screen on BOTH sides: a centred flex row spills an over-wide card to the LEFT too, which scrollWidth never counts
      out: [...document.querySelectorAll("[data-pay-return] *, [data-pay-return]")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && (r.left < -1 || r.right > document.documentElement.clientWidth + 1)).length,
    }));
    check(`${tag}: status ${c.status}, wording in ${lang.toUpperCase()}`, st.status === c.status && (lang === "en" ? c.en : c.fr).test(st.text), `${st.status} "${st.text}"`);
    const callOk = c.call === null ? st.calls.length === 0
      : st.calls.length === 1 && st.calls[0].url === c.call.url && Object.entries(c.call).every(([k, v]) => k === "url" || st.calls[0].body[k] === v);
    check(`${tag}: the server call — ${c.call ? c.call.url : "none"}`, callOk, JSON.stringify(st.calls));
    check(`${tag}: provider params stripped from the address bar; stays on the page (no Sign In)`, !/pp_return|pp_cancel|flw_tx|token|transaction_id/.test(st.search) && !st.elsewhere, st.search);
    check(`${tag}: ${android ? "Android browser → 'Open the Stenamo app' (prod package)" : "desktop → no app button"}; 'Continue on the website' → /`,
      (android ? /package=com\.partenaire\.monpartenaire;/.test(st.openApp || "") : st.openApp === null) && st.web, `${st.openApp} web=${st.web}`);
    check(`${tag}: page not wider than the screen; no box past either edge`, st.sw <= st.W + 1 && st.out === 0, `scrollWidth ${st.sw} vs ${st.W}, ${st.out} boxes outside`);
    check(`${tag}: no page error`, errs.length === 0, errs.join(" | "));
    if (c.name === "pp-approved" || c.name === "pp-cancel") await page.screenshot({ path: resolve(SHOTS, `${c.name}-${size}-${lang}.png`) });
  } catch (e) {
    check(`${tag}: ran to the end`, false, e.message.split("\n")[0]);
  } finally { await ctx.close(); }
}
await browser.close(); server.close();
if (TEETH) { console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — the check has no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes} (shots in ${SHOTS})`);
process.exit(fails ? 1 : 0);
