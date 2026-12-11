// PLAN-STATUS-LINE (2026-12-11) — plan page browser proof for the "your plan · until when" line.
// The REAL RequestActivationPage (esbuild + the app's CSS through PostCSS, same build part as paypal-page-fit.mjs) in
// Chromium; ONLY utils/api is replaced by an in-page mock. GET /subscriptions/my-plan answers in the backend's shape
// (plan_id, plan.name, plan_expires_at, trial_active, trial_ends_at, days_remaining_in_trial) — the fields be
// routes/subscriptions.js /my-plan already sends. Browser time zone = Africa/Douala (CM) / Africa/Lagos (NG).
// Scenarios × CM + NG: paid (Pro, active) · trial (10 days left) · expired (Pro ended, plan_id kept as planReconcile does).
// NG paid expires 2027-03-10T23:30Z = 11/03/2027 in WAT → proves dates are the shop's local day, not UTC.
// Checks: exact line text + heading (EN/FR), expired line red, line + heading in view, on top, not cut, no sideways
// scroll; flows untouched — Flutterwave sends { plan_id, months } only; PayPal (CM) sends { plan_id, months, lang } only,
// NG has no PayPal button.
// Teeth: PS_TEETH=1 heading never changes · 2 expired shown as paid · 3 dates in UTC · 4 expired not red
// Run: node scripts/plan-status-fit.mjs — SPLIT by default (scripts/lib/splitRun.mjs) · PS_NOSPLIT=1 = one process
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
const TEETH = process.env.PS_TEETH || "";
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const TMP = resolve(ROOT, "scripts", "__planstatusfit");
const OUT = resolve(os.tmpdir(), `plan-status-fit-app${TEETH ? "-teeth" + TEETH : ""}`);
const SHOTS = resolve(os.tmpdir(), "plan-status-shots");

const RAP = /pages\/RequestActivationPage\.jsx$/;
const PS = /utils\/planStatus\.js$/;
const MUTATIONS = {
  1: [{ file: RAP, from: "{status ? status.heading : (en ?", to: "{false ? status.heading : (en ?" }],
  2: [{ file: PS, from: "if (expMs != null && !Number.isNaN(expMs) && expMs <= now) {", to: "if (false) {" }],
  3: [{ file: PS, from: "return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;", to: "return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;" }],
  4: [{ file: RAP, from: ': { background: "rgba(239,68,68,0.12)", border: "1px solid #ef4444", color: "#ef4444" }),', to: ': { background: "transparent", border: "1px solid transparent", color: "inherit" }),' }],
};
if (TEETH && !MUTATIONS[TEETH]) { console.error(`unknown PS_TEETH=${TEETH}`); process.exit(2); }

const PHASE = process.env.SPLIT_PHASE || "all";
const SIZE_LIST = [["360", 360, 740], ["390", 390, 844], ["430", 430, 932], ["1024", 1024, 768]];
const SCEN = ["paid-cm", "paid-ng", "trial-cm", "trial-ng", "expired-cm", "expired-ng"];
if (!process.env.SPLIT_CHILD && !process.env.PS_NOSPLIT) {
  const { splitRun } = await import("./lib/splitRun.mjs");
  const cases = [];
  for (const [size] of SIZE_LIST) for (const lang of ["en", "fr"]) for (const sc of SCEN)
    cases.push({ label: `${size} ${lang} ${sc}`, env: { PS_SIZE: size, PS_LANG: lang, PS_SCEN: sc } });
  await splitRun({ name: "plan page status line: paid / trial / expired, CM + NG, 360/390/430/1024, EN + FR", script: fileURLToPath(import.meta.url), cases, teeth: !!TEETH });
}

let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 300)}]` : ""}`); };

