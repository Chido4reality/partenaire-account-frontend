// PAYPAL (2026-12-11) — plan page browser proof. The REAL RequestActivationPage (esbuild, the app's own CSS through
// PostCSS — no Vite; the build part is scripts/sub-price-page-fit.mjs's) in Chromium; ONLY utils/api is replaced by an
// in-page mock answering GET /subscriptions/plans in the backend's shape (CM durations carry amount_eur = round2(XAF /
// 655.957) and paypal_available: true; NG carries neither — as be scripts/paypal-pay-probe.mjs proves live).
// Sizes 360 · 390 · 430 · 1024, EN + FR, CM + NG. Checks: CM — "Pay with PayPal / Payer avec PayPal — ≈ X €" and the
// "≈ X € with PayPal" line under the Total = the server's EUR for every plan × period (FR uses a decimal comma); the
// button sends { plan_id, months, lang } only (no amount) and goes to the approve link, remembering the order;
// buttons in view, on top, ≥ 40 px, text not cut; no sideways scroll. NG — no PayPal button, no "€" anywhere.
// Screenshots: <tmp>/paypal-shots/<scenario>-<size>-<lang>.png
// Teeth: PP_PAGE_TEETH=1|2|3 bundles a mutated copy (tree untouched) and must go RED.
//   1 = PayPal shown whatever the server says · 2 = the button also sends an amount · 3 = the page computes EUR itself
// Run: node scripts/paypal-page-fit.mjs — SPLIT by default (scripts/lib/splitRun.mjs) · PP_PAGE_NOSPLIT=1 = one process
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
const TEETH = process.env.PP_PAGE_TEETH || "";
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const TMP = resolve(ROOT, "scripts", "__paypalfit");
const OUT = resolve(os.tmpdir(), `paypal-fit-app${TEETH ? "-teeth" + TEETH : ""}`);
const SHOTS = resolve(os.tmpdir(), "paypal-shots");

const RAP = /pages\/RequestActivationPage\.jsx$/;
const MUTATIONS = {
  1: [{ file: RAP, from: "const paypalOk = !!(selected?.paypal_available && totalEur);", to: "const paypalOk = true;" }],
  2: [{ file: RAP, from: "{ plan_id: selected.id, months, lang: en ? \"en\" : \"fr\" }", to: "{ plan_id: selected.id, months, lang: en ? \"en\" : \"fr\", amount_eur: totalEur }" }],
  3: [{ file: RAP, from: "const totalEur = selDuration?.amount_eur || null;", to: "const totalEur = selDuration ? (total / 650).toFixed(2) : null;" }],
};
if (TEETH && !MUTATIONS[TEETH]) { console.error(`unknown PP_PAGE_TEETH=${TEETH}`); process.exit(2); }

const PHASE = process.env.SPLIT_PHASE || "all";
const SIZE_LIST = [["360", 360, 740], ["390", 390, 844], ["430", 430, 932], ["1024", 1024, 768]];
const SCEN = ["cm", "ng"];
if (!process.env.SPLIT_CHILD && !process.env.PP_PAGE_NOSPLIT) {
  const { splitRun } = await import("./lib/splitRun.mjs");
  const cases = [];
  for (const [size] of SIZE_LIST) for (const lang of ["en", "fr"]) for (const sc of SCEN)
    cases.push({ label: `${size} ${lang} ${sc}`, env: { PP_PAGE_SIZE: size, PP_PAGE_LANG: lang, PP_PAGE_SCEN: sc } });
  await splitRun({ name: "plan page PayPal: CM shows Pay with PayPal + ≈ EUR (server's figure), NG never; 360/390/430/1024, EN + FR", script: fileURLToPath(import.meta.url), cases, teeth: !!TEETH });
}

let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 300)}]` : ""}`); };

