// PAYPAL-LABELS (2026-12-12) — browser proof for two small fixes. The REAL RequestActivationPage and the REAL
// SubscriptionReceiptsCard (esbuild, the app's own CSS through PostCSS — same build as scripts/paypal-page-fit.mjs);
// ONLY utils/api is replaced by an in-page mock in the backend's shape.
//   1. Plan page intro: a shop the server offers PayPal to (CM/XAF, paypal_available) reads "…Flutterwave or PayPal…"
//      (FR "…Flutterwave ou PayPal…"); an NG shop (no paypal_available) keeps the old text, word for word.
//   2. Settings → Subscription receipts: method "paypal" shows "PayPal" (EN + FR); "flutterwave" still "Flutterwave".
// Sizes 360 · 1024, EN + FR. Also: intro inside the screen, no sideways scroll, no page error.
// Screenshots: <tmp>/paypal-labels-shots/<scenario>-<size>-<lang>.png
// Teeth: PL_TEETH=1|2|3 bundles a mutated copy (tree untouched) and must go RED.
//   1 = intro always names PayPal · 2 = intro never names PayPal · 3 = receipts map has no "paypal" entry
// Run: node scripts/paypal-labels-fit.mjs — SPLIT by default (scripts/lib/splitRun.mjs) · PL_NOSPLIT=1 = one process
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
const TEETH = process.env.PL_TEETH || "";
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const TMP = resolve(ROOT, "scripts", "__paypallabels");
const OUT = resolve(os.tmpdir(), `paypal-labels-app${TEETH ? "-teeth" + TEETH : ""}`);
const SHOTS = resolve(os.tmpdir(), "paypal-labels-shots");

const RAP = /pages\/RequestActivationPage\.jsx$/;
const RCPT = /components\/common\/SubscriptionReceiptsCard\.jsx$/;
const ANY = "const anyPaypal = plans.some((p) => p && p.paypal_available);";
const MUTATIONS = {
  1: [{ file: RAP, from: ANY, to: "const anyPaypal = true;" }],
  2: [{ file: RAP, from: ANY, to: "const anyPaypal = false;" }],
  3: [{ file: RCPT, from: 'paypal: "PayPal", ', to: "" }],
};
if (TEETH && !MUTATIONS[TEETH]) { console.error(`unknown PL_TEETH=${TEETH}`); process.exit(2); }

const PHASE = process.env.SPLIT_PHASE || "all";
const SIZE_LIST = [["360", 360, 740], ["1024", 1024, 768]];
const SCEN = ["cm", "ng", "rcpt"];
if (!process.env.SPLIT_CHILD && !process.env.PL_NOSPLIT) {
  const { splitRun } = await import("./lib/splitRun.mjs");
  const cases = [];
  for (const [size] of SIZE_LIST) for (const lang of ["en", "fr"]) for (const sc of SCEN)
    cases.push({ label: `${size} ${lang} ${sc}`, env: { PL_SIZE: size, PL_LANG: lang, PL_SCEN: sc } });
  await splitRun({ name: "PayPal labels: plan intro names PayPal for CM only + receipts say \"PayPal\"; 360/1024, EN + FR", script: fileURLToPath(import.meta.url), cases, teeth: !!TEETH });
}

let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 300)}]` : ""}`); };

const INTRO = {
  paypal: {
    en: "Select a plan and pay securely with Flutterwave or PayPal — with Flutterwave you'll choose your payment method (card, mobile money, bank, USSD) on the next page. Your plan activates automatically once payment is confirmed.",
    fr: "Sélectionnez un forfait et payez en toute sécurité avec Flutterwave ou PayPal — avec Flutterwave, vous choisirez votre moyen de paiement (carte, mobile money, banque, USSD) à l'étape suivante. Votre plan s'active automatiquement après confirmation.",
  },
  // the text before 2026-12-12, unchanged for NG
  flw: {
    en: "Select a plan and pay securely with Flutterwave — you'll choose your payment method (card, mobile money, bank, USSD) on the next page. Your plan activates automatically once payment is confirmed.",
    fr: "Sélectionnez un forfait et payez en toute sécurité avec Flutterwave — vous choisirez votre moyen de paiement (carte, mobile money, banque, USSD) à l'étape suivante. Votre plan s'active automatiquement après confirmation.",
  },
};

