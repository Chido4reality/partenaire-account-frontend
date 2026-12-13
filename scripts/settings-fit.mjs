// SETTINGS-FIT (2026-12-13) — "no page wider than the screen" on EVERY Settings tab. The REAL SettingsPage (esbuild, the
// app's own CSS through PostCSS — same build as scripts/paypal-page-fit.mjs); ONLY utils/api is replaced by an in-page mock.
// Bug (vc126 internal test, ~390 px phone, Dozie Tube & Tyre): Settings → Warehouses & Shops shifted the whole page left
// and cut text — the location card's action row (Set active + Show product photos + Edit) never wrapped.
// Data shapes from PROD (read-only 2026-12-13): Dozie Tube & Tyre 3 shops + 2 warehouses (one the goods buffer), 10 staff,
// names ≤ 44 chars; EST LE SOLDEUR 2 shops + 2 warehouses, 13 staff. Names / phones below are synthetic, same lengths.
// Plus "long": 8 locations with long names + addresses, staff names with no spaces — the worst case.
// Sizes 360 · 390 · 430 · 768 · 1024, EN + FR, owner (every owner tab) + manager (Warehouses & Shops, Staff, Account).
// Checks per tab: page scrollWidth ≤ viewport (names the elements that stick out); on Warehouses & Shops every card and
// every action (Set active / Active, Show product photos, Edit) inside the screen and not cut; no page error.
// Screenshots: <tmp>/settings-fit-shots/<org>-<role>-<tab>-<size>-<lang>.png
// Teeth: SF_TEETH=1 = the location card's actions back on one row (the vc126 bug) · 2 = the tab bar no longer wraps
// Run: node scripts/settings-fit.mjs — SPLIT by default (scripts/lib/splitRun.mjs) · SF_NOSPLIT=1 = one process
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
const TEETH = process.env.SF_TEETH || "";
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const TMP = resolve(ROOT, "scripts", "__settingsfit");
const OUT = resolve(os.tmpdir(), `settings-fit-app${TEETH ? "-teeth" + TEETH : ""}`);
const SHOTS = resolve(os.tmpdir(), "settings-fit-shots");

const SET = /pages\/SettingsPage\.jsx$/;
const MUTATIONS = {
  1: [{ file: SET, from: 'data-loc-card={loc.id} style={{ background: "var(--bg-card)", border: `1px solid ${isActive ? "var(--brand)" : "var(--border)"}`, borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}',
        to: 'data-loc-card={loc.id} style={{ background: "var(--bg-card)", border: `1px solid ${isActive ? "var(--brand)" : "var(--border)"}`, borderRadius: 12, padding: "16px 20px", display: "flex", alignItems: "center", gap: 16 }}' },
      { file: SET, from: '<div data-loc-actions style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }}>',
        to: '<div data-loc-actions style={{ display: "flex", gap: 8, alignItems: "center" }}>' }],
  2: [{ file: SET, from: 'borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>', to: 'borderBottom: "1px solid var(--border)" }}>' }],
};
if (TEETH && !MUTATIONS[TEETH]) { console.error(`unknown SF_TEETH=${TEETH}`); process.exit(2); }

const PHASE = process.env.SPLIT_PHASE || "all";
const SIZE_LIST = [["360", 360, 740], ["390", 390, 844], ["430", 430, 932], ["768", 768, 1024], ["1024", 1024, 768]];
const ORGS = ["dozie", "soldeur", "long"];
const ROLES = ["owner", "manager"];
if (!process.env.SPLIT_CHILD && !process.env.SF_NOSPLIT) {
  const { splitRun } = await import("./lib/splitRun.mjs");
  const cases = [];
  for (const [size] of SIZE_LIST) for (const lang of ["en", "fr"]) for (const org of ORGS) for (const role of ROLES)
    if (role === "owner" || org === "dozie") cases.push({ label: `${size} ${lang} ${org} ${role}`, env: { SF_SIZE: size, SF_LANG: lang, SF_ORG: org, SF_ROLE: role } });
  await splitRun({ name: "Settings: no page wider than the screen on every tab (Dozie / Soldeur / long data), 360/390/430/768/1024, EN + FR", script: fileURLToPath(import.meta.url), cases, teeth: !!TEETH });
}