const DAY = 86400000;
// my-plan payload per scenario (be /subscriptions/my-plan shape). `now` is fixed by the test so the trial is exact.
function myPlanFor(sc, now) {
  const [kind, c] = sc.split("-");
  const base = { has_pending_request: false, user_id_number: "MP-000123" };
  if (kind === "paid") return { ...base, plan_id: "pro", plan: { id: "pro", name: "Pro" }, status: "active", trial_active: false, trial_ends_at: null,
    plan_expires_at: c === "ng" ? "2027-03-10T23:30:00.000Z" : "2027-03-11T20:13:39.199Z", effective_plan: "pro", days_remaining_in_trial: null };
  if (kind === "trial") return { ...base, plan_id: "trial", plan: { id: "trial", name: "Trial" }, status: "trial", trial_active: true,
    trial_ends_at: new Date(now + 9.5 * DAY).toISOString(), plan_expires_at: null, effective_plan: "pro", days_remaining_in_trial: 10 };
  return { ...base, plan_id: "pro", plan: { id: "pro", name: "Pro" }, status: "expired", trial_active: false, trial_ends_at: null,
    plan_expires_at: "2026-11-30T10:00:00.000Z", effective_plan: "trial", is_restricted: true, days_remaining_in_trial: null };
}
const wat = (iso) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
function expected(sc, lang, my) {
  const kind = sc.split("-")[0], en = lang === "en";
  if (kind === "paid") return { kind, heading: en ? "Renew or change your plan" : "Renouveler ou changer de plan",
    text: en ? `Your plan: Pro · active until ${wat(my.plan_expires_at)}` : `Votre plan : Pro · actif jusqu'au ${wat(my.plan_expires_at)}` };
  if (kind === "trial") return { kind, heading: en ? "Choose your plan" : "Choisissez votre forfait",
    text: en ? `Free trial · 10 days left (until ${wat(my.trial_ends_at)})` : `Essai gratuit · 10 jours restants (jusqu'au ${wat(my.trial_ends_at)})` };
  return { kind, heading: en ? "Choose your plan" : "Choisissez votre forfait",
    text: en ? "Your Pro plan ended on 30/11/2026" : "Votre plan Pro a pris fin le 30/11/2026" };
}
const LIST = { XAF: { lite: 10000, pro: 15000, pro_plus: 20000 }, NGN: { lite: 25000, pro: 35000, pro_plus: 45000 } };
function plansFor(cur) {
  const names = { lite: "Lite", pro: "Pro", pro_plus: "Pro Plus" };
  return Object.keys(LIST[cur]).map((id) => {
    const list = LIST[cur][id];
    const durations = [12, 6, 3].map((m) => ({ months: m, recommended: m === 12, amount: list * m, original_amount: list * m, discount: null }))
      .map((d) => (cur === "XAF" ? { ...d, amount_eur: (Math.round((d.amount * 100) / 655.957) / 100).toFixed(2) } : d));
    return { id, name: names[id], badge_icon: "•", is_active: true, price_monthly: list, features: [], price: list, original_price: list, discount: null,
      durations, allowed_months: [3, 6, 12], recommended_months: 12, currency: cur, country: cur === "NGN" ? "Nigeria" : "Cameroun", paypal_available: cur === "XAF" };
  });
}

