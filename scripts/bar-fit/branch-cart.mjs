// BAR CART FIX — probe (Peter 2026-11-18, tablet test): the Home cart must be kept per branch.
// Found on staging: Bepanda's cart stayed on screen after switching to Bonaberri (intermittent).
// LOCAL ONLY, like shots.mjs: the real app bundle in headless Chromium, EVERY /api call answered here from
// fixtures, every request off the app host aborted (BAR_CART_URL = a deployed bundle) — nothing reaches staging or prod, no login, no writes.
// Each branch has its OWN products (names "Bon …" / "Bep …"), so a line from the wrong branch is visible.
//   P1  build a cart at Bonaberri → switch to Bepanda → Bepanda's cart is EMPTY → build Bepanda's own cart
//   P2  20 switches A↔B, each settled → every time the cart is exactly that branch's cart
//   P3  20 FAST switches (0–80 ms apart, no settling) → after each burst the cart is that branch's
//   P4  20 switches with a 300–900 ms network delay on every /api answer → right cart every time
//   P5  pay at Bepanda → the POST /sales holds ONLY Bepanda's lines, location_id = Bepanda
//       → back to Bonaberri → Bonaberri's cart intact
//   P6  a fresh device with NO saved carts: 20 switches → both carts empty every time
// 2026-11-19 (Peter, tablet: 5 Bepanda lines in Bonaberri's Home cart after Cash → back; the guard silent):
//   P7  Bepanda listed first; Bonaberri cart → ☰ Cash (open a shift) → back: /bar reopens on Bonaberri, its own cart
//   P8  → New Sale → back: same      P9  reload at Bepanda: reopens on Bepanda, each branch its own cart
//   P10 a cart saved before the per-line branch (Bepanda lines under Bonaberri's key): not shown, never sold
//   P10s the tablet's state — those lines already stamped "Bonaberri" + bad lines under the bar key: none shown,
//        the old bar-written cart removed by the store migration
//   P11 no shift: "Open a shift first" + Open shift beside Take payment → shift opened in place → pay goes through
// 2026-11-20 (Peter's tablet: "No connection" while the server had paid T1):
//   P12 the bill's answer LOST → New Sale's queue, one local_id; refused 409 "already paid" → said + reload; offline → nothing sent
//   P13 the bill (read-only lines, POS rules, waiting for the boss, send to boss)   P14 empty tab: no sale   P15 shift > 24 h warning
// 2026-11-25 JOB 3 PHASE 0: P16 a paid bill → "✓ Paid — <number>" + Next table + optional Receipt; nothing prints/opens by itself.
// Teeth 12 (receipt auto-opens again) → P16b red; teeth 13 (the receipt prints on open) → P16e red.
// Teeth 3 (fix 2 removed) → red on P7/P9/P10/P10s; teeth 4 (in-place shift removed) → red on P11;
// teeth 5 (bill posted without bar_tab_id) → P11g; teeth 6 (bill cart not locked) → P13b; teeth 8 (offline guard) → P12c;
// teeth 7 (send to boss parks a held cart) → P13e; teeth 9 (empty bill) → P14; teeth 10 (no warning) → P15; teeth 11 → P12a.
// Run: node scripts/bar-fit/bundle.mjs && BAR_FIT_PREBUILT=1 node scripts/bar-fit/branch-cart.mjs
// Teeth: BAR_CART_TEETH=1|2 node scripts/bar-fit/bundle.mjs && BAR_CART_TEETH=1|2 node scripts/bar-fit/branch-cart.mjs
//        (1 = the fix removed → must go red on the cart; 2 = also the pay guard removed → must also go red on P5)
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const TEETH = process.env.BAR_CART_TEETH || "";
const APP = process.env.BAR_CART_APP ? resolve(os.tmpdir(), process.env.BAR_CART_APP) : resolve(os.tmpdir(), TEETH ? `bar-fit-app-teeth${TEETH}` : "bar-fit-app");   // BAR_CART_APP=bar-fit-app-base → the old code (reproduction)
if (!process.env.BAR_CART_URL && !existsSync(resolve(APP, "bundle.js"))) { console.error(`no bundle in ${APP} — run node scripts/bar-fit/bundle.mjs first (same BAR_CART_TEETH)`); process.exit(2); }
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium, webkit } = await import(pathToFileURL(PW).href);
// BAR_ENGINE=webkit → Safari's engine (Playwright WebKit): iPhone Safari layout bugs Chromium never shows (Peter 2026-12-02: Orders rows overlapped on iPhone)
const ENGINE = process.env.BAR_ENGINE === "webkit" ? "webkit" : "chromium";
if (TEETH) console.log(`!!  TEETH ${TEETH}: bundle with the fix removed (${APP}) — this run MUST fail`);

// ── fixtures ────────────────────────────────────────────────────────────────────────────────
const BON = "b0b0b0b0-0000-0000-0000-000000000002", BEP = "b0b0b0b0-0000-0000-0000-000000000001";
const NAME = { [BON]: "Bonaberri", [BEP]: "Bepanda" };
const ok = (data) => ({ success: true, data });
const mk = (loc, tag, names, prices) => names.map((n, i) => ({ id: `${tag}${i + 1}`, name: `${tag === "bon" ? "Bon" : "Bep"} ${n}`, sell_price: prices[i],
  unit: "piece", is_multipart: false, stock: { quantity: 40, min_quantity: 5 }, pa_categories: { name: "Bières", color: null }, location_id: loc }));
const PRODUCTS = {
  [BON]: mk(BON, "bon", ["Castel", "Guinness", "Coca", "Water", "Mutzig", "Heineken"], [1000, 1500, 600, 500, 900, 1200]),
  [BEP]: mk(BEP, "bep", ["Booster", "Top Ananas", "Red Bull", "Smirnoff", "Beaufort", "Isenberg"], [1000, 600, 1500, 1500, 900, 1000]),
};
const ALL = [...PRODUCTS[BON], ...PRODUCTS[BEP]];
const USER = { id: "u1", org_id: "o1", role: "owner", full_name: "Boss Dozie", phone: "699000101", has_seen_onboarding: true, location_id: null };
const ORG = { id: "o1", name: "Dozie Tube & Tyre", plan: "pro_plus", subscription_status: "active", currency: "XAF", bar_mode_enabled: true, max_offline_hours: 24 };
const LOCS = [{ id: BON, name: "Bonaberri", type: "shop", is_active: true }, { id: BEP, name: "Bepanda", type: "shop", is_active: true }];
const BAR_CODE = { [BON]: "BonCodeAbcdefghij123456", [BEP]: "BepCodeAbcdefghij123456" };   // 4c: /bar/mine carries each bar's QR code
const TABLES = Array.from({ length: 4 }, (_, i) => ({ id: `t${i + 1}`, label: `T${i + 1}`, zone_id: "z1", tab: null }));

// P23 (JOB 3 PHASE 4a): self-order settings (st.so; "not_ready" = the server without 20261130a), guest requests
// (st.requests, in the server's order: VIP first) and a guest phone on a table (st.guest = { t2: { visit_id, since, source } }).
// Every write here is recorded in st.soWrites { m, p, body }.
// QUICK SELL PINS (2026-12-02): st.pins = { [loc]: { ids, only } } (absent = the server before pins: quick-items { ids } only);
// st.basis = the subtitle word quick-items answers (default "today"); st.pinsNotReady = a server without 20261207a (GET
// ready:false, PUT 409); st.pinFail = the PUT refused 404. Every PUT is recorded in st.pinPuts { p, body }.
function pinRoute(method, p, body, st) {
  if (!st.pins && !st.pinsNotReady) return null;
  const all = (loc) => (PRODUCTS[loc] || []).map((x) => ({ ...x, name: (st.longNames && st.longNames[x.id]) || x.name }));
  const cur = (loc) => (st.pins && st.pins[loc]) || { ids: [], only: false };
  const qi = p.match(/^\/bar\/([^/]+)\/quick-items$/);
  if (qi && method === "GET") {
    const P = cur(qi[1]), only = P.only && P.ids.length > 0, rest = all(qi[1]).map((x) => x.id).filter((id) => !P.ids.includes(id));
    return { a: ok({ ids: only ? P.ids : [...P.ids, ...rest], pinned: P.ids, pins_only: only, basis: only ? null : (st.basis === undefined ? "today" : st.basis) }) };
  }
  const qp = p.match(/^\/bar\/([^/]+)\/quick-pins$/); if (!qp) return null;
  const view = (loc) => { const P = cur(loc), by = new Map(all(loc).map((x) => [x.id, x]));
    return { ready: !st.pinsNotReady, product_ids: P.ids, pins_only: P.only && P.ids.length > 0, products: P.ids.map((id) => ({ id, name: (by.get(id) || {}).name || "?", name_en: null })),
      max: 12, updated_by_name: P.by || null, updated_at: P.at || null }; };
  if (method === "GET") return { a: ok(view(qp[1])) };
  if (method === "PUT") {
    (st.pinPuts = st.pinPuts || []).push({ p, body });
    if (st.pinsNotReady) return { status: 409, a: { success: false, code: "quick_pins_not_ready", message_en: "Quick sell pins are not switched on on this server yet.", message_fr: "Les produits épinglés ne sont pas encore activés sur ce serveur." } };
    if (st.pinFail) return { status: 404, a: { success: false, code: "product_not_found", message_en: "A product is not on the menu any more — refresh and try again.", message_fr: "Un produit n'est plus au menu — actualisez et réessayez." } };
    const prev = cur(qp[1]), ids = Array.isArray(body.product_ids) ? body.product_ids : [];
    st.pins = st.pins || {};
    st.pins[qp[1]] = { ids, only: ids.length ? ("pins_only" in body ? body.pins_only === true : prev.only) : false, by: "Boss Dozie", at: "2026-12-02T14:05:00Z" };
    return { a: ok(view(qp[1])) };
  }
  return null;
}
function soRoute(method, p, body, st) {
  if (!st.so && !st.requests && !st.guest && !st.soPause) return null;
  const rec = () => (st.soWrites = st.soWrites || []).push({ m: method, p, body });
  // 4a follow-up (Peter 2026-11-30): Pause / Resume QR orders — st.soPause = the self_order block the Orders list carries
  if (st.soPause && method === "POST" && /^\/bar\/[^/]+\/self-order\/pause$/.test(p)) { rec();
    st.soPause = { paused: body.paused === true, paused_at: new Date().toISOString(), paused_by_name: "Ada" }; return { a: ok({ ...st.soPause, already: false }) }; }
  if (st.so && /^\/bar\/[^/]+\/self-order$/.test(p)) {
    if (st.so === "not_ready") return { status: 409, a: { success: false, code: "self_order_not_ready", message_en: "Self-order is not switched on on this server yet." } };
    if (method === "GET") return { a: ok({ ...st.so, business: "Chez Ada", branch: "Bonaberri" }) };   // names on GET only (as the server)
    rec(); st.so = { ...st.so, ...("enabled" in body ? { enabled: body.enabled } : {}), ...("mode" in body ? { mode: body.mode } : {}),
      ...("idle_min" in body ? { idle_min: body.idle_min } : {}), ...("confirm_min" in body ? { confirm_min: body.confirm_min } : {}) };
    if (st.so.enabled && !st.so.code) st.so = { ...st.so, code: "Abc123Def456Ghi789Jkl012", path: "/order/Abc123Def456Ghi789Jkl012" };
    return { a: ok(st.so) };
  }
  if (st.so && /^\/bar\/[^/]+\/self-order\/new-code$/.test(p)) { rec(); st.so = { ...st.so, code: "New999Code888Fresh777Xyz", path: "/order/New999Code888Fresh777Xyz" }; return { a: ok(st.so) }; }
  const ga = p.match(/^\/bar\/guest-requests\/([^/]+)\/(accept|decline)$/);
  if (ga && method === "POST") { rec(); st.requests = (st.requests || []).filter((r) => r.id !== ga[1]); return { a: ok(ga[2] === "accept" ? { ok: true, round_id: "gr1", tab_opened: true } : { id: ga[1], status: "declined" }) }; }
  const ge = p.match(/^\/bar\/guest-visits\/([^/]+)\/end$/);
  if (ge && method === "POST") { rec(); for (const k of Object.keys(st.guest || {})) if (st.guest[k].visit_id === ge[1]) delete st.guest[k]; return { a: ok({ id: ge[1], status: "closed" }) }; }
  return null;
}
function answer(path, q, st = {}) {
  if (path === "/auth/me") return ok({ user: USER, org: ORG });
  // st.proPlus: the plan answer (Layout asks /bar/mine only on pro_plus) — P15 reloads straight onto the Cash screen
  if (path === "/subscriptions/my-plan" && st.proPlus) return ok({ effective_plan: "pro_plus" });
  // st.bepFirst: Bepanda listed first, as staging's /bar/mine does (no ORDER BY) — the "jumped to Bepanda" case
  // P18 (JOB 3 PHASE 1): the Orders badge + list come from st.orders (already in the server's order: VIP, then oldest)
  if (st.orders && /^\/bar\/[^/]+\/orders\/summary$/.test(path)) return ok({ count: st.orders.length, vip_count: st.orders.filter((o) => o.is_vip).length,
    latest_at: st.orders.reduce((m, o) => (!m || o.created_at > m ? o.created_at : m), null), ...((st.requests || []).length ? { requests_count: st.requests.length } : {}) });
  if (st.orders && /^\/bar\/[^/]+\/orders$/.test(path)) return ok({ orders: st.orders, count: st.orders.length, vip_count: st.orders.filter((o) => o.is_vip).length,
    ...((st.requests || []).length ? { requests: st.requests } : {}), ...(st.soPause ? { self_order: st.soPause } : {}) });
  // P20 (JOB 3 PHASE 2): the branch's finished products come from st.finished (marks change with the writes below)
  if (st.finished && /^\/bar\/[^/]+\/finished$/.test(path)) { const ids = [...new Set([...st.finished.manual.map((m) => m.product_id), ...st.finished.stock])];
    return ok({ ...st.finished, products: ids.map((id) => ALL.find((p) => p.id === id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name, name_en: null })) }); }
  if (path === "/bar/mine") { const B = { id: BON, name: "Bonaberri", code: BAR_CODE[BON] }, P = { id: BEP, name: "Bepanda", code: BAR_CODE[BEP] };
    return ok({ bars: st.bepFirst ? [P, B] : [B, P], can_setup: st.canSetup !== false, can_serve: true }); }
  // 4c TABLE PADS: st.pads = the branch's live pads
  if (/^\/bar\/[^/]+\/pads$/.test(path)) return st.padsNotReady ? undefined : ok({ pads: st.pads || [] });
  if (path === "/shifts/current" && st.noShift && st.noShift.has(q.get("location_id"))) return ok(null);
  // GET /bar/tabs/:id = the BILL: served lines + the boss's answer (st.approval). Since 2026-11-23 a tab holds
  // NO sale until its bill is paid through POST /sales (Bar Mode = layout only).
  // st.tableTab (P17): table T1 holds an OPEN tab "tt1" with one round waiting at the bar
  const r1Served = [...(st.writes || []), ...(st.bodies || []).map((b) => b.p)].includes("/bar/rounds/r1/serve");   // 2026-12-02: a serve reads back
  if (st.tableTab && path === "/bar/tabs/tt1") return ok({ id: "tt1", name: null, status: "open", location_id: BON, table_id: "t1", sale_id: null, pa_sales: null,
    pa_bar_tables: { label: "T1" }, bill_lines: [], approval: null,
    figures: r1Served ? { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 }
      : { ordered: 1500, served: 0, waiting: 1500, paid: 0, balance_due: 0, service_status: "waiting", payment_status: "unpaid", rounds_waiting: 1, rounds_served: 0 },
    rounds: [{ id: "r1", round_no: 1, status: r1Served ? "served" : "sent", version: 1, total: 1500, ...(st.tableTabQr ? { source: "qr", sent_by_name: "Ada" } : {}),   // P24Q: a round from a guest request
      pa_bar_round_items: [{ product_id: "bon2", quantity: 1, unit_price: 1500, pa_products: { name: "Bon Guinness" } }] }] });
  const tb = path.match(/^\/bar\/tabs\/([^/]+)$/); if (tb) { (st.tabReads = st.tabReads || []).push(tb[1]);
    const named = Object.values(st.named || {}).flat().find((t) => t.id === tb[1]) || {};
    return ok({ id: tb[1], name: named.name || null, status: (st.tabTrue || {})[tb[1]] || "closed", location_id: BON, sale_id: null, pa_sales: null,
      bill_lines: (st.emptyTabs || []).includes(tb[1]) ? [] : (st.billLines || [{ product_id: "bon2", quantity: 1, unit_price: 1500, name: "Bon Guinness", price_tier: "walk_in" }]),
      approval: (st.approval || {})[tb[1]] || null }); }
  const sl = path.match(/^\/sales\/(sale-[^/]+)$/); if (sl) { (st.saleReads = st.saleReads || []).push(sl[1]); return ok({ id: sl[1], sale_number: `T-${sl[1]}`, total_amount: 1500, status: "paid" }); }
  if (path === "/locations") return ok(LOCS);
  if (st.guest && !st.__g && /^\/bar\/[^/]+\/floor$/.test(path)) { st.__g = true; const r = answer(path, q, st); st.__g = false;
    return ok({ ...r.data, tables: r.data.tables.map((t) => (st.guest[t.id] ? { ...t, guest: st.guest[t.id] } : t)) }); }
  if (/^\/bar\/[^/]+\/floor$/.test(path)) return ok({ zones: [{ id: "z1", name: "Salle" }],
    tables: st.tableTab ? TABLES.map((t) => t.id === "t1" ? { ...t, tab: { id: "tt1", status: "open", location_id: BON, opened_at: new Date().toISOString(),
      figures: { ordered: 1500, served: 0, waiting: 1500, paid: 0, balance_due: 0, service_status: "waiting", payment_status: "unpaid", rounds_waiting: 1, rounds_served: 0 }, ...(st.vip && st.vip.has("t1") ? { is_vip: true } : {}) }, ...(st.vip && st.vip.has("t1") ? { is_vip: true } : {}) } : t) : TABLES.map((t) => (st.vip && st.vip.has(t.id) ? { ...t, is_vip: true } : t)),
    named_tabs: (st.named && st.named[path.split("/")[2]]) || [] });
  const qi = path.match(/^\/bar\/([^/]+)\/quick-items$/); if (qi) return ok({ ids: (PRODUCTS[qi[1]] || []).map((p) => p.id), ...(st.photos ? { photos: st.photos === "on" } : {}) });
  if (path === "/products") return ok((PRODUCTS[q.get("location_id")] || []).map((p) => (st.vipPrice && st.vipPrice[p.id] ? { ...p, bar_vip_price: st.vipPrice[p.id] } : p))
    .map((p) => (st.longNames && st.longNames[p.id] ? { ...p, name: st.longNames[p.id] } : p))   // P36: Peter's long names
    .map((p) => (st.photos ? { ...p, photo_thumb_url: `https://photos.test/t-${p.id}.webp`, photo_url: `https://photos.test/o-${p.id}.jpg` } : p)));   // P40 PRODUCT PHOTOS
  if (st.vipMissing && /^\/bar\/[^/]+\/vip-missing$/.test(path)) { (st.vipMissingReads = (st.vipMissingReads || 0) + 1); return ok(st.vipMissing); }
  if (path === "/products/multipart-availability") return ok({});
  if (path === "/held-carts") return ok([]);
  if (path === "/sales/tickets/summary") return ok({ mode: "direct", open_count: 0 });   // a direct till: Confirm completes the sale
  if (path === "/shifts/current") return ok({ shift_id: `s-${q.get("location_id")}`, location_id: q.get("location_id"), opened_at: (st.oldShift && st.oldShift.has(q.get("location_id"))) ? "2026-11-19T18:00:00.000Z" : new Date().toISOString(), status: "open" });
  return null;
}

let fails = 0, passes = 0, lastPage = null;
const check = (label, pass, detail = "") => { if (pass) passes++; else fails++; console.log(`  ${pass ? "pass" : "FAIL"}  ${label}${!pass && detail ? `  [${detail}]` : ""}`); };

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon", ".woff2": "font/woff2" };
const serveFile = (f) => { try { return statSync(f).isFile() ? f : null; } catch { return null; } };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const f = serveFile(resolve(APP, "." + p)) || serveFile(resolve(ROOT, "public", "." + p)) || resolve(APP, "index.html");
  res.writeHead(200, { "content-type": TYPES[(f.match(/\.[a-z0-9]+$/i) || [""])[0]] || "application/octet-stream" }); res.end(readFileSync(f));
});
// BAR_CART_URL=https://<deployed staging> → test the DEPLOYED bundle instead of a local one (no local build). The
// app host serves the page; EVERY /api/* call (whatever host the bundle points at) is still answered by the mocks
// below and every other host is aborted — nothing reaches the staging server, no login, no writes.
const BASE = (process.env.BAR_CART_URL || "").replace(/\/+$/, "") || "http://localhost:5198";
const APP_HOST = new URL(BASE).hostname;
if (!process.env.BAR_CART_URL) await new Promise((r) => server.listen(5198, r));
else console.log(`target: DEPLOYED bundle at ${BASE}`);
const browser = ENGINE === "webkit" ? await webkit.launch() : await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined,
  args: ["--disable-gpu", "--disable-extensions", "--js-flags=--max-old-space-size=384", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });
console.log(`engine: ${ENGINE}`);

