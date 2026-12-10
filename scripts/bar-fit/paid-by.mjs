// PAID BY AT CONFIRM (Peter 2026-12-10, after VNT-20261210-0002 — a bar bill on the phone recorded as Cash while
// Mobile Money was meant). POSPage's payment panel (New Sale AND the bar bill) now names the chosen tender in the
// summary box ("Paid by" / "Payé par") and on the Confirm button ("✓ Confirm · Mobile Money"). For every size and
// both apps (pos = New Sale, bill = a tab's bill on /bar) this asserts, after each tap:
//   - Cash / Mobile Money / Bank → the line AND the button name that tender; Full Credit → "Credit" / "Crédit";
//     Partial (after Mobile Money) → the paid part's tender, Mobile Money;
//   - no text cut off: the "Paid by" row and the Confirm button do not overflow (scrollWidth ≤ clientWidth), the
//     tender line sits inside the button, and Confirm keeps the one-line height (≤ 40 px: the pinned row never grows);
//   - Confirm fully inside the viewport and on top; the page itself does not scroll;
//   - WHAT IS SENT IS UNCHANGED: with Mobile Money chosen, Confirm posts POST /sales with payment_method
//     "mobile_money" (the request is captured; the default stays cash: the first reading, before any tap, is Cash).
// TEETH: PAIDBY mutated in the source (the line/button no longer follow the tap) → the Mobile Money / Bank readings go red.
// LOCAL ONLY (fixtures, nothing leaves this machine), like pay-fit.mjs.
// Run: node scripts/bar-fit/bundle.mjs && PAIDBY_LANG=en|fr node scripts/bar-fit/paid-by.mjs   (PAIDBY_ONLY=390x844,… · PAIDBY_APP=pos|bill)
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const OUT = process.env.PAIDBY_OUT ? resolve(process.env.PAIDBY_OUT) : resolve(ROOT, "docs/bar-fit");
mkdirSync(OUT, { recursive: true });
const APP = resolve(os.tmpdir(), process.env.BAR_PAY_APPDIR || "bar-fit-app");
if (!existsSync(resolve(APP, "bundle.js"))) { console.error(`no bundle in ${APP} — run node scripts/bar-fit/bundle.mjs first`); process.exit(2); }
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const LANG = process.env.PAIDBY_LANG || "en";
const EN = LANG === "en";

const ANDROID_TAB = "Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const SIZES = [["360x780", 360, 780, "phone"], ["390x844", 390, 844, "phone"], ["430x932", 430, 932, "phone"], ["768x1024", 768, 1024, "tablet"], ["1024x768", 1024, 768, "tablet"]];
const ONLY = (process.env.PAIDBY_ONLY || "").split(",").filter(Boolean);
const APPS = (process.env.PAIDBY_APP || "pos,bill").split(",");
const CASES = SIZES.filter(([n]) => !ONLY.length || ONLY.includes(n));

// ── fixtures (pay-fit.mjs's) ─────────────────────────────────────────────────────────────
const BON = "b0b0b0b0-0000-0000-0000-000000000002";
const ok = (data) => ({ success: true, data });
const PRODUCTS = [["bon1", "Castel Beer 65cl", 1000], ["bon2", "Guinness Foreign Extra Stout 65cl Bottle", 1500], ["bon3", "Coca-Cola 50cl", 600],
  ["bon4", "Johnnie Walker Black Label 12 Years Old 75cl", 25000], ["bon5", "Brochettes de bœuf (4 pièces)", 2500]].map(([id, n, p]) => ({ id, name: n, sell_price: p, min_price: 0, cost_price: 0,
  unit: "piece", is_multipart: false, stock: { quantity: 40, min_quantity: 5 }, pa_categories: { name: "Bières", color: null } }));
const CUSTOMERS = [{ id: "c2", name: "Ngono Marie", phone: "677000002", customer_type: "retail", credit_limit: 500000, total_debt: 0 }];
const USER = { id: "u1", org_id: "o1", role: "owner", full_name: "Boss Dozie", phone: "699000101", has_seen_onboarding: true, location_id: null };
const ORG = { id: "o1", name: "Dozie Tube & Tyre", plan: "pro_plus", subscription_status: "active", currency: "XAF", bar_mode_enabled: true, max_offline_hours: 24 };
const LOCS = [{ id: BON, name: "Bonaberri", type: "shop", is_active: true }];
const BILL_TAB = { id: "nt1", kind: "named", name: "Jo", status: "closed", location_id: BON, opened_at: "2026-11-19T20:00:00.000Z", sale_id: null, pa_sales: null,
  figures: { ordered: 118300, served: 118300, waiting: 0, paid: 0, balance_due: 118300, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 } };