let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 400)}]` : ""}`); };

// ── data in the backend's shapes (lengths from prod; text synthetic) ─────────
const loc = (id, type, name, address, phone, extra = {}) => ({ id, org_id: "o1", type, name, address, phone, is_active: true, show_product_photos: false, sales_mode: "direct", kind: null, ...extra });
const DATA = {
  dozie: {
    locations: [loc("l1", "shop", "Bonaberri Shop", "Rue 1234 Bonaberri Dla", "677000001"), loc("l2", "shop", "Swedish store", null, null),
      loc("l3", "shop", "Bependa Shop", "Bependa Dla", "677000002"), loc("l4", "warehouse", "Principal Magazine", "Akwa", "677000003"),
      loc("l5", "warehouse", "Zone tampon", null, null, { kind: "goods_buffer" })],
    staff: [["Owner", "owner"], ["Mgr1", "manager"], ["Account", "accountant"], ["Aaaaaaaaaa Bbbbbbbbbbb Ccccccccccc Dddddddddd", "cashier"], ["Cashier Two", "cashier"],
      ["Cashier Three Name", "cashier"], ["Cashier Four", "cashier"], ["Warehouse Keeper Long Name", "warehouse"], ["Store Keeper", "warehouse"]],
  },
  soldeur: {
    locations: [loc("l1", "shop", "Headquarter ", "Rue 1234 Bonaberri Dla", "677000001"), loc("l2", "shop", "Branch ", "Bependa Dla", "677000002"),
      loc("l4", "warehouse", "Principal Magazine", "Akwa", "677000003"), loc("l5", "warehouse", "Zone tampon", null, null, { kind: "goods_buffer" })],
    staff: [["Soldeur Owner N", "owner"], ["Soldeur Manager1", "manager"], ...Array.from({ length: 9 }, (_, i) => [`Cashier Number ${i + 1} Nam`, "cashier"]), ["Keeper One", "warehouse"], ["Keeper Two", "warehouse"]],
  },
  long: {
    locations: [...Array.from({ length: 6 }, (_, i) => loc(`l${i + 1}`, "shop", `Boutique Principale du Grand Marché Numéro ${i + 1}`, "Carrefour Ndokoti, en face de la pharmacie du Rond-Point, Douala", "+237 677 000 000")),
      loc("l7", "warehouse", "Magasin Central de Stockage des Pneus et Chambres", "Zone industrielle de Bonabéri, entrée côté rails", "677000003"),
      loc("l8", "warehouse", "Zone tampon", null, null, { kind: "goods_buffer" })],
    staff: [["Owner", "owner"], ["Mgr1", "manager"], ...Array.from({ length: 10 }, (_, i) => [`Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa${i}`, i % 2 ? "cashier" : "warehouse"])],
  },
};
const staffRows = (org) => DATA[org].staff.map(([full_name, role], i) => ({ id: `u${i + 1}`, full_name, role, phone: `6770000${String(i).padStart(2, "0")}`, is_active: true,
  assigned_location_id: "l1", assigned_location_name: DATA[org].locations[0].name, last_seen_at: new Date(Date.now() - 3600e3).toISOString(), online: i % 3 === 0 }));

