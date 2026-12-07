// FIX LIST 2026-12-05 (Peter) — browser cases on the REAL app bundle, every /api call answered HERE from fixtures, every
// other host aborted: nothing reaches staging, no login, no writes. One case per run:
//   FIX_CASE=<case> [FIX_LANG=en|fr] [FIX_W=360|430|768|1280] [FIX_TEETH=<n>]   (FIX_BUILD=1 [FIX_TEETH=n] builds the bundle)
//   E1  #1 PHONE tab card: "⤢ Agrandir / Expand" in the card head → the header (branch + buttons), the tables row and the
//       pane switch are GONE, the card fills the window (Round 1 + the foot inside it); "⤡ Réduire / Reduce" → all back
//   E1w #1 tablet / desktop (≥ 600 px): no Expand button at all
//   E2  #2 the grey "Taking payment needs a shift open at this bar." line: a) cashier, shift OPEN → absent; b) a waiter
//       (pay_ok false), NO shift → absent; c) cashier who may take payment, NO shift → shown; d) owner, direct, NO shift → shown
//   E3  #3 Reports in the UI language: Daily Sales, Top Products, Sales Detail (lines + a returned item), Daily Ledger show
//       name_en in English and the shop's name in French; a product with no English name keeps its name in both
//   E4  #4 every visible input / select / textarea is ≥ 16 px on a phone (Bar table + search, Reports, Products, Expenses)
// Teeth (FIX_TEETH=<n>, bundled into <tmp>/bar-fit-app-f1205-<n>): 1 the full-screen header rule removed → E1 RED ·
//   2 the line's shift/pay condition removed → E2 RED · 3–7 one report name spot back to the shop name → E3 RED ·
//   8 the 16 px phone rule removed → E4 RED
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
const RP = /src\/pages\/ReportsPage\.jsx$/;
export const FIX_TEETH = {
  1: [{ file: /src\/components\/bar\/barTheme\.js$/, from: `.bar-screen.is-tab-full .bar-top,.bar-screen.is-tab-full .bar-row,`, to: `` }],
  2: [{ file: /src\/pages\/BarPage\.jsx$/, from: `!tabFull && shift.need && shift.pay.ok &&`, to: `!tabFull &&` }],
  3: [{ file: RP, from: `((lang === "en" && i?.pa_products?.name_en) || i?.pa_products?.name || "?")`, to: `(i?.pa_products?.name || "?")` }],
  4: [{ file: RP, from: `name: (lang === "en" && p.name_en) || p.name || "?", unit`, to: `name: p.name || "?", unit` }],
  5: [{ file: RP, from: `{(lang === "en" && p.name_en) || p.name}</td>`, to: `{p.name}</td>` }],
  6: [{ file: RP, from: `{(lang === "en" && g.product_name_en) || g.product_name}`, to: `{g.product_name}` }],
  7: [{ file: RP, from: `{(lang === "en" && ri.name_en) || ri.name || ri.product_id}`, to: `{ri.name || ri.product_id}` }],
  8: [{ file: /src\/index\.css$/, from: `select,textarea{font-size:16px !important}`, to: `select,textarea{}` }],
  // FIX LIST 2026-12-07
  9: [{ file: /src\/index\.css$/, from: `.table.rep-fit{min-width:0 !important}`, to: `.table.rep-fit{}` }],                      // → E5 Top Products / Daily Sales RED
  10: [{ file: /src\/index\.css$/, from: `.table.rep-fit td.rep-num{white-space:nowrap;overflow-wrap:normal}`, to: `.table.rep-fit td.rep-num{}` }],   // → E5 cell cut RED
  // the header fix is TWO safeguards (the buttons wrap + the header wraps on a phone) — either alone keeps the page from scrolling, so the tooth removes both
  11: [{ file: RP, from: `<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>`, to: `<div style={{ display: "flex", gap: 8 }}>` },
    { file: /src\/index\.css$/, from: `.page-header{flex-wrap:wrap;gap:10px}`, to: `` }],   // → E5 Daily Summary page scroll RED
  12: [{ file: /src\/components\/bar\/barTheme\.js$/, from: `.bar-screen.is-tab-full>.shift-age-warning{display:none !important}`, to: `` }],   // → E6 RED (two copies)
  13: [{ file: /src\/pages\/BarPage\.jsx$/, from: `{full && ageWarn}`, to: `{false && ageWarn}` }],   // → E6 RED (no slim line)
};
const appDir = (t) => resolve(os.tmpdir(), t ? `bar-fit-app-f1205-${t}` : (process.env.FIX_APP || "bar-fit-app"));
if (process.argv[1] && process.argv[1].split(String.fromCharCode(92)).join("/").endsWith("scripts/bar-fit/fix1205.mjs") && process.env.FIX_BUILD) {
  const t = process.env.FIX_TEETH;
  if (t && !FIX_TEETH[t]) throw new Error(`unknown FIX_TEETH=${t}`);
  if (process.env.FIX_REUSE === "1" && existsSync(resolve(appDir(t), "bundle.js"))) { console.log("reuse", appDir(t)); process.exit(0); }
  const mutate = t ? FIX_TEETH[t] : [];
  const cssFile = resolve(os.tmpdir(), `bar-fit-f1205-${t || "base"}.css`);
  if (process.env.FIX_CSS_CHILD) {   // step 1 of the low-memory build: Tailwind only, in its own process
    const { indexCss } = await import("./bundle.mjs");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(cssFile, (await indexCss(ROOT, mutate)).css);
    console.log("css", cssFile); process.exit(0);
  }
  const { spawnSync } = await import("node:child_process");
  const c = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, FIX_CSS_CHILD: "1" }, stdio: "inherit" });
  if (c.status !== 0) { console.error("css step failed", c.status); process.exit(3); }
  // between the steps: free memory back to the start gate (1.2 GB) before esbuild, up to 3 min — else stop (not run low)
  const { freeGB } = await import("../lib/splitRun.mjs");
  for (let i = 0; ; i++) { const f = freeGB(); if (f >= 1.2) { console.log(`esbuild step: free ${f.toFixed(2)} GB`); break; }
    if (i >= 36) { console.error(`esbuild step NOT started: free ${f.toFixed(2)} GB < 1.2`); process.exit(98); } await new Promise((r) => setTimeout(r, 5000)); }
  const { bundleApp } = await import("./bundle.mjs");   // step 2: esbuild only, Tailwind's memory already returned
  console.log("built", await bundleApp(ROOT, appDir(t), { mutate, precss: cssFile }));
  process.exit(0);
}
const CASE = process.env.FIX_CASE || "E1", LG = process.env.FIX_LANG || "fr", W = Number(process.env.FIX_W || 360), fr = LG === "fr";
const APP = appDir(process.env.FIX_TEETH);
if (!existsSync(resolve(APP, "bundle.js"))) { console.error(`no bundle in ${APP}`); process.exit(2); }
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
let passes = 0, fails = 0;
const check = (n, ok, d = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${n}${ok ? "" : "  [" + String(d).slice(0, 600) + "]"}`); };

// ── fixtures ──
const BON = "b0b0b0b0-0000-0000-0000-000000000002";
const ok = (data) => ({ success: true, data });
const today = new Date().toISOString().slice(0, 10);
const now = new Date().toISOString();
const P = (id, name, name_en, price) => ({ id, name, name_en, sell_price: price, unit: "pce", is_multipart: false, stock: { quantity: 40, min_quantity: 5 }, category_id: null, pa_categories: null, location_id: BON });
const PRODUCTS = [P("p1", "Bière blonde", "Blonde beer", 1000), P("p2", "Brochettes de bœuf", "Beef skewers", 2500), P("p3", "Mojito", null, 3500)];
const ORG = { id: "o1", name: "Dozie Tube & Tyre", plan: "pro_plus", subscription_status: "active", currency: "XAF", bar_mode_enabled: true, max_offline_hours: 24 };
const FIG = { ordered: 2000, served: 2000, waiting: 0, paid: 0, balance_due: 2000, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 };
const userOf = (st) => ({ id: "u1", org_id: "o1", role: st.role || "owner", full_name: "Ada Test", phone: "699000101", has_seen_onboarding: true, location_id: null });

// Reports fixtures (one sale: 2 × Bière blonde + 1 × Mojito; one Bière blonde returned)
const SALE = { id: "s1", sale_number: "VNT-20261205-0001", sale_date: today, created_at: now, location_id: BON, total_amount: 5500, paid_amount: 5500, balance_due: 0,
  payment_status: "paid", payment_method: "cash", is_voided: false, cashier_name: "Ada Test", pa_customers: null, has_returns: true,
  pa_sale_items: [
    { product_id: "p1", line_type: "product", quantity: 2, unit_price: 1000, net_amount: 2000, total_price: 2000, is_damaged: false, pa_products: { name: "Bière blonde", name_en: "Blonde beer", unit: "pce" } },
    { product_id: "p3", line_type: "product", quantity: 1, unit_price: 3500, net_amount: 3500, total_price: 3500, is_damaged: false, pa_products: { name: "Mojito", name_en: null, unit: "pce" } }],
  returns: [{ id: "r1", sale_id: "s1", return_ref: "RET-0001", refund_amount: 0, refund_method: "cash", credit_portion: 0, reason: "test", return_type: "refund", processed_by_name: "Ada", created_at: now,
    items_returned: [{ product_id: "p2", name: "Brochettes de bœuf", name_en: "Beef skewers", qty: 1, unit_price: 2500 }] }] };
const AGG = [{ product_id: "p1", name: "Bière blonde", name_en: "Blonde beer", unit: "pce", total_qty: 2, total_revenue: 2000, damaged_revenue: 0, returned_qty: 0, returned_amount: 0 },
  { product_id: "p3", name: "Mojito", name_en: null, unit: "pce", total_qty: 1, total_revenue: 3500, damaged_revenue: 0, returned_qty: 0, returned_amount: 0 }];
const LEDGER = { date: today, location: { id: BON, name: "Bonaberri" },
  product_sales: { total: 5500, items: [{ product_name: "Bière blonde", product_name_en: "Blonde beer", unit: "pce", qty: 2, unit_price: 1000, gross_total: 2000, line_discount: 0, line_total: 2000 },
    { product_name: "Mojito", product_name_en: null, unit: "pce", qty: 1, unit_price: 3500, gross_total: 3500, line_discount: 0, line_total: 3500 }] },
  debt_collections: { total: 0, items: [] }, refunds: { total: 0, items: [] }, expenses: { total: 0, items: [] }, drawer: null };

function floor(st) {
  const tab = { id: "tt1", status: "open", location_id: BON, table_id: "t1", opened_at: now, figures: FIG };
  return ok({ location: { id: BON, name: "Bonaberri", cashier_mode: !!st.cashier }, pay_ok: st.payOk !== false, zones: [{ id: "z1", name: "Salle" }],
    tables: ["t1", "t2", "t3", "t4", "t5"].map((id, i) => ({ id, label: `T${i + 1}`, zone_id: "z1", is_vip: false, tab: id === "t1" ? tab : null })), named_tabs: [] });
}
function answer(m, p, q, body, st) {
  (st.calls = st.calls || []).push({ m, p, body });
  if (m !== "GET") return ok({});
  if (p === "/auth/me") return ok({ user: userOf(st), org: ORG });
  if (p === "/bar/mine") return ok({ bars: [{ id: BON, name: "Bonaberri", code: "BonCodeAbcdefghij123456" }], can_setup: st.role !== "cashier", can_serve: true });
  if (p === "/locations") return ok([{ id: BON, name: "Bonaberri", type: "shop", is_active: true, sales_mode: st.cashier ? "cashier" : "direct" }]);
  if (/^\/bar\/[^/]+\/floor$/.test(p)) return floor(st);
  if (/^\/bar\/[^/]+\/quick-items$/.test(p)) return ok({ ids: PRODUCTS.map((x) => x.id), pinned: [], pins_only: false, basis: "today" });
  if (p === "/products") return ok(PRODUCTS);
  if (p === "/bar/tabs/tt1") return ok({ id: "tt1", status: "open", location_id: BON, table_id: "t1", name: null, pa_sales: null, pa_bar_tables: { label: "T1" }, figures: FIG, approval: null,
    bill_lines: [{ product_id: "p1", quantity: 2, unit_price: 1000, name: "Bière blonde", name_en: "Blonde beer" }],
    rounds: [{ id: "r1", round_no: 1, status: "served", version: 1, total: 2000, pa_bar_round_items: [{ product_id: "p1", quantity: 2, unit_price: 1000, pa_products: { name: "Bière blonde", name_en: "Blonde beer" } }] }] });
  if (p === "/shifts/current") return ok(st.noShift ? null : { shift_id: "sh1", location_id: BON, opened_at: st.oldShift ? new Date(Date.now() - 50 * 3600e3).toISOString() : now, status: "open" });
  if (/^\/shifts\/[^/]+\/categorized$/.test(p)) {   // the Close shift modal's breakdown (the real route's buckets, all empty)
    const b = () => ({ total: 0, count: 0, transactions: [] });
    return ok({ sales_cash: b(), debt_collection: b(), exchange_in: b(), refunds: b(), void_refunds: b(), exchange_out: b(), expenses: b(), voided_collections: b() });
  }
  if (p === "/reports/daily") return ok([{ sale_date: today, sale_count: 12, gross_sales: 125400, total_refunds: 2500, total_cost: 61200, gross_profit: 61700, total_expenditure: 5000, net_profit: 56700, profit_margin_pct: 45.2, cash_collected: 118900 }]);
  if (p === "/reports/debts") return ok([{ id: "c1", name: "Restaurant Le Grand Palmier de Bonaberi", phone: "699000111", customer_type: "business", total_debt: 1250000, open_invoices: 3, earliest_due: today }]);
  if (p === "/sales/tickets/summary") return ok({ mode: st.cashier ? "cashier" : "direct", open_count: 0 });
  if (p === "/reports/daily-product-sales" || p === "/reports/top-products") return ok(AGG);
  if (p === "/reports/sales-detail") return { success: true, data: [SALE], totals: { sale_count: 1, net_sales: 5500, refunded_total: 0, debt_collected: 0, refund_credits: 0 }, pagination: { page: 1, page_size: 100, total: 1, returned: 1, pages: 1 } };   // the real endpoint's shape
  if (p === "/reports/daily-ledger") return ok(LEDGER);
  if (p === "/returns") return { success: true, data: [{ id: "rt1", return_ref: "RET-20261205-0001", sale_number: SALE.sale_number, created_at: now, return_type: "refund", reason: "Bouteille cassée à la livraison",
    refund_amount: 2500, processed_by_name: "Ada Test", items_returned: [{ product_id: "p2", name: "Brochettes de bœuf", qty: 1, unit_price: 2500 }] }], stats: { count: 1, total_refunded: 2500, avg_value: 2500, top_reason: "Bouteille cassée" } };
  return ok([]);
}

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const isFile = (f) => { try { return statSync(f).isFile() ? f : null; } catch { return null; } };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = isFile(resolve(APP, "." + p)) || isFile(resolve(ROOT, "public", "." + p)) || resolve(APP, "index.html");
  res.writeHead(200, { "content-type": TYPES[(f.match(/\.[a-z0-9]+$/i) || [""])[0]] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(5198, r));
// LIGHTER BROWSER (Peter 2026-12-07): ONE Chrome process (browser + renderer + network together), no site isolation —
// every non-localhost request is aborted anyway. OPT-IN (FIX_LIGHT=1): on 2026-12-07 the Reports page closed the
// single-process browser ("Target page … has been closed") — the default stays the usual multi-process launch.
const LIGHT = process.env.FIX_LIGHT === "1" ? ["--single-process", "--no-zygote", "--disable-site-isolation-trials", "--disable-features=site-per-process,IsolateOrigins,Translate,MediaRouter",
  "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--mute-audio"] : [];
const browser = await chromium.launch({ executablePath: CHROME, args: ["--disable-gpu", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=384", "--disable-dev-shm-usage", ...LIGHT] });
const phone = W < 768;

async function session(st, path = "/bar") {
  const ctx = await browser.newContext({ viewport: { width: W, height: phone ? 780 : 900 }, deviceScaleFactor: 1, serviceWorkers: "block", isMobile: phone, hasTouch: phone,
    ...(phone ? { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" } : {}) });
  const USER = userOf(st);
  await ctx.addInitScript(({ USER, ORG, BON, LG }) => {
    if (sessionStorage.getItem("__i")) return; sessionStorage.setItem("__i", "1"); localStorage.clear();
    localStorage.setItem("mp-auth", JSON.stringify({ state: { user: USER, org: ORG, token: "probe-token", isAuthenticated: true, impersonating: false, impersonation: null, lastVerifiedActive: Date.now(), maxOfflineHours: 24 }, version: 0 }));
    localStorage.setItem("mp-lang", JSON.stringify({ state: { lang: LG }, version: 0 }));
    localStorage.setItem("mp-settings", JSON.stringify({ state: { selectedLocation: { id: BON, name: "Bonaberri", type: "shop" } }, version: 0 }));
  }, { USER, ORG, BON, LG });
  await ctx.route((u) => u.hostname !== "localhost" && !u.pathname.startsWith("/api/"), (r) => r.abort());
  await ctx.route((u) => u.pathname.startsWith("/api/"), async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname.replace(/^\/api/, "");
    const a = answer(req.method(), p, u.searchParams, req.method() === "GET" ? null : (req.postDataJSON() || {}), st);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(a) });
  });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://localhost:5198${path}`, { waitUntil: "domcontentloaded" });
  return { ctx, page, errs };
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, n) => { if (process.env.FIX_OUT) { mkdirSync(process.env.FIX_OUT, { recursive: true }); await page.screenshot({ path: `${process.env.FIX_OUT}/${n.replace(/\s+/g, "_")}.png` }); } };
const shown = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; }), sel);
const tag = `${CASE} ${W} ${LG.toUpperCase()}${process.env.FIX_TEETH ? ` TEETH${process.env.FIX_TEETH}` : ""}`;
const openT1 = async (page) => { await page.locator(".bar-pill", { hasText: "T1" }).first().click({ timeout: 60000 }); await page.waitForSelector(".bar-side-card .bar-line", { timeout: 30000 }); await page.waitForTimeout(400); };
const LINE = fr ? "Encaisser demande un shift ouvert dans ce bar." : "Taking payment needs a shift open at this bar.";