function plansFor(sc) {
  const cur = sc === "ng" ? "NGN" : "XAF";
  const list = cur === "NGN" ? { lite: 25000, pro: 35000, pro_plus: 45000 } : { lite: 10000, pro: 15000, pro_plus: 20000 };
  return Object.entries(list).map(([id, price]) => ({
    id, name: { lite: "Lite", pro: "Pro", pro_plus: "Pro Plus" }[id], badge_icon: "", is_active: true, price_monthly: price,
    max_locations: -1, max_products: -1, max_users: -1, features: [], price, original_price: price, discount: null,
    durations: [12, 6, 3].map((m) => ({ months: m, recommended: m === 12, amount: price * m, original_amount: price * m, discount: null,
      ...(cur === "XAF" ? { amount_eur: (Math.round((price * m * 100) / 655.957) / 100).toFixed(2) } : {}) })),
    allowed_months: [3, 6, 12], recommended_months: 12, currency: cur, country: cur === "NGN" ? "Nigeria" : "Cameroun",
    ...(cur === "XAF" ? { paypal_available: true } : {}),
  }));
}
const RECEIPTS = [
  { id: "r1", receipt_number: "SB-2026-000368", receipt_date: "2026-12-11", plan_id: "pro", plan_name: "Pro", months: 3, amount: 45000, currency: "XAF", method: "paypal", kind: "receipt", period_from: "2026-12-11", period_to: "2027-03-11", share_path: "/r/1" },
  { id: "r2", receipt_number: "SB-2026-000301", receipt_date: "2026-09-01", plan_id: "lite", plan_name: "Lite", months: 3, amount: 30000, currency: "XAF", method: "flutterwave", kind: "receipt", period_from: "2026-09-01", period_to: "2026-12-01", share_path: "/r/2" },
];