function answer(path, q) {
  if (path === "/auth/me") return ok({ user: USER, org: ORG });
  if (path === "/bar/mine") return ok({ bars: [{ id: BON, name: "Bonaberri" }], can_setup: true, can_serve: true });
  if (path === "/locations") return ok(LOCS);
  if (/^\/bar\/[^/]+\/floor$/.test(path)) return ok({ zones: [{ id: "z1", name: "Salle" }], tables: [{ id: "t1", label: "T1", zone_id: "z1", tab: null }], named_tabs: [BILL_TAB] });
  if (path === "/bar/tabs/nt1") return ok({ ...BILL_TAB, approval: null,
    bill_lines: PRODUCTS.map((p, i) => ({ product_id: p.id, quantity: i + 1, unit_price: p.sell_price, name: p.name, price_tier: "walk_in" })) });
  if (/^\/bar\/[^/]+\/quick-items$/.test(path)) return ok({ ids: PRODUCTS.map((p) => p.id) });
  if (path === "/products") return ok(PRODUCTS);
  if (path === "/products/multipart-availability") return ok({});
  if (path === "/customers") return ok(CUSTOMERS);
  if (path === "/held-carts") return ok([]);
  if (path === "/sales/tickets/summary") return ok({ mode: "direct", open_count: 0 });
  if (path === "/shifts/current") return ok({ shift_id: `s-${q.get("location_id")}`, location_id: q.get("location_id"), opened_at: "2026-11-19T07:00:00.000Z", status: "open" });
  return null;
}

let fails = 0, passes = 0;
const check = (label, pass, detail = "") => { if (pass) passes++; else fails++; console.log(`  ${pass ? "pass" : "FAIL"}  ${label}${!pass && detail ? `  [${detail}]` : ""}`); };

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const serveFile = (f) => { try { return statSync(f).isFile() ? f : null; } catch { return null; } };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = serveFile(resolve(APP, "." + p)) || serveFile(resolve(ROOT, "public", "." + p)) || resolve(APP, "index.html");
  res.writeHead(200, { "content-type": TYPES[(f.match(/\.[a-z0-9]+$/i) || [""])[0]] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(5196, r));
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined,
  args: ["--disable-gpu", "--disable-extensions", "--js-flags=--max-old-space-size=384", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });

// in the page: the "Paid by" value + the Confirm button — text, overflow, viewport, on top
const READ = () => {
  const W = innerWidth, H = innerHeight;
  const row = document.querySelector(".pay-paid-by"), val = row && row.querySelector("strong");
  const btn = [...document.querySelectorAll("button")].find((b) => /^✓ (Confirm|Valider)/.test((b.textContent || "").trim()) && b.getBoundingClientRect().width > 0);
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; };
  const onTop = (e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(Math.min(W - 1, r.left + r.width / 2), Math.min(H - 1, r.top + r.height / 2)); return !!t && (t === e || e.contains(t)); };
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.left >= -0.5 && r.top >= -0.5 && r.right <= W + 0.5 && r.bottom <= H + 0.5; };
  // the row lives in the panel's own scroller: bring it into view the way a finger would (never the page)
  if (row) for (let p = row.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight) { const pr = p.getBoundingClientRect(), er = row.getBoundingClientRect(); if (er.bottom > pr.bottom) p.scrollTop += er.bottom - pr.bottom + 4; else if (er.top < pr.top) p.scrollTop -= pr.top - er.top + 4; }
  }
  return {
    line: val ? val.textContent.trim() : null,
    lineWhole: !!row && row.scrollWidth <= row.clientWidth + 1 && !!val && val.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5,
    lineInView: !!row && inView(row),
    button: btn ? btn.textContent.trim() : null,
    buttonWhole: !!btn && btn.scrollWidth <= btn.clientWidth + 1,
    buttonInView: !!btn && inView(btn), buttonOnTop: !!btn && onTop(btn), buttonBox: btn ? box(btn) : null, buttonSW: btn ? [btn.scrollWidth, btn.clientWidth] : null,
    buttonH: btn ? Math.round(btn.getBoundingClientRect().height * 10) / 10 : null,
    tender: btn && btn.querySelector(".pay-confirm-tender") ? (() => { const tr = btn.querySelector(".pay-confirm-tender").getBoundingClientRect(), br = btn.getBoundingClientRect(); return tr.left >= br.left - 0.5 && tr.right <= br.right + 0.5; })() : false,
    pageScroll: document.scrollingElement.scrollHeight - H,
  };
};
const WORD = { cash: EN ? "Cash" : "Espèces", mobile_money: "Mobile Money", bank: EN ? "Bank" : "Banque", credit: EN ? "Credit" : "Crédit" };
const CONFIRM = EN ? "✓ Confirm" : "✓ Valider";
const TENDER_BTN = { cash: /^💵\s*(Cash|Espèces)$/, mobile_money: /^📱\s*Mobile Money$/, bank: /^🏦\s*(Bank|Virement)$/ };

