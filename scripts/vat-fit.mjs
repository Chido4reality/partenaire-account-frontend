// VAT PHASE 1 — BROWSER CHECK (Peter 2026-12-16): the REAL app (esbuild + the app's own CSS — the bar-fit low-memory
// build, no Vite), in Chromium, ONLY the API mocked (fixtures, nothing leaves this machine). 360×740 · 430×932 ·
// 1024×768 × EN + FR. Each size × language runs as its own short child (splitRun: ≥ 1.2 GB to start, killed < 0.9).
//   pos-on    New Sale, VAT on (Cameroon 19.25 %): the payment panel shows Subtotal + "dont TVA 19,25 %" / "VAT 19.25%
//             (incl.)" with the right amount, the Total is unchanged (118 300), the rows fit inside the screen; Confirm
//             sends tax_rate_bp 1925 with the sale
//   pos-off   New Sale, VAT off: NO VAT rows, and the sale request carries NO tax key at all
//   bill-on   Bar → Counter tabs → Take payment (a tab's bill, same panel): the VAT rows, the bill's total unchanged
//   settings  Settings → Shop: the Tax / VAT card fits; switching on with no tax number is refused in the app (no request);
//             with a number → PUT /settings/tax { tax_enabled, tax_mode "included", tax_rate_bp 1925, tax_number }
//   report    Reports → VAT/TVA: the day rows + TOTAL from GET /reports/vat; Export CSV downloads the same numbers
// Every page: no sideways scroll, no page error.
// Teeth (VAT_FIT_TEETH=N bundles a mutated COPY, the tree untouched; must go RED):
//   1 the panel shows the VAT even when VAT is off · 2 the sale request no longer carries the till's rate
//   3 the settings card no longer requires the tax number · 4 the CSV drops the TOTAL row
// Run: node scripts/vat-fit.mjs   (VAT_FIT_ONLY=360-en,… narrows; VAT_FIT_NOSPLIT=1 = one process)
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "..");
const TEETH = process.env.VAT_FIT_TEETH || "";
const MUT = {
  1: [{ file: /src\/utils\/vat\.js$/, from: "  if (!tillVat(tax)) return null;\n  const bp = Number(tax.tax_rate_bp);", to: "  if (!tax) return null;\n  const bp = Number(tax.tax_rate_bp) || 1925;" }],   // shown with VAT OFF
  2: [{ file: /src\/pages\/POSPage\.jsx$/, from: "tax_rate_bp: vatNow ? vatNow.rate_bp : undefined,", to: "" }],
  3: [{ file: /src\/components\/settings\/TaxSettingsCard\.jsx$/, from: "    if (numberMissing) {", to: "    if (false) {" }],
  4: [{ file: /src\/utils\/reportExports\.js$/, from: "  rows.push([\"TOTAL\",", to: "  void ([\"TOTAL\"," }],
};
if (TEETH && !MUT[TEETH]) { console.error(`unknown VAT_FIT_TEETH=${TEETH}`); process.exit(2); }
const APP = resolve(os.tmpdir(), TEETH ? `vat-fit-app-t${TEETH}` : "vat-fit-app");
const CSS = resolve(os.tmpdir(), TEETH ? `vat-fit-t${TEETH}.css` : "vat-fit.css");
const PHASE = process.env.SPLIT_PHASE || "all";
const SIZES = [["360", 360, 740, "phone"], ["430", 430, 932, "phone"], ["1024", 1024, 768, "tablet"]];
const LANGS = ["en", "fr"];

if (!process.env.SPLIT_CHILD && !process.env.VAT_FIT_NOSPLIT && !process.env.VAT_FIT_CSS) {
  const { splitRun } = await import("./lib/splitRun.mjs");
  const only = (process.env.VAT_FIT_ONLY || "").split(",").filter(Boolean);
  const cases = [];
  for (const [s] of SIZES) for (const l of LANGS) if (!only.length || only.includes(`${s}-${l}`)) cases.push({ label: `${s} ${l.toUpperCase()}`, env: { VAT_FIT_SIZE: s, VAT_FIT_LANG: l } });
  await splitRun({ name: "VAT: payment panel (New Sale + bar bill), settings card, report + CSV — 360/430/1024, EN + FR", script: fileURLToPath(import.meta.url), cases, teeth: !!TEETH });
}