if (PHASE !== "run") {
mkdirSync(TMP, { recursive: true });
writeFileSync(resolve(TMP, "api-mock.js"), `
const P = new URLSearchParams(location.search);
const S = window.__api = { plans: JSON.parse(decodeURIComponent(P.get("plans") || "[]")), receipts: ${JSON.stringify(RECEIPTS)} };
const ok = (data) => Promise.resolve({ data });
const api = {
  get: (url) => {
    if (url === "/subscriptions/plans") return ok({ success: true, data: S.plans });
    if (url === "/subscriptions/my-plan") return ok({ success: true, data: { has_pending_request: false, user_id_number: "MP-000123" } });
    if (url === "/subscriptions/receipts") return ok({ success: true, data: S.receipts, can_manage: true, managers_allowed: false, email: { available: true } });
    return ok({ success: true, data: null });
  },
  post: () => ok({ success: true, data: {} }), patch: () => ok({ success: true }), put: () => ok({ success: true }), delete: () => ok({ success: true }),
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
import SubscriptionReceiptsCard from "../../src/components/common/SubscriptionReceiptsCard";
const P = new URLSearchParams(location.search);
const cur = P.get("cur") || "XAF", lang = P.get("lang") || "en";
const org = { id: "o1", name: "Probe Shop", currency: cur, country: cur === "NGN" ? "Nigeria" : "Cameroun", plan_id: "pro" };
useAuthStore.setState({ user: { id: "u1", role: "owner", org_id: "o1", full_name: "Owner", currency: cur, country: org.country }, org, token: "t" });
useLangStore.setState({ lang });
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const view = P.get("view") === "rcpt" ? <div style={{ padding: 12 }}><SubscriptionReceiptsCard lang={lang} /></div> : <RequestActivationPage />;
createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={qc}>{view}</QueryClientProvider></MemoryRouter>);
`);
const mutate = MUTATIONS[TEETH] || [];
const hits = mutate.map(() => 0);
await build({
  entryPoints: { bundle: resolve(TMP, "entry.jsx") }, outdir: OUT, bundle: true, format: "esm",
  jsx: "automatic", loader: { ".js": "jsx", ".png": "file", ".svg": "file", ".woff2": "file", ".jpg": "file", ".webp": "file", ".mp3": "file" },
  define: { "import.meta.env": JSON.stringify({ MODE: "paypal-labels", DEV: false, PROD: true, VITE_API_URL: "/api" }), "process.env.NODE_ENV": '"production"' },
  logLevel: "error", external: ["https://*"], publicPath: "/",
  plugins: [{ name: "paypal-labels", setup(b) {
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

for (const [size, W, H] of SIZE_LIST.filter(([n]) => !process.env.PL_SIZE || process.env.PL_SIZE === n))
for (const lang of ["en", "fr"].filter((l) => !process.env.PL_LANG || process.env.PL_LANG === l))
for (const sc of SCEN.filter((s) => !process.env.PL_SCEN || process.env.PL_SCEN === s)) {
  const tag = `${size} ${lang} ${sc}`;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 800 });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e.message || e).slice(0, 200)));
  try {
    if (sc === "rcpt") {
      await page.goto(`${BASE}/?view=rcpt&lang=${lang}&cur=XAF`);
      await page.locator("tbody tr").nth(1).waitFor({ timeout: 8000 });
      const cells = await page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((tr) => tr.children[5]?.textContent.trim()));
      check(`${tag}: receipt paid by PayPal shows "PayPal"`, cells[0] === "PayPal", JSON.stringify(cells));
      check(`${tag}: receipt paid by Flutterwave still shows "Flutterwave"`, cells[1] === "Flutterwave", JSON.stringify(cells));
      const head = await page.evaluate(() => [...document.querySelectorAll("thead th")][5]?.textContent.trim());
      check(`${tag}: column header in the UI language`, head === (lang === "en" ? "Method" : "Moyen"), head);
    } else {
      const plans = plansFor(sc);
      await page.goto(`${BASE}/?lang=${lang}&cur=${plans[0].currency}&plans=${encodeURIComponent(JSON.stringify(plans))}`);
      await page.locator(".sub-durations button").first().waitFor({ timeout: 8000 });
      const intro = await page.evaluate(() => {
        const el = document.querySelector(".plan-page-heading")?.nextElementSibling; if (!el) return null;
        const r = el.getBoundingClientRect();
        return { text: el.textContent.trim(), inside: r.left >= 0 && r.right <= innerWidth + 0.5, sideways: document.scrollingElement.scrollWidth > innerWidth + 1 };
      });
      const want = INTRO[sc === "cm" ? "paypal" : "flw"][lang];
      check(`${tag}: intro ${sc === "cm" ? "names Flutterwave AND PayPal" : "is the old Flutterwave-only text, word for word"}`, intro?.text === want, intro?.text);
      check(`${tag}: intro inside the screen, no sideways scroll`, !!intro && intro.inside && !intro.sideways, JSON.stringify(intro));
      if (sc === "ng") check(`${tag}: NG — "PayPal" nowhere on the page`, !(await page.evaluate(() => /paypal/i.test(document.body.innerText))));
    }
    await page.screenshot({ path: resolve(SHOTS, `${sc}-${size}-${lang}.png`), fullPage: true });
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
console.log(fails ? `\nFAIL — ${fails} check(s) failed, ${passes} passed` : `\nPASS — ${passes}/${passes}: PayPal labels, 360/1024, EN + FR (shots in ${SHOTS})`);
process.exit(fails ? 1 : 0);
