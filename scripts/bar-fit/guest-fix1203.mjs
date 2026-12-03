// FIX LIST 2026-12-03 (Peter) — the guest page (real public/order.html, headless Chrome) against a local fake guest API.
// Nothing reaches staging. One case per run: GF_CASE=<case> GF_LANG=fr|en GF_W=360|430 [GF_MUTATE=<tooth>].
//   G1 #3 + #4 the menu: sections in the SHOP's category order (Cocktails, Cuisine, Boissons), « Autres » last (no category);
//      NO unit after a name ("pce", "carton"); long names whole on ≤ 2 lines (nothing cut, no "…"); no side scroll
//   G2 #1 RESUME: claim → menu; the visit closes for idleness → the closed screen offers « Reprendre la commande »; the
//      tap's claim carries resume_token = the OLD token (and a NEW client_token) → menu + « Bon retour… »; resume key gone
//   G3 #1 resume REFUSED (409 table_taken — e.g. another phone was allowed since): « …fermées — demandez à un serveur »,
//      the resume key gone (one try, no loop)
//   G4 #1 the start screen: a stored resume for T1 (taken) → « Continuer sur la même note ? » + Reprendre; the picker
//      (no ?t) → T1 enabled « Reprendre ma commande »; WITHOUT a stored resume → « occupée » and the T1 button disabled
//   G5 #1 a STAFF stop (reason staff) leaves NO resume: no Reprendre button, nothing stored
// Teeth (GF_MUTATE, each must turn its case RED): nosave → G2 · unit → G1 · nosort → G1 · staffsaves → G5
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const CASE = process.env.GF_CASE || "G1", LG = process.env.GF_LANG || "fr", W = Number(process.env.GF_W || 360), MUT = process.env.GF_MUTATE || "";
const fr = LG === "fr", CODE = "AbCdEfGhIjKlMnOpQrStUv12", RKEY = "so-resume:" + CODE;
let passes = 0, fails = 0;
const check = (n, ok, d = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${n}${ok ? "" : "  [" + String(d).slice(0, 700) + "]"}`); };

const MUTATIONS = {
  nosave: [`if (why === "idle") saveResume(S.token, S.table); else dropResume();`, `dropResume();`],
  unit: [`<span class="nmt">' + h(nm(i)) + '</span>`, `<span class="nmt">' + h(nm(i)) + (i.unit ? ' ' + h(i.unit) : '') + '</span>`],
  nosort: [`.sort(function (a, b) { return (a.sort - b.sort) || (a.k - b.k); });`, `;`],
  staffsaves: [`if (why === "idle") saveResume(S.token, S.table); else dropResume();`, `saveResume(S.token, S.table);`],
};
let HTML = readFileSync(resolve(ROOT, "public/order.html"), "utf8");
if (MUT) {
  const [from, to] = MUTATIONS[MUT] || [];
  if (!from || HTML.split(from).length !== 2) throw new Error(`mutation ${MUT}: anchor not found exactly once`);
  HTML = HTML.replace(from, () => to); console.log(`MUTATED: ${MUT}`);
}

const C = { cock: { name: "Cocktails", name_en: "Cocktails", sort: 0 }, food: { name: "Cuisine", name_en: "Food", sort: 1 }, drk: { name: "Boissons", name_en: "Drinks", sort: 2 } };
// the server's order: by name — deliberately NOT the shop's order, so the page must sort the sections itself
const ITEMS = [
  { id: "p1", name: "Bière blonde locale 65cl", name_en: "Local lager 65cl", unit: "pce", category: C.drk, price: 1000 },
  { id: "p2", name: "Brochettes de bœuf ×3", name_en: "Beef skewers ×3", unit: "pc", category: C.food, price: 2500 },
  { id: "p3", name: "Carton de Guinness 33cl ×24 bouteilles", name_en: "Guinness 33cl case ×24 bottles", unit: "carton", category: C.drk, price: 18000 },
  { id: "p4", name: "Glaçons", name_en: "Ice", unit: "pce", category: null, price: 200 },
  { id: "p5", name: "Mojito", name_en: "Mojito", unit: "pce", category: C.cock, price: 3500 },
  { id: "p6", name: "Plateau de suya", name_en: "Suya platter", unit: "pce", category: C.food, price: 5000 },
].map((i) => ({ ...i, vip: false }));
const timing = () => { const t = Date.now(); return { idle_min: 30, confirm_min: 5, last_active_at: new Date(t).toISOString(), ask_at: new Date(t + 1.8e6).toISOString(), ends_at: new Date(t + 2.1e6).toISOString() }; };
const menu = () => ({ table: { label: "T1", vip: false }, paused: false, items: ITEMS });
const ST = { posts: [], t1free: true, closeWith: null, answer: "ok" };

const server = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (status, obj, type = "application/json") => { const b = Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)); res.writeHead(status, { "content-type": type, "content-length": b.length }); res.end(b); };
  const m = u.pathname.match(/^\/api\/public\/bar\/[^/]+(\/.*)?$/);
  if (m) {
    let raw = ""; req.on("data", (c) => (raw += c));
    return req.on("end", () => {
      let body = null; try { body = JSON.parse(raw || "null"); } catch {}
      const path = m[1] || "";
      if (req.method === "GET" && path === "") return send(200, { success: true, data: { business: "Chez Ada", branch: "Bonaberri", languages: ["fr", "en"], paused: false, idle_min: 30, confirm_min: 5,
        tables: [{ id: "t1", label: "T1", vip: false, free: ST.t1free }, { id: "t2", label: "T2", vip: false, free: true }] } });
      if (req.method === "POST" && path === "/visits") {
        ST.posts.push(body);
        if (body.resume_token && ST.answer === "taken") return send(409, { success: false, code: "table_taken" });
        ST.t1free = false; ST.closeWith = null;
        return send(201, { success: true, data: { token: body.client_token, table: { id: body.table_id, label: "T1", vip: false }, joined_tab: !!body.resume_token, resumed: !!body.resume_token, ...timing(), menu: menu() } });
      }
      if (req.method === "GET" && path === "/menu") return send(200, { success: true, data: menu() });
      if (req.method === "GET" && path === "/visit") {
        if (ST.closeWith) return send(401, { success: false, code: "visit_closed", reason: ST.closeWith });
        return send(200, { success: true, data: { table: { label: "T1", vip: false }, requests: [], total: 0, tab_rounds: [], joined: false, waiting_total: 0, waiting_count: 0, paused: false, ...timing() } });
      }
      return send(404, { success: false, code: "not_found" });
    });
  }
  if (u.pathname.startsWith("/order/")) return send(200, HTML, "text/html; charset=utf-8");
  send(404, "no", "text/plain");
});
await new Promise((r) => server.listen(5197, r));
const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });
const tag = `${CASE} ${W} ${LG.toUpperCase()}${MUT ? ` MUT=${MUT}` : ""}`;
const shot = async (page, n) => { if (process.env.GF_OUT) { mkdirSync(process.env.GF_OUT, { recursive: true }); await page.screenshot({ path: `${process.env.GF_OUT}/${n}.png`, fullPage: true }); } };

async function open(q = "?t=t1", seed = null) {
  const ctx = await browser.newContext({ viewport: { width: W, height: 760 }, locale: fr ? "fr-FR" : "en-US", isMobile: true, hasTouch: true });
  if (seed) await ctx.addInitScript(({ k, v }) => { if (!sessionStorage.getItem("__s")) { sessionStorage.setItem("__s", "1"); localStorage.setItem(k, v); } }, { k: RKEY, v: JSON.stringify(seed) });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://localhost:5197/order/${CODE}${q}`, { waitUntil: "domcontentloaded" });
  return { ctx, page, errs };
}
const menuShown = (page) => page.waitForFunction(() => document.querySelectorAll(".it").length === 6, null, { timeout: 15000 }).then(() => true, () => false);
const resumeKey = (page) => page.evaluate((k) => localStorage.getItem(k), RKEY);
const hs = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
async function toMenuThenClose(page, why) {
  await page.waitForSelector("#go", { timeout: 30000 }); await page.locator("#go").click();
  const shown = await menuShown(page);
  ST.closeWith = why;
  await page.locator("#tabMine").click();
  await page.waitForSelector("#closed", { timeout: 15000 }).catch(() => {});
  return shown;
}