// ── build (two processes: Tailwind, then esbuild — the bar-fit low-memory build) ───────────────────────────────────
if (process.env.VAT_FIT_CSS) {
  const { indexCss } = await import("./bar-fit/bundle.mjs");
  writeFileSync(CSS, (await indexCss(ROOT, MUT[TEETH] || [])).css); console.log("css", CSS); process.exit(0);
}
if (PHASE !== "run") {
  const { spawnSync } = await import("node:child_process");
  const c = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, VAT_FIT_CSS: "1" }, stdio: "inherit" });
  if (c.status !== 0) { console.error("css step failed", c.status); process.exit(3); }
  const { freeGB } = await import("./lib/splitRun.mjs");
  for (let i = 0; ; i++) { const f = freeGB(); if (f >= 1.2) break; if (i >= 36) { console.error(`esbuild NOT started: free ${f.toFixed(2)} GB < 1.2`); process.exit(98); } await new Promise((r) => setTimeout(r, 5000)); }
  const { bundleApp } = await import("./bar-fit/bundle.mjs");
  console.log("built", await bundleApp(ROOT, APP, { mutate: MUT[TEETH] || [], precss: CSS }));
  if (PHASE === "build") process.exit(0);
}
if (!existsSync(resolve(APP, "bundle.js"))) { console.error(`no build at ${APP}`); process.exit(3); }

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────────────────────
const BON = "b0b0b0b0-0000-0000-0000-000000000002";
const ok = (data, extra = {}) => ({ success: true, data, ...extra });
const PRODUCTS = [["bon1", "Castel Beer 65cl", 1000], ["bon2", "Guinness Foreign Extra Stout 65cl Bottle", 1500], ["bon3", "Coca-Cola 50cl", 600],
  ["bon4", "Johnnie Walker Black Label 12 Years Old 75cl", 25000], ["bon5", "Brochettes de bœuf (4 pièces)", 2500]].map(([id, n, p]) => ({ id, name: n, sell_price: p, min_price: 0, cost_price: 0,
  unit: "piece", is_multipart: false, stock: { quantity: 40, min_quantity: 5 }, pa_categories: { name: "Bières", color: null } }));
const TOTAL = PRODUCTS.reduce((s, p, i) => s + p.sell_price * (i + 1), 0);   // 118 300
const vatOf = (a, bp) => Number((2n * BigInt(a) * BigInt(bp) + 10000n + BigInt(bp)) / (2n * (10000n + BigInt(bp))));
const USER = { id: "u1", org_id: "o1", role: "owner", full_name: "Boss Dozie", phone: "699000101", has_seen_onboarding: true, location_id: null };
const ORG = { id: "o1", name: "Dozie Tube & Tyre", country: "Cameroun", plan: "pro_plus", subscription_status: "active", currency: "XAF", bar_mode_enabled: true, max_offline_hours: 24 };
const LOCS = [{ id: BON, name: "Bonaberri", type: "shop", is_active: true }];
const BILL_TAB = { id: "nt1", kind: "named", name: "Jo", status: "closed", location_id: BON, opened_at: "2026-12-16T20:00:00.000Z", sale_id: null, pa_sales: null,
  figures: { ordered: TOTAL, served: TOTAL, waiting: 0, paid: 0, balance_due: TOTAL, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 } };
const TAX_ON = { tax_available: true, tax_enabled: true, tax_rate_bp: 1925, tax_mode: "included", tax_label: null, tax_number: "M0123456789X", tax_on_receipt: true };
const TAX_OFF = { tax_available: true, tax_enabled: false, tax_rate_bp: 0, tax_mode: "included", tax_label: null, tax_number: null, tax_on_receipt: true };
const VAT_REPORT = { available: true, enabled: true, rate_bp: 1925, rates: [1925],
  days: [{ date: "2026-12-15", sales_count: 3, taxable: 118300, vat: vatOf(118300, 1925), returns_count: 1, returns_vat: 161, net_vat: vatOf(118300, 1925) - 161 },
    { date: "2026-12-16", sales_count: 2, taxable: 36000, vat: vatOf(36000, 1925), returns_count: 0, returns_vat: 0, net_vat: vatOf(36000, 1925) }],
  totals: { sales_count: 5, taxable: 154300, vat: vatOf(118300, 1925) + vatOf(36000, 1925), returns_count: 1, returns_vat: 161, net_vat: vatOf(118300, 1925) + vatOf(36000, 1925) - 161 } };