// ── what the backend answers (be GET /subscriptions/plans) ──────────────────
const LIST = { XAF: { lite: 10000, pro: 15000, pro_plus: 20000 }, NGN: { lite: 25000, pro: 35000, pro_plus: 45000 } };
const OFF = { XAF: 3000, NGN: 10000 };
function plansFor(sc) {
  const cur = sc === "ng" ? "NGN" : "XAF";
  const names = { lite: ["Lite", "🥈"], pro: ["Pro", "🥇"], pro_plus: ["Pro Plus", "👑"] };
  return Object.keys(LIST[cur]).map((id) => {
    const list = LIST[cur][id], off = OFF[cur];
    const launch = { source: "launch", scope_type: "launch", scope_value: cur, discount_type: "amount", discount_value: off };
    const durations = [12, 6, 3].map((m) => {
      const full = list * m, viaLaunch = (list - off) * m;
      const viaPromo = sc === "cmpromo" ? Math.max(0, full - 15000) : Infinity;
      return viaPromo < viaLaunch
        ? { months: m, recommended: m === 12, amount: viaPromo, original_amount: full, discount: { source: "promo", code: "PROBE", discount_type: "amount", discount_value: 15000, amount_off: full - viaPromo } }
        : { months: m, recommended: m === 12, amount: viaLaunch, original_amount: full, discount: { ...launch, amount_off: off * m } };
    }).map((d) => (cur === "XAF" ? { ...d, amount_eur: (Math.round((d.amount * 100) / 655.957) / 100).toFixed(2) } : d));
    const monthly = sc === "cmpromo" ? Math.max(0, list - 15000) : list - off;   // the months=1 figure the server still sends
    return { id, name: names[id][0], badge_icon: names[id][1], is_active: true, price_monthly: list, max_locations: id === "lite" ? 1 : -1, max_products: id === "lite" ? 100 : -1, max_users: id === "lite" ? 2 : -1,
      features: [], price: monthly, original_price: list, discount: sc === "cmpromo" ? { source: "promo", discount_type: "amount", discount_value: 15000, amount_off: list - monthly } : { ...launch, amount_off: off },
      durations, allowed_months: [3, 6, 12], recommended_months: 12, currency: cur, country: cur === "NGN" ? "Nigeria" : "Cameroun", paypal_available: cur === "XAF" };
  });
}