// opts.bepFirst — /bar/mine lists Bepanda first (staging's order); opts.drafts — saved carts seeded into the
// app's own draft store ({ "<loc>": [items] }), e.g. a cart saved BEFORE the per-line branch field existed;
// opts.at — the app-wide location at start (default Bonaberri); opts.noShift — locations with no open shift.
async function session(label, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: "block",
    ...(opts.phone ? { userAgent: ENGINE === "webkit" ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
      : "Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36", isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(({ loggedOut, pad, USER, ORG, BON, drafts, at, atName, lang, draftExtra }) => {
    if (location.pathname.startsWith("/order/")) return;   // the guest page (a pad after logout): never seed the app login there
    if (sessionStorage.getItem("__cart_init")) return; sessionStorage.setItem("__cart_init", "1");
    localStorage.clear();
    if (loggedOut) { localStorage.setItem("mp-lang", JSON.stringify({ state: { lang: lang || "en" }, version: 0 })); if (pad) localStorage.setItem("stenamo-pad-v1", JSON.stringify(pad)); return; }
    if (pad) localStorage.setItem("stenamo-pad-v1", JSON.stringify(pad));
    localStorage.setItem("mp-auth", JSON.stringify({ state: { user: USER, org: ORG, token: "probe-token", isAuthenticated: true, impersonating: false, impersonation: null, lastVerifiedActive: Date.now(), maxOfflineHours: 24 }, version: 0 }));
    localStorage.setItem("mp-lang", JSON.stringify({ state: { lang: lang || "en" }, version: 0 }));
    localStorage.setItem("mp-settings", JSON.stringify({ state: { selectedLocation: { id: at || BON, name: atName || "Bonaberri", type: "shop" } }, version: 0 }));
    if (drafts) {   // AFTER the clear: the app's own draft store, exactly its persisted shape
      const d = {}; for (const [loc, items] of Object.entries(drafts)) d[`${USER.id}::${loc}`] = { items, updatedAt: Date.now(), ...(draftExtra || {}) };   // draftExtra: e.g. an earlier pay step's payMode / paidAmt
      localStorage.setItem("mp-pos-draft-cart", JSON.stringify({ state: { drafts: d }, version: 0 }));
    }
  }, { loggedOut: !!opts.loggedOut, pad: opts.pad || null, USER, ORG, BON, drafts: opts.drafts || null, at: opts.at || null, atName: opts.at ? NAME[opts.at] : null, lang: opts.lang || "en", draftExtra: opts.draftExtra || null });
  const st = { pins: opts.pins ? JSON.parse(JSON.stringify(opts.pins)) : null, pinsNotReady: !!opts.pinsNotReady, pinFail: !!opts.pinFail,
    basis: "basis" in opts ? opts.basis : undefined, longNames: opts.longNames || null, canSetup: opts.canSetup, pads: opts.pads || null, padsNotReady: !!opts.padsNotReady, delay: null, sales: [], holds: [], bepFirst: !!opts.bepFirst, noShift: new Set(opts.noShift || []), named: opts.named || null, payMode: opts.payMode || null,
    approval: opts.approval || null, payAnswer: opts.payAnswer || null, oldShift: new Set(opts.oldShift || []), emptyTabs: opts.emptyTabs || [], proPlus: !!opts.proPlus,
    tableTab: !!opts.tableTab, tableTabQr: !!opts.tableTabQr, slowWrites: opts.slowWrites || 0, orders: opts.orders || null, vip: opts.vip ? new Set(opts.vip) : null,
    finished: opts.finished ? JSON.parse(JSON.stringify(opts.finished)) : null,
    vipPrice: opts.vipPrice || null, billLines: opts.billLines || null, vipMissing: opts.vipMissing || null,
    // P23 (JOB 3 PHASE 4a): self-order settings, guest requests, a guest phone on a table
    so: opts.so ? (opts.so === "not_ready" ? "not_ready" : { ...opts.so }) : null, soPause: opts.soPause ? { ...opts.soPause } : null, requests: opts.requests ? JSON.parse(JSON.stringify(opts.requests)) : null,
    guest: opts.guest ? JSON.parse(JSON.stringify(opts.guest)) : null, photos: opts.photos || null, photoReqs: [], photoHeld: [] };
  await ctx.route((u) => u.hostname !== APP_HOST && !u.pathname.startsWith("/api/"), (route) => route.abort());
  await ctx.route((u) => u.pathname.startsWith("/api/"), async (route) => { try {
    const req = route.request(); const u = new URL(req.url()); const p = u.pathname.replace(/^\/api/, ""); if (process.env.BAR_CART_DEBUG && req.method() !== "GET") console.log("  REQ", req.method(), p, JSON.stringify(req.postDataJSON() || {}).slice(0, 160));
    if (st.delay) await new Promise((r) => setTimeout(r, st.delay[0] + Math.random() * (st.delay[1] - st.delay[0])));
    // P17: every write is recorded and answered slowly (st.slowWrites ms) — a slow server, as on the tablet
    if (req.method() !== "GET" && st.slowWrites) { (st.writes = st.writes || []).push(p); await new Promise((r) => setTimeout(r, st.slowWrites)); }
    // P18: every write with its body; a served / cancelled round leaves the Orders list (as on the server)
    if (req.method() !== "GET" && st.orders) { (st.bodies = st.bodies || []).push({ m: req.method(), p, body: req.postDataJSON() });
      const rm = p.match(/^\/bar\/rounds\/([^/]+)\/(serve|cancel)$/); if (rm) st.orders = st.orders.filter((o) => o.round_id !== rm[1]); }
    let a, status = 200;
    const pinr = pinRoute(req.method(), p, req.method() === "GET" ? null : (req.postDataJSON() || {}), st);
    const so = pinr ? null : soRoute(req.method(), p, req.method() === "GET" ? null : (req.postDataJSON() || {}), st);
    const pw = req.method() !== "GET" ? (req.postDataJSON() || {}) : null;
    if (pinr) { a = pinr.a; status = pinr.status || 200; }
    else if (so) { a = so.a; status = so.status || 200; }
    else if (req.method() === "GET" && /^\/bar\/[^/]+\/pads$/.test(p) && st.padsNotReady) { status = 409; a = { success: false, code: "pads_not_ready", message_en: "Pads are not switched on on this server yet." }; }
    else if (req.method() === "POST" && /^\/bar\/[^/]+\/pads$/.test(p)) { (st.padWrites = st.padWrites || []).push({ p, body: pw });
      const t = TABLES.find((x) => x.id === pw.table_id); const pad = { id: "pad" + st.padWrites.length, table: { id: t.id, label: t.label, vip: false }, created_by_name: "Boss Dozie", created_at: new Date().toISOString(), last_seen_at: null };
      st.pads = (st.pads || []).concat([pad]); status = 201; a = ok({ ...pad, key: "padkey_" + "z".repeat(40) }); }
    else if (req.method() === "POST" && /^\/bar\/pads\/[^/]+\/revoke$/.test(p)) { (st.padWrites = st.padWrites || []).push({ p, body: pw }); const id = p.split("/")[3];
      st.pads = (st.pads || []).filter((x) => x.id !== id); a = ok({ id, revoked: true, already: false }); }
    else if (p === "/auth/logout") { st.loggedOut = (st.loggedOut || 0) + 1; a = ok({}); }
    else if (p === "/auth/login") { st.login = pw; a = { success: true, user: USER, org: ORG, token: "probe-token-2" }; }
    else if (req.method() === "GET") a = answer(p, u.searchParams, st) ?? ok([]);
    else if (p === "/shifts/open") { const b = req.postDataJSON() || {}; st.noShift.delete(b.location_id); st.opened = (st.opened || 0) + 1; a = ok({ id: `s-${b.location_id}`, location_id: b.location_id, status: "open" }); }
    // THE BILL (2026-11-23): paid by New Sale's own POST /sales with bar_tab_id. st.pays = those posts.
    else if (p === "/sales" && (req.postDataJSON() || {}).bar_tab_id) { const body = req.postDataJSON(); const tid = body.bar_tab_id;
      const loc = (Object.entries(st.named || {}).find(([, ts]) => ts.some((t) => t.id === tid)) || [])[0];
      const mode = (st.payMode || {})[tid];
      (st.pays = st.pays || []).push({ path: p, body });
      const first = st.pays.find((x) => x.body.bar_tab_id === tid);
      if (mode === "lost-paid" && first === st.pays[st.pays.length - 1]) { (st.tabTrue = st.tabTrue || {})[tid] = "paid"; return route.abort("connectionreset"); }   // paid, answer lost
      if (mode === "lost-paid") {   // the queue's replay: the SAME local_id → the server's dedupe replays the sale; another → refused
        if (body.local_id && body.local_id === first.body.local_id) a = ok({ id: `sale-${tid}`, sale_number: `S-${tid}`, total_amount: 1500, status: "completed" });
        else { status = 409; a = { success: false, code: "tab_not_payable", tab_status: "paid", message_en: "This tab is already paid.", message_fr: "Cette note est déjà payée." }; }
      }
      else if (mode === "409-tab") { status = 409; (st.tabTrue = st.tabTrue || {})[tid] = "paid"; a = { success: false, code: "tab_not_payable", tab_status: "paid", message_en: "This tab is already paid.", message_fr: "Cette note est déjà payée." }; }
      else if (st.noShift.has(loc)) { status = 400; a = { success: false, code: "no_open_shift", message_en: "Open your till before taking payment.", message_fr: "Ouvrez votre caisse avant d'encaisser." }; }
      else if ((st.payAnswer || {})[tid]) [status, a] = st.payAnswer[tid];
      else a = ok({ id: `sale-${tid}`, sale_number: `S-${tid}`, total_amount: 1500, status: "completed" }); }
    // the old tab pay: only an EMPTY tab (nothing served → no sale) still goes here
    else if (/^\/bar\/tabs\/[^/]+\/pay$/.test(p)) { (st.oldPays = st.oldPays || []).push({ path: p, body: req.postDataJSON() }); a = ok({ id: p.split("/")[3], status: "paid", sale_id: null }); }
    else if (/^\/bar\/tabs\/[^/]+\/rounds$/.test(p)) { (st.rounds = st.rounds || []).push({ p, body: req.postDataJSON() }); status = 201; a = ok({ ok: true, round_id: `r${st.rounds.length}`, round_no: st.rounds.length, status: "sent", total: 0, version: 0 }); }
    else if (/^\/bar\/tabs\/[^/]+\/close$/.test(p)) { (st.closes = st.closes || []).push(p); a = ok({}); }
    else if (p === "/sales/bundled-approval-request") { (st.asks = st.asks || []).push(req.postDataJSON()); status = 202; a = { success: true, pending_approval: true, approval_id: "ap1", status: "pending" }; }
    else if (p === "/sales" || p === "/sales/ticket") { const body = req.postDataJSON(); st.sales.push(body); a = ok({ id: `sale${st.sales.length}`, sale_number: `S-${st.sales.length}`, total_amount: 0, status: "completed" }); }
    // P20: mark / restore change the branch's finished list, as on the server
    else if (st.finished && /^\/bar\/[^/]+\/finished$/.test(p)) { const body = req.postDataJSON() || {}; (st.finWrites = st.finWrites || []).push({ p, body });
      if (!st.finished.manual.some((m) => m.product_id === body.product_id)) st.finished.manual.push({ product_id: body.product_id, set_by_name: "Boss Dozie", set_at: new Date().toISOString() });
      status = 201; a = ok({ product_id: body.product_id }); }
    else if (st.finished && /^\/bar\/[^/]+\/finished\/[^/]+\/restore$/.test(p)) { (st.finWrites = st.finWrites || []).push({ p, body: null });
      const pid = p.split("/")[4]; st.finished.manual = st.finished.manual.filter((m) => m.product_id !== pid); a = ok({ product_id: pid }); }
    else if (p === "/held-carts") { st.holds.push(req.postDataJSON()); a = ok({ id: "h1", hold_ref: "H-1" }); }
    else a = ok({});
    try { await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(a) }); } catch { /* page moved on */ }
  } catch (e) { console.log("  MOCK ERROR", route.request().method(), route.request().url(), e.message); throw e; } });
  // P40 PRODUCT PHOTOS: the photo host — every request recorded; held (never answered) until the case releases it
  if (opts.photos) await ctx.route((u) => u.hostname === "photos.test", (route) => { st.photoReqs.push(route.request().url()); st.photoHeld.push(route); });
  const page = await ctx.newPage(); lastPage = page;
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`${BASE}${opts.path || "/bar"}`, { waitUntil: "domcontentloaded" });
  if (!opts.noWait) await page.waitForSelector(".bar-box", { timeout: 60000 });
  console.log(`\n── ${label} ──`);
  return { ctx, page, st, errs };
}

// the branch on screen, once the grid shows ITS products and the POS has had time to restore
async function settle(page, loc, extra = 0) {
  const tag = loc === BON ? "Bon " : "Bep ";
  await page.waitForFunction((t) => { const b = document.querySelector(".bar-box"); return !!b && b.textContent.includes(t) && !!document.querySelector(".bar-cart"); }, tag, { timeout: 30000 });
  await page.waitForTimeout(450 + extra);
}
const cartNames = (page) => page.evaluate((names) => { const c = document.querySelector(".bar-cart"); if (!c) return null; const t = c.innerText;
  return names.filter((n) => t.includes(n)).sort(); }, ALL.map((p) => p.name));
const select = (page, loc) => page.selectOption(".bar-select", loc);
async function tap(page, names) { for (const n of names) { await page.locator(".bar-box", { hasText: n }).first().click(); await page.waitForTimeout(120); } }
const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...b].sort());

const CART = { [BON]: ["Bon Castel", "Bon Guinness", "Bon Coca"], [BEP]: ["Bep Booster", "Bep Red Bull"] };
const other = (l) => (l === BON ? BEP : BON);