try {
  for (const app of APPS) for (const [name, W, H, kind] of CASES) {
    const tag = `${app} ${name} ${LANG}`;
    console.log(`\n── ${tag} ──`);
    const phone = kind === "phone";
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, serviceWorkers: "block",
      userAgent: phone ? IPHONE : ANDROID_TAB, hasTouch: true, isMobile: phone });
    await ctx.addInitScript(({ USER, ORG, BON, PRODUCTS, app, LANG }) => {
      if (sessionStorage.getItem("__pb_init")) return; sessionStorage.setItem("__pb_init", "1");
      localStorage.clear();
      localStorage.setItem("mp-auth", JSON.stringify({ state: { user: USER, org: ORG, token: "probe-token", isAuthenticated: true, impersonating: false, impersonation: null, lastVerifiedActive: Date.now(), maxOfflineHours: 24 }, version: 0 }));
      localStorage.setItem("mp-lang", JSON.stringify({ state: { lang: LANG }, version: 0 }));
      localStorage.setItem("mp-settings", JSON.stringify({ state: { selectedLocation: { id: BON, name: "Bonaberri", type: "shop" } }, version: 0 }));
      const items = PRODUCTS.map((p, i) => ({ lineId: `L${i}`, product_id: p.id, name: p.name, unit: "piece", quantity: i + 1, unit_price: p.sell_price, original_price: p.sell_price,
        sell_price: p.sell_price, min_price: 0, cost_price: 0, stock: 40 }));
      if (app !== "bill") localStorage.setItem("mp-pos-draft-cart", JSON.stringify({ state: { drafts: { [`${USER.id}::${BON}`]: { items, updatedAt: Date.now() } } }, version: 0 }));
    }, { USER, ORG, BON, PRODUCTS, app, LANG });
    const posted = [];
    await ctx.route((u) => u.hostname !== "localhost", (route) => route.abort());
    await ctx.route((u) => u.hostname === "localhost" && u.pathname.startsWith("/api/"), (route) => {
      const req = route.request(), u = new URL(req.url()), p = u.pathname.replace(/^\/api/, "");
      if (req.method() === "POST" && p === "/sales") { try { posted.push(JSON.parse(req.postData() || "{}")); } catch { posted.push({ unreadable: true }); } }
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(req.method() === "GET" ? (answer(p, u.searchParams) ?? ok([])) : ok({})) });
    });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    try {
      if (app === "bill") {
        await page.goto("http://localhost:5196/bar", { waitUntil: "domcontentloaded" });
        const tabsBtn = page.getByRole("button", { name: /^(Counter tabs|Notes au comptoir)$/ });
        await tabsBtn.waitFor({ timeout: 60000 }); await tabsBtn.click({ timeout: 15000 });
        await page.getByRole("button", { name: /^(Take payment|Encaisser)$/ }).first().click({ timeout: 15000 });
      } else {
        await page.goto("http://localhost:5196/pos", { waitUntil: "domcontentloaded" });
        const proceed = page.getByRole("button", { name: /^(Proceed to Payment →|Take payment|Paiement →|Encaisser)$/ }).first();
        await proceed.waitFor({ state: "attached", timeout: 60000 }); await page.waitForTimeout(500);
        if (!(await proceed.isVisible())) { await page.getByRole("button", { name: /Open cart|Ouvrir le panier/ }).click({ timeout: 15000 }); await page.waitForTimeout(800); }
        await proceed.click();
      }
      await page.getByRole("button", { name: /Full Credit|Crédit total/ }).first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(400);
      const expect = async (what, word) => {
        const m = await page.evaluate(READ);
        check(`${tag} · ${what}: "${EN ? "Paid by" : "Payé par"}" = ${word}`, m.line === word, JSON.stringify({ line: m.line }));
        check(`${tag} · ${what}: Confirm = "${CONFIRM} · ${word}"`, m.button === `${CONFIRM} · ${word}`, JSON.stringify({ button: m.button }));
        check(`${tag} · ${what}: nothing cut off (line whole, button text ${m.buttonSW && m.buttonSW.join("/")} px fits, tender line inside the button)`, m.lineWhole && m.buttonWhole && m.tender, JSON.stringify({ lineWhole: m.lineWhole, sw: m.buttonSW, tender: m.tender }));
        check(`${tag} · ${what}: Confirm keeps the one-line height (${m.buttonH} px ≤ 40) — the pinned row does not grow`, m.buttonH != null && m.buttonH <= 40, String(m.buttonH));
        check(`${tag} · ${what}: Confirm fully on screen and on top; the line in view; the page does not scroll`, m.buttonInView && m.buttonOnTop && m.lineInView && m.pageScroll <= 0,
          JSON.stringify({ box: m.buttonBox, inView: m.buttonInView, onTop: m.buttonOnTop, lineInView: m.lineInView, page: m.pageScroll }));
      };
      await expect("default (no tap)", WORD.cash);
      for (const k of ["mobile_money", "bank", "cash"]) {
        await page.locator("button", { hasText: TENDER_BTN[k] }).first().click({ timeout: 15000 }); await page.waitForTimeout(250);
        await expect(`tap ${WORD[k]}`, WORD[k]);
      }
      await page.locator("button", { hasText: TENDER_BTN.mobile_money }).first().click(); await page.waitForTimeout(200);
      await page.getByRole("button", { name: /Partial|Partiel/ }).first().click({ timeout: 15000 }); await page.waitForTimeout(300);
      await expect("Partial after Mobile Money", WORD.mobile_money);
      await page.getByRole("button", { name: /Full Credit|Crédit total/ }).first().click({ timeout: 15000 }); await page.waitForTimeout(300);
      await expect("Full Credit", WORD.credit);
      // back to Full Payment, Mobile Money → Confirm: the request carries mobile_money (sent value unchanged)
      await page.getByRole("button", { name: /Full Payment|Paiement total/ }).first().click({ timeout: 15000 }); await page.waitForTimeout(300);
      await expect("Full Payment again (Mobile Money still chosen)", WORD.mobile_money);
      if (process.env.PAIDBY_SHOTS) await page.screenshot({ path: resolve(OUT, `paidby-${app}-${name}-${LANG}.png`) });
      await page.getByRole("button", { name: /^✓ (Confirm|Valider)/ }).first().click({ timeout: 15000 });
      await page.waitForTimeout(1200);
      const last = posted[posted.length - 1] || {};
      check(`${tag} · Confirm posts POST /sales with payment_method "mobile_money"${app === "bill" ? " and bar_tab_id" : ""} (sent value unchanged)`,
        posted.length >= 1 && last.payment_method === "mobile_money" && (app !== "bill" || last.bar_tab_id === "nt1"), JSON.stringify({ n: posted.length, pm: last.payment_method, tab: last.bar_tab_id }));
      check(`${tag} · no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    } catch (e) {
      check(`${tag} · run`, false, e.message.split("\n")[0]);
      await page.screenshot({ path: resolve(OUT, `paidby-${app}-${name}-${LANG}-ERROR.png`) }).catch(() => {});
    }
    await ctx.close();
  }
} finally {
  await browser.close(); server.close();
}
console.log(`\n${fails ? `FAIL — ${fails} check(s) failed, ${passes} passed` : `PASS — ${passes}/${passes}: the chosen tender is named at Confirm`} (${LANG})\n`);
process.exit(fails ? 1 : 0);
