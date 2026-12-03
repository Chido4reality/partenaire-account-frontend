// FIX LIST 2026-12-03 (Peter) — browser cases on the REAL app bundle (node scripts/bar-fit/bundle.mjs first), every /api
// call answered HERE from fixtures, every other host aborted: nothing reaches staging, no login, no writes. One case per
// run: FIX_CASE=<case> [FIX_LANG=en|fr] [FIX_W=360|430] [FIX_APP=<tmp dir name>, default bar-fit-app].
//   B1  #2 Quick sell (Home) with Peter's long names: every name shown WHOLE in at most 2 lines (not clamped, not cut, no
//       "…"), the price beside the picture under it, no name under the ⋯ circle, no horizontal scroll
//   B1a #2 Home "All items" (the POS list): every long name whole in ≤ 2 lines (was one line + "…")
//   B2  #4 a table's "All items": chips in the SHOP's category order (Cocktails · Cuisine · Boissons · Autres), tap
//       Boissons → only its products; « Autres » = no category / an archived one; the product buttons wrap long names
//   B3  #5 F4 a WAITER at a cashier-mode bar (floor pay_ok false): the open table tab shows "Send to cashier", NEVER Bill /
//       Take payment; the tap posts /bar/tabs/tt1/send-to-cashier; once sent: "Sent to cashier · Ada"; a closed counter
//       tab: "Waiting for the cashier"
//   B4  #5 the CASHIER (pay_ok true) at that bar: the sent tab shows "Sent to cashier · Ada" AND Bill
//   B5  #1 a table whose phone was stopped (floor phones {stopped, staff}): « Autoriser les téléphones » / "Allow phones
//       again" → POST /bar/tables/t1/allow-phones; the floor then says phones allowed; idle → "can also continue by itself"
//   B6  #4 Inventory → Categories: the list in the shop's order; Add (FR + EN names) posts { name, name_en, icon }; Rename
//       patches; ▼ moves (PUT /order with the WHOLE list, swapped); Archive posts …/archive; archived listed apart with
//       "Bring back"; Add product has the Category picker in that order, archived not offered; no horizontal scroll
// Teeth (FIX_TEETH=<n>, bundled into <tmp>/bar-fit-app-fix<n>): 1 the phone grid rule removed → B1 RED · 2 the waiter gate
//   removed from TabActions → B3 RED · 3 the POS embed name back to one line → B1a RED
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
export const FIX_TEETH = {
  1: [{ file: /src\/components\/bar\/barTheme\.js$/, from: `.bar-screen .bar-box-text{display:contents}`, to: `.bar-screen .bar-box-text{}` }],
  2: [{ file: /src\/pages\/BarPage\.jsx$/, from: `  if (!pay.ok) {\n    if (tab.status !== "open")`, to: `  if (false) {\n    if (tab.status !== "open")` }],
  3: [{ file: /src\/pages\/POSPage\.jsx$/, from: `<div className={embed ? "pos-embed-name" : undefined} style={embed`, to: `<div className={embed ? "pos-embed-name" : undefined} style={false` }],
};
if (process.argv[1] && process.argv[1].split(String.fromCharCode(92)).join("/").endsWith("scripts/bar-fit/fix1203.mjs") && process.env.FIX_BUILD) {
  const { bundleApp } = await import("./bundle.mjs");
  const t = process.env.FIX_TEETH;
  console.log("built", await bundleApp(ROOT, resolve(os.tmpdir(), t ? `bar-fit-app-fix${t}` : "bar-fit-app"), { mutate: t ? FIX_TEETH[t] : [] }));
  process.exit(0);
}
const CASE = process.env.FIX_CASE || "B1", LG = process.env.FIX_LANG || "fr", W = Number(process.env.FIX_W || 360), fr = LG === "fr";
const APP = resolve(os.tmpdir(), process.env.FIX_TEETH ? `bar-fit-app-fix${process.env.FIX_TEETH}` : (process.env.FIX_APP || "bar-fit-app"));
if (!existsSync(resolve(APP, "bundle.js"))) { console.error(`no bundle in ${APP}`); process.exit(2); }
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
let passes = 0, fails = 0;
const check = (n, ok, d = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${n}${ok ? "" : "  [" + String(d).slice(0, 600) + "]"}`); };

// ── fixtures ──
const BON = "b0b0b0b0-0000-0000-0000-000000000002";
const ok = (data) => ({ success: true, data });
const CATS = [
  { id: "c-cock", name: "Cocktails", name_en: "Cocktails", icon: "🍹", sort_order: 0, archived: false },
  { id: "c-food", name: "Cuisine", name_en: "Food", icon: "🍢", sort_order: 1, archived: false },
  { id: "c-drk", name: "Boissons", name_en: "Drinks", icon: "🍺", sort_order: 2, archived: false },
  { id: "c-old", name: "Ancienne carte", name_en: "Old menu", icon: null, sort_order: 3, archived: true },
];
const P = (id, name, price, cat) => ({ id, name, name_en: null, sell_price: price, unit: "pce", is_multipart: false, stock: { quantity: 40, min_quantity: 5 }, category_id: cat,
  pa_categories: cat ? { name: (CATS.find((c) => c.id === cat) || {}).name, color: null } : null, location_id: BON });
const PRODUCTS = [
  P("p1", "Bière blonde locale 65cl", 1000, "c-drk"), P("p2", "Bière blonde premium 33cl", 1500, "c-drk"), P("p3", "Brochettes de bœuf ×3", 2500, "c-food"),
  P("p4", "LG2 Pneu tubeless renforcé 195/65 R15", 45000, null), P("p5", "Mojito", 3500, "c-cock"), P("p6", "Champagne Brut 75cl", 45000, "c-drk"),
  P("p7", "Eau minérale 1,5L", 1000, "c-drk"), P("p8", "Plateau de suya", 5000, "c-food"), P("p9", "TXN Test Product With A Long Name", 1200, "c-old"),
];
const USER = { id: "u1", org_id: "o1", role: process.env.FIX_ROLE || "owner", full_name: "Ada Waiter", phone: "699000101", has_seen_onboarding: true, location_id: null };
const ORG = { id: "o1", name: "Dozie Tube & Tyre", plan: "pro_plus", subscription_status: "active", currency: "XAF", bar_mode_enabled: true, max_offline_hours: 24 };
const now = new Date().toISOString();
const FIG = { ordered: 2000, served: 2000, waiting: 0, paid: 0, balance_due: 2000, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 };

function floor(st) {
  const tab = st.tab ? { id: "tt1", status: "open", location_id: BON, table_id: "t1", opened_at: now, figures: FIG, ...(st.sent ? { sent_to_cashier: { at: now, by_name: "Ada" } } : {}) } : null;
  return ok({ location: { id: BON, name: "Bonaberri", cashier_mode: !!st.cashier }, pay_ok: st.payOk !== false, zones: [{ id: "z1", name: "Salle" }],
    tables: ["t1", "t2", "t3"].map((id, i) => ({ id, label: `T${i + 1}`, zone_id: "z1", is_vip: false, tab: id === "t1" ? tab : null, ...(id === "t1" && st.phones ? { phones: st.phones } : {}) })),
    named_tabs: st.closedNamed ? [{ id: "nt1", kind: "named", name: "Comptoir Paul", status: "closed", opened_at: now, opened_by_name: "Ada", figures: FIG }] : [] });
}
function answer(m, p, q, body, st) {
  (st.calls = st.calls || []).push({ m, p, body });
  if (m === "GET") {
    if (p === "/auth/me") return ok({ user: USER, org: ORG });
    if (p === "/bar/mine") return ok({ bars: [{ id: BON, name: "Bonaberri", code: "BonCodeAbcdefghij123456" }], can_setup: USER.role !== "cashier", can_serve: true });
    if (p === "/locations") return ok([{ id: BON, name: "Bonaberri", type: "shop", is_active: true }]);
    if (/^\/bar\/[^/]+\/floor$/.test(p)) return floor(st);
    if (/^\/bar\/[^/]+\/quick-items$/.test(p)) return ok({ ids: PRODUCTS.map((x) => x.id), pinned: [], pins_only: false, basis: "today" });
    if (p === "/products/categories") return ok(q.get("archived") === "1" ? st.cats : st.cats.filter((c) => !c.archived));
    if (p === "/products") return ok(q.get("search") ? PRODUCTS.filter((x) => x.name.toLowerCase().includes(q.get("search").toLowerCase())) : PRODUCTS);
    if (p === "/bar/tabs/tt1") return ok({ id: "tt1", status: "open", location_id: BON, table_id: "t1", name: null, pa_sales: null, pa_bar_tables: { label: "T1" }, figures: FIG, approval: null,
      bill_lines: [{ product_id: "p1", quantity: 2, unit_price: 1000, name: "Bière blonde locale 65cl" }],
      rounds: [{ id: "r1", round_no: 1, status: "served", version: 1, total: 2000, pa_bar_round_items: [{ product_id: "p1", quantity: 2, unit_price: 1000, pa_products: { name: "Bière blonde locale 65cl" } }] }] });
    if (p === "/shifts/current") return ok({ shift_id: "s1", location_id: BON, opened_at: now, status: "open" });
    if (p === "/sales/tickets/summary") return ok({ mode: st.cashier ? "cashier" : "direct", open_count: 0 });
    if (p === "/products/multipart-availability") return ok({});
    return ok([]);
  }
  if (p === "/bar/tabs/tt1/send-to-cashier") { st.sent = true; return ok({ tab_id: "tt1", at: now, by_name: "Ada", already: false }); }
  if (p === "/bar/tables/t1/allow-phones") { st.phones = { state: "allowed", at: now }; return ok({ table_id: "t1", tab_id: "tt1", allowed_at: now }); }
  if (p === "/products/categories" && m === "POST") { const c = { id: "c-new", name: body.name.trim(), name_en: body.name_en || null, icon: body.icon || null, sort_order: 9, archived: false }; st.cats.push(c); return [201, ok(c)]; }
  if (p === "/products/categories/order" && m === "PUT") { body.ids.forEach((id, i) => { const c = st.cats.find((x) => x.id === id); if (c) c.sort_order = i; }); st.cats.sort((a, b) => a.sort_order - b.sort_order); return ok(st.cats.filter((c) => !c.archived)); }
  const cp = p.match(/^\/products\/categories\/([^/]+)(?:\/(archive|unarchive))?$/);
  if (cp) { const c = st.cats.find((x) => x.id === cp[1]); if (cp[2]) c.archived = cp[2] === "archive"; else Object.assign(c, { name: body.name ?? c.name, name_en: body.name_en ?? c.name_en }); return ok(c); }
  return ok({});
}

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const isFile = (f) => { try { return statSync(f).isFile() ? f : null; } catch { return null; } };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = isFile(resolve(APP, "." + p)) || isFile(resolve(ROOT, "public", "." + p)) || resolve(APP, "index.html");
  res.writeHead(200, { "content-type": TYPES[(f.match(/\.[a-z0-9]+$/i) || [""])[0]] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(5199, r));
const browser = await chromium.launch({ executablePath: CHROME, args: ["--disable-gpu", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=384", "--disable-dev-shm-usage"] });

async function session(st, path = "/bar") {
  const ctx = await browser.newContext({ viewport: { width: W, height: 780 }, deviceScaleFactor: 1, serviceWorkers: "block", isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36" });
  await ctx.addInitScript(({ USER, ORG, BON, LG }) => {
    if (sessionStorage.getItem("__i")) return; sessionStorage.setItem("__i", "1"); localStorage.clear();
    localStorage.setItem("mp-auth", JSON.stringify({ state: { user: USER, org: ORG, token: "probe-token", isAuthenticated: true, impersonating: false, impersonation: null, lastVerifiedActive: Date.now(), maxOfflineHours: 24 }, version: 0 }));
    localStorage.setItem("mp-lang", JSON.stringify({ state: { lang: LG }, version: 0 }));
    localStorage.setItem("mp-settings", JSON.stringify({ state: { selectedLocation: { id: BON, name: "Bonaberri", type: "shop" } }, version: 0 }));
  }, { USER, ORG, BON, LG });
  await ctx.route((u) => u.hostname !== "localhost" && !u.pathname.startsWith("/api/"), (r) => r.abort());
  await ctx.route((u) => u.pathname.startsWith("/api/"), async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname.replace(/^\/api/, "");
    let a = answer(req.method(), p, u.searchParams, req.method() === "GET" ? null : (req.postDataJSON() || {}), st), status = 200;
    if (Array.isArray(a)) [status, a] = a;
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(a) });
  });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://localhost:5199${path}`, { waitUntil: "domcontentloaded" });
  return { ctx, page, errs };
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, n) => { if (process.env.FIX_OUT) { mkdirSync(process.env.FIX_OUT, { recursive: true }); await page.screenshot({ path: `${process.env.FIX_OUT}/${n}.png` }); } };
const posts = (st, re) => (st.calls || []).filter((c) => c.m !== "GET" && re.test(c.p));
const tag = `${CASE} ${W} ${LG.toUpperCase()}${process.env.FIX_TEETH ? ` TEETH${process.env.FIX_TEETH}` : ""}`;
// every name element: its whole text drawn (no clamp: scrollHeight fits), ≤ 2 lines, no ellipsis style
const NAMES = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].map((n) => { const cs = getComputedStyle(n), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
  return { t: n.textContent.replace("📌", "").slice(0, 40), xl: n.classList.contains("is-xlong"), lines: Math.round(n.clientHeight / lh), whole: n.scrollHeight < n.clientHeight + lh / 2 && n.scrollWidth <= n.clientWidth + 1, ell: cs.textOverflow === "ellipsis" && cs.whiteSpace === "nowrap", sz: [n.scrollHeight, n.clientHeight, n.scrollWidth, n.clientWidth].join("/") }; })`;

try {
  const st = { cats: JSON.parse(JSON.stringify(CATS)) };
  if (CASE === "B1") {
    const { ctx, page, errs } = await session(st);
    await page.waitForFunction(() => document.querySelectorAll(".bar-grid .bar-box").length >= 9, null, { timeout: 60000 });
    await page.waitForTimeout(500); await shot(page, `${tag}`);
    const n = await page.evaluate(NAMES(".bar-grid .bar-box-name"));
    check(`${tag} Quick sell: all ${n.length} names WHOLE (no clamp, no "…"), ≤ 2 lines up to 30 characters, ≤ 3 beyond — "Bière blonde locale 65cl", "LG2 Pneu…", "TXN…"`,
      n.length >= 9 && n.every((x) => x.whole && x.lines <= (x.xl ? 3 : 2) && !x.ell) && n.filter((x) => !x.xl).every((x) => x.lines <= 2), JSON.stringify(n.filter((x) => !x.whole || x.lines > (x.xl ? 3 : 2) || x.ell)));
    const lay = await page.evaluate(() => [...document.querySelectorAll(".bar-box-cell")].map((c) => {
      const nm = c.querySelector(".bar-box-name").getBoundingClientRect(), pr = (c.querySelector(".bar-box-price") || c.querySelector(".bar-box-fin")).getBoundingClientRect(),
        pic = c.querySelector(".bar-box-pic").getBoundingClientRect(), m = c.querySelector(".bar-box-more"), n = c.querySelector(".bar-box-name");
      let hit = false; if (m) { const mr = m.getBoundingClientRect(), cx = mr.left + mr.width / 2, cy = mr.top + mr.height / 2, R = 12, rg = document.createRange(); rg.selectNodeContents(n);
        hit = [...rg.getClientRects()].some((t) => t.right > cx - R && t.left < cx + R && t.bottom > cy - R && t.top < cy + R); }
      return { below: pr.top >= nm.bottom - 1 && pic.top >= nm.bottom - 1, hit, inside: pr.right <= c.getBoundingClientRect().right + 1 };
    }));
    check(`${tag} the picture + price sit UNDER the name, inside the box; no name under the ⋯ circle`, lay.length >= 9 && lay.every((x) => x.below && !x.hit && x.inside), JSON.stringify(lay));
    check(`${tag} no horizontal scroll, no page error`, (await noHScroll(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "B1a") {
    const { ctx, page, errs } = await session(st);
    await page.waitForFunction(() => document.querySelectorAll(".bar-grid .bar-box").length >= 9, null, { timeout: 60000 });
    await page.locator(".bar-outline-btn", { hasText: fr ? "Tous les articles" : "All items" }).first().click();
    // on a phone the POS list shows the RESULTS of a search (where Peter saw "tub…"): type a letter every name has
    const box = page.locator(`input[placeholder*="${fr ? "tapez" : "type"}" i]`).first();
    await box.click({ timeout: 15000 }); await box.fill("e");
    await page.waitForFunction(() => document.querySelectorAll(".pos-embed-name").length >= 8, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(400); await shot(page, `${tag}`);
    const n = await page.evaluate(NAMES(".pos-embed-name"));
    check(`${tag} Home "All items" (search "e"): all ${n.length} names whole in ≤ 2 lines (was one line + "…": "tub…")`, n.length >= 8 && n.every((x) => x.whole && x.lines <= 2 && !x.ell),
      JSON.stringify(n.filter((x) => !x.whole || x.lines > 2 || x.ell).concat(n.length < 8 ? [{ count: n.length }] : [])));
    check(`${tag} no horizontal scroll, no page error`, (await noHScroll(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "B2") {
    st.tab = true;
    const { ctx, page, errs } = await session(st);
    await page.locator(".bar-pill", { hasText: "T1" }).first().click();
    await page.locator("#bar-pane-grid").click().catch(() => {});
    await page.locator(".bar-outline-btn", { hasText: fr ? "Tous les articles" : "All items" }).first().click();
    await page.waitForSelector(".bar-cat-chip", { timeout: 30000 });
    const chips = await page.$$eval(".bar-cat-chip", (b) => b.map((x) => x.textContent.trim()));
    const want = fr ? ["🍹 Cocktails", "🍢 Cuisine", "🍺 Boissons", "Autres"] : ["🍹 Cocktails", "🍢 Food", "🍺 Drinks", "Other"];
    check(`${tag} chips in the SHOP's order (not by name), « Autres » last, the archived category not a chip`, JSON.stringify(chips) === JSON.stringify(want), JSON.stringify(chips));
    await page.locator(".bar-cat-chip", { hasText: fr ? "Boissons" : "Drinks" }).click();
    await page.waitForTimeout(300);
    const list = await page.$$eval(".bar-found button[data-product]", (b) => b.map((x) => x.getAttribute("data-product")));
    await page.locator(".bar-cat-chip", { hasText: fr ? "Autres" : "Other" }).click(); await page.waitForTimeout(300);
    const other = await page.$$eval(".bar-found button[data-product]", (b) => b.map((x) => x.getAttribute("data-product")));
    await shot(page, `${tag}`);
    const wrap = await page.$$eval(".bar-found button[data-product]", (b) => b.every((x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= innerWidth + 1));
    check(`${tag} Boissons → p1 p2 p6 p7 only; Autres → no category + archived (p4 p9); names wrap inside their buttons`,
      JSON.stringify(list.sort()) === JSON.stringify(["p1", "p2", "p6", "p7"]) && JSON.stringify(other.sort()) === JSON.stringify(["p4", "p9"]) && wrap, JSON.stringify({ list, other, wrap }));
    check(`${tag} no horizontal scroll, no page error`, (await noHScroll(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "B3" || CASE === "B4") {
    Object.assign(st, { tab: true, cashier: true, payOk: CASE === "B4", sent: CASE === "B4", closedNamed: CASE === "B3" });
    const { ctx, page, errs } = await session(st);
    await page.locator(".bar-pill", { hasText: "T1" }).first().click();
    await page.waitForSelector(".bar-foot-row", { timeout: 30000 });
    await page.waitForTimeout(500);
    const foot = () => page.$eval(".bar-foot-row", (e) => e.innerText);
    if (CASE === "B3") {
      const f0 = await foot();
      check(`${tag} the waiter sees "${fr ? "Envoyer à la caisse" : "Send to cashier"}", never ${fr ? "Addition / Encaisser" : "Bill / Take payment"}`,
        f0.includes(fr ? "Envoyer à la caisse" : "Send to cashier") && !/\b(Addition|Encaisser|Bill|Take payment)\b/.test(f0), f0);
      await page.locator(".bar-send-cashier").click();
      await page.waitForFunction((t) => document.querySelector(".bar-foot-row").innerText.includes(t), fr ? "Envoyée à la caisse · Ada" : "Sent to cashier · Ada", { timeout: 15000 }).catch(() => {});
      const f1 = await foot();
      check(`${tag} the tap posts /bar/tabs/tt1/send-to-cashier once; then "${fr ? "Envoyée à la caisse" : "Sent to cashier"} · Ada", still no Bill`,
        posts(st, /send-to-cashier$/).length === 1 && f1.includes(fr ? "Envoyée à la caisse · Ada" : "Sent to cashier · Ada") && !/\b(Addition|Encaisser|Bill|Take payment)\b/.test(f1), f1);
      await shot(page, `${tag}`);
      await page.locator(".bar-outline-btn.is-accent").click();
      await page.waitForTimeout(400);
      const c = await page.locator("text=Comptoir Paul").locator("xpath=..").innerText();
      check(`${tag} a closed counter tab: "${fr ? "En attente du caissier" : "Waiting for the cashier"}", no Take payment`,
        c.includes(fr ? "En attente du caissier" : "Waiting for the cashier") && !/(Encaisser|Take payment)/.test(c), c);
      check(`${tag} nothing paid or billed`, !posts(st, /\/close$|\/pay$|^\/sales/).length, JSON.stringify(posts(st, /./)));
    } else {
      const f0 = await foot();
      check(`${tag} the cashier sees "${fr ? "Envoyée à la caisse · Ada" : "Sent to cashier · Ada"}" AND ${fr ? "Addition" : "Bill"}`,
        f0.includes(fr ? "Envoyée à la caisse · Ada" : "Sent to cashier · Ada") && f0.includes(fr ? "Addition" : "Bill"), f0);
      await shot(page, `${tag}`);
    }
    check(`${tag} no horizontal scroll, no page error`, (await noHScroll(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "B5") {
    Object.assign(st, { tab: true, phones: { state: process.env.FIX_REASON === "idle" ? "stopped" : "stopped", reason: process.env.FIX_REASON || "staff" } });
    const { ctx, page, errs } = await session(st);
    await page.locator(".bar-pill", { hasText: "T1" }).first().click();
    await page.waitForSelector(".bar-phones-strip", { timeout: 30000 });
    const s0 = await page.$eval(".bar-phones-strip", (e) => e.innerText);
    const word = fr ? "Autoriser les téléphones" : "Allow phones again";
    const under = process.env.FIX_REASON === "idle" ? (fr ? "peut aussi reprendre tout seul" : "can also continue by itself") : (fr ? "rejoint sa note" : "joins its tab");
    check(`${tag} the stopped table shows « ${word} » with "${under}"`, s0.includes(word) && s0.includes(under), s0);
    await shot(page, `${tag}-before`);
    await page.locator(".bar-allow-phones").click();
    await page.waitForSelector(".bar-phones-strip.is-allowed", { timeout: 15000 }).catch(() => {});
    const s1 = await page.$eval(".bar-phones-strip", (e) => e.innerText).catch(() => "");
    check(`${tag} the tap posts /bar/tables/t1/allow-phones once; the card then says phones are allowed`,
      posts(st, /allow-phones$/).length === 1 && s1.includes(fr ? "Téléphones autorisés" : "Phones allowed"), s1);
    await shot(page, `${tag}-after`);
    check(`${tag} no horizontal scroll, no page error`, (await noHScroll(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "B6") {
    const { ctx, page, errs } = await session(st, "/inventory");
    await page.locator(".manage-cats-btn").first().click({ timeout: 60000 });
    await page.waitForSelector(".manage-cats .cat-row", { timeout: 15000 });
    const names = () => page.$$eval(".manage-cats-list .cat-name", (n) => n.map((x) => x.textContent.trim()));
    const n0 = await names();
    const arch = await page.$$eval(".cat-row.is-archived", (n) => n.map((x) => x.textContent));
    check(`${tag} the list in the shop's order; the archived one apart with "${fr ? "Remettre" : "Bring back"}"`,
      JSON.stringify(n0) === JSON.stringify(["🍹 Cocktails", "🍢 Cuisine", "🍺 Boissons"]) && arch.length === 1 && arch[0].includes(fr ? "Remettre" : "Bring back"), JSON.stringify({ n0, arch }));
    await page.fill(".cat-add-name", " Vins "); await page.fill(".cat-add-name-en", "Wines"); await page.click(".cat-add-btn");
    await page.waitForFunction(() => [...document.querySelectorAll(".manage-cats-list .cat-name")].some((x) => x.textContent.includes("Vins")), null, { timeout: 10000 }).catch(() => {});
    const add = posts(st, /^\/products\/categories$/)[0];
    check(`${tag} Add posts { name, name_en } and the new one shows`, add && add.body.name.trim() === "Vins" && add.body.name_en === "Wines" && (await names()).some((x) => x.includes("Vins")), JSON.stringify(add));
    await page.locator(".cat-row", { hasText: "Cuisine" }).locator(".cat-rename").click();
    await page.fill(".cat-edit-name", "Cuisine maison"); await page.click(".cat-save");
    await page.waitForTimeout(400);
    const ren = posts(st, /^\/products\/categories\/c-food$/)[0];
    check(`${tag} Rename patches the name`, ren && ren.m === "PATCH" && ren.body.name === "Cuisine maison", JSON.stringify(ren));
    await page.locator(".cat-row", { hasText: "Cocktails" }).locator(".cat-down").click();
    await page.waitForTimeout(500);
    const ord = posts(st, /\/order$/)[0];
    check(`${tag} ▼ on Cocktails → PUT /order with the WHOLE list, Cocktails second`, ord && ord.m === "PUT" && ord.body.ids.length === 4 && ord.body.ids[0] === "c-food" && ord.body.ids[1] === "c-cock", JSON.stringify(ord));
    await page.locator(".cat-row", { hasText: "Boissons" }).locator(".cat-archive").click();
    await page.waitForTimeout(500);
    check(`${tag} Archive posts …/c-drk/archive; Boissons moves to Archived`, posts(st, /c-drk\/archive$/).length === 1
      && (await page.$$eval(".cat-row.is-archived", (n) => n.map((x) => x.textContent).join("|"))).includes("Boissons"), "");
    check(`${tag} the screen: no horizontal scroll`, await page.$eval(".manage-cats > div", (e) => e.scrollWidth <= e.clientWidth + 1), "");
    const ph = await page.$$eval(".manage-cats-add input", (ins) => ins.map((i) => { const cs = getComputedStyle(i), cv = document.createElement("canvas").getContext("2d");
      cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return { p: i.placeholder, w: Math.round(cv.measureText(i.placeholder).width), room: Math.round(i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) }; }));
    check(`${tag} the Add form's hints are whole (not "Nom (frar…")`, ph.length === 3 && ph.every((x) => x.w <= x.room), JSON.stringify(ph));
    await shot(page, `${tag}-manage`);
    await page.click(".manage-cats-close");
    await page.locator(".btn.btn-primary", { hasText: fr ? "Ajouter produit" : "Add Product" }).first().click();
    await page.waitForSelector(".category-select", { timeout: 15000 });
    const opts = await page.$$eval(".category-select option", (o) => o.map((x) => x.textContent.trim()));
    check(`${tag} Add product: the Category picker = "${fr ? "Sans catégorie" : "No category"}" + the active ones in order; no archived`,
      opts[0] === (fr ? "Sans catégorie" : "No category") && !opts.some((x) => /Boissons|Drinks|Ancienne|Old menu/.test(x)) && opts.some((x) => x.includes("Vins") || x.includes("Wines")), JSON.stringify(opts));
    await shot(page, `${tag}-add`);
    check(`${tag} no page error`, !errs.length, errs.join(" | "));
    await ctx.close();
  } else check(`unknown case ${CASE}`, false);
} catch (e) { check(`${tag} no crash`, false, e && e.stack); }
finally { await browser.close(); server.close(); console.log(`\nRESULT ${passes} pass / ${fails} fail`); process.exit(fails ? 1 : 0); }