// BAR_CART_ONLY=P1,P6,… → run only those case groups (one browser per run, to stay above the memory floor)
const ONLY = (process.env.BAR_CART_ONLY || "").split(",").map((x) => x.trim()).filter(Boolean);
const want = (id) => !ONLY.length || ONLY.includes(id);
try {
  // ── P1–P5: one device, carts at both branches ──
  if (want("P1")) {
    const { ctx, page, st, errs } = await session("P1 build at Bonaberri → switch to Bepanda");
    await settle(page, BON);
    check("P1a starts at Bonaberri with an empty cart", same(await cartNames(page), []), JSON.stringify(await cartNames(page)));
    await tap(page, CART[BON]);
    await page.waitForTimeout(400);
    check("P1b Bonaberri cart = its 3 lines", same(await cartNames(page), CART[BON]), JSON.stringify(await cartNames(page)));
    await select(page, BEP); await settle(page, BEP);
    let got = await cartNames(page);
    check("P1c switched to Bepanda → Bepanda's cart is EMPTY (no Bonaberri line)", same(got, []), JSON.stringify(got));
    await tap(page, CART[BEP]); await page.waitForTimeout(400);
    got = await cartNames(page);
    check("P1d Bepanda cart = its own 2 lines", same(got, CART[BEP]), JSON.stringify(got));
    await select(page, BON); await settle(page, BON);
    got = await cartNames(page);
    check("P1e back to Bonaberri → its 3 lines intact", same(got, CART[BON]), JSON.stringify(got));

    console.log("\n── P2 20 settled switches A↔B ──");
    let at = BON, bad = [];
    for (let i = 1; i <= 20; i++) { at = other(at); await select(page, at); await settle(page, at); got = await cartNames(page); if (!same(got, CART[at])) bad.push(`#${i} ${NAME[at]}: ${JSON.stringify(got)}`); }
    check(`P2 20 settled switches — right cart every time (${20 - bad.length}/20)`, !bad.length, bad.slice(0, 4).join(" | "));

    console.log("\n── P3 20 FAST switches (bursts of 4, 0–80 ms apart) ──");
    bad = [];
    for (let b = 1; b <= 5; b++) {
      for (let k = 0; k < 4; k++) { at = other(at); await select(page, at); await page.waitForTimeout(Math.floor(Math.random() * 80)); }
      await settle(page, at); got = await cartNames(page); if (!same(got, CART[at])) bad.push(`burst ${b} → ${NAME[at]}: ${JSON.stringify(got)}`);
    }
    // one odd burst so the run ends on the OTHER branch than it started
    for (let k = 0; k < 3; k++) { at = other(at); await select(page, at); await page.waitForTimeout(Math.floor(Math.random() * 60)); }
    await settle(page, at); got = await cartNames(page); if (!same(got, CART[at])) bad.push(`odd burst → ${NAME[at]}: ${JSON.stringify(got)}`);
    check(`P3 fast switches — right cart after every burst (${6 - bad.length}/6)`, !bad.length, bad.slice(0, 4).join(" | "));

    console.log("\n── P4 20 switches with a 300–900 ms delay on every /api answer ──");
    st.delay = [300, 900]; bad = [];
    for (let i = 1; i <= 20; i++) {
      at = other(at); await select(page, at);
      // look DURING the slow load too: whatever cart is on screen must never be the other branch's
      await page.waitForTimeout(150); const mid = await cartNames(page);
      if (mid && mid.some((n) => !CART[at].includes(n))) bad.push(`#${i} mid-load ${NAME[at]}: ${JSON.stringify(mid)}`);
      await settle(page, at, 900); got = await cartNames(page); if (!same(got, CART[at])) bad.push(`#${i} ${NAME[at]}: ${JSON.stringify(got)}`);
    }
    st.delay = null;
    check(`P4 delayed network — right cart every time, never the other branch's mid-load (${20 - new Set(bad.map((x) => x.split(" ")[0])).size}/20)`, !bad.length, bad.slice(0, 4).join(" | "));

    console.log("\n── P5 pay at Bepanda → back to Bonaberri ──");
    if (at !== BEP) { at = BEP; await select(page, BEP); await settle(page, BEP); }
    got = await cartNames(page);
    check("P5a at Bepanda before paying: Bepanda's lines only", same(got, CART[BEP]), JSON.stringify(got));
    const before = st.sales.length;
    await page.getByRole("button", { name: /^Take payment$/ }).click();
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click({ timeout: 15000 });
    for (let i = 0; i < 40 && st.sales.length === before; i++) await page.waitForTimeout(150);
    const sale = st.sales[before];
    const ids = (sale?.items || []).map((i) => i.product_id).filter(Boolean).sort();
    const want = PRODUCTS[BEP].filter((p) => CART[BEP].includes(p.name)).map((p) => p.id).sort();
    check("P5b one sale was sent", !!sale, `sales sent: ${st.sales.length - before}`);
    check(`P5c the sale holds ONLY Bepanda's lines (${ids.join(",")})`, !!sale && same(ids, want), JSON.stringify({ ids, want }));
    check("P5d the sale's location_id is Bepanda", sale?.location_id === BEP, String(sale?.location_id));
    await page.waitForTimeout(800);
    await page.keyboard.press("Escape").catch(() => {});
    await select(page, BON); await settle(page, BON);
    got = await cartNames(page);
    check("P5e back to Bonaberri → its 3 lines still intact", same(got, CART[BON]), JSON.stringify(got));
    await select(page, BEP); await settle(page, BEP);
    got = await cartNames(page);
    check("P5f Bepanda after its sale → empty (the sale is not restored)", same(got, []), JSON.stringify(got));
    check("P1–P5 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // ── P6: a device with no saved carts ──
  if (want("P6")) {
    const { ctx, page, errs } = await session("P6 no saved carts: 20 switches");
    await settle(page, BON);
    let at = BON; const bad = [];
    for (let i = 1; i <= 20; i++) { at = other(at); await select(page, at); if (i % 2) await settle(page, at); else await page.waitForTimeout(40); }
    await settle(page, at);
    for (let i = 1; i <= 6; i++) { at = other(at); await select(page, at); await settle(page, at); const got = await cartNames(page); if (!same(got, [])) bad.push(`${NAME[at]}: ${JSON.stringify(got)}`); }
    check("P6 empty carts stay empty at both branches", !bad.length, bad.slice(0, 3).join(" | "));
    check("P6 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // ── P7–P10 (Peter 2026-11-19, tablet): Bepanda's lines in Bonaberri's Home cart after Cash → back ──
  const go = (page, path) => page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, path);   // in-app navigation, as the ☰ menu does
  const barValue = (page) => page.$eval(".bar-select", (s) => s.value).catch(() => null);
  const backToBar = async (page) => { await go(page, "/bar"); await page.waitForSelector(".bar-box", { timeout: 30000 }); await page.waitForTimeout(600); };
  const line = (p, loc) => ({ lineId: `L-${p.id}`, product_id: p.id, name: p.name, unit: "piece", quantity: 1, unit_price: p.sell_price, original_price: p.sell_price, sell_price: p.sell_price,
    min_price: 0, cost_price: 0, stock: 40, ...(loc ? { barLoc: loc } : {}) });
  const BEP_LINES = PRODUCTS[BEP].filter((p) => CART[BEP].includes(p.name));
  if (want("P7")) {
    // P7 — Peter's steps: Bepanda already holds a saved cart; /bar at Bonaberri (the app's branch, Bepanda
    // listed FIRST like staging) → build Bonaberri's cart → ☰ Cash (no shift at Bonaberri → open one) → back
    const { ctx, page, st, errs } = await session("P7 Bonaberri → Cash (open shift) → back to /bar", { bepFirst: true, noShift: [BON],
      drafts: { [BEP]: BEP_LINES.map((p) => line(p, BEP)), [`${BEP}::bar`]: BEP_LINES.map((p) => line(p, BEP)) } });   // the old key AND the bar's own key
    await page.waitForTimeout(800);
    check("P7a /bar opens on Bonaberri (the branch the app is on), not the first bar in the list", (await barValue(page)) === BON, String(NAME[await barValue(page)]));
    if ((await barValue(page)) !== BON) await select(page, BON);
    await settle(page, BON);
    check("P7b Bonaberri's Home cart starts EMPTY", same(await cartNames(page), []), JSON.stringify(await cartNames(page)));
    await tap(page, CART[BON]); await page.waitForTimeout(400);
    await go(page, "/shifts"); await page.waitForTimeout(1500);
    await page.evaluate(async (loc) => { await fetch("/api/shifts/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ location_id: loc, opening_float: 0 }) }); }, BON);
    await backToBar(page);
    check("P7c back from Cash: /bar reopens on Bonaberri (the LAST bar branch used)", (await barValue(page)) === BON, String(NAME[await barValue(page)]));
    if ((await barValue(page)) !== BON) await select(page, BON);
    await settle(page, BON);
    let got = await cartNames(page);
    check("P7d Bonaberri's Home cart = its own 3 lines, not one Bepanda line", same(got, CART[BON]), JSON.stringify(got));
    await select(page, BEP); await settle(page, BEP); got = await cartNames(page);
    check("P7e Bepanda = its own saved lines", same(got, CART[BEP]), JSON.stringify(got));
    await select(page, BON); await settle(page, BON); got = await cartNames(page);
    check("P7f back at Bonaberri = its 3 lines", same(got, CART[BON]), JSON.stringify(got));
    // P8 — to New Sale and back
    await go(page, "/pos"); await page.waitForTimeout(1800);
    await backToBar(page); const p8at = await barValue(page);
    if (p8at !== BON) await select(page, BON);
    await settle(page, BON); got = await cartNames(page);
    check("P8 to New Sale and back: /bar on Bonaberri with exactly its 3 lines", p8at === BON && same(got, CART[BON]), `${NAME[p8at]} ${JSON.stringify(got)}`);
    // P9 — reload while at Bepanda: the last branch used is Bepanda
    await select(page, BEP); await settle(page, BEP);
    await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForSelector(".bar-box", { timeout: 60000 }); await page.waitForTimeout(800);
    check("P9a reload: /bar reopens on Bepanda (the last branch used)", (await barValue(page)) === BEP, String(NAME[await barValue(page)]));
    if ((await barValue(page)) !== BEP) await select(page, BEP);
    await settle(page, BEP); got = await cartNames(page);
    check("P9b reload: Bepanda's lines only", same(got, CART[BEP]), JSON.stringify(got));
    await select(page, BON); await settle(page, BON); got = await cartNames(page);
    check("P9c reload: Bonaberri's 3 lines only", same(got, CART[BON]), JSON.stringify(got));
    check("P7–P9 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P10")) {
    // P10 — a cart saved BEFORE the per-line branch field (or by New Sale, which never sets it) under
    // Bonaberri's key, holding Bepanda's lines: they must NOT show at Bonaberri, and nothing of them may be sold
    const OLD = [...BEP_LINES.map((p) => line(p, null)), line(PRODUCTS[BON][0], null)];
    const { ctx, page, st, errs } = await session("P10 pre-fix saved cart with Bepanda lines under Bonaberri", { drafts: { [BON]: OLD } });
    await settle(page, BON);
    let got = await cartNames(page);
    check("P10a Bonaberri's Home cart shows NO Bepanda line from the old saved cart", !got.some((n) => n.startsWith("Bep ")), JSON.stringify(got));
    await tap(page, [CART[BON][1]]); await page.waitForTimeout(400);
    const before = st.sales.length;
    await page.getByRole("button", { name: /^Take payment$/ }).click();
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click({ timeout: 15000 }).catch(() => {});
    for (let i = 0; i < 30 && st.sales.length === before; i++) await page.waitForTimeout(150);
    const sale = st.sales[before];
    const bepIds = PRODUCTS[BEP].map((p) => p.id);
    check("P10b paying at Bonaberri sends a sale with NO Bepanda product", !!sale && !(sale.items || []).some((i) => bepIds.includes(i.product_id)), JSON.stringify((sale?.items || []).map((i) => i.product_id)));
    check("P10c …and the sale is for Bonaberri", !!sale && sale.location_id === BON, String(sale?.location_id));
    check("P10 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P10s")) {
    // P10s — the state found on the tablet: Bepanda's lines under Bonaberri's key, ALREADY STAMPED as Bonaberri
    // (the old stamping effect did that on restore), plus the bar's own key holding lines with no / another branch
    const STAMPED = BEP_LINES.map((p) => line(p, BON));
    const BAD = [...BEP_LINES.map((p) => line(p, null)), ...BEP_LINES.map((p) => line(p, BEP))];
    const { ctx, page, errs } = await session("P10s stamped-as-Bonaberri Bepanda lines + bad lines under the bar key",
      { drafts: { [BON]: STAMPED, [`${BON}::bar`]: BAD } });
    await settle(page, BON);
    const got = await cartNames(page);
    check("P10s-a Bonaberri's Home cart shows NONE of them", same(got, []), JSON.stringify(got));
    const left = await page.evaluate((k) => { try { return JSON.parse(localStorage.getItem("mp-pos-draft-cart") || "{}").state?.drafts?.[k] || null; } catch { return "unreadable"; } }, `u1::${BON}`);
    check("P10s-b the old bar-written cart under the New Sale key is gone (store migration)", left === null, JSON.stringify(left).slice(0, 120));
    check("P10s no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P11")) {
    // P11 — no shift at Bonaberri, a counter tab to pay: "Open a shift first" + Open shift BESIDE Take payment,
    // the shift opened in place (the POS shift modal), then Take payment goes through without leaving the tab
    const TAB = { id: "nt1", name: "Jo", status: "closed", location_id: BON, opened_at: new Date().toISOString(),
      figures: { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 } };
    const { ctx, page, st, errs } = await session("P11 pay a tab with no shift open → Open shift in place → pay", { noShift: [BON], named: { [BON]: [TAB] } });
    await settle(page, BON);
    await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
    const row = page.locator("div", { has: page.getByText("Jo", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
    await row.getByRole("button", { name: "Take payment" }).waitFor({ timeout: 15000 });
    const hint = row.locator(".bar-noshift");
    check("P11a beside Take payment: \"Open a shift first\"", (await hint.count()) === 1 && (await hint.innerText()).trim() === "Open a shift first", String(await hint.count()));
    check("P11b the old wording is gone from the screen", !(await page.evaluate(() => document.body.innerText.includes("Open your till"))));
    check("P11c Take payment is disabled until a shift is open", await row.getByRole("button", { name: "Take payment" }).isDisabled());
    await row.getByRole("button", { name: "Open shift", exact: true }).click();
    await page.locator("input[type=number]").last().fill("0");
    await page.getByRole("button", { name: "✓ Open shift" }).click();
    for (let i = 0; i < 40 && !st.opened; i++) await page.waitForTimeout(150);
    check("P11d the shift was opened in place, at Bonaberri", st.opened === 1 && !st.noShift.has(BON), `opened ${st.opened}`);
    await page.waitForFunction(() => !document.querySelector(".bar-noshift"), null, { timeout: 15000 }).catch(() => {});
    check("P11e the hint is gone and Take payment is enabled", (await page.locator(".bar-noshift").count()) === 0 && !(await row.getByRole("button", { name: "Take payment" }).isDisabled()));
    check("P11f still on /bar, the same tab", new URL(page.url()).pathname === "/bar" && (await row.count()) > 0);
    await row.getByRole("button", { name: "Take payment" }).click();
    // Take payment opens the POS payment panel on the tab's bill; Confirm = New Sale's own POST /sales + bar_tab_id
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click({ timeout: 15000 });
    for (let i = 0; i < 40 && !(st.pays || []).length; i++) await page.waitForTimeout(150);
    const pb = (st.pays || [])[0]?.body || {};
    check("P11g Take payment = New Sale's POST /sales (bar_tab_id nt1, the served lines, location Bonaberri, a local_id)",
      (st.pays || []).length === 1 && st.pays[0].path === "/sales" && pb.bar_tab_id === "nt1" && pb.location_id === BON && !!pb.local_id
      && (pb.items || []).length === 1 && pb.items[0].product_id === "bon2" && Number(pb.paid_amount) === 1500, JSON.stringify(st.pays));
    check("P11h the old bar pay route was NOT used for a bill with lines", !(st.oldPays || []).length, JSON.stringify(st.oldPays));
    check("P11 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P12")) {
    // P12 — LOST RESPONSE on the bill's Confirm (Peter's tablet 2026-11-19: "No connection" while the server had paid).
    // Since 2026-11-23 the bill IS a New Sale, so a lost answer is New Sale's: the request is queued with its
    // local_id and every re-send carries the SAME local_id (the server's dedupe replays the one sale — never two).
    const fig = { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 };
    const T = (id, name) => ({ id, name, status: "closed", location_id: BON, opened_at: new Date().toISOString(), figures: fig });
    const TABS = [T("nt2", "Ann"), T("nt3", "Ben"), T("nt4", "Cyd")];
    const { ctx, page, st, errs } = await session("P12 the bill's answer is lost / refused as already paid / offline",
      { named: { [BON]: TABS }, payMode: { nt2: "lost-paid", nt3: "409-tab" } });
    const openBill = async (name) => {
      await page.goto(`${BASE}/bar`, { waitUntil: "domcontentloaded" }); await settle(page, BON);
      await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
      const row = page.locator("div", { has: page.getByText(name, { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
      await row.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
      await page.getByRole("button", { name: /✓ Confirm/ }).first().waitFor({ timeout: 15000 });
    };
    const sends = (id) => (st.pays || []).filter((x) => x.body.bar_tab_id === id);
    // a — paid on the server, the answer lost
    await openBill("Ann");
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click();
    for (let i = 0; i < 60 && !sends("nt2").length; i++) await page.waitForTimeout(150);
    await page.waitForTimeout(2500);
    let text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ");
    check("P12a answer lost → New Sale's queue: said as saved (never \"Tab paid.\" and never a second sale)", /Saved — the connection dropped/.test(text) && !/Tab paid\./.test(text), text.slice(0, 300));
    const ids = [...new Set(sends("nt2").map((x) => x.body.local_id))];
    check("P12a every send of this bill carries ONE local_id (the server's dedupe collapses a re-send)", ids.length === 1 && !!ids[0], JSON.stringify(sends("nt2").map((x) => x.body.local_id)));
    // b — someone else paid it: the server refuses → said in its words, the bill reloads, nothing re-sent
    await openBill("Ben");
    const readsB = (st.tabReads || []).filter((x) => x === "nt3").length;
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click();
    for (let i = 0; i < 60 && !sends("nt3").length; i++) await page.waitForTimeout(150);
    await page.waitForTimeout(1500);
    text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ");
    check("P12b refused 409 tab_not_payable → \"This tab is already paid.\", the bill reloads", /This tab is already paid\./.test(text) && (st.tabReads || []).filter((x) => x === "nt3").length > readsB, text.slice(0, 300));
    check("P12b sent once (never re-sent by the page)", sends("nt3").length === 1, String(sends("nt3").length));
    // c — offline at Confirm: a tab is a shared object, its bill is never started offline (spec decision 12)
    await openBill("Cyd");
    await ctx.setOffline(true);
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click();
    await page.waitForTimeout(1200);
    text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ");
    await ctx.setOffline(false);
    check("P12c offline → \"Tabs need a connection. Nothing was saved\", nothing sent", /Tabs need a connection/.test(text) && !sends("nt4").length, text.slice(0, 300));
    check("P12 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P13")) {
    // P13 — THE BILL (Peter 2026-11-20): "Bill / Addition" (not "Close tab") opens the POS payment panel on the
    // tab's served lines, read-only; credit needs a customer (POS rule); a bill waiting for the boss shows only the
    // wait; "Send request to boss" on a bill is tied to the TAB (bar_tab_id) — no held cart, no new sale.
    const fig = { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 };
    const T = (id, name, status, extra = {}) => ({ id, name, status, location_id: BON, opened_at: new Date().toISOString(), figures: fig, ...extra });
    const WAIT = { id: "ap9", status: "pending", requested_by: "u2", terms: { pay_mode: "credit" }, actions: [{ type: "credit" }] };
    const TABS = [T("nt6", "Kim", "open"), T("nt7", "Lou", "closed", { approval: WAIT }), T("nt8", "Max", "closed")];
    const { ctx, page, st, errs } = await session("P13 the bill: Bill button, read-only lines, POS rules, waiting for the boss, send to boss",
      { named: { [BON]: TABS }, approval: { nt7: WAIT },
        payAnswer: { nt8: [403, { success: false, code: "approval_required", actions: [{ type: "discount", effective_pct: 20, total_discount: 300 }], message_en: "This sale needs the boss's approval." }] } });
    await settle(page, BON);
    await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
    const rowOf = (name, btn) => page.locator("div", { has: page.getByText(name, { exact: true }) }).filter({ has: page.getByRole("button", { name: btn, exact: true }) }).last();
    const kim = rowOf("Kim", "Bill");
    await kim.getByRole("button", { name: "Bill", exact: true }).waitFor({ timeout: 15000 });
    check("P13a an open tab shows \"Bill\" — the old \"Close tab\" is gone", !(await page.evaluate(() => /Close tab/.test(document.body.innerText))));
    await kim.getByRole("button", { name: "Bill", exact: true }).click();
    await page.getByRole("button", { name: /✓ Confirm/ }).first().waitFor({ timeout: 15000 });
    check("P13a Bill stops the rounds (POST …/nt6/close) and opens the bill in the POS payment panel", (st.closes || []).includes("/bar/tabs/nt6/close")
      && (await page.evaluate(() => /Bill — Kim/.test(document.body.innerText))), JSON.stringify(st.closes));
    const ro = await page.evaluate(() => { const c = document.querySelector(".bar-cart") || document.body; const t = c.innerText;
      const btns = [...c.querySelectorAll("button")].map((b) => b.textContent.trim());
      return { line: !!c.querySelector(".bill-line") && /1 × /.test(t), qtyInputs: c.querySelectorAll(".bill-line input").length + [...c.querySelectorAll("input[type=number]")].filter((i) => i.closest(".bill-line")).length,
        clear: /Clear all/.test(t), hold: btns.some((b) => /^⏸/.test(b)), x: btns.filter((b) => b === "✕" || b === "−" || b === "+").length, addDisc: /Add discount/.test(t) }; });
    check("P13b the bill's lines are read-only: no ✕ / − / + / qty / line discount, no Clear all, no Hold", ro.line && !ro.qtyInputs && !ro.clear && !ro.hold && !ro.x && !ro.addDisc, JSON.stringify(ro));
    // full credit with no customer: the POS refuses before anything is sent
    const paysBefore = (st.pays || []).length;
    await page.getByRole("button", { name: /Full Credit|Crédit total/ }).first().click().catch(() => {});
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click().catch(() => {});
    await page.waitForTimeout(900);
    check("P13c Full Credit with no customer → refused by the panel, nothing sent", (st.pays || []).length === paysBefore, JSON.stringify((st.pays || []).slice(paysBefore)));
    await page.getByRole("button", { name: /← Back/ }).first().click();
    await page.waitForTimeout(600);
    check("P13c Back returns to the floor", !(await page.evaluate(() => /Bill — Kim/.test(document.body.innerText))));
    // a bill waiting for the boss: no Take payment on the row; the bill shows only the wait
    await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click().catch(() => {});
    const lou = rowOf("Lou", "View");
    await lou.getByRole("button", { name: "View", exact: true }).waitFor({ timeout: 15000 });
    check("P13d the row says \"Waiting for approval\", no Take payment", /Waiting for approval/.test(await lou.innerText()) && !(await lou.getByRole("button", { name: "Take payment" }).count()));
    await lou.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("button", { name: "Cancel request" }).waitFor({ timeout: 15000 });
    check("P13d the bill shows the wait + Cancel request, and NO Confirm", (await page.getByRole("button", { name: /✓ Confirm/ }).count()) === 0);
    await page.getByRole("button", { name: /Back to the floor/ }).first().click();
    // Send request to boss on a bill
    await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click().catch(() => {});
    const max = rowOf("Max", "Take payment");
    await max.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
    await page.getByRole("button", { name: /✓ Confirm/ }).first().click({ timeout: 15000 });
    await page.getByRole("button", { name: /Send request to boss/ }).click({ timeout: 15000 });
    for (let i = 0; i < 40 && !(st.asks || []).length; i++) await page.waitForTimeout(150);
    await page.waitForTimeout(800);
    const ask = (st.asks || [])[0] || {};
    check("P13e Send request to boss → ONE request tied to the tab (bar_tab_id nt8, the served lines)", (st.asks || []).length === 1 && ask.bar_tab_id === "nt8"
      && (ask.items || []).length === 1 && ask.items[0].product_id === "bon2" && ask.location_id === BON, JSON.stringify(st.asks));
    check("P13e nothing parked as a held cart, no sale created", !st.holds.length && !st.sales.length, JSON.stringify({ holds: st.holds.length, sales: st.sales.length }));
    check("P13e back on the floor, told the tab waits for the boss", /waits for his answer/.test(await page.evaluate(() => document.body.innerText)) && !(await page.evaluate(() => /Bill — Max/.test(document.body.innerText))));
    check("P13 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P14")) {
    // P14 — a closed tab with NOTHING served: no sale is made. The bill says so and closes the tab off empty
    // (the only use left of POST /bar/tabs/:id/pay); the POS panel never mounts, nothing goes to POST /sales.
    const fig = { ordered: 0, served: 0, waiting: 0, paid: 0, balance_due: 0, service_status: "none", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 0 };
    const { ctx, page, st, errs } = await session("P14 an empty tab: no sale, closed off empty",
      { named: { [BON]: [{ id: "nt9", name: "Zoe", status: "closed", location_id: BON, opened_at: new Date().toISOString(), figures: fig }] }, emptyTabs: ["nt9"] });
    await settle(page, BON);
    await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
    const row = page.locator("div", { has: page.getByText("Zoe", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
    await row.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
    await page.getByRole("button", { name: "Close the empty tab" }).waitFor({ timeout: 15000 });
    check("P14a the empty bill says there is nothing to pay, and shows NO Confirm", /Nothing was served on this tab/.test(await page.evaluate(() => document.body.innerText))
      && (await page.getByRole("button", { name: /✓ Confirm/ }).count()) === 0);
    await page.getByRole("button", { name: "Close the empty tab" }).click();
    for (let i = 0; i < 40 && !(st.oldPays || []).length; i++) await page.waitForTimeout(150);
    check("P14b closed off through /bar/tabs/nt9/pay with no terms; nothing sent to POST /sales", (st.oldPays || []).length === 1 && st.oldPays[0].path === "/bar/tabs/nt9/pay"
      && !Object.keys(st.oldPays[0].body || {}).length && !(st.pays || []).length && !st.sales.length, JSON.stringify({ old: st.oldPays, pays: (st.pays || []).length }));
    check("P14 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P15")) {
    // P15 — SHIFT OPEN > 24 h (Peter 2026-11-21): a warning on the bar floor and the Cash screen, nothing blocked.
    // Bonaberri's shift opened 19 Nov; Bepanda's just now (no warning).
    const { ctx, page, st, errs } = await session("P15 shift open more than 24 h → warning on the floor + Cash", { oldShift: [BON], proPlus: true });
    await settle(page, BON);
    const warn = page.locator(".shift-age-warning");
    await warn.first().waitFor({ timeout: 15000 }).catch(() => {});
    check("P15a bar floor: \"Shift open since 19 Nov — close it\"", (await warn.count()) === 1 && /Shift open since 19 Nov — close it/.test(await warn.first().innerText()), (await warn.count()) ? await warn.first().innerText() : "none");
    check("P15b warning only: the POS cart + its Confirm path are still there", (await page.locator(".bar-cart").count()) > 0);
    // 2026-11-28: the old "Sales here count on the day this shift opened…" line is gone (bar sales take the POS date)
    const OLD_LINE = /count on the day this shift opened|comptent sur le jour d'ouverture/;
    check("P15e bar floor: only \"Shift open since … — close it ›\" (no 'count on the day' line)", (await warn.count()) === 1 && !OLD_LINE.test(await warn.first().innerText()), (await warn.count()) ? await warn.first().innerText() : "none");
    await page.goto(`${BASE}/shifts`, { waitUntil: "domcontentloaded" });
    await page.getByText(/Cash register/).first().waitFor({ timeout: 30000 });
    await warn.first().waitFor({ timeout: 15000 }).catch(() => {});
    if (process.env.BAR_CART_SHOT && !(await warn.count())) await page.screenshot({ path: process.env.BAR_CART_SHOT.replace(/.png$/, "-p15c.png") });
    check("P15c Cash screen at Bonaberri: the same warning", (await warn.count()) === 1 && /Shift open since 19 Nov — close it/.test(await warn.first().innerText()), String(await warn.count()));
    check("P15f Cash screen: no 'count on the day' line either", (await warn.count()) === 1 && !OLD_LINE.test(await page.locator("body").innerText()), (await warn.count()) ? await warn.first().innerText() : "none");
    await page.goto(`${BASE}/bar`, { waitUntil: "domcontentloaded" }); await settle(page, BON);
    await page.locator("select.bar-select").selectOption(BEP); await settle(page, BEP);
    await page.waitForTimeout(800);
    check("P15d Bepanda (shift opened today): no warning", (await warn.count()) === 0, String(await warn.count()));
    check("P15 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  if (want("P16")) {
    // P16 — JOB 3 PHASE 0 (Peter 2026-11-25): NO PRINTING IN THE SERVICE FLOW. A paid bill shows "✓ Paid — <number>"
    // with Next table + an optional Receipt; nothing prints, shares, opens a window or logs a print by itself.
    const mk = (id, name) => ({ id, name, status: "closed", location_id: BON, opened_at: new Date().toISOString(),
      figures: { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 } });
    const { ctx, page, st, errs } = await session("P16 a paid bill → Paid card, nothing printed or opened by itself", { named: { [BON]: [mk("nt6", "Ama"), mk("nt7", "Bea")] } });
    const printLogs = []; page.on("request", (r) => { if (/bill-printed/.test(r.url())) printLogs.push(r.url()); });
    await settle(page, BON);
    await page.evaluate(() => { window.__out = []; window.print = () => window.__out.push("print"); window.open = (u) => { window.__out.push("open " + u); return null; };
      if (navigator.share) navigator.share = () => { window.__out.push("share"); return Promise.resolve(); }; });
    const receiptOpen = () => page.evaluate(() => [...document.querySelectorAll("button")].some((b) => /(Share|Send) via WhatsApp|(Partager|Envoyer) par WhatsApp/.test(b.textContent)));
    const payTab = async (name) => {
      await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
      const row = page.locator("div", { has: page.getByText(name, { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
      await row.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
      const n = (st.pays || []).length;
      await page.getByRole("button", { name: /✓ Confirm/ }).first().click({ timeout: 15000 });
      for (let i = 0; i < 40 && (st.pays || []).length === n; i++) await page.waitForTimeout(150);
      await page.locator(".bar-paid-card").waitFor({ timeout: 15000 }).catch(() => {});   // missing → P16a/b say so
      await page.waitForTimeout(1200);   // anything automatic would have fired by now
    };
    await payTab("Ama");
    const t1 = ((await page.locator(".bar-paid-card").count()) ? await page.locator(".bar-paid-card").innerText() : "(no Paid card)").replace(/\s+/g, " ");
    check("P16a paid → \"✓ Paid — S-nt6\" with the total and Next table", /✓ Paid — S-nt6/.test(t1) && /Total : 1[\s  ,.]?500/.test(t1) && /Next table →/.test(t1), t1);
    check("P16b no receipt window opened by itself", !(await receiptOpen()));
    let out = await page.evaluate(() => window.__out);
    check("P16c nothing printed, shared or opened, no print logged", out.length === 0 && printLogs.length === 0, JSON.stringify({ out, printLogs }));
    await page.locator(".bar-paid-receipt").click();
    await page.waitForTimeout(600);
    check("P16d Receipt (optional tap) → the receipt with print / WhatsApp", await receiptOpen());
    out = await page.evaluate(() => window.__out);
    check("P16e …still nothing printed until a print button is tapped", out.length === 0 && printLogs.length === 0, JSON.stringify({ out, printLogs }));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    check("P16f closing the receipt → back on the floor (no Paid card, no payment panel)", (await page.locator(".bar-paid-card").count()) === 0 && !(await receiptOpen())
      && (await page.getByRole("button", { name: /✓ Confirm/ }).count()) === 0 && new URL(page.url()).pathname === "/bar");
    await payTab("Bea");
    await page.locator(".bar-paid-next").click();
    await page.waitForTimeout(600);
    out = await page.evaluate(() => window.__out);
    check("P16g Next table → straight back to the floor; nothing printed or opened", (await page.locator(".bar-paid-card").count()) === 0 && !(await receiptOpen())
      && (await page.getByRole("button", { name: /✓ Confirm/ }).count()) === 0 && out.length === 0 && printLogs.length === 0, JSON.stringify({ out, printLogs }));
    check("P16h two bills → two POST /sales, nothing else", (st.pays || []).filter((x) => /^nt[67]$/.test(x.body.bar_tab_id)).length === 2, JSON.stringify((st.pays || []).map((x) => x.body.bar_tab_id)));
    check("P16 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }

  for (const P17 of ["P17N", "P17B", "P17T"]) if (want(P17) || want("P17")) {
    // P17 — INSTANT TAP (Peter 2026-11-28): every pay / send / serve button reacts ON THE TAP — disabled and
    // "⏳ Saving…" at once — and a double tap sends ONE request. Each write is answered after 1.5 s (a slow server).
    // The double tap = two clicks in the SAME instant (one script, no wait between), the case a frame-late lock misses.
    // One case per run (split): P17N = New Sale pay · P17B = the bar bill's pay · P17T = a table's Serve / Send round / Bill.
    const SLOW = 1500;
    const mkNamed = (id, name) => ({ id, name, status: "closed", location_id: BON, opened_at: new Date().toISOString(),
      figures: { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 } });
    const { ctx, page, st, errs } = await session(`${P17} instant tap — ${{ P17N: "New Sale pay", P17B: "bar bill pay", P17T: "table Serve / Send round / Bill" }[P17]}: locked on the tap, one request`,
      { named: { [BON]: [mkNamed("nt9", "Cid")] }, tableTab: true, slowWrites: SLOW });
    await settle(page, BON);
    // double-tap the button whose text matches `re`, then read the SAME button 100 ms later
    const doubleTap = async (re) => {
      const found = await page.evaluate((src) => {
        const r = new RegExp(src);
        const b = [...document.querySelectorAll("button")].filter((x) => r.test(x.textContent) && !x.disabled && x.offsetParent !== null).pop();
        if (!b) return false;
        window.__tapped = b; b.click(); b.click(); return true;
      }, re.source);
      await page.waitForTimeout(100);
      const after = await page.evaluate(() => { const b = window.__tapped; return b ? { text: b.textContent.trim(), disabled: b.disabled } : null; });
      return { found, after };
    };
    const writesTo = (re) => (st.writes || []).filter((p) => re.test(p)).length;
    const saving = (a) => !!a && a.disabled && /⏳ Saving…/.test(a.text);
    const waitWrites = async () => { await page.waitForTimeout(SLOW + 900); };

    let r;
    // a) New Sale's pay (Home cart → Take payment → ✓ Confirm)
    if (P17 === "P17N") {
    await tap(page, ["Bon Castel"]);
    await page.getByRole("button", { name: /^Take payment$/ }).click();
    await page.getByRole("button", { name: /✓ Confirm/ }).first().waitFor({ timeout: 15000 });
    r = await doubleTap(/✓ Confirm/);
    check("P17a New Sale ✓ Confirm: \"⏳ Saving…\" and disabled 100 ms after the tap", r.found && saving(r.after), JSON.stringify(r));
    await waitWrites();
    check("P17b …a double tap sent ONE sale", st.sales.length === 1, `POST /sales: ${st.sales.length}`);
    }

    // b) the bar bill's pay (Counter tabs → Take payment → ✓ Confirm)
    if (P17 === "P17B") {
    await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
    const row = page.locator("div", { has: page.getByText("Cid", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
    await row.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
    await page.getByRole("button", { name: /✓ Confirm/ }).first().waitFor({ timeout: 15000 });
    r = await doubleTap(/✓ Confirm/);
    check("P17c bar bill ✓ Confirm: \"⏳ Saving…\" and disabled 100 ms after the tap", r.found && saving(r.after), JSON.stringify(r));
    await waitWrites();
    check("P17d …a double tap paid the bill ONCE", (st.pays || []).filter((x) => x.body.bar_tab_id === "nt9").length === 1, `POST /sales (bar): ${(st.pays || []).length}`);
    }

    // c) a table: Serve the waiting round, Send a new round, Bill
    if (P17 === "P17T") {
    await page.locator(".bar-pill", { hasText: "T1" }).first().click();
    await page.getByRole("button", { name: /^Serve$/ }).first().waitFor({ timeout: 15000 });
    r = await doubleTap(/^Serve$/);
    check("P17e Serve: \"⏳ Saving…\" and disabled 100 ms after the tap", r.found && saving(r.after), JSON.stringify(r));
    await waitWrites();
    check("P17f …a double tap served ONCE", writesTo(/^\/bar\/rounds\/r1\/serve$/) === 1, JSON.stringify(st.writes));
    await page.locator(".bar-box", { hasText: "Bon Coca" }).first().click();
    await page.getByRole("button", { name: /^Send round/ }).first().waitFor({ timeout: 15000 });
    r = await doubleTap(/^Send round/);
    check("P17g Send round: \"⏳ Saving…\" and disabled 100 ms after the tap", r.found && saving(r.after), JSON.stringify(r));
    await waitWrites();
    check("P17h …a double tap sent ONE round", writesTo(/^\/bar\/tabs\/tt1\/rounds$/) === 1, JSON.stringify(st.writes));
    r = await doubleTap(/^Bill$/);
    check("P17i Bill: \"⏳ Saving…\" and disabled 100 ms after the tap", r.found && saving(r.after), JSON.stringify(r));
    await waitWrites();
    check("P17j …a double tap closed the tab ONCE", writesTo(/^\/bar\/tabs\/tt1\/close$/) === 1, JSON.stringify(st.writes));
    }
    check(`${P17} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }

  for (const P18 of ["P18L", "P18F", "P18A", "P18D", "P18V"]) if (want(P18) || want("P18")) {
    // P18 — JOB 3 PHASE 1 ORDERS, round 2 (Peter's test 2026-11-28):
    //   P18L the popover: under its button, does NOT push the page; closes on Esc / a tap outside / a second tap;
    //        badge 👑 gold; rows in words (EN), VIP first then oldest; 👑 on the VIP table's pill
    //   P18F the same rows in French
    //   P18A ages for people: 12 min · 2 h 5 min · 10 days (14 690 min), amber ≥ 10 / red ≥ 20, STALE tag ≥ 6 h
    //   P18D details = the bar's card (styled big buttons): Serve "Saving…" + ONE request, Cancel needs a reason, Open tab
    //   P18V the VIP toggle in Set up tables
    const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
    const line = (name, q, price) => ({ product_id: "bon1", quantity: q, unit_price: price, line_total: q * price, name, name_en: null, unit: "piece" });
    const AGES = P18 === "P18A" ? [12, 125, 14690] : [3, 25, 12];
    const orders = [
      { round_id: "r2", round_no: 1, version: 0, total: 3000, created_at: ago(AGES[0]), sent_by_name: "Boss Dozie", source: "staff", is_vip: true,
        tab: { id: "tb2", kind: "table", name: null, status: "open", waiter_name: "Boss Dozie", sale_version: null }, table: { id: "t2", label: "T2", zone: "Terrasse" }, lines: [line("tube 300/18", 2, 1500)] },
      { round_id: "r9", round_no: 2, version: 3, total: 600, created_at: ago(AGES[1]), sent_by_name: "Ada", source: "staff", is_vip: false,
        tab: { id: "nj", kind: "named", name: "Jo", status: "open", waiter_name: "Ada", sale_version: null }, table: null, lines: [line("Bon Coca", 1, 600)] },
      { round_id: "r1", round_no: 1, version: 0, total: 2000, created_at: ago(AGES[2]), sent_by_name: "Kusi", source: "staff", is_vip: false,
        tab: { id: "tb1", kind: "table", name: null, status: "open", waiter_name: "Kusi", sale_version: null }, table: { id: "t1", label: "T1", zone: "Salle" }, lines: [line("Bon Castel", 2, 1000)] },
    ];
    const { ctx, page, st, errs } = await session(`${P18} Orders — ${{ P18L: "popover + rows (EN)", P18F: "rows (FR)", P18A: "ages", P18D: "details: Serve / Cancel / Open tab", P18V: "VIP toggle" }[P18]}`,
      { orders, vip: ["t2"], slowWrites: 800, lang: P18 === "P18F" ? "fr" : "en" });
    await settle(page, BON);
    const ob = page.locator(".bar-orders-btn");   // the class: on the old build too (the id is new), so teeth fail on behaviour
    await page.waitForFunction(() => { const b = document.querySelector(".bar-orders-btn"); return b && b.getAttribute("data-count") === "3"; }, null, { timeout: 20000 }).catch(() => {});
    const pop = page.locator("#bar-orders-pop");
    const openList = async () => { await ob.click(); await page.locator(".bar-order-row").first().waitFor({ timeout: 15000 }); };
    const rowOf = (label) => page.locator(".bar-order-row", { hasText: label }).first();
    const rowsText = () => page.locator(".bar-order-row").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
    const fcfa = (s) => s.replace(/[  ]/g, " ");

    if (P18 === "P18L") {
      const txt = (await ob.innerText()).replace(/\s+/g, " ");
      check("P18a header: \"Orders\" + badge 3, gold 👑 (a VIP order waits)", /Orders/.test(txt) && /3/.test(txt) && (await ob.getAttribute("data-vip")) === "1" && /👑/.test(txt), txt);
      const before = await page.locator(".bar-row").boundingBox();
      await openList();
      const after = await page.locator(".bar-row").boundingBox();
      const b = await ob.boundingBox(), p = await pop.boundingBox();
      const pos = await pop.evaluate((e) => getComputedStyle(e).position);
      check("P18b a POPOVER: fixed, just under the button, and the page did not move", pos === "fixed" && p.y >= b.y + b.height && p.y <= b.y + b.height + 12
        && Math.abs(before.y - after.y) < 1 && p.x + p.width <= 1280, JSON.stringify({ pos, b, p, before: before.y, after: after.y }));
      const rows = (await rowsText()).map(fcfa);
      check("P18c rows in words, VIP first then oldest", rows.length === 3
        && /^👑 VIP · T2 Terrasse — Round 1: 2 × tube 300\/18 3[ ,.]?000 FCFA · sent by Boss Dozie · waiting 3 min$/.test(rows[0])
        && /^Jo \(counter\) — Round 2: 1 × Bon Coca 600 FCFA · sent by Ada · waiting 25 min$/.test(rows[1])
        && /^T1 Salle — Round 1: 2 × Bon Castel 2[ ,.]?000 FCFA · sent by Kusi · waiting 12 min$/.test(rows[2]), JSON.stringify(rows));
      const pill = (await page.locator(".bar-pill", { hasText: "T2" }).first().innerText()).replace(/\s+/g, " ");
      check("P18d the VIP table's pill carries 👑 (T1's does not)", /👑/.test(pill) && !/👑/.test(await page.locator(".bar-pill", { hasText: "T1" }).first().innerText()), pill);
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
      const esc = await pop.count();
      await openList(); await page.mouse.click(400, 600); await page.waitForTimeout(300);
      const outside = await pop.count();
      await openList(); await ob.click(); await page.waitForTimeout(300);
      const second = await pop.count();
      await openList(); await page.locator(".bar-order-row").first().click(); await page.waitForTimeout(300);
      const insideStays = await pop.count();
      check("P18e closes on Esc, on a tap outside, on a second tap of the button — a tap inside keeps it open", esc === 0 && outside === 0 && second === 0 && insideStays === 1,
        JSON.stringify({ esc, outside, second, insideStays }));
    }
    if (P18 === "P18F") {
      await openList();
      const rows = (await rowsText()).map(fcfa);
      const btn = (await ob.innerText()).replace(/\s+/g, " ");
      check("P18f FR: \"Commandes\" + rows in French words", /Commandes/.test(btn) && rows.length === 3
        && /^👑 VIP · T2 Terrasse — Tournée 1 : 2 × tube 300\/18 3[ ,.]?000 FCFA · envoyée par Boss Dozie · attend depuis 3 min$/.test(rows[0])
        && /^Jo \(comptoir\) — Tournée 2 : 1 × Bon Coca 600 FCFA · envoyée par Ada · attend depuis 25 min$/.test(rows[1]), JSON.stringify({ btn, rows }));
    }
    if (P18 === "P18A") {
      await openList();
      const rows = (await rowsText()).map(fcfa);
      const age = (i) => (rows[i].match(/waiting (.+?)(STALE)?$/) || [])[1];
      check("P18g ages for people: 12 min · 2 h 5 min · 10 days (was \"14690 min\")", age(0) === "12 min" && age(1) === "2 h 5 min" && /^10 days/.test(age(2)) && !rows.some((r) => /14690/.test(r)), JSON.stringify(rows));
      const st3 = await page.locator(".bar-order-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-stale")));
      const col = (label) => rowOf(label).locator(".bar-order-age").evaluate((e) => getComputedStyle(e).color);
      const [c12, c125] = [await col("T2"), await col("Jo")];
      check("P18h colours stay (12 min amber, 2 h red); the 10-day round carries a STALE tag, the others not", c12 === "rgb(251, 191, 36)" && c125 === "rgb(248, 113, 113)"
        && JSON.stringify(st3) === JSON.stringify(["0", "0", "1"]) && /STALE/.test(rows[2]) && !/STALE/.test(rows[0]), JSON.stringify({ c12, c125, st3 }));
      await rowOf("T1").click();
      const det = (await page.locator(".bar-order-details").innerText()).replace(/\s+/g, " ");
      check("P18i the stale order's details say so (STALE + serve it or cancel it)", /waiting 10 days/.test(det) && /STALE/.test(det) && /cancel it/.test(det), det.slice(0, 260));
    }
    if (P18 === "P18D") {
      await openList();
      await rowOf("T1").click();
      const det = page.locator(".bar-order-details");
      await det.waitFor({ timeout: 15000 });
      const dt = fcfa((await det.innerText()).replace(/\s+/g, " "));
      check("P18j details: table, round, sender, lines, total", /T1 Salle — Round 1/.test(dt) && /Sent by Kusi/.test(dt) && /2 × Bon Castel/.test(dt) && /Total 2[ ,.]?000 FCFA/.test(dt), dt.slice(0, 220));
      const look = await det.evaluate((d) => { const card = getComputedStyle(d); const sv = [...d.querySelectorAll("button")].find((b) => /Serve/.test(b.textContent));
        const cs = sv ? getComputedStyle(sv) : null; const r = sv ? sv.getBoundingClientRect() : null;
        return { cardBg: card.backgroundColor, radius: card.borderRadius, btnBg: cs && cs.backgroundColor, btnH: r && r.height, btnBorder: cs && cs.borderTopStyle, font: cs && cs.fontWeight }; });
      check("P18k styled like the bar: cream card, a big amber Serve button (≥ 44 px, bold, no raw border)", look.cardBg === "rgb(251, 243, 228)" && look.btnBg !== "rgba(0, 0, 0, 0)"
        && look.btnBg !== "rgb(239, 239, 239)" && look.btnH >= 44 && Number(look.font) >= 700 && look.btnBorder === "none", JSON.stringify(look));
      await det.getByRole("button", { name: /Serve$/ }).evaluate((b) => { b.click(); b.click(); });   // a same-instant double tap
      await page.waitForTimeout(100);
      const during = await det.evaluate((d) => [...d.querySelectorAll("button")].map((b) => ({ t: b.textContent.trim(), d: b.disabled })));
      check("P18l Serve: \"⏳ Saving…\" + disabled at once", during.some((b) => /⏳ Saving…/.test(b.t) && b.d), JSON.stringify(during));
      await page.waitForTimeout(1800);
      const serves = (st.bodies || []).filter((x) => x.p === "/bar/rounds/r1/serve");
      check("P18m …ONE POST /bar/rounds/r1/serve { version 0, sale_version null } (the table card's route)", serves.length === 1 && serves[0].body.version === 0 && serves[0].body.sale_version === null, JSON.stringify(serves));
      await page.locator(".bar-order-row").first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
      const left = await page.locator(".bar-order-row").count();
      check("P18n back on the list: 2 orders left; badge 2", left === 2 && (await ob.getAttribute("data-count")) === "2", `rows ${left} badge ${await ob.getAttribute("data-count")}`);
      await rowOf("Jo").click(); await det.waitFor({ timeout: 15000 });
      await det.getByRole("button", { name: /^Cancel round$/ }).click();
      const go = det.getByRole("button", { name: /^Cancel the round$/ });
      check("P18o Cancel asks for a reason first (button off while it is empty)", await go.isDisabled());
      await det.getByRole("textbox").fill("customer changed mind");
      await go.click(); await page.waitForTimeout(1800);
      const canc = (st.bodies || []).filter((x) => x.p === "/bar/rounds/r9/cancel");
      check("P18p …ONE POST /bar/rounds/r9/cancel { version 3, reason }", canc.length === 1 && canc[0].body.version === 3 && canc[0].body.reason === "customer changed mind", JSON.stringify(canc));
      await page.locator(".bar-order-row").first().waitFor({ timeout: 15000 });
      await rowOf("T2").click(); await det.waitFor({ timeout: 15000 });
      await det.getByRole("button", { name: /Open tab/ }).click();
      await page.waitForTimeout(800);
      const on = (await page.locator(".bar-pill.is-on").allInnerTexts()).join("|");
      check("P18q Open tab → the popover closes, T2's table is open", (await pop.count()) === 0 && /T2/.test(on), on);
      const barWrites = (st.bodies || []).filter((x) => /^\/bar\//.test(x.p)).map((x) => x.p);
      check("P18r no other bar write (exactly the serve + the cancel)", JSON.stringify(barWrites) === JSON.stringify(["/bar/rounds/r1/serve", "/bar/rounds/r9/cancel"]), JSON.stringify(barWrites));
    }
    if (P18 === "P18V") {
      await page.getByRole("button", { name: /Set up tables/ }).first().click();
      const t3 = page.locator('[data-vip-table="T3"]'), t2 = page.locator('[data-vip-table="T2"]');
      await t3.waitFor({ timeout: 15000 });
      check("P18s Set up tables lists VIP buttons; T2 shows 👑 VIP (on), T3 off", (await t2.getAttribute("aria-pressed")) === "true" && /👑/.test(await t2.innerText()) && (await t3.getAttribute("aria-pressed")) === "false");
      await t3.click(); await page.waitForTimeout(1500);
      const p = (st.bodies || []).filter((x) => x.m === "PATCH" && /^\/bar\//.test(x.p));   // not the app's /auth/language
      check("P18t tap T3 → ONE PATCH /bar/tables/t3 { is_vip: true }", p.length === 1 && p[0].p === "/bar/tables/t3" && p[0].body.is_vip === true, JSON.stringify(p));
    }
    check(`${P18} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }

  for (const P20 of ["P20M", "P20O", "P20F"]) if (want(P20) || want("P20")) {
    // P20 — JOB 3 PHASE 2 "FINISHED TODAY" (Peter 2026-11-28), the Home quick-sell grid at Bonaberri:
    //   P20M Water has no stock (server) → grey "Finished today", a tap opens its card (no "Order anyway" without the
    //        oversell permission) and adds NOTHING; long-press Castel → ONE POST …/finished, grey at once, Undo toast,
    //        no Castel in the cart; Undo → ONE restore; ⋯ on Guinness → "Finished today" → grey; tap → "Back on the menu"
    //   P20O with the permission: Castel marked by Ada → its card names Ada + the time; "Order anyway" adds it
    //   P20F the same words in French
    const fin = P20 === "P20O" ? { ready: true, can_order: true, manual: [{ product_id: "bon1", set_by_name: "Ada", set_at: "2026-11-28T13:02:00Z" }], stock: ["bon4"] }
      : { ready: true, can_order: false, manual: [], stock: ["bon4"] };
    const { ctx, page, st, errs } = await session(`${P20} Finished today — ${{ P20M: "mark / undo / ⋯ / restore, no permission", P20O: "order anyway (permission)", P20F: "French" }[P20]}`,
      { finished: fin, slowWrites: 400, lang: P20 === "P20F" ? "fr" : "en" });
    await settle(page, BON, 600);
    const box = (name) => page.locator(".bar-box", { hasText: name }).first();
    const finOf = (name) => box(name).getAttribute("data-finished");
    const cartHas = (name) => page.evaluate((n) => { const c = document.querySelector(".bar-cart"); return !!c && c.innerText.includes(n); }, name);
    const finWrites = () => (st.finWrites || []).map((x) => x.p + (x.body && x.body.product_id ? `:${x.body.product_id}` : ""));
    await page.waitForFunction(() => document.querySelector('.bar-box[data-finished]') || document.querySelector(".bar-box"), null, { timeout: 15000 });
    await page.waitForTimeout(800);

    if (P20 === "P20M") {
      const w = (await box("Bon Water").innerText()).replace(/\s+/g, " ");
      const look = await box("Bon Water").evaluate((b) => getComputedStyle(b).filter);
      check("P20a no stock (server) → Water grey + \"Finished today\" instead of the price", (await finOf("Bon Water")) === "stock" && /Finished today/.test(w) && !/FCFA/.test(w) && /grayscale/.test(look), `${w} | ${look}`);
      await box("Bon Water").click(); await page.waitForTimeout(300);
      const card = page.locator(".bar-fin-card");
      const ct = (await card.innerText()).replace(/\s+/g, " ");
      const btns = await card.locator("button").allInnerTexts();
      check("P20b tap the grey Water → its card: \"No stock left … comes back when stock arrives\", ask the boss; buttons = Close ONLY (no \"Finished today\", no \"Order anyway\")",
        /No stock left/.test(ct) && /comes back by itself when stock arrives/.test(ct) && /ask the boss/.test(ct) && JSON.stringify(btns.map((b) => b.trim())) === JSON.stringify(["Close"]), JSON.stringify({ ct, btns }));
      await page.keyboard.press("Escape"); await page.waitForTimeout(200);
      check("P20c …Esc closes it and NOTHING was added to the cart", (await card.count()) === 0 && !(await cartHas("Bon Water")));
      const b = await box("Bon Castel").boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
      await page.waitForTimeout(150);
      const atOnce = await finOf("Bon Castel");
      const toast = page.locator(".bar-undo-toast");
      const tt = (await toast.innerText().catch(() => "")).replace(/\s+/g, " ");
      check("P20d long-press Castel → grey at once + toast \"Bon Castel — finished today · Undo\"", atOnce === "manual" && /Bon Castel — finished today/.test(tt) && /Undo/.test(tt), `${atOnce} | ${tt}`);
      await page.waitForTimeout(700);
      check("P20e …ONE POST /bar/BON/finished { product_id: bon1 }; Castel NOT added to the cart (the press is not a tap)",
        JSON.stringify(finWrites()) === JSON.stringify([`/bar/${BON}/finished:bon1`]) && !(await cartHas("Bon Castel")), JSON.stringify(finWrites()));
      await toast.getByRole("button", { name: "Undo" }).click(); await page.waitForTimeout(900);
      check("P20f Undo → ONE POST …/finished/bon1/restore; Castel back to normal (price shown)", finWrites()[1] === `/bar/${BON}/finished/bon1/restore` && finWrites().length === 2
        && (await finOf("Bon Castel")) === null && /FCFA/.test(await box("Bon Castel").innerText()), JSON.stringify(finWrites()));
      await page.locator(".bar-box-cell", { hasText: "Bon Guinness" }).locator(".bar-box-more").click(); await page.waitForTimeout(200);
      await page.locator(".bar-fin-card").getByRole("button", { name: /Finished today/ }).click(); await page.waitForTimeout(900);
      check("P20g the visible ⋯ → \"Finished today\" → Guinness grey; ONE more POST", (await finOf("Bon Guinness")) === "manual" && finWrites()[2] === `/bar/${BON}/finished:bon2`, JSON.stringify(finWrites()));
      await page.waitForTimeout(5200);   // the toast's 5 s go by
      await box("Bon Guinness").click(); await page.waitForTimeout(300);
      const gt = (await page.locator(".bar-fin-card").innerText()).replace(/\s+/g, " ");
      check("P20h tap the grey Guinness → \"marked by Boss Dozie\", next shift, \"Back on the menu\"", /marked by Boss Dozie/.test(gt) && /next shift/.test(gt) && /Back on the menu/.test(gt) && !(await cartHas("Bon Guinness")), gt);
      await page.locator(".bar-fin-card").getByRole("button", { name: /Back on the menu/ }).click(); await page.waitForTimeout(900);
      check("P20i Back on the menu → ONE restore; Guinness normal; a tap now adds it", finWrites()[3] === `/bar/${BON}/finished/bon2/restore` && finWrites().length === 4
        && (await finOf("Bon Guinness")) === null, JSON.stringify(finWrites()));
      await box("Bon Guinness").click(); await page.waitForTimeout(500);
      check("P20j …and the normal tap still sells (Guinness in the cart)", await cartHas("Bon Guinness"));
    }
    if (P20 === "P20O") {
      check("P20k marked by Ada (server) → Castel grey", (await finOf("Bon Castel")) === "manual");
      await box("Bon Castel").click(); await page.waitForTimeout(300);
      const ct = (await page.locator(".bar-fin-card").innerText()).replace(/\s+/g, " ");
      check("P20l its card: \"marked by Ada · 14:02\" (shop time) + \"Order anyway\" (oversell permission)", /marked by Ada · 14:02/.test(ct) && /Order anyway/.test(ct) && !/ask the boss/.test(ct), ct);
      await page.locator(".bar-fin-card").getByRole("button", { name: "Order anyway" }).click(); await page.waitForTimeout(600);
      check("P20m Order anyway → Castel in the cart; no finished write", (await cartHas("Bon Castel")) && finWrites().length === 0, JSON.stringify(finWrites()));
      await box("Bon Water").click(); await page.waitForTimeout(300);
      const wb = (await page.locator(".bar-fin-card button").allInnerTexts()).map((b) => b.trim());
      check("P20o the owner's NO-STOCK card: \"Order anyway\" + \"Close\" only (no yellow \"Finished today\")", JSON.stringify(wb) === JSON.stringify(["Order anyway", "Close"]), JSON.stringify(wb));
    }
    if (P20 === "P20F") {
      const w = (await box("Bon Water").innerText()).replace(/\s+/g, " ");
      await box("Bon Water").click(); await page.waitForTimeout(300);
      const ct = (await page.locator(".bar-fin-card").innerText()).replace(/\s+/g, " ");
      const fb = (await page.locator(".bar-fin-card button").allInnerTexts()).map((b) => b.trim());
      check("P20n FR: \"Fini aujourd'hui\" on the box; card \"Plus de stock … revient tout seul\" + \"demandez au patron\"; only \"Fermer\"", /Fini aujourd'hui/.test(w) && /Plus de stock/.test(ct)
        && /revient tout seul/.test(ct) && /demandez au patron/.test(ct) && JSON.stringify(fb) === JSON.stringify(["Fermer"]), `${w} | ${ct} | ${JSON.stringify(fb)}`);
    }
    check(`${P20} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }


  for (const P21 of ["P21A", "P21T", "P21L"]) if (want(P21) || want("P21")) {
    // P21 — Phase 2 extras (Peter 2026-11-28):
    //   P21A Home "All items" (the POS rows): Water (no stock) grey + "Finished today", a tap → its card, nothing added;
    //        long-press the Castel ROW → ONE mark, grey; ⋯ on the Guinness row → its card → "Finished today" → grey
    //   P21T a table's "All items" search: the same grey + "Finished today", the ⋯, a grey one tapped → card, no draft line
    //   P21L header "⛔ Finished today (2)" → a dropdown: Castel "marked by Ada · 14:02" + "Back on the menu" (ONE restore,
    //        count → 1), Water "No stock — comes back when stock arrives" (no button); Esc closes it
    const fin = P21 === "P21L" ? { ready: true, can_order: false, manual: [{ product_id: "bon1", set_by_name: "Ada", set_at: "2026-11-28T13:02:00Z" }], stock: ["bon4"] }
      : { ready: true, can_order: false, manual: [], stock: ["bon4"] };
    const { ctx, page, st, errs } = await session(`${P21} Finished today — ${{ P21A: "Home All items rows", P21T: "table All items search", P21L: "header list" }[P21]}`,
      { finished: fin, slowWrites: 400, tableTab: P21 === "P21T" });
    await settle(page, BON, 600);
    const finWrites = () => (st.finWrites || []).map((x) => x.p + (x.body && x.body.product_id ? `:${x.body.product_id}` : ""));
    const cartHas = (name) => page.evaluate((n) => { const c = document.querySelector(".bar-cart"); return !!c && c.innerText.includes(n); }, name);
    const longPress = async (loc) => { const b = await loc.boundingBox(); await page.mouse.move(b.x + 20, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up(); await page.waitForTimeout(150); };
    if (P21 === "P21A") {
      await page.getByRole("button", { name: /^All items$/ }).first().click();
      const search = page.getByPlaceholder(/Search by name/);
      await search.waitFor({ timeout: 15000 }); await search.fill("Bon"); await page.waitForTimeout(800);
      const row = (name) => page.locator('[data-product]:not(.bar-box):not(button)', { hasText: name }).first();
      const wt = (await row("Bon Water").innerText()).replace(/\s+/g, " ");
      check("P21a Home All items: Water row grey + \"Finished today\" instead of its price", (await row("Bon Water").getAttribute("data-finished")) === "stock" && /Finished today/.test(wt) && !/FCFA/.test(wt), wt);
      await row("Bon Water").click(); await page.waitForTimeout(300);
      const ct = (await page.locator(".bar-fin-card").innerText()).replace(/\s+/g, " ");
      await page.keyboard.press("Escape"); await page.waitForTimeout(200);
      check("P21b …tap → its card (no stock, ask the boss); nothing added", /No stock left/.test(ct) && /ask the boss/.test(ct) && !(await cartHas("Bon Water")), ct);
      await longPress(row("Bon Castel")); await page.waitForTimeout(700);
      check("P21c long-press the Castel ROW → ONE mark, grey; not added", JSON.stringify(finWrites()) === JSON.stringify([`/bar/${BON}/finished:bon1`])
        && (await row("Bon Castel").getAttribute("data-finished")) === "manual" && !(await cartHas("Bon Castel")), JSON.stringify(finWrites()));
      await row("Bon Guinness").locator(".bar-row-more").click(); await page.waitForTimeout(200);
      await page.locator(".bar-fin-card").getByRole("button", { name: /Finished today/ }).click(); await page.waitForTimeout(900);
      check("P21d ⋯ on the Guinness row → \"Finished today\" → grey; ONE more mark", finWrites()[1] === `/bar/${BON}/finished:bon2` && (await row("Bon Guinness").getAttribute("data-finished")) === "manual", JSON.stringify(finWrites()));
      await row("Bon Coca").click(); await page.waitForTimeout(500);
      check("P21e an unfinished row still adds on a tap (Coca in the cart)", await cartHas("Bon Coca"));
    }
    if (P21 === "P21T") {
      await page.locator(".bar-pill", { hasText: "T1" }).first().click();
      await page.getByRole("button", { name: /^All items$/ }).first().click();
      const search = page.getByPlaceholder(/Find a product/);
      await search.waitFor({ timeout: 15000 }); await search.fill("Bon"); await page.waitForTimeout(1000);
      const tb = (name) => page.locator("button[data-product]:not(.bar-box)", { hasText: name }).first();
      const wt = (await tb("Bon Water").innerText()).replace(/\s+/g, " ");
      check("P21f table All items: Water grey + \"Finished today\"; ⋯ next to each result", (await tb("Bon Water").getAttribute("data-finished")) === "stock" && /Finished today/.test(wt)
        && (await page.locator(".bar-row-more").count()) >= 2, wt);
      await tb("Bon Water").click(); await page.waitForTimeout(300);
      const btns = (await page.locator(".bar-fin-card button").allInnerTexts()).map((b) => b.trim());
      await page.keyboard.press("Escape"); await page.waitForTimeout(200);
      const draftHas = await page.evaluate(() => { const c = document.querySelector(".bar-side-card"); return !!c && /Bon Water/.test(c.innerText); });
      check("P21g …tap → the card (Close only — no permission); no Water line in the round", JSON.stringify(btns) === JSON.stringify(["Close"]) && !draftHas, JSON.stringify({ btns, draftHas }));
    }
    if (P21 === "P21L") {
      const fb = page.locator("#bar-finished-btn");
      await page.waitForFunction(() => { const b = document.querySelector("#bar-finished-btn"); return b && b.getAttribute("data-count") === "2"; }, null, { timeout: 20000 }).catch(() => {});
      check("P21h header \"⛔ Finished today (2)\"", (await fb.getAttribute("data-count")) === "2" && /Finished today/.test(await fb.innerText()), await fb.innerText());
      const before = await page.locator(".bar-row").boundingBox();
      await fb.click(); await page.locator("#bar-finished-pop .bar-finished-row").first().waitFor({ timeout: 15000 });
      const rows = (await page.locator("#bar-finished-pop .bar-finished-row").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
      const pos = await page.locator("#bar-finished-pop").evaluate((e) => getComputedStyle(e).position);
      const after = await page.locator(".bar-row").boundingBox();
      check("P21i the dropdown (fixed, page does not move): Castel \"marked by Ada · 14:02\" + Back on the menu; Water \"No stock — comes back when stock arrives\" (no button)",
        pos === "fixed" && Math.abs(before.y - after.y) < 1 && rows.length === 2 && /^Bon Castel marked by Ada · 14:02 ↩ Back on the menu$/.test(rows[0])
        && /^Bon Water No stock — comes back when stock arrives$/.test(rows[1]), JSON.stringify(rows));
      await page.locator('#bar-finished-pop [data-kind="manual"] button').click(); await page.waitForTimeout(1200);
      check("P21j Back on the menu → ONE restore; count 1; Castel no longer grey", JSON.stringify(finWrites()) === JSON.stringify([`/bar/${BON}/finished/bon1/restore`])
        && (await fb.getAttribute("data-count")) === "1" && (await page.locator(".bar-box", { hasText: "Bon Castel" }).first().getAttribute("data-finished")) === null, JSON.stringify(finWrites()));
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
      check("P21k Esc closes the dropdown", (await page.locator("#bar-finished-pop").count()) === 0);
    }
    check(`${P21} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }

  if (want("P19")) {
    // P19 — BAR OPENS ON THE FLOOR (Peter's test 2026-11-28: the bar came up in the POS payment step). The Home cart
    // was saved with an earlier payment step's choices (payMode / paidAmt). It must come back on the floor with
    // "Take payment" — never in the payment step — after: first open, Take payment → ☰ → Bar Mode, a reload, a branch
    // switch, the Cash screen and back. The payment step opens only on a tap of Take payment.
    const L1 = PRODUCTS[BON][0];
    const saved = [{ lineId: "L-p19", product_id: L1.id, name: L1.name, unit: "piece", quantity: 1, unit_price: L1.sell_price, original_price: L1.sell_price,
      sell_price: L1.sell_price, cost_price: 0, barLoc: BON }];
    const { ctx, page, errs } = await session("P19 the bar opens on the floor — never in the payment step",
      { drafts: { [`${BON}::bar`]: saved }, draftExtra: { payMode: "paid", paidAmt: String(L1.sell_price) } });
    await settle(page, BON, 600);
    const state = () => page.evaluate(() => {
      const btns = [...document.querySelectorAll("button")].map((b) => b.textContent.trim());
      return { pay: btns.some((t) => /✓ Confirm/.test(t)) || /Full Payment/.test(document.body.innerText), take: btns.some((t) => t === "Take payment"),
        cart: !!document.querySelector(".bar-cart") && document.querySelector(".bar-cart").innerText.includes("Bon Castel"), grid: !!document.querySelector(".bar-box"),
        bill: !!document.querySelector(".bar-bill-body") };
    });
    let s = await state();
    check("P19a first open: floor + quick sell + the saved cart, Take payment — NOT the payment step", s.grid && s.cart && s.take && !s.pay && !s.bill, JSON.stringify(s));
    await page.getByRole("button", { name: /^Take payment$/ }).click(); await page.waitForTimeout(600);
    s = await state();
    check("P19b the payment step opens on a tap of Take payment", s.pay, JSON.stringify(s));
    const fresh = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => /Full Payment|Partial|Credit/.test(b.textContent)).map((b) => ({ t: b.textContent.trim(), on: b.getAttribute("aria-pressed") })));
    await page.locator(".bar-menu-btn").click(); await page.waitForTimeout(400);
    await page.getByRole("button", { name: /^Bar Mode$/ }).first().click(); await page.waitForTimeout(800);
    s = await state();
    check("P19c ☰ → Bar Mode while the payment step is open → back on the floor, Take payment (no payment step)", s.grid && s.take && !s.pay && s.cart, JSON.stringify(s));
    await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForSelector(".bar-box", { timeout: 60000 }); await settle(page, BON, 600);
    s = await state();
    check("P19d after a reload: floor + Take payment", s.grid && s.take && !s.pay, JSON.stringify(s));
    await select(page, BEP); await settle(page, BEP, 300); await select(page, BON); await settle(page, BON, 600);
    s = await state();
    check("P19e after a branch switch and back: floor + Take payment", s.grid && s.take && !s.pay && s.cart, JSON.stringify(s));
    await page.goto(`${BASE}/shifts`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(1500);
    await page.goto(`${BASE}/bar`, { waitUntil: "domcontentloaded" }); await page.waitForSelector(".bar-box", { timeout: 60000 }); await settle(page, BON, 600);
    s = await state();
    check("P19f back from the Cash screen: floor + Take payment", s.grid && s.take && !s.pay && s.cart, JSON.stringify(s));
    check("P19 no page errors", !errs.length, errs.slice(0, 2).join(" | "));
    void fresh;
    await ctx.close();
  }
  for (const P22 of ["P22T", "P22N", "P22B", "P22S", "P22R"]) if (want(P22) || want("P22")) {
    // P22 — JOB 3 PHASE 3 VIP PRICES (Peter 2026-11-29). Castel (bon1) has a VIP price 1 800 (normal 1 000); Guinness none.
    //   P22T a VIP table's card: Castel box "👑 1 800", Guinness "1 500" (no 👑); tap Castel → draft "👑 Bon Castel" · Send
    //        round · 1 800; the round sent carries ONLY product + quantity (the server prices it, never the device)
    //   P22N a NORMAL table: Castel "1 000", no 👑; Send round · 1 000
    //   P22B the bill: the VIP line shows "👑 VIP", the other not; POST /sales sends it price_tier bar_vip at 1 800 and
    //        Guinness walk_in; the receipt says "VIP · Bon Castel"
    //   P22B also: the LEFT "Bill — Ama" card shows "👑 VIP" on the Castel line only (Peter 2026-11-29)
    //   P22R Print bill (unpaid): the printed bill says "VIP · Bon Castel" (and Guinness without)
    //   P22S Set up tables with a VIP table → "👑 Products without a VIP price (2)" → opens the list (Guinness, Coca)
    const VIPP = { bon1: 1800 };
    const mkN = (id, name) => ({ id, name, status: "closed", location_id: BON, opened_at: new Date().toISOString(),
      figures: { ordered: 3300, served: 3300, waiting: 0, paid: 0, balance_due: 3300, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 } });
    const opts = { P22T: { tableTab: true, vip: ["t1"], vipPrice: VIPP }, P22N: { tableTab: true, vipPrice: VIPP },
      P22B: { named: { [BON]: [mkN("nt6", "Ama")] }, vipPrice: VIPP,
        billLines: [{ product_id: "bon1", quantity: 1, unit_price: 1800, name: "Bon Castel", price_tier: "bar_vip" }, { product_id: "bon2", quantity: 1, unit_price: 1500, name: "Bon Guinness", price_tier: "walk_in" }] },
      P22R: null,
      P22S: { vip: ["t2"], vipPrice: VIPP, vipMissing: { ready: true, vip_tables: 1, products: [{ id: "bon2", name: "Bon Guinness" }, { id: "bon3", name: "Bon Coca" }] } } }[P22];
    const o2 = P22 === "P22R" ? { named: { [BON]: [mkN("nt6", "Ama")] }, vipPrice: VIPP,
      billLines: [{ product_id: "bon1", quantity: 1, unit_price: 1800, name: "Bon Castel", price_tier: "bar_vip" }, { product_id: "bon2", quantity: 1, unit_price: 1500, name: "Bon Guinness", price_tier: "walk_in" }] } : opts;
    const { ctx, page, st, errs } = await session(`${P22} VIP prices — ${{ P22T: "VIP table card", P22N: "normal table card", P22B: "bill + receipt", P22S: "boss list", P22R: "print bill" }[P22]}`, o2);
    await settle(page, BON, 600);
    const num = (t) => t.replace(/[\s\u00a0\u202f,.]/g, "");
    if (P22 === "P22T" || P22 === "P22N") {
      const vip = P22 === "P22T";
      await page.locator(".bar-pill", { hasText: "T1" }).first().click(); await page.waitForTimeout(900);
      const box = (name) => page.locator(".bar-side-card .bar-box, .bar-box", { hasText: name }).last();
      const cb = (await box("Bon Castel").innerText()).replace(/\s+/g, " "), gb = (await box("Bon Guinness").innerText()).replace(/\s+/g, " ");
      check(`${P22}a ${vip ? "VIP" : "normal"} table: Castel box ${vip ? "👑 1 800" : "1 000, no 👑"}; Guinness 1 500, no 👑`,
        (vip ? /👑/.test(cb) && num(cb).includes("1800") : !/👑/.test(cb) && num(cb).includes("1000") && !num(cb).includes("1800")) && !/👑/.test(gb) && num(gb).includes("1500"), `${cb} | ${gb}`);
      await box("Bon Castel").click(); await page.waitForTimeout(500);
      const card = (await page.locator(".bar-side-card").innerText()).replace(/\s+/g, " ");
      const send = page.locator("button.bar-cmain", { hasText: /Send round/ });
      const st1 = (await send.innerText()).replace(/\s+/g, " ");
      check(`${P22}b tap Castel → draft ${vip ? "\"👑 Bon Castel\" · Send round · 1 800" : "\"Bon Castel\" (no 👑) · Send round · 1 000"}`,
        (vip ? /👑 Bon Castel/.test(card) && num(st1).includes("1800") : !/👑 Bon Castel/.test(card) && num(st1).includes("1000")), `${st1} || ${card.slice(0, 200)}`);
      await send.click(); await page.waitForTimeout(1200);
      const rb = (st.rounds || []).map((x) => x.body);
      check(`${P22}c ONE round sent: items = [{ product_id bon1, quantity 1 }] only — no price from the device`, rb.length === 1
        && JSON.stringify(rb[0].items) === JSON.stringify([{ product_id: "bon1", quantity: 1 }]), JSON.stringify(rb));
    }
    if (P22 === "P22B") {
      await page.evaluate(() => { window.__out = []; window.print = () => window.__out.push("print"); window.open = () => null; });
      await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
      const row = page.locator("div", { has: page.getByText("Ama", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
      await row.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
      await page.locator(".bill-line").first().waitFor({ timeout: 15000 });
      const lines = await page.locator(".bill-line").evaluateAll((els) => els.map((e) => ({ vip: e.getAttribute("data-vip"), t: e.innerText.replace(/\s+/g, " ") })));
      check("P22Ba the bill: Castel line \"👑 VIP\", Guinness without", lines.length === 2 && lines.some((l) => l.vip === "1" && /👑 VIP/.test(l.t) && /Bon Castel/.test(l.t))
        && lines.some((l) => !l.vip && !/VIP/.test(l.t) && /Bon Guinness/.test(l.t)), JSON.stringify(lines));
      const left = await page.locator(".bar-bill-row").evaluateAll((els) => els.map((e) => ({ vip: e.getAttribute("data-vip"), t: e.innerText.replace(/\s+/g, " ") })));
      check("P22Bd the LEFT Bill card: Castel \"👑 VIP\", Guinness without", left.length === 2 && left.some((l) => l.vip === "1" && /👑 VIP/.test(l.t) && /Bon Castel/.test(l.t))
        && left.some((l) => !l.vip && !/VIP/.test(l.t) && /Bon Guinness/.test(l.t)), JSON.stringify(left));
      const n0 = (st.pays || []).length;
      await page.getByRole("button", { name: /✓ Confirm/ }).first().click({ timeout: 15000 });
      for (let i = 0; i < 40 && (st.pays || []).length === n0; i++) await page.waitForTimeout(150);
      const items = ((st.pays || [])[n0] || {}).body?.items || [];
      const c = items.find((i) => i.product_id === "bon1") || {}, g = items.find((i) => i.product_id === "bon2") || {};
      check("P22Bb POST /sales: Castel price_tier bar_vip at 1 800, Guinness walk_in at 1 500", c.price_tier === "bar_vip" && Number(c.unit_price) === 1800
        && g.price_tier === "walk_in" && Number(g.unit_price) === 1500, JSON.stringify(items));
      await page.locator(".bar-paid-card").waitFor({ timeout: 15000 }).catch(() => {});
      await page.locator(".bar-paid-receipt").click(); await page.waitForTimeout(900);
      const rt = await page.evaluate(() => document.body.innerText);
      check("P22Bc the receipt says \"VIP · Bon Castel\" (and Guinness without VIP)", /VIP · Bon Castel/.test(rt) && !/VIP · Bon Guinness/.test(rt), rt.slice(0, 300).replace(/\s+/g, " "));
    }
    if (P22 === "P22R") {
      await page.evaluate(() => { window.print = () => {}; window.open = () => null; });
      await page.getByRole("button", { name: /Counter tabs|Tabs/ }).first().click();
      const row = page.locator("div", { has: page.getByText("Ama", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Take payment" }) }).last();
      await row.getByRole("button", { name: "Take payment" }).click({ timeout: 15000 });
      await page.locator(".bar-bill-row").first().waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: /^Print bill$/ }).first().click({ timeout: 15000 }); await page.waitForTimeout(900);
      const rt = await page.evaluate(() => document.body.innerText);
      check("P22Ra Print bill → the printed bill says \"VIP · Bon Castel\" (Guinness without)", /VIP · Bon Castel/.test(rt) && !/VIP · Bon Guinness/.test(rt), rt.slice(-600).replace(/\s+/g, " "));
    }
    if (P22 === "P22S") {
      await page.getByRole("button", { name: /Set up tables/ }).first().click();
      const vm = page.locator(".bar-vip-missing");
      await vm.waitFor({ timeout: 15000 });
      const bt = (await vm.locator("button").first().innerText()).replace(/\s+/g, " ");
      check("P22Sa a bar with a VIP table → \"👑 Products without a VIP price (2)\"", /Products without a VIP price \(2\)/.test(bt) && (await vm.getAttribute("data-count")) === "2", bt);
      await vm.locator("button").first().click(); await page.waitForTimeout(400);
      const items = await vm.locator("li").allInnerTexts();
      check("P22Sb tap → the list: Guinness, Coca + where to set it", JSON.stringify(items) === JSON.stringify(["Bon Guinness", "Bon Coca"]) && /VIP price \(bar\)/.test(await vm.innerText()), JSON.stringify(items));
    }
    check(`${P22} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // P23 (JOB 3 PHASE 4a) — the STAFF side of QR self-order, on the deployed bundle:
  //   P23O Orders: the badge counts guest requests; "📱 Requested · QR" rows on top, VIP first; Accept → POST accept with
  //        NO body fields (the server prices); Decline → a reason is required, the quick "Sold out" sends { reason }
  //   P23F floor: a guest table says "📱 … Guest"; its card says a guest phone holds it; End visit → POST end; marker gone
  //   P23S Set up: self-order OFF → ON (PATCH { enabled: true }) → Send straight to the bar (PATCH { mode }) → 45 / 5 min
  //        (PATCH { idle_min, confirm_min }) → QR sheet: one QR per table, each an image → New codes (POST new-code)
  //   P23X a server without the migration → "not switched on on this server yet", no buttons
  //   P23P (4a follow-up, Peter 2026-11-30) Orders popover: "⏸ Pause QR orders" → POST …/self-order/pause { paused: true } →
  //        "QR orders paused · Paused by Ada · hh:mm" + what guests see; the waiting request stays; "▶ Resume" → { paused: false }.
  //        P23O (no self_order in the answer) shows NO toggle.
  for (const P23 of ["P23O", "P23F", "P23S", "P23X", "P23P"]) if (want(P23) || want("P23")) {
    const now = Date.now(), iso = (m) => new Date(now - m * 60000).toISOString();
    const RQ = [{ id: "rqv", source: "qr", created_at: iso(2), visit_id: "gv2", table: { id: "t3", label: "T3" }, is_vip: true, lines: [{ product_id: "bon1", quantity: 2, name: "Bon Castel" }] },
      { id: "rq1", source: "qr", created_at: iso(6), visit_id: "gv1", table: { id: "t2", label: "T2" }, is_vip: false, lines: [{ product_id: "bon2", quantity: 1, name: "Bon Guinness" }] }];
    const SO = { enabled: false, mode: "approve", code: null, idle_min: 30, confirm_min: 5, path: null };
    const opts = { P23O: { orders: [], requests: RQ }, P23F: { guest: { t2: { visit_id: "gv1", since: iso(12), source: "qr" } } },
      P23S: { so: SO }, P23X: { so: "not_ready" }, P23P: { orders: [], requests: [RQ[1]], soPause: { paused: false, paused_at: null, paused_by_name: null } } }[P23];
    const { ctx, page, st, errs } = await session(`${P23} self-order staff — ${{ P23O: "Orders requests", P23F: "floor guest", P23S: "settings + QR", P23X: "no migration", P23P: "pause QR orders" }[P23]}`, opts);
    const dialogs = [];
    page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
    await settle(page, BON, 600);
    const W = (m) => (st.soWrites || []).filter(m);
    if (P23 === "P23O") {
      const b = page.locator("#bar-orders-btn");
      await page.waitForFunction(() => document.querySelector("#bar-orders-btn")?.getAttribute("data-requests") === "2", null, { timeout: 20000 }).catch(() => {});
      check("P23Oa the Orders badge counts the 2 guest requests (no rounds waiting)", (await b.getAttribute("data-count")) === "2" && (await b.getAttribute("data-requests")) === "2", await b.getAttribute("data-count"));
      await b.click(); await page.locator(".bar-request-row").first().waitFor({ timeout: 15000 });
      const rows = await page.locator(".bar-request-row").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-request"), vip: e.getAttribute("data-vip"), t: e.innerText.replace(/\s+/g, " ") })));
      check("P23Ob0 no self_order in the answer → NO pause toggle", (await page.locator(".bar-so-pause").count()) === 0, String(await page.locator(".bar-so-pause").count()));
      check("P23Ob two \"📱 Requested · QR\" rows, the VIP table first, lines named, \"nothing reserved yet\"", rows.length === 2 && rows[0].id === "rqv" && rows[0].vip === "1"
        && rows.every((r) => /📱 Requested · QR/.test(r.t) && /nothing reserved yet/.test(r.t)) && /2 × Bon Castel/.test(rows[0].t) && /T2: 1 × Bon Guinness/.test(rows[1].t), JSON.stringify(rows));
      await page.locator('.bar-request-row[data-request="rqv"] .brq-accept').click(); await page.waitForTimeout(900);
      const acc = W((w) => /\/accept$/.test(w.p));
      check("P23Oc Accept → ONE POST /bar/guest-requests/rqv/accept with an empty body (no price, no lines from the device)", acc.length === 1
        && acc[0].p === "/bar/guest-requests/rqv/accept" && JSON.stringify(acc[0].body) === "{}", JSON.stringify(acc));
      await page.locator('.bar-request-row[data-request="rq1"] .brq-decline').click({ timeout: 15000 });
      const sub = page.locator('.bar-request-row[data-request="rq1"] button[type="submit"]');
      const disabled0 = await sub.isDisabled();
      await page.locator('.bar-request-row[data-request="rq1"] .brq-quick', { hasText: "Sold out" }).click();
      await sub.click(); await page.waitForTimeout(900);
      const dec = W((w) => /\/decline$/.test(w.p));
      check("P23Od Decline: Send is disabled with no reason; \"Sold out\" → POST decline { reason: \"Sold out\" }", disabled0 === true && dec.length === 1
        && dec[0].p === "/bar/guest-requests/rq1/decline" && JSON.stringify(dec[0].body) === JSON.stringify({ reason: "Sold out" }), JSON.stringify(dec));
      await page.waitForTimeout(600);
      check("P23Oe both answered → no request row left, \"No order is waiting.\"", (await page.locator(".bar-request-row").count()) === 0
        && /No order is waiting/.test(await page.locator("#bar-orders-pop").innerText()), String(await page.locator(".bar-request-row").count()));
    }
    if (P23 === "P23F") {
      const pill = page.locator(".bar-pill", { hasText: "T2" }).first();
      const pt = (await pill.innerText()).replace(/\s+/g, " ");
      const p1 = (await page.locator(".bar-pill", { hasText: "T1" }).first().innerText()).replace(/\s+/g, " ");
      check("P23Fa the floor: T2 \"📱 T2 · Guest\" (data-guest); T1 has no 📱 and says Free", /📱/.test(pt) && /T2 · Guest/.test(pt) && (await pill.getAttribute("data-guest")) === "1"
        && !/📱/.test(p1) && /Free/.test(p1), `${pt} | ${p1}`);
      await pill.click(); await page.waitForTimeout(900);
      const strip = page.locator(".bar-guest-strip");
      const stt = (await strip.innerText({ timeout: 15000 })).replace(/\s+/g, " ");
      check("P23Fb T2's card: \"📱 A guest phone holds this table · since …\" + \"Stop phone orders\" + \"The tab stays open — take payment as usual.\" (no \"End visit\")",
        /A guest phone holds this table · since \d\d:\d\d/.test(stt) && /Stop phone orders/.test(stt) && /The tab stays open — take payment as usual\./.test(stt) && !/End visit/.test(stt), stt);
      await strip.locator(".bar-guest-end").click(); await page.waitForTimeout(1500);
      const en = W((w) => /\/end$/.test(w.p));
      const pt2 = (await page.locator(".bar-pill", { hasText: "T2" }).first().innerText()).replace(/\s+/g, " ");
      check("P23Fd the confirm asks to stop phone orders for this table and says the tab stays open", dialogs.length === 1
        && /^Stop phone orders for this table\?/.test(dialogs[0]) && /The tab stays open — take payment as usual\./.test(dialogs[0]), JSON.stringify(dialogs));
      check("P23Fc Stop phone orders (confirmed) → ONE POST /bar/guest-visits/gv1/end; the floor reloads: T2 Free, no 📱, no strip", en.length === 1 && en[0].p === "/bar/guest-visits/gv1/end"
        && !/📱/.test(pt2) && /Free/.test(pt2) && (await page.locator(".bar-guest-strip").count()) === 0, `${JSON.stringify(en)} | ${pt2}`);
    }
    if (P23 === "P23P") {
      await page.locator("#bar-orders-btn").click(); await page.locator(".bar-so-pause").waitFor({ timeout: 15000 });
      const box = page.locator(".bar-so-pause");
      const t0 = (await box.innerText()).replace(/\s+/g, " ");
      check("P23Pa QR orders ON: \"📱 QR orders on\" + \"⏸ Pause QR orders\"; the waiting request is listed", (await box.getAttribute("data-paused")) === "0"
        && /QR orders on/.test(t0) && /Pause QR orders/.test(t0) && (await page.locator(".bar-request-row").count()) === 1, t0);
      await page.locator("#bar-so-pause-btn").click();
      await page.waitForFunction(() => document.querySelector(".bar-so-pause")?.getAttribute("data-paused") === "1", null, { timeout: 15000 }).catch(() => {});
      const w1 = W((w) => /\/self-order\/pause$/.test(w.p));
      const t1 = (await box.innerText()).replace(/\s+/g, " ");
      check("P23Pb Pause → ONE POST /bar/<branch>/self-order/pause { paused: true }; \"QR orders paused · Paused by Ada · hh:mm\" + what guests see; request still there",
        w1.length === 1 && w1[0].p === `/bar/${BON}/self-order/pause` && JSON.stringify(w1[0].body) === JSON.stringify({ paused: true }) && /QR orders paused/.test(t1)
        && /Paused by Ada · \d\d:\d\d/.test(t1) && /We're busy — please order with a waiter/.test(t1) && /Resume QR orders/.test(t1)
        && (await page.locator(".bar-request-row").count()) === 1, `${JSON.stringify(w1)} | ${t1}`);
      await page.locator("#bar-so-pause-btn").click();
      await page.waitForFunction(() => document.querySelector(".bar-so-pause")?.getAttribute("data-paused") === "0", null, { timeout: 15000 }).catch(() => {});
      const w2 = W((w) => /\/self-order\/pause$/.test(w.p));
      check("P23Pc Resume → POST { paused: false }; back to \"QR orders on\"", w2.length === 2 && JSON.stringify(w2[1].body) === JSON.stringify({ paused: false })
        && /QR orders on/.test(await box.innerText()), JSON.stringify(w2));
    }
    if (P23 === "P23S" || P23 === "P23X") {
      await page.getByRole("button", { name: /Set up tables/ }).first().click();
      const box = page.locator(".bar-self-order"); await box.waitFor({ timeout: 15000 });
      if (P23 === "P23X") {
        check("P23Xa no migration → \"Self-order (QR) is not switched on on this server yet.\", no switch", (await box.getAttribute("data-ready")) === "0"
          && /not switched on on this server yet/.test(await box.innerText()) && (await page.locator("#so-enabled").count()) === 0, await box.innerText());
      } else {
        check("P23Sa OFF by default: \"OFF — switch on\", no QR / New codes buttons", (await box.getAttribute("data-enabled")) === "0" && /OFF — switch on/.test(await box.innerText())
          && (await page.locator("#so-qr-sheet, #so-new-code").count()) === 0, await box.innerText());
        await page.locator("#so-enabled").click(); await page.waitForTimeout(900);
        await page.locator('.bar-self-order button[data-mode="auto"]').click(); await page.waitForTimeout(900);
        await page.locator("#so-idle").fill("45"); await page.locator(".bar-self-order form button[type=submit]").click(); await page.waitForTimeout(900);
        const ws = W((w) => /\/self-order$/.test(w.p)).map((w) => w.body);
        check("P23Sb ON → PATCH { enabled: true }; mode → PATCH { mode: \"auto\" }; 45 min → PATCH { idle_min: 45, confirm_min: 5 }", JSON.stringify(ws)
          === JSON.stringify([{ enabled: true }, { mode: "auto" }, { idle_min: 45, confirm_min: 5 }]) && (await box.getAttribute("data-enabled")) === "1" && (await box.getAttribute("data-mode")) === "auto", JSON.stringify(ws));
        await page.locator("#so-qr-sheet").click();
        await page.waitForFunction(() => document.querySelectorAll(".bar-qr-card img").length === 4, null, { timeout: 15000 }).catch(() => {});
        const cards = await page.locator(".bar-qr-card").evaluateAll((els) => els.map((e) => ({ t: e.getAttribute("data-qr-table"), img: !!e.querySelector("img[src^='data:image/png']"), shop: (e.querySelector(".bar-qr-shop") || {}).textContent || "" })));
        check("P23Sc QR sheet: one card per table (T1–T4), each with a QR image + 'Chez Ada · Bonaberri' (kept after 3 setting saves)", JSON.stringify(cards) === JSON.stringify(["T1", "T2", "T3", "T4"].map((t) => ({ t, img: true, shop: "Chez Ada · Bonaberri" }))), JSON.stringify(cards));
        await page.locator(".bar-qr-sheet button", { hasText: "Close" }).click(); await page.waitForTimeout(300);
        await page.locator("#so-new-code").click(); await page.waitForTimeout(900);
        const nc = W((w) => /new-code$/.test(w.p));
        check("P23Sd New codes (confirmed) → ONE POST …/self-order/new-code; the note says print again", nc.length === 1 && /print the QR codes again/.test(await box.innerText()), JSON.stringify(nc));
      }
    }
    check(`${P23} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // P24 (Phase 4a FIX LIST, Peter 2026-11-30) — on the deployed bundle:
  //   P24W  a guest with 2 WAITING orders, no tab: the card says "No tab yet." (not "free"); Stop phone orders → an inline
  //         confirm "Also cancel 2 waiting orders?" TICKED by default → POST end { cancel_waiting: true }
  //   P24K  the same, unticked → "They stay in Orders" → POST end { cancel_waiting: false }
  //   P24F  FR: "Pas encore de note." · "Annuler aussi 1 commande en attente ?" · "Arrêter les commandes par téléphone"
  //   P24Q  a round from a guest request: Orders row + details "📱 QR · accepted by Ada" (a staff round still "sent by");
  //         the tab card's round says "📱 QR · accepted by Ada"        P24QF the same in French ("acceptée par")
  //   P24PE / P24PF  the Pause QR orders button fits INSIDE its box and the popover (EN / FR) at 360 px and 1280 px
  for (const P24 of ["P24W", "P24K", "P24F", "P24Q", "P24QF", "P24PE", "P24PF"]) if (want(P24) || want("P24")) {
    const now = Date.now(), iso = (m) => new Date(now - m * 60000).toISOString();
    const fr = P24 === "P24F" || P24 === "P24QF" || P24 === "P24PF";
    const line = (name, q, price) => ({ product_id: "bon1", quantity: q, unit_price: price, line_total: q * price, name, name_en: null, unit: "piece" });
    const ORD = [
      { round_id: "rq1", round_no: 1, version: 0, total: 2000, created_at: iso(4), sent_by_name: "Ada", source: "qr", is_vip: false,
        tab: { id: "tt1", kind: "table", name: null, status: "open", waiter_name: "Ada", sale_version: null }, table: { id: "t1", label: "T1", zone: null }, lines: [line("Bon Castel", 2, 1000)] },
      { round_id: "rs1", round_no: 1, version: 0, total: 600, created_at: iso(2), sent_by_name: "Bob", source: "staff", is_vip: false,
        tab: { id: "nj", kind: "named", name: "Jo", status: "open", waiter_name: "Bob", sale_version: null }, table: null, lines: [line("Bon Coca", 1, 600)] },
    ];
    const waiting = P24 === "P24F" ? 1 : 2;
    const opts = (P24 === "P24Q" || P24 === "P24QF") ? { orders: ORD, tableTab: true, tableTabQr: true, lang: fr ? "fr" : "en" }
      : (P24 === "P24PE" || P24 === "P24PF") ? { orders: [], requests: [{ id: "rq1", source: "qr", created_at: iso(3), visit_id: "gv1", table: { id: "t2", label: "T2" }, is_vip: false,
          lines: [{ product_id: "bon2", quantity: 1, name: "Bon Guinness" }] }], soPause: { paused: false, paused_at: null, paused_by_name: null }, lang: fr ? "fr" : "en" }
      : { guest: { t2: { visit_id: "gv1", since: iso(12), source: "qr", waiting } }, lang: fr ? "fr" : "en" };
    const { ctx, page, st, errs } = await session(`${P24} fix list — ${{ P24W: "waiting orders: cancel", P24K: "waiting orders: keep", P24F: "FR guest card", P24Q: "QR rounds (EN)", P24QF: "QR rounds (FR)", P24PE: "pause button fits (EN)", P24PF: "pause button fits (FR)" }[P24]}`, opts);
    const dialogs = [];
    page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
    await settle(page, BON, 600);
    const W = (m) => (st.soWrites || []).filter(m);
    if (P24 === "P24W" || P24 === "P24K" || P24 === "P24F") {
      await page.locator(".bar-pill", { hasText: "T2" }).first().click(); await page.waitForTimeout(900);
      const card = (await page.locator(".bar-side-card").innerText({ timeout: 15000 })).replace(/\s+/g, " ");
      const noTab = fr ? /Pas encore de note\./ : /No tab yet\./, freeTxt = fr ? /Cette table est libre/ : /This table is free/;
      check(`${P24}a a guest holds T2 with no tab → "${fr ? "Pas encore de note." : "No tab yet."}", not "free"`, noTab.test(card) && !freeTxt.test(card), card.slice(0, 300));
      await page.locator(".bar-guest-end").click(); await page.waitForTimeout(500);
      const box = page.locator(".bar-guest-confirm");
      const bt = (await box.innerText({ timeout: 10000 })).replace(/\s+/g, " ");
      const ticked = await page.locator(".bar-guest-cancel-waiting").isChecked();
      const want1 = fr ? `Annuler aussi ${waiting} commande${waiting === 1 ? "" : "s"} en attente ?` : `Also cancel ${waiting} waiting order${waiting === 1 ? "" : "s"}?`;
      const stopQ = fr ? "Arrêter les commandes par téléphone pour cette table ?" : "Stop phone orders for this table?";
      check(`${P24}b no browser dialog; the inline confirm asks "${want1}" TICKED by default + the stop question + "${fr ? "La note reste ouverte" : "The tab stays open"}"`,
        dialogs.length === 0 && bt.includes(want1) && bt.includes(stopQ) && (fr ? /La note reste ouverte — encaissez comme d'habitude\./ : /The tab stays open — take payment as usual\./).test(bt) && ticked === true, bt);
      if (P24 === "P24K") {
        await page.locator(".bar-guest-cancel-waiting").uncheck();
        check("P24Kc unticked → \"They stay in Orders — you can still accept or decline them.\"", /They stay in Orders — you can still accept or decline them\./.test(await box.innerText()), await box.innerText());
      }
      await page.locator(".bar-guest-confirm-yes").click(); await page.waitForTimeout(1500);
      const en = W((w) => /\/end$/.test(w.p));
      const body = JSON.stringify({ cancel_waiting: P24 !== "P24K" });
      check(`${P24}d Stop phone orders → ONE POST /bar/guest-visits/gv1/end ${body}; the strip is gone`, en.length === 1 && en[0].p === "/bar/guest-visits/gv1/end"
        && JSON.stringify(en[0].body) === body && (await page.locator(".bar-guest-strip").count()) === 0, JSON.stringify(en));
    }
    if (P24 === "P24Q" || P24 === "P24QF") {
      const acc = fr ? "📱 QR · acceptée par Ada" : "📱 QR · accepted by Ada", sent = fr ? "envoyée par Bob" : "sent by Bob";
      await page.locator("#bar-orders-btn").click(); await page.locator(".bar-order-row").first().waitFor({ timeout: 15000 });
      const rows = await page.locator(".bar-order-row").evaluateAll((els) => els.map((e) => ({ id: e.getAttribute("data-round"), t: e.innerText.replace(/\s+/g, " ") })));
      const q = rows.find((r) => r.id === "rq1"), s = rows.find((r) => r.id === "rs1");
      check(`${P24}a Orders rows: the guest round says "${acc}" (no "sent by"); the staff round still "${sent}"`, !!q && q.t.includes(acc) && !/sent by|envoyée par/.test(q.t)
        && !!s && s.t.includes(sent), JSON.stringify(rows));
      await page.locator('.bar-order-row[data-round="rq1"]').click(); await page.waitForTimeout(500);
      const det = (await page.locator(".bar-order-details").innerText()).replace(/\s+/g, " ");
      check(`${P24}b details of the guest round: "${acc}", no "Sent by"`, det.includes(acc) && !/Sent by|Envoyée par/.test(det), det.slice(0, 260));
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
      await page.locator(".bar-pill", { hasText: "T1" }).first().click(); await page.waitForTimeout(1200);
      const tag = page.locator(".bar-round-qr");
      const tt = (await tag.count()) ? (await tag.first().innerText()).replace(/\s+/g, " ") : "";
      check(`${P24}c the tab card's round 1 says "${acc}"`, tt === acc, tt || "(no .bar-round-qr)");
    }
    if (P24 === "P24PE" || P24 === "P24PF") {
      const fits = [];
      for (const vp of (process.env.P24_WIDTHS || "360,1280").split(",").map((w) => ({ width: Number(w), height: 740 }))) {
        await page.setViewportSize(vp); await page.waitForTimeout(400);
        await page.locator("#bar-orders-btn").click(); await page.locator(".bar-so-pause").waitFor({ timeout: 15000 });
        for (const paused of [false, true]) {
          if (paused) { await page.locator("#bar-so-pause-btn").click(); await page.waitForFunction(() => document.querySelector(".bar-so-pause")?.getAttribute("data-paused") === "1", null, { timeout: 10000 }).catch(() => {}); }
          const m = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const b = r("#bar-so-pause-btn"), x = r(".bar-so-pause"), p = r("#bar-orders-pop");
            const el = document.querySelector("#bar-so-pause-btn");
            const cs = getComputedStyle(document.querySelector(".bar-so-pause")), bs = getComputedStyle(el); const bg = (bs.backgroundColor.match(/[\d.]+/g) || []).map(Number);
            return { b: [b.left, b.right], x: [x.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), x.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth)], light: bg.length >= 3 && (bg[3] === undefined ? 1 : bg[3]) > 0.5 && bg[0] > 200 && bg[1] > 200 && bg[2] > 200, p: [p.left, p.right], sw: el.scrollWidth, cw: el.clientWidth, text: el.innerText.replace(/\s+/g, " ") }; });
          if (process.env.P24_SHOT) await page.locator("#bar-orders-pop").screenshot({ path: `${process.env.P24_SHOT}-${P24}-${vp.width}-${paused ? "paused" : "on"}.png` }).catch(() => {});
          fits.push({ vp: vp.width, paused, ok: m.b[0] >= m.x[0] - 0.5 && m.b[1] <= m.x[1] + 0.5 && m.x[1] <= m.p[1] + 0.5 && m.sw <= m.cw + 1 && !m.light, ...m });
        }
        await page.locator("#bar-so-pause-btn").click(); await page.waitForTimeout(600);   // resume for the next width
        await page.keyboard.press("Escape"); await page.waitForTimeout(300);
      }
      const want1 = fr ? /Mettre en pause les commandes QR/ : /Pause QR orders/;
      check(`${P24}a the ${fr ? "FR" : "EN"} pause / resume button stays inside its box's padding and the popover at 360 and 1280 px (no text cut) and uses the popover's dark button look (not a browser-white button)`,
        fits.length === 2 * (process.env.P24_WIDTHS || "360,1280").split(",").length && fits.every((f) => f.ok) && want1.test(fits[0].text), JSON.stringify(fits.map((f) => ({ vp: f.vp, paused: f.paused, ok: f.ok, b: f.b.map(Math.round), x: f.x.map(Math.round), sw: f.sw, cw: f.cw, light: f.light }))));
    }
    check(`${P24} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // P30 (JOB 3 PHASE 4c, Peter 2026-12-01): Bar Mode on a PHONE (360 / 414 px, EN / FR, a phone browser). Every screen:
  // no side scroll; every Bar Mode control ≥ 40 px high (the app's own top search row + bottom nav are not Bar Mode);
  // each control used for real, INSIDE the viewport (a control you cannot see is a control you cannot use):
  //   a floor · b T1 = the TAB pane (rounds + Serve on screen) → Serve → POST serve · c "+ Add items" = the products
  //   pane → a product → "Next round · 1" → the tab pane: Send round on screen → POST rounds · d Orders: Accept → POST,
  //   Decline + "Sold out" → POST { reason }, Pause → POST { paused: true } · e Tabs → Kim → Bill → Confirm on screen → POST /sales
  // Screenshots: P30_OUT=<dir> (each screen, per width + language).
  for (const W of (process.env.P30_WIDTHS || "360,390,430").split(",").map(Number)) for (const LG of (process.env.P30_LANGS || "en,fr").split(",")) if (want("P30") || want(`P30-${W}-${LG}`)) {
    const fr = LG === "fr", H = W < 400 ? 740 : 896, tag = `P30 ${W} ${LG.toUpperCase()}`;
    const now = Date.now(), iso = (m) => new Date(now - m * 60000).toISOString();
    const RQ = [{ id: "rqv", source: "qr", created_at: iso(2), visit_id: "gv2", table: { id: "t3", label: "T3" }, is_vip: true, lines: [{ product_id: "bon1", quantity: 2, name: "Bon Castel" }] },
      { id: "rq1", source: "qr", created_at: iso(6), visit_id: "gv1", table: { id: "t2", label: "T2" }, is_vip: false, lines: [{ product_id: "bon2", quantity: 1, name: "Bon Guinness" }] }];
    const fig = { ordered: 1500, served: 1500, waiting: 0, paid: 0, balance_due: 1500, service_status: "served", payment_status: "unpaid", rounds_waiting: 0, rounds_served: 1 };
    const ORD = [{ round_id: "r1", round_no: 1, version: 1, total: 1500, created_at: iso(4), sent_by_name: "Ada", source: "staff", is_vip: false,
      tab: { id: "tt1", kind: "table", name: null, status: "open", waiter_name: "Ada", sale_version: null }, table: { id: "t1", label: "T1", zone: "Salle" },
      lines: [{ product_id: "bon2", name: "Bon Guinness", quantity: 1, unit_price: 1500, line_total: 1500 }] }];
    const { ctx, page, st, errs } = await session(`${tag} Bar Mode on a phone`, { viewport: { width: W, height: H }, phone: true, lang: LG, noWait: true,
      tableTab: true, orders: ORD, requests: RQ, soPause: { paused: false, paused_at: null, paused_by_name: null },
      named: { [BON]: [{ id: "nt6", name: "Kim", status: "open", location_id: BON, opened_at: new Date().toISOString(), figures: fig }] } });
    const OUTD = process.env.P30_OUT || null;
    if (OUTD) (await import("node:fs")).mkdirSync(OUTD, { recursive: true });
    const shot = async (n) => { if (OUTD) await page.screenshot({ path: `${OUTD}/${W}-${LG}-${n}.png` }); };
    // facts: side scroll + Bar Mode controls under 40 px (inside .bar-screen; the app shell outside it is not Bar Mode)
    const facts = () => page.evaluate((vw) => {
      const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
      const root = document.querySelector(".bar-screen"); if (!root) return { sideScroll: true, small: ["no .bar-screen"] };
      const small = [...root.querySelectorAll("button, select, input:not([type=hidden])")].filter(vis).filter((e) => e.getBoundingClientRect().height < 39.5)
        .map((e) => (e.innerText || e.getAttribute("aria-label") || e.placeholder || e.tagName).trim().replace(/\s+/g, " ").slice(0, 20) + "=" + Math.round(e.getBoundingClientRect().height));
      return { sideScroll: document.documentElement.scrollWidth > vw + 1, small };
    }, W);
    // ON SCREEN = inside the viewport AND the topmost element at its centre is the control itself (a box clipped by its
    // scroll container or covered by another element still HAS a bounding box — boundingBox alone passed a hidden Serve)
    const inView = async (loc) => { const b = await loc.boundingBox(); if (!b || b.x < -1 || b.y < -1 || b.x + b.width > W + 1 || b.y + b.height > H + 1) return false;
      return loc.evaluate((e, p) => { const t = document.elementFromPoint(p.x, p.y); return !!t && (t === e || e.contains(t)); }, { x: b.x + b.width / 2, y: b.y + b.height / 2 }); };
    const bad = [];
    const audit = async (screen) => { const f = await facts(); if (f.sideScroll) bad.push(`${screen}: side scroll`); if (f.small.length) bad.push(`${screen}: < 40 px ${f.small.join(", ")}`); };
    await page.waitForFunction(() => [...document.querySelectorAll(".bar-box")].some((b) => b.textContent.includes("Bon ")), null, { timeout: 60000 });
    await page.waitForTimeout(500); await audit("floor"); await shot("1-floor");
    // b the table: the TAB pane first
    await page.locator(".bar-pill", { hasText: "T1" }).first().click();
    const serve = page.locator(".bar-side-card button", { hasText: fr ? "Servir" : "Serve" }).first();
    await serve.waitFor({ timeout: 15000 }); await page.waitForTimeout(400);
    const tabPane = { sw: await page.locator(".bar-phone-switch").isVisible(), on: await page.locator("#bar-pane-tab").getAttribute("aria-selected"), grid: await page.locator(".bar-left").isVisible(), serve: await inView(serve) };
    await audit("tab pane"); await shot("2-tab");
    // FIX LIST 2026-12-02 #7: round 1 is still waiting → the Bill button itself says "⏳ Serve round 1 first"; a tap calls
    // nothing, the note names the round and round 1 is scrolled to + flashed
    const blk = page.locator(".bar-side-card .bar-bill-blocked");
    const blkT = (await blk.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    const closesBefore = (st.closes || []).length;
    await blk.click().catch(() => {}); await page.waitForTimeout(700);
    const blkFacts = await page.evaluate(() => { const r = document.querySelector('.bar-side-card [data-round-no="1"]'); const b = r && r.getBoundingClientRect();
      return { note: [...document.querySelectorAll('.bar-side-card [role="status"]')].map((e) => e.textContent).join(" | "), flash: !!(r && r.classList.contains("is-flash")),
        inView: !!b && b.top >= 0 && b.bottom <= innerHeight }; });
    check(`${tag}g Bill while round 1 waits: the button reads "⏳ ${fr ? "Servez d'abord la tournée 1" : "Serve round 1 first"}"; a tap → NO server call, the note names round 1, round 1 on screen + flashed`,
      blkT === `⏳ ${fr ? "Servez d'abord la tournée 1" : "Serve round 1 first"}` && (st.closes || []).length === closesBefore
      && blkFacts.note.includes(fr ? "Servez d'abord la tournée 1" : "Serve round 1 first") && blkFacts.flash && blkFacts.inView, JSON.stringify({ blkT, blkFacts, closes: st.closes }));
    await serve.click(); await page.waitForTimeout(900);
    const sv = (st.bodies || []).filter((b) => b.p === "/bar/rounds/r1/serve");
    check(`${tag}b T1 → the TAB pane (switch shown, products hidden), the waiting round's ${fr ? "Servir" : "Serve"} ON SCREEN → POST /bar/rounds/r1/serve`,
      tabPane.sw && tabPane.on === "true" && !tabPane.grid && tabPane.serve && sv.length === 1, JSON.stringify({ tabPane, sv }));
    // c the products pane → a product → Next round → the tab pane: Send round on screen
    await page.locator("#bar-pane-grid").click(); await page.waitForTimeout(400);
    const gridPane = { card: await page.locator(".bar-side-card").isVisible(), grid: await page.locator(".bar-left").isVisible() };
    await audit("products pane"); await shot("3-products");
    await page.locator(".bar-left .bar-box", { hasText: "Bon Castel" }).first().click(); await page.waitForTimeout(300);
    const swT = (await page.locator("#bar-pane-tab").innerText()).replace(/\s+/g, " ").trim();
    check(`${tag}h a round being built → the switch reads "${fr ? "Prochaine tournée" : "Next round"} · 1" (not "T1 · 1")`, swT === `${fr ? "Prochaine tournée" : "Next round"} · 1`, swT);
    const nx = page.locator("#bar-phone-next"); const nxT = (await nx.innerText().catch(() => "")).replace(/\s+/g, " ");
    const nxIn = await inView(nx);
    await nx.click().catch(() => {}); await page.waitForTimeout(400);
    const sendB = page.locator(".bar-side-card button", { hasText: fr ? "Envoyer la tournée" : "Send round" }).first();
    const sendIn = await inView(sendB); await audit("tab pane + draft"); await shot("4-draft");
    await sendB.click().catch(() => {}); await page.waitForTimeout(900);
    const rds = st.rounds || [];
    check(`${tag}c "+ ${fr ? "Ajouter" : "Add items"}" → the products pane (card hidden) → Bon Castel → "${fr ? "Prochaine tournée" : "Next round"} · 1 · 1 000" on screen → the tab pane: ${fr ? "Envoyer la tournée" : "Send round"} on screen → POST rounds [bon1 × 1]`,
      gridPane.grid && !gridPane.card && /· 1 ·/.test(nxT) && nxIn && sendIn && rds.length === 1 && rds[0].p === "/bar/tabs/tt1/rounds"
      && JSON.stringify(rds[0].body.items) === JSON.stringify([{ product_id: "bon1", quantity: 1 }]), JSON.stringify({ gridPane, nxT, nxIn, sendIn, rds }));
    // d Orders: Accept / Decline / Pause
    await page.locator("#bar-orders-btn").click(); await page.locator(".bar-request-row").first().waitFor({ timeout: 15000 }); await page.waitForTimeout(300);
    await audit("orders"); await shot("5-orders");
    const acc = page.locator('.bar-request-row[data-request="rqv"] .brq-accept'); const accIn = await inView(acc);
    await acc.click(); await page.waitForTimeout(900);
    await page.locator('.bar-request-row[data-request="rq1"] .brq-decline').click({ timeout: 15000 });
    await page.locator('.bar-request-row[data-request="rq1"] .brq-quick').first().click();
    const sub = page.locator('.bar-request-row[data-request="rq1"] button[type="submit"]'); const subIn = await inView(sub);
    await audit("decline"); await shot("6-decline");
    await sub.click(); await page.waitForTimeout(900);
    const pz = page.locator("#bar-so-pause-btn"); await pz.scrollIntoViewIfNeeded().catch(() => {}); const pzIn = await inView(pz);
    await pz.click(); await page.waitForTimeout(900);
    const W8 = (m) => (st.soWrites || []).filter(m);
    check(`${tag}d Orders: Accept + Decline (quick reason) + Pause, each on screen → POST accept {} · decline { reason } · pause { paused: true }`,
      accIn && subIn && pzIn && W8((w) => w.p === "/bar/guest-requests/rqv/accept").length === 1 && W8((w) => w.p === "/bar/guest-requests/rq1/decline" && !!(w.body && w.body.reason)).length === 1
      && W8((w) => /\/self-order\/pause$/.test(w.p) && w.body && w.body.paused === true).length === 1, JSON.stringify({ accIn, subIn, pzIn, w: st.soWrites }));
    await page.locator("#bar-orders-pop button", { hasText: "✕" }).first().click();
    // e Tabs → Kim → Bill → Confirm
    await page.getByRole("button", { name: fr ? /Notes au comptoir/ : /Counter tabs/ }).first().click();
    await page.getByRole("button", { name: fr ? /^Addition$/ : /^Bill$/ }).first().click({ timeout: 15000 });
    const conf = page.getByRole("button", { name: fr ? /✓ Valider/ : /✓ Confirm/ }).first(); await conf.waitFor({ timeout: 15000 }); await page.waitForTimeout(500);
    const confIn = await inView(conf); await audit("bill"); await shot("7-bill");
    await conf.click(); await page.waitForTimeout(1500);
    const pays = (st.pays || []).filter((x) => x.body.bar_tab_id === "nt6");
    const strip = () => page.locator('button[aria-label="Open cart"], button[aria-label="Ouvrir le panier"]').count();
    await page.locator(".bar-paid-card").waitFor({ timeout: 15000 }).catch(() => {});
    const paid = { card: await page.locator(".bar-paid-card").count(), stripPaid: await strip() };
    await shot("8-paid");
    await page.locator(".bar-paid-next").click().catch(() => {}); await page.waitForTimeout(900);
    paid.stripNext = await strip(); paid.billLinesNext = await page.locator(".bill-line").count();
    await page.locator(".bar-pill", { hasText: "T1" }).first().click(); await page.waitForTimeout(900);
    paid.stripT1 = await strip(); paid.billLinesT1 = await page.locator(".bill-line").count();
    check(`${tag}i after payment: the Paid card with NO cart strip behind it; "${fr ? "Table suivante" : "Next table"}" → still none; T1 → no paid line anywhere`,
      paid.card === 1 && !paid.stripPaid && !paid.stripNext && !paid.billLinesNext && !paid.stripT1 && !paid.billLinesT1, JSON.stringify(paid));
    check(`${tag}e ${fr ? "Notes" : "Tabs"} → Kim → ${fr ? "Addition" : "Bill"} → the bill: ${fr ? "✓ Valider" : "✓ Confirm"} ON SCREEN → ONE POST /sales { bar_tab_id: nt6 }`, confIn && pays.length === 1, JSON.stringify({ confIn, pays: pays.length }));
    check(`${tag}a every screen (floor, tab, products, draft, Orders, Decline, bill): NO side scroll, every Bar Mode control ≥ 40 px`, !bad.length, bad.join(" | "));
    check(`${tag} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // P35 (Peter 2026-12-02, iPhone Safari): the Orders popover rows OVERLAPPED — "STALE" on top of the next "T2 — Round 1",
  // "36 min" on the next card. Each row must GROW with its content. Per width (360 / 390 / 430) and language: long product
  // names, a STALE round (7 h), a VIP round, guest requests. Asserts: no two rows' boxes intersect; nothing inside a row
  // (every element with a box) sticks out of it; no row's content is taller than the row (scrollHeight). BAR_ENGINE=webkit
  // runs it on Safari's engine — the engine Peter's phone uses (Chromium never showed it).
  for (const W of (process.env.P35_WIDTHS || "360,390,430").split(",").map(Number)) for (const LG of (process.env.P35_LANGS || "en,fr").split(",")) if (want("P35") || want(`P35-${W}-${LG}`)) {
    const fr = LG === "fr", tag = `P35 ${W} ${LG.toUpperCase()} ${ENGINE}`;
    const now = Date.now(), iso = (m) => new Date(now - m * 60000).toISOString();
    const LONG = ["Bon Castel Beer 65cl Returnable Bottle Extra Cold", "Brake Pads Premium Ceramic Front Set Toyota Corolla 2015", "TXN Test Product With A Really Long Name For The Bar"];
    const tabOf = (id, lbl) => ({ tab: { id, kind: "table", name: null, status: "open", waiter_name: "Ada", sale_version: null }, table: { id: "t" + lbl.slice(1), label: lbl, zone: "Salle" } });
    const ORD = [
      { round_id: "r1", round_no: 1, version: 1, total: 18700, created_at: iso(7 * 60 + 5), sent_by_name: "Ada Okafor-Nwankwo", source: "staff", is_vip: false, ...tabOf("tt2", "T2"),
        lines: [{ product_id: "bon1", name: LONG[0], quantity: 6, unit_price: 1000, line_total: 6000 }, { product_id: "bon2", name: LONG[1], quantity: 2, unit_price: 6350, line_total: 12700 }] },
      { round_id: "r2", round_no: 2, version: 1, total: 1500, created_at: iso(36), sent_by_name: "Kusi", source: "qr", is_vip: true, ...tabOf("tt3", "T3"),
        lines: [{ product_id: "bon2", name: LONG[2], quantity: 1, unit_price: 1500, line_total: 1500 }] },
      { round_id: "r3", round_no: 1, version: 1, total: 3000, created_at: iso(31), sent_by_name: "Boss Dozie", source: "staff", is_vip: false, ...tabOf("tt1", "T1"),
        lines: [{ product_id: "bon1", name: LONG[0], quantity: 3, unit_price: 1000, line_total: 3000 }] },
      // a busy bar: the list must SCROLL (Peter's phone had more rows than the popover holds)
      ...[4, 5, 6, 7, 8].map((n) => ({ round_id: "rx" + n, round_no: n - 2, version: 1, total: 2500 * n, created_at: iso(n === 8 ? 6 * 60 + 40 : 5 + n * 4), sent_by_name: "Ada", source: n % 2 ? "qr" : "staff", is_vip: n === 5,
        ...tabOf("ttx" + n, "T" + n), lines: [{ product_id: "bon2", name: LONG[n % 3], quantity: n, unit_price: 2500, line_total: 2500 * n }] }))];
    const RQ = [{ id: "rqa", source: "qr", created_at: iso(12), same_as: iso(14), visit_id: "gva", table: { id: "t2", label: "T2" }, is_vip: false,
      lines: [{ product_id: "bon1", quantity: 2, name: LONG[0] }, { product_id: "bon2", quantity: 1, name: LONG[1] }] }];
    const { ctx, page, errs } = await session(`${tag} Orders popover rows`, { viewport: { width: W, height: 800 }, phone: true, lang: LG, noWait: true, orders: ORD, requests: RQ });
    await page.waitForFunction(() => [...document.querySelectorAll(".bar-box")].some((b) => b.textContent.includes("Bon ")), null, { timeout: 60000 });
    await page.locator("#bar-orders-btn").click(); await page.locator(".bar-order-row").first().waitFor({ timeout: 15000 }); await page.waitForTimeout(500);
    if (process.env.P35_OUT) { (await import("node:fs")).mkdirSync(process.env.P35_OUT, { recursive: true }); await page.screenshot({ path: `${process.env.P35_OUT}/${ENGINE}-${W}-${LG}.png` }); }
    const f = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("#bar-orders-pop .bar-order-row, #bar-orders-pop .bar-request-row")];
      const R = rows.map((e) => e.getBoundingClientRect()), bad = [];
      for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
        const a = R[i], b = R[j]; const ov = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top), oh = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        if (ov > 0.5 && oh > 0.5) bad.push(`rows ${i}+${j} overlap ${Math.round(ov)}px`);
      }
      rows.forEach((row, i) => {
        const r = R[i];
        if (row.scrollHeight > row.clientHeight + 1) bad.push(`row ${i} content ${row.scrollHeight}px > box ${row.clientHeight}px`);
        for (const e of row.querySelectorAll("*")) { const x = e.getBoundingClientRect(); if (!x.width || !x.height) continue;
          if (x.bottom > r.bottom + 1 || x.top < r.top - 1 || x.right > r.right + 1 || x.left < r.left - 1)
            bad.push(`row ${i}: "${(e.textContent || "").trim().slice(0, 18)}" sticks out (${Math.round(x.top)}–${Math.round(x.bottom)} vs ${Math.round(r.top)}–${Math.round(r.bottom)}, ${Math.round(x.left)}–${Math.round(x.right)} vs ${Math.round(r.left)}–${Math.round(r.right)})`); }
      });
      return { n: rows.length, stale: !!document.querySelector("#bar-orders-pop .bor-stale"), bad: bad.slice(0, 6), sideScroll: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    check(`${tag}a Orders popover: ${f.n} rows (8 rounds incl. 2 STALE + 2 VIP, 1 request; the list scrolls), long names — no two rows overlap, nothing sticks out of its row, no side scroll`,
      f.n === 9 && f.stale && !f.bad.length && !f.sideScroll, JSON.stringify(f));
    check(`${tag} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }

  // P36 (Peter 2026-12-02, phone 360 / 390 / 430, EN + FR): #2 the branch name in FULL; #6 Orders / Finished / Tabs / Set up
  // each with a short WORD under its icon, nothing cut, the header without side scroll; #3 no product name under the ⋯
  // circle (long names: "TXN Test Product…", "Brake Pads Premium…"); #5 the shell = the viewport (no clipped menu); iOS's
  // bottom bar itself cannot be emulated here — the iOS-only rule (100svh) is checked to be in the page.
  for (const W of (process.env.P36_WIDTHS || "360,390,430").split(",").map(Number)) for (const LG of (process.env.P36_LANGS || "en,fr").split(",")) if (want("P36") || want(`P36-${W}-${LG}`)) {
    const fr = LG === "fr", tag = `P36 ${W} ${LG.toUpperCase()} ${ENGINE}`;
    const { ctx, page, errs } = await session(`${tag} header + product boxes`, { viewport: { width: W, height: 800 }, phone: true, lang: LG, noWait: true,
      longNames: { bon1: "TXN Test Product With A Long Name", bon2: "Brake Pads Premium Ceramic Front Set", bon6: "Bon Heineken 65cl Returnable" } });
    await page.waitForFunction(() => [...document.querySelectorAll(".bar-box")].some((b) => b.textContent.includes("TXN")), null, { timeout: 60000 });
    await page.waitForTimeout(600);
    if (process.env.P36_OUT) { (await import("node:fs")).mkdirSync(process.env.P36_OUT, { recursive: true }); await page.screenshot({ path: `${process.env.P36_OUT}/${ENGINE}-${W}-${LG}.png` }); }
    const h = await page.evaluate(() => {
      const sel = document.querySelector(".bar-top .bar-select"), cs = getComputedStyle(sel);
      const name = sel.tagName === "SELECT" ? sel.options[sel.selectedIndex].text : sel.textContent;
      const cv = document.createElement("canvas").getContext("2d"); cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);   // the drawn arrow sits in padding-right
      const btns = [...document.querySelectorAll(".bar-top-right > button")].map((b) => { const w = b.querySelector(".bar-word"); const r = b.getBoundingClientRect();
        return { word: w ? w.textContent.trim() : null, shown: !!w && w.getBoundingClientRect().width > 0, cut: !!w && w.scrollWidth > w.clientWidth + 1, h: Math.round(r.height), right: Math.round(r.right) }; });
      const top = document.querySelector(".bar-top");
      return { name, own: sel.tagName !== "SELECT" || cs.appearance === "none" || cs.webkitAppearance === "none", textW: Math.round(cv.measureText(name).width), room: Math.round(room), btns, topOverflow: top.scrollWidth > top.clientWidth + 1, vw: innerWidth };
    });
    const words = fr ? ["Commandes", "Fini", "Notes", "Config."] : ["Orders", "Finished", "Tabs", "Set up"];
    check(`${tag}a the branch "Bonaberri" in FULL, our look (never the native white box) (text ${h.textW}px ≤ room ${h.room}px)`, h.name === "Bonaberri" && h.own && h.textW <= h.room, JSON.stringify(h));
    check(`${tag}b the header buttons read ${words.join(" · ")} — each word shown, none cut, each ≥ 40 px, none past the edge, no header side scroll`,
      JSON.stringify(h.btns.map((b) => b.word)) === JSON.stringify(words) && h.btns.every((b) => b.shown && !b.cut && b.h >= 40 && b.right <= h.vw) && !h.topOverflow, JSON.stringify(h.btns));
    const box = await page.evaluate(() => [...document.querySelectorAll(".bar-box-cell")].map((c) => {
      const m = c.querySelector(".bar-box-more"), n = c.querySelector(".bar-box-name"); if (!m || !n) return null;
      const mr = m.getBoundingClientRect(), cx = mr.left + mr.width / 2, cy = mr.top + mr.height / 2, R = 12;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const hit = [...rg.getClientRects()].some((t) => t.right > cx - R && t.left < cx + R && t.bottom > cy - R && t.top < cy + R);
      return { name: n.textContent.slice(0, 16), hit };
    }).filter(Boolean));
    check(`${tag}c no product name under the ⋯ circle (${box.length} boxes, long names included)`, box.length >= 6 && box.every((b) => !b.hit), JSON.stringify(box.filter((b) => b.hit)));
    const sh = await page.evaluate(() => { const s = document.querySelector(".mp-shell-h"), r = s && s.getBoundingClientRect();
      const css = [...document.styleSheets].flatMap((x) => { try { return [...x.cssRules].map((c) => c.cssText); } catch { return []; } }).join(" ");
      return { shell: !!s, h: r && Math.round(r.height), vh: innerHeight, iosRule: /-webkit-touch-callout:\s*none\)\s*\{\s*\.mp-shell-h\s*\{\s*height:\s*100svh/.test(css) }; });
    check(`${tag}d the phone shell is exactly the viewport (${sh.h} = ${sh.vh}) and the iOS-only 100svh rule is in the page`, sh.shell && sh.h === sh.vh && sh.iosRule, JSON.stringify(sh));
    check(`${tag} no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
    await ctx.close();
  }
  // P37 (QUICK SELL PINS, Peter 2026-12-02 — approved: pins first in order, the ranking fills the rest, "Only my list",
  // max 12, owner / manager pin, cashier read-only). Phone 360 / 390 / 430, EN + FR (P37_WIDTHS / P37_LANGS):
  //   a  the pins (Mutzig, Coca) are the FIRST boxes, in order, with 📌; the third is not pinned; the subtitle says "Your list, then…"
  //   b  ⋯ on Castel → "📌 Pin to Quick sell" ON SCREEN → ONE PUT { product_ids: [bon5, bon3, bon1] } (no switch sent) → the card closes,
  //      Castel is the third box with 📌;  c  ⋯ on a pinned product offers "Unpin"
  //   d  Set up → the list (Mutzig, Coca, Castel): ↓ on Mutzig → PUT [bon3, bon5, bon1]; ✕ Castel → PUT [bon3, bon5]; + Add "Bon Water"
  //      → PUT [bon3, bon5, bon4] and the search clears
  //   f  the Set up list fits: every control ≥ 40 px, no row wider than its box, no side scroll
  //   e  "Only my list" → PUT { …, pins_only: true }; Done → EXACTLY the 3 pinned boxes, subtitle "Your drinks list"
  //   at 360 only: g a CASHIER sees the 📌 order but no Pin button and never calls quick-pins; h a refused save (404) keeps the
  //   card open with the server's words; n a server without 20261207a: Set up says "not switched on", the card has no Pin button
  for (const W of (process.env.P37_WIDTHS || "360,390,430").split(",").map(Number)) for (const LG of (process.env.P37_LANGS || "en,fr").split(",")) if (want("P37") || want(`P37-${W}-${LG}`)) {
    const fr = LG === "fr", tag = `P37 ${W} ${LG.toUpperCase()} ${ENGINE}`;
    const T = (en, f) => (fr ? f : en);
    const PINS = { [BON]: { ids: ["bon5", "bon3"], only: false } };
    const base = { viewport: { width: W, height: 800 }, phone: true, lang: LG, noWait: true };
    const order = (page) => page.evaluate(() => [...document.querySelectorAll(".bar-grid .bar-box")].map((b) => { const pin = b.querySelector(".bar-box-pin"); return (pin && pin.getBoundingClientRect().width > 0 && b.dataset.pinned === "1" ? "📌" : "") + b.dataset.product; }));
    const sub = (page) => page.locator(".bar-quick-sub").innerText().then((t) => t.trim());
    const more = (page, id) => page.locator(".bar-box-cell", { has: page.locator(`[data-product="${id}"]`) }).locator(".bar-box-more").first();
    const inView = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }).catch(() => false);
    const putsOf = (st) => (st.pinPuts || []).map((x) => x.body);
    {
      const { ctx, page, errs, st } = await session(`${tag} owner pins`, { ...base, pins: PINS });
      await page.waitForFunction(() => document.querySelector('.bar-grid .bar-box[data-pinned="1"]'), null, { timeout: 60000 });
      await page.waitForTimeout(400);
      const o1 = await order(page), s1 = await sub(page);
      check(`${tag}a the pins first, in order, with 📌 (Mutzig, Coca); the third not pinned; subtitle "${T("Your list, then today's best sellers", "Votre carte, puis les meilleures ventes du jour")}"`,
        o1[0] === "📌bon5" && o1[1] === "📌bon3" && !/📌/.test(o1[2]) && s1 === T("Your list, then today's best sellers", "Votre carte, puis les meilleures ventes du jour"), JSON.stringify({ o1, s1 }));
      await more(page, "bon1").click();
      const pinB = page.locator('.bar-fin-card .bar-pin-btn[data-pin="on"]');
      await pinB.waitFor({ timeout: 15000 });
      const pinT = (await pinB.innerText()).trim(), pinIn = await inView(pinB), pinH = (await pinB.boundingBox()).height;
      await pinB.click(); await page.waitForTimeout(900);
      const cardGone = !(await page.locator(".bar-fin-card").count());
      await page.waitForFunction(() => document.querySelectorAll('.bar-grid .bar-box[data-pinned="1"]').length === 3, null, { timeout: 15000 }).catch(() => {});
      const o2 = await order(page);
      check(`${tag}b ⋯ Castel → "📌 ${T("Pin to Quick sell", "Épingler en vente rapide")}" on screen (≥ 40 px) → ONE PUT [bon5, bon3, bon1], no switch sent → card closed, Castel 3rd with 📌`,
        pinT === `📌 ${T("Pin to Quick sell", "Épingler en vente rapide")}` && pinIn && pinH >= 40 && JSON.stringify(putsOf(st)) === JSON.stringify([{ product_ids: ["bon5", "bon3", "bon1"] }])
        && cardGone && JSON.stringify(o2.slice(0, 3)) === JSON.stringify(["📌bon5", "📌bon3", "📌bon1"]), JSON.stringify({ pinT, pinIn, pinH, puts: putsOf(st), cardGone, o2 }));
      await more(page, "bon5").click();
      const unB = page.locator('.bar-fin-card .bar-pin-btn[data-pin="off"]');
      const unT = (await unB.innerText({ timeout: 15000 }).catch(() => "")).trim();
      check(`${tag}c ⋯ on a pinned product → "📌 ${T("Unpin from Quick sell", "Retirer de la vente rapide")}"`, unT === `📌 ${T("Unpin from Quick sell", "Retirer de la vente rapide")}`, unT);
      await page.locator(".bar-fin-card button", { hasText: T("Close", "Fermer") }).last().click();
      // d Set up
      await page.getByRole("button", { name: T(/Set up tables/, /Configurer les tables/) }).first().click();
      const setupBox = page.locator(".bar-pins-setup");
      await setupBox.waitFor({ timeout: 15000 }); await setupBox.scrollIntoViewIfNeeded();
      const rows = () => page.locator(".bar-pin-row").evaluateAll((rs) => rs.map((r) => r.dataset.pinId));
      const r0 = await rows();
      const n0 = (st.pinPuts || []).length;
      await page.getByRole("button", { name: T("Move Bon Mutzig down", "Descendre Bon Mutzig") }).click(); await page.waitForTimeout(700);
      const r1 = await rows();
      await page.getByRole("button", { name: T("Unpin Bon Castel", "Retirer Bon Castel") }).click(); await page.waitForTimeout(700);
      const r2 = await rows();
      await page.locator(".bar-pin-search").fill("Bo"); await page.waitForTimeout(400);
      await page.locator(".bar-pin-add", { hasText: "Bon Water" }).click(); await page.waitForTimeout(800);
      const r3 = await rows(), searchLeft = await page.locator(".bar-pin-search").inputValue();
      const p3 = putsOf(st).slice(n0);
      check(`${tag}d Set up: list Mutzig, Coca, Castel → ↓ Mutzig → PUT [bon3, bon5, bon1] → ✕ Castel → PUT [bon3, bon5] → + Bon Water → PUT [bon3, bon5, bon4]; search cleared`,
        JSON.stringify(r0) === JSON.stringify(["bon5", "bon3", "bon1"]) && JSON.stringify(r1) === JSON.stringify(["bon3", "bon5", "bon1"]) && JSON.stringify(r2) === JSON.stringify(["bon3", "bon5"])
        && JSON.stringify(r3) === JSON.stringify(["bon3", "bon5", "bon4"]) && searchLeft === ""
        && JSON.stringify(p3) === JSON.stringify([{ product_ids: ["bon3", "bon5", "bon1"] }, { product_ids: ["bon3", "bon5"] }, { product_ids: ["bon3", "bon5", "bon4"] }]),
        JSON.stringify({ r0, r1, r2, r3, searchLeft, p3 }));
      await page.locator(".bar-pin-search").fill("Bo"); await page.waitForTimeout(400);   // the result buttons shown for the fit check
      const fit = await page.evaluate(() => {
        const box = document.querySelector(".bar-pins-setup"); const bad = [];
        for (const e of box.querySelectorAll("button, input:not([type=checkbox]), label")) { const r = e.getBoundingClientRect(); if (r.width && r.height < 40) bad.push(`${e.tagName} "${(e.textContent || e.placeholder || "").trim().slice(0, 24)}" ${Math.round(r.height)}px`); }
        for (const e of box.querySelectorAll(".bar-pin-row, .bar-pin-row *")) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) bad.push(`overflow ${e.className || e.tagName}`);
        const bx = box.getBoundingClientRect();
        for (const e of box.querySelectorAll("*")) { const r = e.getBoundingClientRect(); if (r.width && (r.right > bx.right + 1 || r.left < bx.left - 1)) bad.push(`outside ${e.className || e.tagName} ${Math.round(r.right)}>${Math.round(bx.right)}`); }
        if (document.documentElement.scrollWidth > innerWidth + 1) bad.push(`side scroll ${document.documentElement.scrollWidth}>${innerWidth}`);
        return bad;
      });
      if (process.env.P37_OUT) { (await import("node:fs")).mkdirSync(process.env.P37_OUT, { recursive: true }); await setupBox.screenshot({ path: `${process.env.P37_OUT}/${ENGINE}-${W}-${LG}-setup.png` }); await page.screenshot({ path: `${process.env.P37_OUT}/${ENGINE}-${W}-${LG}-setup-page.png` }); }
      check(`${tag}f the Set up list fits: every control ≥ 40 px, nothing outside its box, no side scroll`, !fit.length, fit.slice(0, 6).join(" | "));
      await page.locator(".bar-pin-search").fill("");
      const nE = (st.pinPuts || []).length;
      await page.locator(".bar-pins-only").check(); await page.waitForTimeout(800);
      const pOnly = putsOf(st).slice(nE);
      await page.getByRole("button", { name: T(/^Done$/, /^Terminé$/) }).first().click().catch(() => {});
      await page.waitForFunction(() => document.querySelectorAll(".bar-grid .bar-box").length === 3, null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(300);
      const o4 = await order(page), s4 = await sub(page);
      if (process.env.P37_OUT) await page.screenshot({ path: `${process.env.P37_OUT}/${ENGINE}-${W}-${LG}-only.png` });
      check(`${tag}e "${T("Only my list", "Seulement ma carte")}" → PUT { [bon3, bon5, bon4], pins_only: true } → the grid = EXACTLY the 3 pins, subtitle "${T("Your drinks list", "Votre carte")}"`,
        JSON.stringify(pOnly) === JSON.stringify([{ product_ids: ["bon3", "bon5", "bon4"], pins_only: true }]) && JSON.stringify(o4) === JSON.stringify(["📌bon3", "📌bon5", "📌bon4"])
        && s4 === T("Your drinks list", "Votre carte"), JSON.stringify({ pOnly, o4, s4 }));
      check(`${tag} owner: no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
      await ctx.close();
    }
    if (W === 360) {
      {
        const { ctx, page, errs, st } = await session(`${tag} cashier`, { ...base, pins: PINS, canSetup: false });
        await page.waitForFunction(() => document.querySelector('.bar-grid .bar-box[data-pinned="1"]'), null, { timeout: 60000 });
        const o = await order(page);
        await more(page, "bon1").click(); await page.locator(".bar-fin-card").waitFor({ timeout: 15000 });
        const pinBtns = await page.locator(".bar-fin-card .bar-pin-btn").count();
        const calls = await page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /quick-pins/.test(n)));
        check(`${tag}g a CASHIER: the 📌 order (Mutzig, Coca first), the ⋯ card has NO Pin button, quick-pins never called`,
          o[0] === "📌bon5" && o[1] === "📌bon3" && pinBtns === 0 && !calls.length && !(st.pinPuts || []).length, JSON.stringify({ o, pinBtns, calls }));
        check(`${tag} cashier: no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
        await ctx.close();
      }
      {
        const { ctx, page, errs } = await session(`${tag} refused save`, { ...base, pins: PINS, pinFail: true });
        await page.waitForFunction(() => document.querySelector('.bar-grid .bar-box[data-pinned="1"]'), null, { timeout: 60000 });
        await more(page, "bon1").click();
        await page.locator('.bar-fin-card .bar-pin-btn[data-pin="on"]').click({ timeout: 15000 }); await page.waitForTimeout(900);
        const open = await page.locator(".bar-fin-card").count(), note = (await page.locator(".bar-fin-card .bar-pin-note").innerText().catch(() => "")).trim();
        check(`${tag}h a refused save (404): the card STAYS open with the server's words`, open === 1
          && note === T("A product is not on the menu any more — refresh and try again.", "Un produit n'est plus au menu — actualisez et réessayez."), JSON.stringify({ open, note }));
        check(`${tag} refused: no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
        await ctx.close();
      }
      {
        const { ctx, page, errs } = await session(`${tag} server without 20261207a`, { ...base, pinsNotReady: true });
        await page.waitForFunction(() => document.querySelectorAll(".bar-grid .bar-box").length >= 6, null, { timeout: 60000 });
        await more(page, "bon1").click(); await page.locator(".bar-fin-card").waitFor({ timeout: 15000 });
        const pinBtns = await page.locator(".bar-fin-card .bar-pin-btn").count();
        await page.locator(".bar-fin-card button", { hasText: T("Close", "Fermer") }).last().click();
        await page.getByRole("button", { name: T(/Set up tables/, /Configurer les tables/) }).first().click();
        const nr = (await page.locator(".bar-pins-setup").innerText({ timeout: 15000 }).catch(() => "")).replace(/\s+/g, " ");
        check(`${tag}n a server without 20261207a: no Pin button; Set up says "${T("Not switched on on this server yet.", "Pas encore activé sur ce serveur.")}"`,
          pinBtns === 0 && nr.includes(T("Not switched on on this server yet.", "Pas encore activé sur ce serveur.")), JSON.stringify({ pinBtns, nr: nr.slice(0, 160) }));
        check(`${tag} not-ready: no page errors`, !errs.length, errs.slice(0, 2).join(" | "));
        await ctx.close();
      }
    }
  }
  // P37S: the subtitle says where the boxes come from — "Today's" ONLY when it is today's (Peter 2026-12-02)
  for (const LG of (process.env.P37_LANGS || "en,fr").split(",")) if (want("P37S") || want(`P37S-${LG}`)) {
    const fr = LG === "fr", tag = `P37S ${LG.toUpperCase()} ${ENGINE}`;
    const CASES = [["today", fr ? "Meilleures ventes du jour" : "Today's best sellers"], ["sales", fr ? "Meilleures ventes (30 jours)" : "Best sellers (30 days)"],
      ["stock", fr ? "En stock ici" : "In stock here"], [null, fr ? "Articles" : "Products"], ["old", fr ? "Meilleures ventes" : "Best sellers"]];
    const got = [];
    for (const [b, want2] of CASES) {
      const { ctx, page, errs } = await session(`${tag} basis ${b}`, { viewport: { width: 390, height: 800 }, phone: true, lang: LG, noWait: true, ...(b === "old" ? {} : { pins: {}, basis: b }) });
      await page.waitForFunction(() => document.querySelectorAll(".bar-grid .bar-box").length >= 6, null, { timeout: 60000 });
      await page.waitForFunction((w) => document.querySelector(".bar-quick-sub")?.textContent.trim() === w, want2, { timeout: 8000 }).catch(() => {});
      got.push({ b, s: (await page.locator(".bar-quick-sub").innerText()).trim(), want: want2, errs: errs.length });
      await ctx.close();
    }
    check(`${tag} subtitle by where the boxes come from: ${CASES.map((c) => `${c[0]} → "${c[1]}"`).join(" · ")}`, got.every((g) => g.s === g.want && !g.errs), JSON.stringify(got));
  }
  // P31 (4c DUPLICATE GUARD): a request the server marks same_as → "⚠ same as hh:mm" (FR "identique à"), Lagos time; others none
  for (const P31 of ["P31", "P31F"]) if (want(P31) || want("P31")) {
    const fr = P31 === "P31F";
    const RQ = [{ id: "rqa", source: "qr", created_at: "2026-12-01T16:39:57.000Z", visit_id: "gva", table: { id: "t2", label: "T2" }, is_vip: false, lines: [{ product_id: "bon2", quantity: 1, name: "Bon Guinness" }] },
      { id: "rqb", source: "qr", created_at: "2026-12-01T16:41:47.000Z", same_as: "2026-12-01T16:39:57.000Z", visit_id: "gvb", table: { id: "t2", label: "T2" }, is_vip: false, lines: [{ product_id: "bon2", quantity: 1, name: "Bon Guinness" }] }];
    const { ctx, page, errs } = await session(`${P31} same-as tag (${fr ? "FR" : "EN"})`, { orders: [], requests: RQ, lang: fr ? "fr" : "en" });
    await settle(page, BON, 600);
    await page.locator("#bar-orders-btn").click(); await page.locator(".bar-request-row").first().waitFor({ timeout: 15000 });
    const tb = (await page.locator('.bar-request-row[data-request="rqb"] .brq-same').innerText().catch(() => "")).trim();
    check(`${P31}a the repeat (T2, 17:41) says "⚠ ${fr ? "identique à" : "same as"} 17:39" (Lagos); the first has no tag`,
      tb === `⚠ ${fr ? "identique à" : "same as"} 17:39` && (await page.locator('.bar-request-row[data-request="rqa"] .brq-same').count()) === 0, tb);
    check(`${P31} no page errors`, !errs.length, errs.slice(0, 2).join(" | ")); await ctx.close();
  }
  // P32 (4c): /bar?code=<Bepanda's code> (the login's next) → Bar Mode on BEPANDA, the address cleaned; an unknown code →
  // "You don't work at that branch" and the usual bar
  if (want("P32")) {
    const a = await session("P32 /bar?code= picks the branch", { path: "/bar?code=BepCodeAbcdefghij123456" });
    await settle(a.page, BEP, 600);
    check("P32a /bar?code=<Bepanda> → Bar Mode on Bepanda (its products), the address back to /bar", (await a.page.locator(".bar-select").inputValue()) === BEP
      && new URL(a.page.url()).search === "", `${await a.page.locator(".bar-select").inputValue()} ${a.page.url()}`);
    await a.ctx.close();
    const b = await session("P32 unknown code", { path: "/bar?code=ZzzCodeAbcdefghij123456" });
    await settle(b.page, BON, 600);
    const m = (await b.page.locator(".bar-msg").allInnerTexts()).join(" | ");
    check("P32b an unknown code → \"You don't work at that branch — here is your bar.\", Bonaberri", /You don't work at that branch/.test(m) && (await b.page.locator(".bar-select").inputValue()) === BON, m);
    check("P32 no page errors", !a.errs.length && !b.errs.length, a.errs.concat(b.errs).join(" | ")); await b.ctx.close();
  }
  // P33 (4c TABLE PADS, owner / manager): Set up → "Table pads" → T2 → "Use this device as a pad" → POST { table_id: t2 }, the
  // key kept on THIS device → "Start the pad" → logged out: auth gone, the pad key KEPT, the device on /order/pad.
  // A pad device in Bar Mode: the banner; "Stop pad mode" (owner) → confirm → POST revoke → the key removed; a cashier
  // (can_setup false) has no Stop button.
  if (want("P33")) {
    const { ctx, page, st, errs } = await session("P33 table pads: make, start, banner, stop", { pads: [] });
    const dialogs = []; page.on("dialog", (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
    await settle(page, BON, 600);
    await page.getByRole("button", { name: /Set up tables/ }).first().click();
    await page.locator(".bar-pads").waitFor({ timeout: 15000 });
    const none = (await page.locator(".bar-pads").innerText()).includes("No pad yet.");
    await page.selectOption("#pad-table", "t2"); await page.locator("#pad-make").click();
    await page.locator("#pad-start").waitFor({ timeout: 15000 });
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("stenamo-pad-v1") || "null"));
    check("P33a Set up → Table pads: \"No pad yet.\" → T2 → Use this device as a pad → POST /bar/<bon>/pads { table_id: t2 }; the key kept on the device; \"Start the pad\"",
      none && (st.padWrites || []).length === 1 && st.padWrites[0].p === `/bar/${BON}/pads` && JSON.stringify(st.padWrites[0].body) === JSON.stringify({ table_id: "t2" })
      && kept?.key === "padkey_" + "z".repeat(40) && kept?.table === "T2" && (await page.locator(".bar-pad-row").count()) === 1, JSON.stringify({ none, w: st.padWrites, kept }));
    await page.route((u) => u.pathname === "/order/pad", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>pad</title><p id=padpage>pad</p>" }));   // the local server has no /order rewrite
    await page.locator("#pad-start").click();
    await page.waitForURL(/\/order\/pad$/, { timeout: 20000 }).catch(() => {});
    const after = await page.evaluate(() => ({ auth: localStorage.getItem("mp-auth"), pad: JSON.parse(localStorage.getItem("stenamo-pad-v1") || "null") }));
    check("P33b Start the pad → logged out (POST /auth/logout, no auth left), the pad key KEPT, the device on /order/pad", new URL(page.url()).pathname === "/order/pad"
      && st.loggedOut === 1 && !(after.auth && JSON.parse(after.auth)?.state?.token) && after.pad?.key === kept?.key, JSON.stringify({ url: page.url(), after, lo: st.loggedOut }));
    check("P33 no page errors", !errs.length, errs.slice(0, 2).join(" | ")); await ctx.close();
    const PADV = { key: "padkey_" + "y".repeat(40), id: "pad7", table: "T3", branch_id: BON };
    const o = await session("P33 a pad device in Bar Mode (owner)", { pad: PADV, pads: [{ id: "pad7", table: { id: "t3", label: "T3" }, created_by_name: "Boss Dozie", created_at: new Date().toISOString() }] });
    const dl = []; o.page.on("dialog", (d) => { dl.push(d.message()); d.accept().catch(() => {}); });
    await settle(o.page, BON, 600);
    const ban = (await o.page.locator(".bar-pad-banner").innerText()).replace(/\s+/g, " ");
    await o.page.locator("#pad-stop").click(); await o.page.waitForTimeout(1200);
    const gone = await o.page.evaluate(() => localStorage.getItem("stenamo-pad-v1"));
    check("P33c a pad device: \"This device is the table pad for T3 …\" + Back to the pad + Stop pad mode (owner) → confirm → POST /bar/pads/pad7/revoke → the key removed, the banner gone",
      /table pad for T3/.test(ban) && dl.length === 1 && (o.st.padWrites || []).some((w) => w.p === "/bar/pads/pad7/revoke") && gone === null && (await o.page.locator(".bar-pad-banner").count()) === 0,
      JSON.stringify({ ban, dl, w: o.st.padWrites, gone }));
    await o.ctx.close();
    const c = await session("P33 a pad device, cashier (no setup)", { pad: PADV, canSetup: false });
    await settle(c.page, BON, 600);
    check("P33d a cashier on a pad: the banner + Back to the pad, NO Stop pad mode", (await c.page.locator(".bar-pad-banner").count()) === 1 && (await c.page.locator("#pad-back").count()) === 1
      && (await c.page.locator("#pad-stop").count()) === 0, "");
    check("P33 no page errors (2)", !o.errs.length && !c.errs.length, o.errs.concat(c.errs).join(" | ")); await c.ctx.close();
  }
  // P34 (4c): the login follows ONLY next=/bar?code=<code> → Bar Mode on that branch; another next → the app as before
  if (want("P34")) {
    const a = await session("P34 login next=/bar?code=<Bepanda>", { loggedOut: true, noWait: true, path: "/login?next=" + encodeURIComponent("/bar?code=BepCodeAbcdefghij123456") });
    await a.page.locator('input[type="tel"]').fill("699000101"); await a.page.locator('input[type="password"]').fill("x"); await a.page.locator('button[type="submit"]').click();
    await a.page.waitForURL(/\/bar/, { timeout: 30000 }).catch(() => {}); await settle(a.page, BEP, 600).catch(() => {});
    check("P34a login with next=/bar?code=<Bepanda> → Bar Mode on Bepanda", new URL(a.page.url()).pathname === "/bar" && (await a.page.locator(".bar-select").inputValue().catch(() => "")) === BEP, a.page.url());
    await a.ctx.close();
    const b = await session("P34 login next=https://evil.example", { loggedOut: true, noWait: true, path: "/login?next=" + encodeURIComponent("https://evil.example/bar") });
    await b.page.locator('input[type="tel"]').fill("699000101"); await b.page.locator('input[type="password"]').fill("x"); await b.page.locator('button[type="submit"]').click();
    await b.page.waitForTimeout(3000);
    check("P34b next=https://evil.example/bar → ignored: the normal home (/) on our own host (a next that is not /bar?code=<code> is never followed)", new URL(b.page.url()).hostname === new URL(BASE).hostname && new URL(b.page.url()).pathname === "/", b.page.url());
    const c = await session("P34 a pad device on /login", { loggedOut: true, noWait: true, pad: { key: "padkey_" + "y".repeat(40), id: "pad7", table: "T3" }, path: "/login" });
    await c.page.locator("#back-to-pad").waitFor({ timeout: 15000 }).catch(() => {});
    check("P34c a pad device on the login page → \"← Back to the table pad\" → /order/pad", (await c.page.locator("#back-to-pad").getAttribute("href").catch(() => null)) === "/order/pad", "");
    check("P34 no page errors", !a.errs.length && !b.errs.length && !c.errs.length, a.errs.concat(b.errs, c.errs).join(" | ")); await b.ctx.close(); await c.ctx.close();
  }
  // ── P40 PRODUCT PHOTOS (Peter 2026-12-02): Bar Mode taps never wait on images; thumbnail only; switch OFF = no request
  const WEBP = Buffer.from("UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=", "base64");
  for (const [id, lang, mode] of [["P40", "en", "on"], ["P40F", "fr", "on"], ["P40O", "en", "off"]]) if (want(id)) {
    const a = await session(`${id} Bar Mode, photos ${mode.toUpperCase()}, ${lang.toUpperCase()} 360 px, every image HELD`, { photos: mode, lang, viewport: { width: 360, height: 740 }, phone: true });
    // phone width: the cart is a bottom sheet (no .bar-cart) — wait on the grid; read the cart from the app's own saved draft
    await a.page.waitForFunction(() => document.querySelectorAll(".bar-grid .bar-box").length >= 6, null, { timeout: 60000 });
    await a.page.waitForTimeout(900);
    const cartNames = (page) => page.evaluate((B) => { try { const d = JSON.parse(localStorage.getItem("mp-pos-draft-cart")).state.drafts[`u1::${B}::bar`];   // the bar's own cart key
      return (d && d.items || []).map((i) => i.name).sort(); } catch { return null; } }, BON)
      .then((r) => (r && r.length ? r : a.page.evaluate(() => String(localStorage.getItem("mp-pos-draft-cart")).slice(0, 600))));
    const boxes = () => a.page.evaluate(() => [...document.querySelectorAll(".bar-box")].slice(0, 6).map((b) => { const r = b.getBoundingClientRect(); const p = b.querySelector(".bar-box-pic"); const q = p && p.getBoundingClientRect();
      return { top: Math.round(r.top), h: Math.round(r.height), pic: p ? p.tagName : null, pw: q && Math.round(q.width), ph: q && Math.round(q.height) }; }));
    const b0 = await boxes();
    const t0 = Date.now(); await tap(a.page, ["Bon Castel", "Bon Guinness", "Bon Coca"]); const tapMs = Date.now() - t0;
    const cart = await cartNames(a.page);
    const reqs = a.st.photoReqs.slice();
    const head = (await a.page.locator(".bar-quick-title").innerText().catch(() => "")).trim();
    if (mode === "on") {
      check(`${id}a 3 taps land in the cart (${tapMs} ms) while NO image has been answered`, same(cart, ["Bon Castel", "Bon Guinness", "Bon Coca"]) && a.st.photoHeld.length > 0 && tapMs < 3000,
        JSON.stringify({ cart, held: a.st.photoHeld.length, tapMs }));
      check(`${id}b only THUMBNAILS are asked for (${reqs.length}), never the original photo`, reqs.length > 0 && reqs.every((u) => /\/t-[^/]+\.webp$/.test(u)), JSON.stringify(reqs.slice(0, 4)));
      for (const r of a.st.photoHeld.splice(0)) await r.fulfill({ status: 200, contentType: "image/webp", headers: { "cache-control": "public, max-age=31536000" }, body: WEBP }).catch(() => {});
      await a.page.waitForTimeout(800);
      const b1 = await boxes();
      check(`${id}c when the images arrive no box moves or changes size; title "${lang === "en" ? "Quick sell" : "Vente rapide"}"`, JSON.stringify(b0.map((x) => [x.top, x.h, x.pw, x.ph])) === JSON.stringify(b1.map((x) => [x.top, x.h, x.pw, x.ph]))
        && b1.every((x) => x.pic === "IMG") && head === (lang === "en" ? "Quick sell" : "Vente rapide"), JSON.stringify({ b0, b1, head }));
    } else {
      check(`${id}a switch OFF: ZERO image requests, the neutral icons shown, 3 taps in the cart`, reqs.length === 0 && b0.every((x) => x.pic && x.pic !== "IMG") && same(cart, ["Bon Castel", "Bon Guinness", "Bon Coca"]),
        JSON.stringify({ reqs, b0, cart }));
    }
    check(`${id} no horizontal scroll, no page errors`, (await a.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)) && !a.errs.length, a.errs.join(" | "));
    await a.ctx.close();
  }
} catch (e) {
  fails++; console.log(`  FAIL  probe stopped: ${e.message.split("\n")[0]}`);
  if (process.env.BAR_CART_SHOT && lastPage) await lastPage.screenshot({ path: process.env.BAR_CART_SHOT }).catch(() => {});
} finally {
  await browser.close(); server.close();
}
console.log(`\n${fails ? `FAIL — ${fails} check(s) failed, ${passes} passed` : `PASS — ${passes}/${passes}: each branch keeps its own Home cart`}${TEETH ? `  (TEETH ${TEETH}: ${fails ? "red as required" : "STILL GREEN — the probe has no teeth!"})` : ""}\n`);
process.exit(TEETH ? (fails ? 0 : 1) : (fails ? 1 : 0));