if (PHASE !== "run") {
mkdirSync(TMP, { recursive: true });
writeFileSync(resolve(TMP, "api-mock.js"), `
const P = new URLSearchParams(location.search);
const D = JSON.parse(decodeURIComponent(P.get("d") || "{}"));
const ok = (data) => Promise.resolve({ data });
const plan = { plan_id: "pro_plus", effective_plan: "pro_plus", trial_active: false, plan_expires_at: "2027-07-20T00:00:00Z", subscription_status: "active", plan: { name: "Pro Plus" } };
const api = {
  get: (url) => {
    const u = url.split("?")[0];
    if (u === "/subscriptions/my-plan") return ok({ success: true, data: plan });
    if (u === "/locations") return ok({ success: true, data: D.locations });
    if (u === "/auth/staff") return ok({ success: true, data: D.staff });
    if (u === "/settings") return ok({ success: true, data: { name: "Probe Shop Name", city: "Douala", country: "Cameroun", currency: "XAF", phone: "677000000", address: "Rue 1234 Bonaberri Dla", drawer_mode: "shared", receipt_footer: "Merci" } });
    if (u === "/cities") return ok({ success: true, data: ["Douala", "Yaoundé", "Bafoussam"] });
    if (u === "/shifts/open-in-org") return ok({ success: true, data: { shifts: [] } });
    if (u === "/subscriptions/receipts") return ok({ success: true, data: [
      { id: "r1", receipt_number: "SB-2026-000368", receipt_date: "2026-12-11", plan_id: "pro", plan_name: "Pro", months: 3, amount: 45000, currency: "XAF", method: "paypal", kind: "receipt", period_from: "2026-12-11", period_to: "2027-03-11", share_path: "/r/1" }],
      can_manage: true, managers_allowed: false, email: { available: true } });
    if (u === "/staff/attendance/team") return ok({ success: true, data: [] });
    if (u === "/auth/me") return ok({ success: true, user: D.me });
    return ok({ success: true, data: null });
  },
  post: () => ok({ success: true, data: {} }), patch: () => ok({ success: true }), put: () => ok({ success: true, data: {} }), delete: () => ok({ success: true }),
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
import { useAuthStore, useLangStore, useSettingsStore } from "../../src/store";
import SettingsPage from "../../src/pages/SettingsPage";
const P = new URLSearchParams(location.search);
const D = JSON.parse(decodeURIComponent(P.get("d") || "{}"));
const org = { id: "o1", name: "Probe Shop Name", currency: "XAF", country: "Cameroun", plan_id: "pro_plus", subscription_status: "active", lite_mode: false };
useAuthStore.setState({ user: D.me, org, token: "t" });
useLangStore.setState({ lang: P.get("lang") || "en" });
useSettingsStore.setState({ selectedLocation: D.locations[0] });
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={qc}><SettingsPage /></QueryClientProvider></MemoryRouter>);
`);
const mutate = MUTATIONS[TEETH] || [];
const hits = mutate.map(() => 0);
await build({
  entryPoints: { bundle: resolve(TMP, "entry.jsx") }, outdir: OUT, bundle: true, format: "esm",
  jsx: "automatic", loader: { ".js": "jsx", ".png": "file", ".svg": "file", ".woff2": "file", ".jpg": "file", ".webp": "file", ".mp3": "file" },
  define: { "import.meta.env": JSON.stringify({ MODE: "settings-fit", DEV: false, PROD: true, VITE_API_URL: "/api" }), "process.env.NODE_ENV": '"production"' },
  logLevel: "error", external: ["https://*"], publicPath: "/",
  plugins: [{ name: "settings-fit", setup(b) {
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

// What sticks out: elements whose right edge passes the screen, outside any box that scrolls sideways on purpose.
const MEASURE = () => {
  const W = document.documentElement.clientWidth, out = [];
  const scrollsX = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden") return true; } return false; };
  for (const el of document.querySelectorAll("#root *")) {
    const r = el.getBoundingClientRect(); if (!r.width || r.right <= W + 1 || scrollsX(el)) continue;
    if ([...el.children].some((c) => c.getBoundingClientRect().right > W + 1)) continue;   // report the innermost only
    out.push(`${el.tagName.toLowerCase()}${el.dataset.locActions !== undefined ? "[data-loc-actions]" : ""}"${(el.textContent || "").trim().slice(0, 24)}" →${Math.round(r.right)}`);
  }
  return { W, sw: document.scrollingElement.scrollWidth, out: out.slice(0, 6) };
};

for (const [size, W, H] of SIZE_LIST.filter(([n]) => !process.env.SF_SIZE || process.env.SF_SIZE === n))
for (const lang of ["en", "fr"].filter((l) => !process.env.SF_LANG || process.env.SF_LANG === l))
for (const org of ORGS.filter((o) => !process.env.SF_ORG || process.env.SF_ORG === o))
for (const role of ROLES.filter((r) => !process.env.SF_ROLE || process.env.SF_ROLE === r)) {
  if (role === "manager" && org !== "dozie") continue;
  const staff = staffRows(org), me = role === "owner" ? { ...staff[0], org_id: "o1" } : { ...staff[1], org_id: "o1" };
  const d = { locations: DATA[org].locations, staff, me };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 800 });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(String(e.message || e).slice(0, 200)));
  const base = `${size} ${lang} ${org} ${role}`;
  try {
    await page.goto(`${BASE}/?lang=${lang}&d=${encodeURIComponent(JSON.stringify(d))}`);
    await page.locator(".page-title").waitFor({ timeout: 8000 });
    const tabs = await page.evaluate(() => [...document.querySelector(".page-header").nextElementSibling.querySelectorAll("button")].map((b) => b.textContent.trim()));
    check(`${base}: tabs shown`, tabs.length >= (role === "owner" ? 6 : 3), tabs.join(" | "));
    for (const [ti, tname] of tabs.entries()) {
      await page.evaluate((i) => document.querySelector(".page-header").nextElementSibling.querySelectorAll("button")[i].click(), ti);
      await page.waitForTimeout(350);
      const tag = `${base} · ${tname}`;
      const m = await page.evaluate(MEASURE);
      check(`${tag}: page not wider than the screen`, m.sw <= m.W + 1, `scrollWidth ${m.sw} > ${m.W}: ${m.out.join(" ; ")}`);
      if (ti === 0) {
        const cards = await page.evaluate(() => [...document.querySelectorAll("[data-loc-card]")].map((c) => {
          const W = document.documentElement.clientWidth, r = c.getBoundingClientRect();
          const acts = [...c.querySelectorAll("[data-loc-actions] > *")].map((a) => { const ar = a.getBoundingClientRect(); return { t: a.textContent.trim(), in: ar.left >= r.left - 0.5 && ar.right <= Math.min(W, r.right) + 0.5, cut: a.scrollWidth > a.clientWidth + 1 }; });
          const name = c.querySelector("[data-loc-name]"), nr = name && name.getBoundingClientRect();
          return { in: r.left >= -0.5 && r.right <= W + 0.5, acts, nameOk: !!name && nr.right <= r.right + 0.5 && name.scrollWidth <= name.clientWidth + 1 };
        }));
        const want = DATA[org].locations.length;
        check(`${tag}: one card per location (${want})`, cards.length === want, String(cards.length));
        const bad = cards.map((c, i) => (!c.in || !c.nameOk || c.acts.some((a) => !a.in || a.cut)) ? `#${i + 1} ${JSON.stringify(c)}` : null).filter(Boolean);
        check(`${tag}: every card, name and action (Set active / Active, photos, Edit) inside the screen, not cut`, bad.length === 0, bad.join(" | "));
        const photos = cards.reduce((n, c) => n + c.acts.filter((a) => /photo/i.test(a.t)).length, 0);
        check(`${tag}: "Show product photos" on every shop card (owner + manager)`, photos === DATA[org].locations.filter((l) => l.type === "shop").length, String(photos));
        await page.screenshot({ path: resolve(SHOTS, `${org}-${role}-locations-${size}-${lang}.png`), fullPage: true });
      } else if (Number(size) <= 390) {
        await page.screenshot({ path: resolve(SHOTS, `${org}-${role}-tab${ti}-${size}-${lang}.png`), fullPage: true });
      }
    }
    check(`${base}: no page error`, errs.length === 0, errs.join(" | "));
  } catch (e) {
    check(`${base}: ran to the end`, false, e.message.split("\n")[0] + (errs.length ? ` · page error: ${errs.join(" | ")}` : ""));
  } finally { await ctx.close(); }
}
await browser.close(); server.close();

if (TEETH) {
  console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — the check has no teeth"}`);
  process.exit(fails ? 0 : 1);
}
console.log(fails ? `\nFAIL — ${fails} check(s) failed, ${passes} passed` : `\nPASS — ${passes}/${passes}: Settings fits the screen on every tab (shots in ${SHOTS})`);
process.exit(fails ? 1 : 0);