if (PHASE !== "run") {
mkdirSync(TMP, { recursive: true });
writeFileSync(resolve(TMP, "api-mock.js"), `
const P = new URLSearchParams(location.search);
const S = window.__api = { calls: [], plans: JSON.parse(decodeURIComponent(P.get("plans") || "[]")), my: JSON.parse(decodeURIComponent(P.get("my") || "{}")) };
const ok = (data) => Promise.resolve({ data });
const api = {
  get: (url) => {
    S.calls.push({ m: "GET", url });
    if (url === "/subscriptions/plans") return ok({ success: true, data: S.plans });
    if (url === "/subscriptions/my-plan") return ok({ success: true, data: S.my });
    if (url === "/promo/mine") return ok({ success: true, data: null });
    return ok({ success: true, data: null });
  },
  post: (url, body) => { S.calls.push({ m: "POST", url, body: body || null });
    try { sessionStorage.setItem("ps-posts", JSON.stringify(S.calls.filter((c) => c.m === "POST"))); } catch { /* */ }
    if (url === "/subscriptions/paypal/initiate") return ok({ success: true, data: { approve_url: location.origin + "/approved.html?token=PROBEORDER123", order_id: "PROBEORDER123" } });
    if (url === "/subscriptions/flw/initiate") return ok({ success: true, data: { link: location.origin + "/flw.html", reference: "MPFLW-PROBE" } });
    return ok({ success: true, data: { link: null } }); },
  patch: () => ok({ success: true }), put: () => ok({ success: true }), delete: () => ok({ success: true }),
  interceptors: { request: { use() {} }, response: { use() {} } }, defaults: { headers: { common: {} } },
};
export const formatDate = (d) => String(d || "");
export default api;
`);
writeFileSync(resolve(TMP, "entry.jsx"), `
import "../../src/index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useAuthStore, useLangStore } from "../../src/store";
import RequestActivationPage from "../../src/pages/RequestActivationPage";
const P = new URLSearchParams(location.search);
const cur = P.get("cur") || "XAF";
const org = { id: "o1", name: "Probe Shop", currency: cur, country: cur === "NGN" ? "Nigeria" : "Cameroun", plan_id: "trial" };
useAuthStore.setState({ user: { id: "u1", role: "owner", org_id: "o1", full_name: "Owner", currency: cur, country: org.country }, org, token: "t" });
useLangStore.setState({ lang: P.get("lang") || "en" });
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={qc}><RequestActivationPage /></QueryClientProvider></MemoryRouter>);
`);
const mutate = MUTATIONS[TEETH] || [];
const hits = mutate.map(() => 0);
await build({
  entryPoints: { bundle: resolve(TMP, "entry.jsx") }, outdir: OUT, bundle: true, format: "esm",
  jsx: "automatic", loader: { ".js": "jsx", ".png": "file", ".svg": "file", ".woff2": "file", ".jpg": "file", ".webp": "file", ".mp3": "file" },
  define: { "import.meta.env": JSON.stringify({ MODE: "plan-status-fit", DEV: false, PROD: true, VITE_API_URL: "/api" }), "process.env.NODE_ENV": '"production"' },
  logLevel: "error", external: ["https://*"], publicPath: "/",
  plugins: [{ name: "plan-status-fit", setup(b) {
    const API = resolve(ROOT, "src/utils/api");
    b.onResolve({ filter: /(^|\/)api(\.js)?$/ }, (a) => {
      const p = resolve(a.resolveDir, a.path).replace(/\.js$/, "");
      return p === API ? { path: resolve(TMP, "api-mock.js") } : undefined;
    });
    b.onLoad({ filter: /src[\\/]index\.css$/ }, async (a) => ({ loader: "css",
      contents: (await postcss([tailwind({ config: resolve(ROOT, "tailwind.config.js") }), autoprefixer]).process(readFileSync(a.path, "utf8"), { from: a.path })).css }));
    if (mutate.length) b.onLoad({ filter: /src[\\/].*\.jsx?$/ }, (a) => {
      const norm = a.path.split("\\").join("/");
      const idx = mutate.map((m, i) => (m.file.test(norm) ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return undefined;
      let src = readFileSync(a.path, "utf8");
      for (const i of idx) { const n = src.split(mutate[i].from).length - 1;
        if (n !== 1) throw new Error(`teeth mutation ${i} expected 1 copy in ${norm}, found ${n}`); src = src.replace(mutate[i].from, mutate[i].to); hits[i]++; }
      return { contents: src, loader: "jsx" };
    });
  } }],
});
rmSync(TMP, { recursive: true, force: true });
if (hits.some((h) => h !== 1)) { console.error("teeth mutation did not land exactly once"); process.exit(3); }
writeFileSync(resolve(OUT, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/bundle.css"></head><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>`);
writeFileSync(resolve(OUT, "approved.html"), "<!doctype html><title>approved</title><p>PayPal approve page (stand-in)</p>");
writeFileSync(resolve(OUT, "flw.html"), "<!doctype html><title>flw</title><p>Flutterwave checkout (stand-in)</p>");
}   // end of the build phase
if (PHASE === "build") { console.log(`built ${OUT}`); process.exit(0); }
if (PHASE === "run" && !existsSync(resolve(OUT, "bundle.js"))) { console.error(`no build at ${OUT} — run the build phase first`); process.exit(3); }

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer((q, s) => { const p = resolve(OUT, "." + (q.url.split("?")[0] === "/" ? "/index.html" : q.url.split("?")[0]));
  if (!p.startsWith(OUT) || !existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); s.end(readFileSync(p)); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;
mkdirSync(SHOTS, { recursive: true });

const { chromium } = await import(pathToFileURL(PW).href);
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined,
  args: ["--disable-gpu", "--disable-extensions", "--js-flags=--max-old-space-size=384", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });

for (const [size, W, H] of SIZE_LIST.filter(([n]) => !process.env.PS_SIZE || process.env.PS_SIZE === n))
for (const lang of ["en", "fr"].filter((l) => !process.env.PS_LANG || process.env.PS_LANG === l))
for (const sc of SCEN.filter((s) => !process.env.PS_SCEN || process.env.PS_SCEN === s)) {
  const tag = `${size} ${lang} ${sc}`, cm = sc.endsWith("-cm"), cur = cm ? "XAF" : "NGN";
  const now = Date.now(), my = myPlanFor(sc, now), want = expected(sc, lang, my);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 800, timezoneId: cm ? "Africa/Douala" : "Africa/Lagos" });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e.message || e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/?lang=${lang}&cur=${cur}&plans=${encodeURIComponent(JSON.stringify(plansFor(cur)))}&my=${encodeURIComponent(JSON.stringify(my))}`);
    await page.locator(".sub-durations button").first().waitFor({ timeout: 8000 });
    await page.locator(".plan-status-line").waitFor({ timeout: 5000 }).catch(() => {});
    const seen = await page.evaluate(() => {
      const el = document.querySelector(".plan-status-line"), h = document.querySelector(".plan-page-heading");
      const W = innerWidth, H = innerHeight, box = (e) => { if (!e) return null; const r = e.getBoundingClientRect();
        const t = document.elementFromPoint(Math.min(W - 1, r.left + Math.min(20, r.width / 2)), Math.min(H - 1, r.top + r.height / 2));
        return { inView: r.left >= -0.5 && r.top >= -0.5 && r.right <= W + 0.5 && r.bottom <= H + 0.5, onTop: !!t && (t === e || e.contains(t)),
          cut: e.scrollWidth > e.clientWidth + 1, top: Math.round(r.top) }; };
      const cs = el && getComputedStyle(el);
      return { text: el ? el.textContent.replace(/^[^A-Za-zÀ-ÿ]+/, "").trim() : null, kind: el?.dataset.kind || null, heading: h?.textContent || "",
        color: cs?.color || "", border: cs?.borderTopColor || "", line: box(el), head: box(h), sideways: document.scrollingElement.scrollWidth > W + 1 };
    });
    check(`${tag}: line says "${want.text}"`, seen.text === want.text && seen.kind === want.kind, `${seen.kind}: "${seen.text}"`);
    check(`${tag}: heading "${want.heading}"`, seen.heading === want.heading, seen.heading);
    if (want.kind === "expired") check(`${tag}: expired line is red`, seen.color === "rgb(239, 68, 68)" && seen.border === "rgb(239, 68, 68)", `${seen.color} / ${seen.border}`);
    else check(`${tag}: ${want.kind} line is not red`, seen.color !== "rgb(239, 68, 68)", seen.color);
    check(`${tag}: line + heading in view, on top, not cut, line above heading`, !!seen.line && !!seen.head && seen.line.inView && seen.line.onTop && !seen.line.cut
      && seen.head.inView && seen.head.onTop && seen.line.top < seen.head.top, JSON.stringify({ l: seen.line, h: seen.head }));
    check(`${tag}: no sideways scroll`, !seen.sideways);
    await page.screenshot({ path: resolve(SHOTS, `${sc}-${size}-${lang}.png`), fullPage: true });
    // flows untouched
    const ppCount = await page.locator(".paypal-pay-btn").count();
    check(`${tag}: PayPal button ${cm ? "shown (CM)" : "absent (NG)"}`, ppCount === (cm ? 1 : 0), String(ppCount));
    await page.locator(".plan-period-total").nth(1).click();
    await page.locator('.sub-durations button[data-months="6"]').click();
    await page.locator("button", { hasText: "Flutterwave" }).first().click();
    await page.waitForURL(/flw\.html/, { timeout: 5000 }).catch(() => {});
    let posts = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ps-posts") || "[]"));
    const flw = posts.filter((c) => c.url === "/subscriptions/flw/initiate");
    check(`${tag}: Flutterwave sends { plan_id: "pro", months: 6 } only and goes to its checkout`, flw.length === 1 && JSON.stringify(flw[0].body) === JSON.stringify({ plan_id: "pro", months: 6 })
      && page.url().endsWith("/flw.html"), JSON.stringify(posts) + " " + page.url());
    if (cm) {
      await page.goBack(); await page.locator(".sub-durations button").first().waitFor({ timeout: 8000 });
      await page.locator(".plan-period-total").nth(1).click();
      await page.locator('.sub-durations button[data-months="6"]').click();
      await page.locator(".paypal-pay-btn").click();
      await page.waitForURL(/approved\.html/, { timeout: 5000 }).catch(() => {});
      posts = await page.evaluate(() => JSON.parse(sessionStorage.getItem("ps-posts") || "[]"));
      const pp = posts.filter((c) => c.url === "/subscriptions/paypal/initiate");
      check(`${tag}: PayPal sends { plan_id: "pro", months: 6, lang } only and goes to approve`, pp.length === 1 && JSON.stringify(pp[0].body) === JSON.stringify({ plan_id: "pro", months: 6, lang })
        && page.url().includes("approved.html?token=PROBEORDER123"), JSON.stringify(posts) + " " + page.url());
    }
    check(`${tag}: no page error`, errs.length === 0, errs.join(" | "));
  } catch (e) {
    check(`${tag}: ran to the end`, false, e.message.split("\n")[0] + (errs.length ? ` · page error: ${errs.join(" | ")}` : ""));
  } finally { await ctx.close(); }
}
await browser.close(); server.close();

if (TEETH) {
  console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — the check has no teeth"}`);
  process.exit(fails ? 0 : 1);
}
console.log(fails ? `\nFAIL — ${fails} check(s) failed, ${passes} passed` : `\nPASS — ${passes}/${passes}: plan status line, paid/trial/expired, CM + NG, 360/390/430/1024, EN + FR (shots in ${SHOTS})`);
process.exit(fails ? 1 : 0);