try {
  if (CASE === "E1") {
    const st = {};
    const { ctx, page, errs } = await session(st);
    await openT1(page);
    const btn = page.locator(".bar-side-card .bar-full-btn");
    const before = { top: await shown(page, ".bar-top"), row: await shown(page, ".bar-row"), sw: await shown(page, ".bar-phone-switch"), btn: await btn.isVisible(), txt: (await btn.innerText()).replace(/\s+/g, " ").trim() };
    check(`${tag} before: header, tables row and pane switch shown; "${fr ? "⤢ Agrandir" : "⤢ Expand"}" in the card head`,
      before.top && before.row && before.sw && before.btn && before.txt === (fr ? "⤢ Agrandir" : "⤢ Expand"), JSON.stringify(before));
    await shot(page, `${tag} 1-before`);
    await btn.click(); await page.waitForTimeout(300);
    const geo = await page.evaluate(() => { const c = document.querySelector(".bar-side-card").getBoundingClientRect(), f = document.querySelector(".bar-side-card .bar-card-foot"),
      fr = f ? f.getBoundingClientRect() : null; return { top: Math.round(c.top), h: Math.round(c.height), vh: innerHeight, footBottom: fr ? Math.round(fr.bottom) : null,
      round: !!document.querySelector(".bar-side-card [data-round-no='1']") }; });
    const full = { top: await shown(page, ".bar-top"), row: await shown(page, ".bar-row"), sw: await shown(page, ".bar-phone-switch"), sel: await shown(page, ".bar-select"),
      appTop: await shown(page, ".mp-m-top"), appSearch: await shown(page, ".mp-m-search"), appNav: await shown(page, ".mp-m-nav"),
      pressed: await btn.getAttribute("aria-pressed"), txt: (await btn.innerText()).replace(/\s+/g, " ").trim() };
    await shot(page, `${tag} 2-full`);
    check(`${tag} full screen: bar header (branch + Orders/Finished/Tabs/Set up), tables row, pane switch all hidden`, !full.top && !full.row && !full.sw && !full.sel, JSON.stringify(full));
    check(`${tag} full screen: the app's top bar, search and bottom nav hidden too`, !full.appTop && !full.appSearch && !full.appNav, JSON.stringify(full));
    check(`${tag} the card fills the window (only the online strip above it: top ≤ 40 px, ≥ 90 % of the height), Round 1 and the foot inside the window`,
      geo.top <= 40 && geo.h >= geo.vh * 0.9 && geo.round && (geo.footBottom === null || geo.footBottom <= geo.vh + 1), JSON.stringify(geo));
    check(`${tag} the button now says "${fr ? "⤡ Réduire" : "⤡ Reduce"}", aria-pressed true`, full.pressed === "true" && full.txt === (fr ? "⤡ Réduire" : "⤡ Reduce"), JSON.stringify(full));
    check(`${tag} full screen: no horizontal scroll`, await noHScroll(page));
    await btn.click(); await page.waitForTimeout(300);
    const back = { top: await shown(page, ".bar-top"), row: await shown(page, ".bar-row"), sw: await shown(page, ".bar-phone-switch"), appTop: await shown(page, ".mp-m-top"), appNav: await shown(page, ".mp-m-nav"),
      pressed: await btn.getAttribute("aria-pressed"), txt: (await btn.innerText()).replace(/\s+/g, " ").trim() };
    await shot(page, `${tag} 3-back`);
    check(`${tag} tap again → header, tables row, switch, app top bar + bottom nav back; "${fr ? "⤢ Agrandir" : "⤢ Expand"}" again`,
      back.top && back.row && back.sw && back.appTop && back.appNav && back.pressed === "false" && back.txt === (fr ? "⤢ Agrandir" : "⤢ Expand"), JSON.stringify(back));
    // full screen, then the products pane and back: the switch is hidden in full screen, so Reduce first → the switch works as before
    await btn.click(); await page.waitForTimeout(200); await btn.click(); await page.waitForTimeout(200);
    await page.locator("#bar-pane-grid").click(); await page.waitForTimeout(200);
    const grid = { grid: await shown(page, ".bar-grid"), card: await shown(page, ".bar-side-card") };
    check(`${tag} after expand + reduce the pane switch still works (Add items → grid, card hidden)`, grid.grid && !grid.card, JSON.stringify(grid));
    // leaving /bar while EXPANDED (e.g. the phone's back) must never leave the app chrome hidden on the next page
    await page.locator("#bar-pane-tab").click(); await btn.click(); await page.waitForTimeout(200);
    await page.evaluate(() => { history.pushState({}, "", "/reports"); dispatchEvent(new PopStateEvent("popstate")); });
    await page.waitForTimeout(1200);
    const away = { path: await page.evaluate(() => location.pathname), cls: await page.evaluate(() => document.documentElement.classList.contains("bar-tab-full")),
      appTop: await shown(page, ".mp-m-top"), appNav: await shown(page, ".mp-m-nav") };
    await shot(page, `${tag} 4-left-bar`);
    check(`${tag} left /bar while expanded → on /reports the app top bar + bottom nav are back`, away.path === "/reports" && !away.cls && away.appTop && away.appNav, JSON.stringify(away));
    check(`${tag} no page error`, !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "E1w") {
    const { ctx, page, errs } = await session({});
    await openT1(page);
    const s = await shown(page, ".bar-side-card .bar-full-btn");
    await shot(page, `${tag}`);
    check(`${tag} ≥ 600 px: no Expand button (phone only), the header stays`, !s && (await shown(page, ".bar-top")), JSON.stringify({ btn: s }));
    check(`${tag} no page error`, !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "E2") {
    const runs = [
      ["a) cashier who may take payment, shift OPEN", { role: "cashier", cashier: true, payOk: true }, false],
      ["b) a waiter (can receive payment OFF) at a cashier-mode bar, NO shift", { role: "cashier", cashier: true, payOk: false, noShift: true }, false],
      ["c) cashier who may take payment, NO shift", { role: "cashier", cashier: true, payOk: true, noShift: true }, true],
      ["d) owner, direct bar, NO shift", { role: "owner", noShift: true }, true],
    ];
    for (const [label, st, want] of runs) {
      const { ctx, page, errs } = await session(st);
      await openT1(page); await page.waitForTimeout(800);   // the shift query has answered
      const has = await page.evaluate((t) => document.body.innerText.includes(t), LINE);
      await shot(page, `${tag} ${label.slice(0, 2)}`);
      check(`${tag} ${label} → the grey line ${want ? "SHOWN" : "absent"}`, has === want && !errs.length, JSON.stringify({ has, errs }));
      await ctx.close();
    }
  } else if (CASE === "E3") {
    const st = { role: "owner" };
    const { ctx, page, errs } = await session(st, "/reports");
    const EN = "Blonde beer", FRN = "Bière blonde";
    const want = fr ? FRN : EN, notWant = fr ? EN : FRN;
    const tabBtn = (en, frl) => page.locator("button", { hasText: fr ? frl : en }).first();
    const body = () => page.evaluate(() => document.body.innerText);
    const judge = async (label, extra = "") => {
      const t = await body();
      const okName = t.includes(want) && !t.includes(notWant) && t.includes("Mojito") && (!extra || t.includes(extra));
      check(`${tag} ${label}: "${want}"${extra ? ` + "${extra}"` : ""}, never "${notWant}"; "Mojito" (no English name) stays`, okName,
        JSON.stringify({ want: t.includes(want), notWant: t.includes(notWant), mojito: t.includes("Mojito"), extra: extra ? t.includes(extra) : null }));
    };
    await tabBtn("Daily Sales", "Ventes du jour").click({ timeout: 60000 }); await page.waitForTimeout(900); await shot(page, `${tag} daily-sales`);
    await judge("Daily Sales");
    await tabBtn("Top Products", "Meilleurs produits").click(); await page.waitForTimeout(900); await shot(page, `${tag} top`);
    await judge("Top Products");
    await tabBtn("Daily Ledger", "Livre de caisse").click(); await page.waitForTimeout(900); await shot(page, `${tag} ledger`);
    await judge("Daily Ledger");
    await tabBtn("Sales Detail", "Détail des ventes").click(); await page.waitForTimeout(1200); await shot(page, `${tag} sales-detail-0`);
    await page.locator("span", { hasText: SALE.sale_number }).first().click({ timeout: 15000 }); await page.waitForTimeout(600); await shot(page, `${tag} sales-detail`);
    await judge("Sales Detail (expanded sale + its returned item)", fr ? "Brochettes de bœuf" : "Beef skewers");
    check(`${tag} no horizontal scroll, no page error`, (await noHScroll(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "E4") {
    const FIELDS = () => [...document.querySelectorAll("input,select,textarea")].filter((e) => {
      const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !["checkbox", "radio", "range", "color", "hidden", "file"].includes(e.type);
    }).map((e) => ({ tag: e.tagName.toLowerCase(), type: e.type, ph: (e.placeholder || e.name || e.className || "").toString().slice(0, 30), fs: parseFloat(getComputedStyle(e).fontSize) }));
    const all = [];
    const visit = async (label, path, act) => {
      const { ctx, page, errs } = await session({ role: "owner" }, path);
      await page.waitForTimeout(1500);
      if (act) await act(page);
      await page.waitForTimeout(500);
      const f = await page.evaluate(FIELDS);
      await shot(page, `${tag} ${label}`);
      all.push(...f.map((x) => ({ ...x, where: label })));
      if (errs.length) check(`${tag} ${label}: no page error`, false, errs.join(" | "));
      await ctx.close();
      return f;
    };
    await visit("bar-table-search", "/bar", async (page) => { await openT1(page); if (W < 600) await page.locator("#bar-pane-grid").click(); await page.locator(".bar-outline-btn", { hasText: fr ? "Tous les articles" : "All items" }).first().click(); });
    await visit("reports", "/reports");
    await visit("products", "/inventory");
    await visit("expenses", "/expenditures");
    const small = all.filter((x) => x.fs < 16);
    if (phone) check(`${tag} ${all.length} fields on 4 screens, every one ≥ 16 px (no Safari zoom)`, all.length >= 4 && !small.length, JSON.stringify(small.length ? small : { count: all.length }));
    else check(`${tag} desktop: the phone rule does not apply (at least one field keeps its own < 16 px size)`, small.length > 0, JSON.stringify({ count: all.length }));
  } else if (CASE === "E5") {
    // FIX LIST 2026-12-07 #1: every Reports tab at phone width — the page never scrolls sideways; a table of ≤ 5 columns FITS its
    // box (Top Products' "1 pce" was cut at the box edge); a wider one may scroll, but only INSIDE its own box; no cell cut.
    const { ctx, page, errs } = await session({ role: "owner" }, "/reports");
    const TABS = [["Daily Summary", "Résumé journalier"], ["Sales Detail", "Détail des ventes"], ["Daily Sales", "Ventes du jour"], ["Daily Ledger", "Livre de caisse"],
      ["Top Products", "Meilleurs produits"], ["Debt Report", "Rapport crédits"], ["Returns", "Retours"]];
    let seen = 0;
    for (const [en, frl] of TABS) {
      await page.locator("button", { hasText: fr ? frl : en }).first().click({ timeout: 60000 }); await page.waitForTimeout(1000);
      const m = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const page = document.documentElement.scrollWidth <= vw + 1 && [...document.querySelectorAll("main")].every((x) => x.scrollWidth <= x.clientWidth + 1);
        // what sticks out past the window (outside any box that scrolls by itself) — named in the failure
        const scrolls = (e) => { for (let p = e.parentElement; p && p.tagName !== "MAIN"; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowX)) return true; return false; };
        const out = page ? [] : [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > vw + 1 && !scrolls(e))
          .filter((e, _, a) => !a.some((o) => o !== e && o.contains(e))).slice(0, 4)
          .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 30)} w${Math.round(e.getBoundingClientRect().width)} "${e.textContent.trim().slice(0, 40)}"`);
        const tables = [...document.querySelectorAll("main table")].filter((t) => t.getBoundingClientRect().width > 0).map((t) => {
          const cols = (t.querySelector("tr") || { children: [] }).children.length, box = t.parentElement, bs = getComputedStyle(box);
          const cut = [...t.querySelectorAll("td,th")].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent.trim().slice(0, 24));
          // a number and its unit on ONE line ("2 pce", "2 000 FCFA" — never "2" / "pce")
          for (const c of t.querySelectorAll("td.rep-num")) { const rg = document.createRange(); rg.selectNodeContents(c);
            const tops = new Set([...rg.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))); if (tops.size > 1) cut.push(`split: ${c.textContent.trim().slice(0, 24)}`); }
          return { cols, fits: t.scrollWidth <= box.clientWidth + 1, inside: /(auto|scroll)/.test(bs.overflowX) && box.getBoundingClientRect().right <= vw + 1, cut, w: Math.round(t.scrollWidth), box: box.clientWidth };
        });
        return { page, tables, out };
      });
      seen += m.tables.length;
      await shot(page, `${tag} ${en.replace(/\s+/g, "-")}`);
      const bad = m.tables.filter((t) => (t.cols <= 5 ? !t.fits : !(t.fits || t.inside)) || t.cut.length);
      check(`${tag} ${fr ? frl : en}: no sideways page scroll; ${m.tables.length} table(s) — ≤ 5 columns fit, wider scroll inside their box only, no cell cut`,
        m.page && !bad.length, JSON.stringify({ page: m.page, out: m.out, bad }));
    }
    check(`${tag} the tabs really had tables to measure (Daily Summary, Daily Sales, Top Products, Debts, Returns)`, seen >= 5, `tables seen ${seen}`);
    check(`${tag} no page error`, !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "E6") {
    // FIX LIST 2026-12-07 #2: expanded tab card + a shift open > 24 h → the "Shift open since … — close it ›" warning is never half-cut
    const { ctx, page, errs } = await session({ role: "owner", oldShift: true });
    await openT1(page);
    // every copy of the warning: shown? whole (inside the window, not covered, nothing clipped)? inside the card?
    const geo = () => page.evaluate(() => [...document.querySelectorAll(".shift-age-warning")].map((w) => {
      const r = w.getBoundingClientRect(), cs = getComputedStyle(w);
      if (cs.display === "none" || r.height === 0) return { shown: false };
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + 2), bot = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
      let clipped = false; for (let p = w.parentElement; p; p = p.parentElement) { const pr = p.getBoundingClientRect(), o = getComputedStyle(p).overflow; if (o !== "visible" && (r.top < pr.top - 1 || r.bottom > pr.bottom + 1)) clipped = true; }
      return { shown: true, inCard: !!w.closest(".bar-side-card"), slim: w.classList.contains("is-slim"), top: Math.round(r.top), h: Math.round(r.height),
        text: w.textContent.trim(), whole: r.top >= 0 && r.bottom <= innerHeight && !!top && !!bot && w.contains(top) && w.contains(bot) && !clipped };
    }).filter((x) => x.shown));
    const before = await geo();
    check(`${tag} precondition: ONE full-width shift-age warning, whole, before Expand`, before.length === 1 && before[0].whole && !before[0].inCard, JSON.stringify(before));
    await page.locator(".bar-side-card .bar-full-btn").click(); await page.waitForTimeout(400);
    const full = await geo(); await shot(page, `${tag} expanded`);
    check(`${tag} expanded: the full-width warning hidden; ONE slim line inside the card, shown whole ("${fr ? "Shift ouvert depuis" : "Shift open since"} … ›")`,
      full.length === 1 && full[0].inCard && full[0].slim && full[0].whole && full[0].h <= 44 && full[0].text.includes(fr ? "Shift ouvert depuis" : "Shift open since"), JSON.stringify(full));
    const card = await page.evaluate(() => { const c = document.querySelector(".bar-side-card").getBoundingClientRect(); return { top: Math.round(c.top), h: Math.round(c.height), vh: innerHeight }; });
    check(`${tag} expanded: the card still fills the window`, card.top <= 40 && card.h >= card.vh * 0.9, JSON.stringify(card));
    await page.locator(".bar-side-card .bar-full-btn").click(); await page.waitForTimeout(400);
    const back = await geo();
    check(`${tag} Reduce → the full-width warning is back, whole; the slim one gone`, back.length === 1 && back[0].whole && !back[0].inCard, JSON.stringify(back));
    // the slim line still opens Close shift (the same action as the full-width one)
    await page.locator(".bar-side-card .bar-full-btn").click(); await page.waitForTimeout(300);
    const closeCount = () => page.evaluate(() => (document.body.innerText.match(/Fermer le poste de caisse|Close cash shift/g) || []).length);
    const c0 = await closeCount();
    await page.locator(".bar-side-card .shift-age-warning").click(); await page.waitForTimeout(800);
    const c1 = await closeCount(); await shot(page, `${tag} slim-tap`);
    check(`${tag} tapping the slim line opens Close shift ("${fr ? "Fermer le poste de caisse" : "Close cash shift"}")`, c1 > c0, JSON.stringify({ before: c0, after: c1 }));
    check(`${tag} no page error`, !errs.length, errs.join(" | "));
    await ctx.close();
  } else { console.error("unknown FIX_CASE"); fails++; }
} catch (e) { check(`${tag} ran`, false, e.message); }
await browser.close(); server.close();
console.log(`RESULT ${tag}: ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