function answer(path, q, st) {
  if (path === "/auth/me") return ok({ user: USER, org: ORG });
  if (path === "/settings/tax") return ok(st.tax);
  if (path === "/settings") return ok({ ...ORG, ...st.tax });
  if (path === "/reports/vat") return ok(VAT_REPORT);
  if (path === "/bar/mine") return ok({ bars: [{ id: BON, name: "Bonaberri" }], can_setup: true, can_serve: true });
  if (path === "/locations") return ok(LOCS);
  if (/^\/bar\/[^/]+\/floor$/.test(path)) return ok({ zones: [{ id: "z1", name: "Salle" }], tables: [{ id: "t1", label: "T1", zone_id: "z1", tab: null }], named_tabs: [BILL_TAB] });
  if (path === "/bar/tabs/nt1") return ok({ ...BILL_TAB, approval: null, bill_lines: PRODUCTS.map((p, i) => ({ product_id: p.id, quantity: i + 1, unit_price: p.sell_price, name: p.name, price_tier: "walk_in" })) });
  if (/^\/bar\/[^/]+\/quick-items$/.test(path)) return ok({ ids: PRODUCTS.map((p) => p.id) });
  if (path === "/products") return ok(PRODUCTS);
  if (path === "/products/multipart-availability") return ok({});
  if (path === "/customers") return ok([]);
  if (path === "/held-carts") return ok([]);
  if (path === "/sales/tickets/summary") return ok({ mode: "direct", open_count: 0 });
  if (path === "/shifts/current") return ok({ shift_id: `s-${q.get("location_id")}`, location_id: q.get("location_id"), opened_at: "2026-12-16T07:00:00.000Z", status: "open" });
  return null;
}

let fails = 0, passes = 0;
const check = (label, pass, detail = "") => { pass ? passes++ : fails++; console.log(`  ${pass ? "pass" : "FAIL"}  ${label}${!pass && detail !== "" ? `  [${String(detail).slice(0, 400)}]` : ""}`); };

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const serveFile = (f) => { try { return statSync(f).isFile() ? f : null; } catch { return null; } };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = serveFile(resolve(APP, "." + p)) || serveFile(resolve(ROOT, "public", "." + p)) || resolve(APP, "index.html");
  res.writeHead(200, { "content-type": TYPES[(f.match(/\.[a-z0-9]+$/i) || [""])[0]] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--js-flags=--max-old-space-size=384", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });
const SHOTS = resolve(os.tmpdir(), "vat-fit-shots"); mkdirSync(SHOTS, { recursive: true });
const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36";
const ANDROID_TAB = "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
const digits = (s) => Number(String(s || "").replace(/[^\d]/g, "")) || 0;

async function open(size, W, H, kind, lang, st, { cart = true } = {}) {
  const phone = kind === "phone";
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, serviceWorkers: "block", acceptDownloads: true,
    userAgent: phone ? ANDROID_PHONE : ANDROID_TAB, hasTouch: true, isMobile: phone });
  await ctx.addInitScript(({ USER, ORG, BON, PRODUCTS, lang, cart }) => {
    if (sessionStorage.getItem("__vat_init")) return; sessionStorage.setItem("__vat_init", "1");
    localStorage.clear();
    localStorage.setItem("mp-auth", JSON.stringify({ state: { user: USER, org: ORG, token: "probe-token", isAuthenticated: true, impersonating: false, impersonation: null, lastVerifiedActive: Date.now(), maxOfflineHours: 24 }, version: 0 }));
    localStorage.setItem("mp-lang", JSON.stringify({ state: { lang }, version: 0 }));
    localStorage.setItem("mp-settings", JSON.stringify({ state: { selectedLocation: { id: BON, name: "Bonaberri", type: "shop" } }, version: 0 }));
    const items = PRODUCTS.map((p, i) => ({ lineId: `L${i}`, product_id: p.id, name: p.name, unit: "piece", quantity: i + 1, unit_price: p.sell_price, original_price: p.sell_price, sell_price: p.sell_price, min_price: 0, cost_price: 0, stock: 40 }));
    if (cart) localStorage.setItem("mp-pos-draft-cart", JSON.stringify({ state: { drafts: { [`${USER.id}::${BON}`]: { items, updatedAt: Date.now() } } }, version: 0 }));
  }, { USER, ORG, BON, PRODUCTS, lang, cart });
  await ctx.route((u) => !["127.0.0.1", "localhost"].includes(u.hostname), (route) => route.abort());
  await ctx.route((u) => u.pathname.startsWith("/api/"), (route) => {
    const r = route.request(), u = new URL(r.url()); const p = u.pathname.replace(/^\/api/, "");
    if (r.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer(p, u.searchParams, st) ?? ok([])) });
    let body = null; try { body = r.postDataJSON(); } catch { body = r.postData(); }
    st.calls.push({ method: r.method(), path: p, body });
    if (p === "/settings/tax" && r.method() === "PUT") { st.tax = { ...st.tax, ...body }; return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ok(st.tax)) }); }
    if (p === "/sales") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ok({ id: "s-new", sale_number: "VNT-20261216-0001", total_amount: TOTAL, paid_amount: TOTAL, payment_status: "paid", payment_method: "cash", created_at: new Date().toISOString(),
      ...(st.tax.tax_enabled ? { tax_mode: "included", tax_rate_bp: 1925, tax_base: TOTAL, tax_amount: vatOf(TOTAL, 1925) } : { tax_mode: null, tax_rate_bp: null, tax_base: null, tax_amount: null }) })) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ok({})) });
  });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  return { ctx, page, errs };
}
const fits = (page, sel) => page.evaluate((sel) => {
  const W = document.documentElement.clientWidth, se = document.scrollingElement;
  const el = sel ? document.querySelector(sel) : null;
  const out = el ? [el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && (r.left < -1 || r.right > W + 1)).length : 0;
  return { sw: se.scrollWidth, W, out, found: !sel || !!el };
}, sel);