if (PHASE !== "run") {
mkdirSync(TMP, { recursive: true });
writeFileSync(resolve(TMP, "api-mock.js"), `
const P = new URLSearchParams(location.search);
const S = window.__api = { calls: [], plans: JSON.parse(decodeURIComponent(P.get("plans") || "[]")), promo: P.get("promo") === "1" };
const ok = (data) => Promise.resolve({ data });
const api = {
  get: (url) => {
    S.calls.push({ m: "GET", url });
    if (url === "/subscriptions/plans") return ok({ success: true, data: S.plans });
    if (url === "/subscriptions/my-plan") return ok({ success: true, data: { has_pending_request: false, user_id_number: "MP-000123" } });
    if (url === "/promo/mine") return ok({ success: true, data: S.promo ? { code: "PROBE", eligible_now: true } : null });
    return ok({ success: true, data: null });
  },
  post: (url, body) => { S.calls.push({ m: "POST", url, body: body || null });
    try { sessionStorage.setItem("pp-posts", JSON.stringify(S.calls.filter((c) => c.m === "POST"))); } catch { /* */ }
    if (url === "/subscriptions/paypal/initiate") return ok({ success: true, data: { approve_url: location.origin + "/approved.html?token=PROBEORDER123", order_id: "PROBEORDER123" } });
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
  define: { "import.meta.env": JSON.stringify({ MODE: "paypal-fit", DEV: false, PROD: true, VITE_API_URL: "/api" }), "process.env.NODE_ENV": '"production"' },
  logLevel: "error", external: ["https://*"], publicPath: "/",
  plugins: [{ name: "paypal-fit", setup(b) {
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
const eurText = (v, lang) => `≈ ${lang === "fr" ? String(v).replace(".", ",") : String(v)} €`;

for (const [size, W, H] of SIZE_LIST.filter(([n]) => !process.env.PP_PAGE_SIZE || process.env.PP_PAGE_SIZE === n))
for (const lang of ["en", "fr"].filter((l) => !process.env.PP_PAGE_LANG || process.env.PP_PAGE_LANG === l))
for (const sc of SCEN.filter((s) => !process.env.PP_PAGE_SCEN || process.env.PP_PAGE_SCEN === s)) {
  const tag = `${size} ${lang} ${sc}`, plans = plansFor(sc);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 800 });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e.message || e).slice(0, 200)));
  try {
    await page.goto(`${BASE}/?lang=${lang}&cur=${plans[0].currency}&promo=0&plans=${encodeURIComponent(JSON.stringify(plans))}`);
    await page.locator(".sub-durations button").first().waitFor({ timeout: 8000 });
    const flwBtn = await page.locator("button", { hasText: "Flutterwave" }).count();
    check(`${tag}: Flutterwave button still there`, flwBtn === 1, String(flwBtn));
    if (sc === "ng") {
      const seen = await page.evaluate(() => ({ pp: [...document.querySelectorAll("button")].filter((b) => /PayPal/i.test(b.textContent)).length, eur: document.body.innerText.includes("€") }));
      check(`${tag}: NG shop — no PayPal button, no "€" anywhere`, seen.pp === 0 && !seen.eur, JSON.stringify(seen));
      await page.screenshot({ path: resolve(SHOTS, `${sc}-${size}-${lang}.png`), fullPage: true });
    } else {
      const bad = [];
      for (const [pi, p] of plans.entries()) {
        await page.locator(".plan-period-total").nth(pi).click();
        for (const m of [12, 6, 3]) {
          await page.locator(`.sub-durations button[data-months="${m}"]`).click();
          const want = eurText(p.durations.find((d) => d.months === m).amount_eur, lang);
          const seen = await page.evaluate(() => ({ btn: document.querySelector(".paypal-pay-btn")?.textContent || "", line: document.querySelector(".sub-total-eur")?.textContent || "" }));
          if (!(seen.btn.includes(want) && seen.line.includes(want) && seen.btn.includes(lang === "fr" ? "Payer avec PayPal" : "Pay with PayPal"))) bad.push(`${p.id} ${m}: btn "${seen.btn}" line "${seen.line}" want "${want}"`);
        }
      }
      check(`${tag}: every plan × period — PayPal button + "≈ €" line = the server's EUR (9 combinations)`, bad.length === 0, bad.join(" | "));
      await page.locator(".plan-period-total").nth(1).click();
      await page.locator(`.sub-durations button[data-months="6"]`).click();
      await page.screenshot({ path: resolve(SHOTS, `${sc}-${size}-${lang}.png`), fullPage: true });
      const lay = await page.evaluate(() => {
        const W = innerWidth, H = innerHeight, out = [];
        for (const sel of [".paypal-pay-btn", ".btn-primary.btn-block"]) {
          const b = document.querySelector(sel); if (!b) { out.push({ sel, missing: true }); continue; }
          b.scrollIntoView({ block: "center" });
          const r = b.getBoundingClientRect(), t = document.elementFromPoint(Math.min(W - 1, r.left + r.width / 2), Math.min(H - 1, r.top + r.height / 2));
          out.push({ sel, inView: r.left >= -0.5 && r.top >= -0.5 && r.right <= W + 0.5 && r.bottom <= H + 0.5, onTop: !!t && (t === b || b.contains(t)), h: Math.round(r.height),
            cut: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1 });
        }
        const note = document.querySelector(".paypal-note"), nr = note && note.getBoundingClientRect();
        return { out, note: note ? note.textContent : "", noteIn: !!nr && nr.left >= 0 && nr.right <= W, sideways: document.scrollingElement.scrollWidth > W + 1 };
      });
      check(`${tag}: PayPal + Flutterwave buttons in view, on top, ≥ 40 px, text not cut`, lay.out.length === 2 && lay.out.every((b) => !b.missing && b.inView && b.onTop && b.h >= 40 && !b.cut), JSON.stringify(lay.out));
      check(`${tag}: the note states the peg (655.957 / 655,957 FCFA = 1 €)`, lay.noteIn && lay.note.includes(lang === "fr" ? "655,957 FCFA = 1 €" : "655.957 FCFA = 1 €"), lay.note);
      check(`${tag}: no sideways scroll`, !lay.sideways);
      await page.locator(".paypal-pay-btn").click();
      await page.waitForURL(/approved\.html/, { timeout: 5000 }).catch(() => {});
      const after = await page.evaluate(() => ({ url: location.pathname + location.search, pending: localStorage.getItem("mp-paypal-pending"), posts: JSON.parse(sessionStorage.getItem("pp-posts") || "[]") }));
      const ppPosts = after.posts.filter((c) => c.url === "/subscriptions/paypal/initiate");
      check(`${tag}: Pay with PayPal sends { plan_id: "pro", months: 6, lang } — no amount`, ppPosts.length === 1 && JSON.stringify(ppPosts[0].body) === JSON.stringify({ plan_id: "pro", months: 6, lang }), JSON.stringify(after.posts));
      check(`${tag}: Pay with PayPal → the approve link, order remembered on this device`, after.url === "/approved.html?token=PROBEORDER123" && /PROBEORDER123/.test(after.pending || ""), JSON.stringify(after));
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
console.log(fails ? `\nFAIL — ${fails} check(s) failed, ${passes} passed` : `\nPASS — ${passes}/${passes}: PayPal on the plan page, CM + NG, 360/390/430/1024, EN + FR (shots in ${SHOTS})`);
process.exit(fails ? 1 : 0);