try {
  if (CASE === "G1") {
    const { ctx, page, errs } = await open();
    await page.waitForSelector("#go", { timeout: 30000 }); await page.locator("#go").click();
    const shown = await menuShown(page); await page.waitForTimeout(300); await shot(page, tag);
    const r = await page.evaluate(() => ({ heads: [...document.querySelectorAll("h2")].map((x) => x.textContent.trim()),
      names: [...document.querySelectorAll(".it .nmt")].map((n) => { const cs = getComputedStyle(n), lh = parseFloat(cs.lineHeight);
        return { t: n.textContent, lines: Math.round(n.clientHeight / lh), whole: n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1 && cs.textOverflow !== "ellipsis" }; }) }));
    const want = fr ? ["Cocktails", "Cuisine", "Boissons", "Autres"] : ["Cocktails", "Food", "Drinks", "Other"];
    check(`${tag} sections in the shop's order, « ${want[3]} » last (server sent them by name)`, shown && JSON.stringify(r.heads.slice(0, 4)) === JSON.stringify(want), JSON.stringify(r.heads));
    check(`${tag} no unit after any name (pce / pc / carton)`, r.names.length === 6 && r.names.every((n) => !/\b(pce|pc|carton)\s*$/i.test(n.t)), JSON.stringify(r.names.map((n) => n.t)));
    check(`${tag} every name whole on ≤ 2 lines (nothing cut, no "…")`, r.names.every((n) => n.whole && n.lines <= 2), JSON.stringify(r.names));
    check(`${tag} no side scroll, no page error`, (await hs(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "G2" || CASE === "G3") {
    if (CASE === "G3") ST.answer = "taken";
    const { ctx, page, errs } = await open();
    const shown = await toMenuThenClose(page, "idle");
    const old = ST.posts[0] && ST.posts[0].client_token;
    const k1 = await resumeKey(page);
    const btn = await page.locator("#resume").count();
    check(`${tag} idle close → closed screen (idle) with « ${fr ? "Reprendre la commande" : "Continue ordering"} »; the old token kept for this table`,
      shown && btn === 1 && k1 && JSON.parse(k1).token === old && JSON.parse(k1).table.id === "t1", JSON.stringify({ shown, btn, k1, old }));
    await shot(page, `${tag}-closed`);
    if (btn) await page.locator("#resume").click();
    if (CASE === "G2") {
      const back = await menuShown(page); await page.waitForTimeout(300);
      const p = ST.posts[1] || {}, txt = await page.evaluate(() => document.body.innerText), k2 = await resumeKey(page);
      check(`${tag} the claim carries resume_token = the OLD token and a NEW client_token → menu + « ${fr ? "Bon retour" : "Welcome back"} »; resume key gone`,
        back && p.resume_token === old && p.client_token && p.client_token !== old && txt.includes(fr ? "Bon retour" : "Welcome back") && k2 === null, JSON.stringify({ back, p, k2, txt: txt.slice(0, 200) }));
      await shot(page, `${tag}-back`);
    } else {
      await page.waitForFunction((t) => document.body.innerText.includes(t), fr ? "sont fermées — demandez à un serveur" : "are closed — ask a waiter", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(4500);
      const txt = await page.evaluate(() => document.body.innerText), k2 = await resumeKey(page);
      check(`${tag} refused → « ${fr ? "…fermées — demandez à un serveur" : "…closed — ask a waiter"} », ONE try, resume key gone`,
        ST.posts.length === 2 && ST.posts[1].resume_token === old && txt.includes(fr ? "sont fermées — demandez à un serveur" : "are closed — ask a waiter") && k2 === null,
        JSON.stringify({ posts: ST.posts.length, k2, txt: txt.slice(0, 300) }));
      await shot(page, `${tag}-refused`);
    }
    check(`${tag} no side scroll, no page error`, (await hs(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "G4") {
    ST.t1free = false;
    const seed = { token: "x".repeat(43), table: { id: "t1", label: "T1", vip: false } };
    let { ctx, page, errs } = await open("?t=t1", seed);
    await page.waitForSelector("#go, #taken", { timeout: 30000 });
    const a = await page.evaluate(() => ({ line: !!document.getElementById("resumeLine"), go: document.getElementById("go")?.textContent || null, taken: !!document.getElementById("taken") }));
    check(`${tag} QR of T1 + stored resume → « ${fr ? "Continuer sur la même note ?" : "Continue on the same tab?"} » + Reprendre`, a.line && a.go === (fr ? "Reprendre la commande" : "Continue ordering") && !a.taken, JSON.stringify(a));
    await shot(page, `${tag}-qr`); await ctx.close();
    ({ ctx, page, errs } = await open("", seed));
    await page.waitForSelector("#picker", { timeout: 30000 });
    const b = await page.$eval('#picker [data-id="t1"]', (x) => ({ dis: x.disabled, t: x.innerText }));
    check(`${tag} picker: T1 enabled « ${fr ? "Reprendre ma commande" : "Continue my order"} »`, !b.dis && b.t.includes(fr ? "Reprendre ma commande" : "Continue my order"), JSON.stringify(b));
    await ctx.close();
    ({ ctx, page, errs } = await open("?t=t1"));
    await page.waitForSelector("#go, #taken", { timeout: 30000 });
    const c = await page.evaluate(() => ({ line: !!document.getElementById("resumeLine"), go: !!document.getElementById("go"), taken: !!document.getElementById("taken") }));
    check(`${tag} WITHOUT a stored resume (another phone) → « ${fr ? "occupée" : "taken"} », no Reprendre`, c.taken && !c.go && !c.line, JSON.stringify(c));
    check(`${tag} no side scroll, no page error`, (await hs(page)) && !errs.length, errs.join(" | "));
    await ctx.close();
  } else if (CASE === "G5") {
    const { ctx, page, errs } = await open();
    const shown = await toMenuThenClose(page, "staff");
    const why = await page.$eval("#why", (x) => x.dataset.why).catch(() => null);
    check(`${tag} staff stop → closed (staff), NO Reprendre, nothing stored`, shown && why === "staff" && (await page.locator("#resume").count()) === 0 && (await resumeKey(page)) === null, JSON.stringify({ shown, why, k: await resumeKey(page) }));
    check(`${tag} no page error`, !errs.length, errs.join(" | "));
    await ctx.close();
  } else check(`unknown case ${CASE}`, false);
} catch (e) { check(`${tag} no crash`, false, e && e.stack); }
await browser.close(); server.close();
console.log(`\nRESULT ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