async function toPayment(page, app, lang) {
  if (app === "bill") {
    await page.goto(`http://127.0.0.1:${PORT}/bar`, { waitUntil: "domcontentloaded" });
    const tabsBtn = page.getByRole("button", { name: /^(Counter tabs|Notes au comptoir)$/ });
    await tabsBtn.waitFor({ timeout: 60000 }); await tabsBtn.click({ timeout: 15000 });
    await page.getByRole("button", { name: /^(Take payment|Encaisser)$/ }).first().click({ timeout: 15000 });
  } else {
    await page.goto(`http://127.0.0.1:${PORT}/pos`, { waitUntil: "domcontentloaded" });
    const proceed = page.getByRole("button", { name: /^(Proceed to Payment →|Paiement →)$/ }).first();
    await proceed.waitFor({ state: "attached", timeout: 60000 }); await page.waitForTimeout(500);
    if (!(await proceed.isVisible())) { await page.getByRole("button", { name: /Open cart|Ouvrir le panier/ }).click({ timeout: 15000 }); await page.waitForTimeout(800); }
    await proceed.click();
  }
  await page.getByRole("button", { name: /^✓ (Confirm|Valider)/ }).first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(600);
}
const panelRows = (page) => page.evaluate(() => {
  const el = document.querySelector("[data-vat-panel]");
  if (!el) return null;
  const rows = [...el.children].map((r) => [...r.children].map((c) => c.textContent.trim()));
  // the Total row right after the panel
  let t = el.nextElementSibling; const total = t ? [...t.children].map((c) => c.textContent.trim()) : [];
  // on screen + on top once its own scroller brings it in
  el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); const top = document.elementFromPoint(Math.min(innerWidth - 1, r.left + r.width / 2), Math.min(innerHeight - 1, Math.max(0, r.top + 4)));
  return { rows, total, inView: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5, onTop: !!top && el.contains(top) };
});

