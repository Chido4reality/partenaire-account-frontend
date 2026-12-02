// F1 (Peter 2026-12-02) — the guest page's claim when the server SAVED the visit but its answer was lost. A local fake
// guest API that keeps the visit it saved (like the real server: the same client_token on the same table → the same
// visit again; anything else on a taken table → 409 table_taken). The real public/order.html, headless Chrome, 360 px.
// Nothing reaches staging. One case per call: CLAIM_ONLY=<case>. Teeth (each verified RED): newkey → C4, noretry → C1
// and C4, keepkey → C3. NOT a tooth: noretry on C2 still passes — Chrome itself re-sends a POST whose kept-alive socket
// was reset, so C2 proves the outcome on a dropped connection, not the page's own retry (C1 / C4 prove that).
//   C1 (FR) save, then 500 → retried with the SAME client_token → menu; 2 POSTs; token 43 chars base64url; the page then
//      uses that token (GET /visit header); the stored claim key is cleared; no error text
//   C2 (EN) save, then the connection DROPS (no answer) → same as C1
//   C3 (FR) 409 table_taken → ONE POST (a refusal is never retried), « Cette table vient d'être prise — demandez à un
//      serveur. », the stored key cleared
//   C4 (FR) 500 ×3 → 3 POSTs (same token), « Impossible de commencer — réessayez. », key KEPT; tap again → the 4th POST
//      carries the same token → menu
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const ONLY = process.env.CLAIM_ONLY || "", MUT = process.env.CLAIM_MUTATE || "";
const CODE = "AbCdEfGhIjKlMnOpQrStUv12", KEY = "stenamo-claim-v1";
let passes = 0, fails = 0;
const check = (name, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : "  [" + String(detail).slice(0, 600) + "]"}`); };

const MUTATIONS = {
  newkey: [`if (!c || c.t !== id || !c.k) {`, `if (true) {`],
  noretry: [`if ((r.status === 0 || r.status >= 500) && tries > 0 && body.client_token)`, `if (false)`],
  keepkey: [`if (r.status !== 0 && r.status < 500) claimDone();`, ``],
};
let HTML = readFileSync(resolve(ROOT, "public/order.html"), "utf8");
if (MUT) {
  const [from, to] = MUTATIONS[MUT] || [];
  if (!from || HTML.split(from).length !== 2) throw new Error(`mutation ${MUT}: anchor not found exactly once`);
  HTML = HTML.replace(from, () => to);
  console.log(`MUTATED: ${MUT}`);
}

const CATS = [{ name: "Boissons", name_en: "Drinks" }];
const ITEMS = Array.from({ length: 6 }, (_, k) => ({ id: "p" + k, name: `Produit ${k + 1}`, name_en: `Product ${k + 1}`, unit: null, category: CATS[0], price: 500 + k * 100, vip: false }));
const TABLES = [{ id: "t1", label: "T1", vip: false, free: true }, { id: "t2", label: "T2", vip: false, free: true }];
const timing = () => { const t = Date.now(); return { idle_min: 30, confirm_min: 5, last_active_at: new Date(t).toISOString(), ask_at: new Date(t + 1.8e6).toISOString(), ends_at: new Date(t + 2.1e6).toISOString() }; };
const menu = () => ({ table: { label: "T1", vip: false }, paused: false, items: ITEMS });
let ST = null;   // per case: { plan: [...], saved: null, posts: [], visitToks: [] }
const B64 = /^[A-Za-z0-9_-]{43}$/;

function claimAnswer(body) {   // the real server's rule
  const ct = body && B64.test(body.client_token || "") ? body.client_token : null;
  if (ST.saved) {
    if (ct && ST.saved.token === ct && ST.saved.table === body.table_id) return [201, ST.saved.token];
    return [409, null];
  }
  ST.saved = { token: ct || "srv" + "s".repeat(40), table: body.table_id };
  return [201, ST.saved.token];
}
const server = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (status, obj, type = "application/json") => { const b = Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)); res.writeHead(status, { "content-type": type, "content-length": b.length }); res.end(b); };
  const m = u.pathname.match(/^\/api\/public\/bar\/[^/]+(\/.*)?$/);
  if (m) {
    let raw = ""; req.on("data", (c) => (raw += c));
    return req.on("end", () => {
      let body = null; try { body = JSON.parse(raw || "null"); } catch {}
      const path = m[1] || "";
      if (req.method === "GET" && path === "") return send(200, { success: true, data: { business: "Chez Ada", branch: "Bonaberri", languages: ["fr", "en"], paused: false, idle_min: 30, confirm_min: 5, tables: TABLES } });
      if (req.method === "POST" && path === "/visits") {
        ST.posts.push(body);
        const act = ST.plan[ST.posts.length - 1] || "real";
        if (act === "fail500") return send(500, { success: false, code: "server_error" });
        if (act === "taken") return send(409, { success: false, code: "table_taken" });
        const [st, tok] = claimAnswer(body);
        if (act === "save500") return send(500, { success: false, code: "server_error" });
        if (act === "drop") return req.socket.destroy();
        if (st === 409) return send(409, { success: false, code: "table_taken" });
        return send(201, { success: true, data: { token: tok, table: { id: body.table_id, label: "T1", vip: false }, joined_tab: false, ...timing(), menu: menu() } });
      }
      if (req.method === "GET" && path === "/menu") return send(200, { success: true, data: menu() });
      if (req.method === "GET" && path === "/visit") {
        ST.visitToks.push(req.headers["x-guest-token"] || null);
        return send(200, { success: true, data: { table: { label: "T1", vip: false }, requests: [], total: 0, tab_rounds: [], joined: false, waiting_total: 0, waiting_count: 0, paused: false, ...timing() } });
      }
      return send(404, { success: false, code: "not_found" });
    });
  }
  if (u.pathname.startsWith("/order/")) return send(200, HTML, "text/html; charset=utf-8");
  send(404, "no", "text/plain");
});
await new Promise((r) => server.listen(5199, r));
const BASE = "http://localhost:5199";
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });

async function open(lang) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: lang === "en" ? "en-US" : "fr-FR" });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`${BASE}/order/${CODE}?t=t1`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#go", { timeout: 30000 });
  return { page, ctx, errs };
}
const menuShown = (page, ms = 15000) => page.waitForFunction(() => document.querySelectorAll(".it").length === 6, null, { timeout: ms }).then(() => true, () => false);
const state = (page) => page.evaluate((k) => ({ key: sessionStorage.getItem(k), txt: document.body.innerText,
  hs: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 }), KEY);
const sameTok = () => ST.posts.length > 0 && ST.posts.every((p) => p.client_token === ST.posts[0].client_token) && B64.test(ST.posts[0].client_token || "");

async function lostAnswer(lang, first, label) {
  ST = { plan: [first], saved: null, posts: [], visitToks: [] };
  const { page, ctx, errs } = await open(lang);
  await page.locator("#go").click();
  const shown = await menuShown(page);
  await page.waitForTimeout(400);
  const s = await state(page);
  const K = ST.posts[0] && ST.posts[0].client_token;
  const errTxt = /réessayez|try again|vient d'être prise|just taken/i.test(s.txt);
  check(`${label} → retried with the SAME token → menu; 2 POSTs; token 43 chars; the page then uses it; key cleared; no error text; no h-scroll`,
    shown && ST.posts.length === 2 && sameTok() && ST.visitToks.length > 0 && ST.visitToks.every((t) => t === K) && s.key === null && !errTxt && s.hs && !errs.length,
    JSON.stringify({ shown, posts: ST.posts.map((p) => p.client_token), visitToks: ST.visitToks, key: s.key, errTxt, hs: s.hs, errs, txt: s.txt.slice(0, 160) }));
  await ctx.close();
}

const CASES = {
  C1: () => lostAnswer("fr", "save500", "C1 (FR) saved, then 500"),
  C2: () => lostAnswer("en", "drop", "C2 (EN) saved, then the connection dropped"),
  async C3() {
    ST = { plan: ["taken"], saved: null, posts: [], visitToks: [] };
    const { page, ctx, errs } = await open("fr");
    await page.locator("#go").click();
    await page.waitForFunction(() => /vient d'être prise/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(4500);   // longer than both retry waits: a retry would have happened by now
    const s = await state(page);
    check("C3 (FR) 409 table_taken → ONE POST, « Cette table vient d'être prise — demandez à un serveur. », key cleared",
      ST.posts.length === 1 && s.txt.includes("Cette table vient d'être prise — demandez à un serveur.") && s.key === null && s.hs && !errs.length,
      JSON.stringify({ posts: ST.posts.length, key: s.key, errs, txt: s.txt.slice(0, 200) }));
    await ctx.close();
  },
  async C4() {
    ST = { plan: ["fail500", "fail500", "fail500"], saved: null, posts: [], visitToks: [] };
    const { page, ctx, errs } = await open("fr");
    await page.locator("#go").click();
    await page.waitForFunction(() => /Impossible de commencer — réessayez\./.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    const s1 = await state(page), n1 = ST.posts.length;
    await page.waitForSelector("#go", { timeout: 10000 });
    await page.locator("#go").click();
    const shown = await menuShown(page);
    const s2 = await state(page);
    check("C4 (FR) 500 ×3 → 3 POSTs, « Impossible de commencer — réessayez. », key kept; tap again → 4th POST same token → menu, key cleared",
      n1 === 3 && s1.txt.includes("Impossible de commencer — réessayez.") && s1.key !== null && JSON.parse(s1.key).k === ST.posts[0].client_token
      && shown && ST.posts.length === 4 && sameTok() && s2.key === null && s2.hs && !errs.length,
      JSON.stringify({ n1, key1: s1.key, shown, posts: ST.posts.map((p) => p.client_token), key2: s2.key, errs, txt: s1.txt.slice(0, 200) }));
    await ctx.close();
  },
};

try {
  for (const [k, fn] of Object.entries(CASES)) { if (ONLY && k !== ONLY) continue; console.log(`== ${k}`); await fn(); }
} catch (e) { check("no crash", false, e && e.stack); }
await browser.close(); server.close();
console.log(`\nRESULT ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