const [size, W, H, kind] = SIZES.find(([s]) => s === (process.env.VAT_FIT_SIZE || "360"));
for (const lang of LANGS.filter((l) => !process.env.VAT_FIT_LANG || l === process.env.VAT_FIT_LANG)) {
  const en = lang === "en";
  const tag = `${size} ${lang.toUpperCase()}`;
  const label = en ? "VAT 19.25% (incl.)" : "dont TVA 19,25 %";
  const vat = vatOf(TOTAL, 1925);   // 19 097
  // ── pos-on / bill-on ──
  for (const app of ["pos", "bill"]) {
    const st = { tax: { ...TAX_ON }, calls: [] };
    const { ctx, page, errs } = await open(size, W, H, kind, lang, st, { cart: app === "pos" });
    try {
      await toPayment(page, app, lang);
      const p = await panelRows(page);
      check(`${tag} ${app} VAT on: panel rows Subtotal ${TOTAL} · "${label}" ${vat}`, !!p && p.rows.length === 2 && /^(Subtotal|Sous-total)$/.test(p.rows[0][0]) && digits(p.rows[0][1]) === TOTAL
        && p.rows[1][0] === label && digits(p.rows[1][1]) === vat, JSON.stringify(p));
      check(`${tag} ${app} VAT on: the Total under it is unchanged (${TOTAL})`, !!p && digits(p.total[1]) === TOTAL, JSON.stringify(p && p.total));
      check(`${tag} ${app} VAT on: the VAT rows are on screen and on top`, !!p && p.inView && p.onTop, JSON.stringify(p));
      const f = await fits(page, "[data-vat-panel]");
      check(`${tag} ${app} VAT on: no sideways scroll, no VAT box past the edge`, f.found && f.sw <= f.W + 1 && f.out === 0, JSON.stringify(f));
      await page.screenshot({ path: resolve(SHOTS, `${app}-on-${size}-${lang}.png`) });
      if (app === "pos") {
        await page.getByRole("button", { name: /^✓ (Confirm|Valider)/ }).first().click({ timeout: 15000 });
        await page.waitForTimeout(1500);
        const sale = st.calls.find((c) => c.method === "POST" && c.path === "/sales");
        check(`${tag} pos VAT on: Confirm sends the sale with tax_rate_bp 1925 (total ${TOTAL} unchanged)`, !!sale && sale.body.tax_rate_bp === 1925 && Number(sale.body.total_amount ?? TOTAL) === TOTAL, JSON.stringify(sale && { tax: sale.body.tax_rate_bp, total: sale.body.total_amount }));
        const rec = await page.evaluate(() => document.body.innerText);
        check(`${tag} pos VAT on: the receipt on screen shows "${label}" + the tax number`, rec.includes(label) && rec.includes(en ? "Tax no.: M0123456789X" : "NIU : M0123456789X"), rec.slice(0, 300));
        await page.screenshot({ path: resolve(SHOTS, `receipt-on-${size}-${lang}.png`) });
      }
      check(`${tag} ${app} VAT on: no page error`, errs.length === 0, errs.slice(0, 2).join(" | "));
    } catch (e) { check(`${tag} ${app} VAT on: ran`, false, e.message.split("\n")[0]); await page.screenshot({ path: resolve(SHOTS, `${app}-on-${size}-${lang}-ERROR.png`) }).catch(() => {}); }
    await ctx.close();
  }
  // ── pos-off ──
  {
    const st = { tax: { ...TAX_OFF }, calls: [] };
    const { ctx, page, errs } = await open(size, W, H, kind, lang, st);
    try {
      await toPayment(page, "pos", lang);
      check(`${tag} pos VAT off: no VAT rows`, (await page.locator("[data-vat-panel]").count()) === 0);
      await page.getByRole("button", { name: /^✓ (Confirm|Valider)/ }).first().click({ timeout: 15000 });
      await page.waitForTimeout(1500);
      const sale = st.calls.find((c) => c.method === "POST" && c.path === "/sales");
      check(`${tag} pos VAT off: the sale request carries NO tax key`, !!sale && !Object.keys(sale.body).some((k) => /^tax/.test(k)), JSON.stringify(sale && Object.keys(sale.body)));
      const rec = await page.evaluate(() => document.body.innerText);
      check(`${tag} pos VAT off: no VAT on the receipt`, !/VAT|TVA/.test(rec), rec.match(/.{0,40}(VAT|TVA).{0,40}/)?.[0]);
      check(`${tag} pos VAT off: no page error`, errs.length === 0, errs.slice(0, 2).join(" | "));
    } catch (e) { check(`${tag} pos VAT off: ran`, false, e.message.split("\n")[0]); }
    await ctx.close();
  }
  // ── settings ──
  {
    const st = { tax: { ...TAX_OFF }, calls: [] };
    const { ctx, page, errs } = await open(size, W, H, kind, lang, st, { cart: false });
    try {
      await page.goto(`http://127.0.0.1:${PORT}/settings`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: en ? "Shop Settings" : "Paramètres boutique" }).first().click({ timeout: 60000 });
      const card = page.locator("[data-vat-settings]"); await card.waitFor({ timeout: 15000 });
      await card.scrollIntoViewIfNeeded();
      const rate = await page.locator("[data-vat-rate]").inputValue();
      check(`${tag} settings: Cameroon → the rate starts at ${en ? "19.25" : "19,25"}`, rate === (en ? "19.25" : "19,25"), rate);
      const ex = await page.locator("[data-vat-example]").innerText();
      check(`${tag} settings: the example reads 36 000 → ${label} ${vatOf(36000, 1925)}`, ex.includes(label) && digits(ex.split(label)[1]) === vatOf(36000, 1925), ex);   // 5 811
      await page.locator("[data-vat-on]").check();
      await page.locator("[data-vat-save]").click(); await page.waitForTimeout(600);
      check(`${tag} settings: VAT on with NO tax number → refused in the app, nothing sent`, !st.calls.some((c) => c.path === "/settings/tax"), JSON.stringify(st.calls));
      await page.locator("[data-vat-number]").fill("M0123456789X");
      await page.locator("[data-vat-save]").click(); await page.waitForTimeout(1000);
      const put = st.calls.find((c) => c.method === "PUT" && c.path === "/settings/tax");
      check(`${tag} settings: with the number → PUT {on, included, 1925, the number}`, !!put && put.body.tax_enabled === true && put.body.tax_mode === "included" && put.body.tax_rate_bp === 1925 && put.body.tax_number === "M0123456789X", JSON.stringify(put));
      const f = await fits(page, "[data-vat-settings]");
      check(`${tag} settings: the card fits (no sideways scroll, nothing past the edge)`, f.found && f.sw <= f.W + 1 && f.out === 0, JSON.stringify(f));
      await card.screenshot({ path: resolve(SHOTS, `settings-${size}-${lang}.png`) });
      check(`${tag} settings: no page error`, errs.length === 0, errs.slice(0, 2).join(" | "));
    } catch (e) { check(`${tag} settings: ran`, false, e.message.split("\n")[0]); await page.screenshot({ path: resolve(SHOTS, `settings-${size}-${lang}-ERROR.png`) }).catch(() => {}); }
    await ctx.close();
  }
  // ── report ──
  {
    const st = { tax: { ...TAX_ON }, calls: [] };
    const { ctx, page, errs } = await open(size, W, H, kind, lang, st, { cart: false });
    try {
      await page.goto(`http://127.0.0.1:${PORT}/reports`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: en ? "VAT" : "TVA", exact: true }).click({ timeout: 60000 });
      const rep = page.locator("[data-vat-report]"); await rep.waitFor({ timeout: 15000 });
      await page.waitForTimeout(500);
      const rows = await page.evaluate(() => [...document.querySelectorAll("[data-vat-report] tbody tr")].map((tr) => [...tr.children].map((td) => td.textContent.trim())));
      const T = VAT_REPORT.totals;
      check(`${tag} report: 2 days + TOTAL, the numbers as the server sent them`, rows.length === 3 && rows[0][0] === "2026-12-15" && digits(rows[0][3]) === VAT_REPORT.days[0].vat && digits(rows[0][4]) === 161
        && rows[2][0] === "TOTAL" && digits(rows[2][5]) === T.net_vat, JSON.stringify(rows));
      const f = await fits(page, null);
      check(`${tag} report: the page does not scroll sideways (the table scrolls inside its card)`, f.sw <= f.W + 1, JSON.stringify(f));
      await page.screenshot({ path: resolve(SHOTS, `report-${size}-${lang}.png`), fullPage: false });
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.locator("[data-vat-csv]").click()]);
      const csv = readFileSync(await dl.path(), "utf8");
      const lines = csv.split("\n");
      check(`${tag} report CSV: header + 2 days + TOTAL, same numbers (${dl.suggestedFilename()})`, lines.length === 4 && /"Date","Sales with VAT"/.test(lines[0]) && lines[1].includes(`"${VAT_REPORT.days[0].vat}"`)
        && lines[3].startsWith(`"TOTAL"`) && lines[3].includes(`"${T.net_vat}"`), csv.slice(0, 400));
      check(`${tag} report: no page error`, errs.length === 0, errs.slice(0, 2).join(" | "));
    } catch (e) { check(`${tag} report: ran`, false, e.message.split("\n")[0]); await page.screenshot({ path: resolve(SHOTS, `report-${size}-${lang}-ERROR.png`) }).catch(() => {}); }
    await ctx.close();
  }
}
await browser.close(); server.close();
if (TEETH) { console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — the check has no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes} (shots in ${SHOTS})`);
process.exit(fails ? 1 : 0);
