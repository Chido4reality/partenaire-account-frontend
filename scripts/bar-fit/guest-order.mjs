// JOB 3 PHASE 4b — browser cases for the GUEST page /order/<code> (public/order.html). Every /api/public/bar call is
// answered by a mock below (a small fake server per case); nothing reaches the staging server.
//   ORDER_URL=https://staging.stenamo.com → the DEPLOYED page; unset → a local server serving public/order.html.
//   ORDER_ONLY=<case> → one case (run one per call). Cases:
//   O1 / O1F  table QR (?t=): shop + branch, "You're at T2", NO picker; Continue → claim with link_table_id; VIP menu
//             prices 👑 by category; 360 px: no horizontal scroll (start, menu)
//   O2        shop-wide QR: picker = free tables enabled, taken disabled "Taken — ask a waiter"; no link_table_id sent
//   O3        cart + / −, Send → POST lines; My orders ⏳ Waiting + tab total; Cancel → POST cancel; 360 px (My orders)
//   O4 / O4F  paused: start banner + Continue disabled; menu banner (the server's text) + Send disabled
//   O5 / O5F  "I'm done": the honest confirm (tab stays open, N waiting cancelled, ask a waiter — never "free"),
//             Yes → POST /visit/end → closed screen (reason guest)
//   O6        "Are you still there?" at ask_at → Yes → POST /visit/alive → gone; past ends_at → closed (idle)
//   O7        unknown code → "This QR code no longer works"
//   O8        table QR of a TAKEN table → "This table is taken — ask a waiter", no Continue, no claim
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const ONLY = process.env.ORDER_ONLY || "";
let BASE = (process.env.ORDER_URL || "").replace(/\/+$/, "");
let server = null;
if (!BASE) {
  server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(readFileSync(resolve(ROOT, "public/order.html"))); });
  await new Promise((r) => server.listen(5199, r)); BASE = "http://localhost:5199";
} else console.log(`target: DEPLOYED page at ${BASE}`);

let passes = 0, fails = 0;
const check = (name, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : "  [" + String(detail).slice(0, 400) + "]"}`); };
const CODE = "AbCdEfGhIjKlMnOpQrStUv12";
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const timing = (askIn = 30 * 60000, endIn = 35 * 60000) => ({ idle_min: 30, confirm_min: 5, last_active_at: iso(0), ask_at: iso(askIn), ends_at: iso(endIn) });
const TABLES = [{ id: "t1", label: "T1", vip: false, free: false }, { id: "t2", label: "T2", vip: true, free: true }, { id: "t3", label: "T3", vip: false, free: true }];
const ITEMS = [
  { id: "p1", name: "Bière 33cl", name_en: "Beer 33cl", unit: null, category: { name: "Boissons", name_en: "Drinks" }, price: 1500, vip: true },
  { id: "p2", name: "Jus d'orange", name_en: "Orange juice", unit: null, category: { name: "Boissons", name_en: "Drinks" }, price: 1000, vip: false },
  { id: "p3", name: "Brochettes", name_en: "Skewers", unit: "x3", category: { name: "Grillades", name_en: "Grill" }, price: 2500, vip: false },
];

// a fake guest API: state per case
function fake(o = {}) {
  const st = { calls: [], paused: !!o.paused, requests: o.requests ? o.requests.slice() : [], closed: null, timing: o.timing || timing() };
  const busy = { message_en: "We're busy — please order with a waiter.", message_fr: "Nous sommes très occupés — merci de commander auprès d'un serveur." };
  const pz = () => (st.paused ? { paused: true, ...busy } : { paused: false });
  st.handle = (method, path, body) => {
    st.calls.push({ method, path, body });
    if (o.badCode) return [404, { success: false, code: "not_found" }];
    if (st.closed && path !== "") return [401, { success: false, code: "visit_closed", reason: st.closed }];
    if (method === "GET" && path === "") return [200, { success: true, data: { business: "Chez Ada", branch: "Bonaberri", languages: ["fr", "en"], ...pz(), idle_min: 30, confirm_min: 5,
      tables: o.tables || TABLES } }];
    if (method === "POST" && path === "/visits") return [201, { success: true, data: { token: "tok_" + "x".repeat(40), table: { id: body.table_id, label: (o.tables || TABLES).find((t) => t.id === body.table_id)?.label, vip: body.table_id === "t2" }, ...st.timing } }];
    if (method === "GET" && path === "/menu") return [200, { success: true, data: { table: { label: "T2", vip: true }, ...pz(), items: ITEMS } }];
    if (method === "GET" && path === "/visit") {
      if (o.idleAfter && Date.now() > o.idleAfter) { st.closed = "idle"; return [401, { success: false, code: "visit_closed", reason: "idle" }]; }
      return [200, { success: true, data: { table: { label: "T2", vip: true }, requests: st.requests, total: st.requests.reduce((s, r) => s + (r.total || 0), 0), ...pz(), ...st.timing } }];
    }
    if (method === "POST" && path === "/requests") {
      const id = "rq" + (st.requests.length + 1);
      st.requests.push({ id, status: "requested", reason: null, lines: body.lines.map((l) => ({ ...l, name: ITEMS.find((i) => i.id === l.product_id).name, name_en: ITEMS.find((i) => i.id === l.product_id).name_en })), total: null });
      return [201, { success: true, data: { id, status: "requested" } }];
    }
    const mc = path.match(/^\/requests\/([^/]+)\/cancel$/);
    if (method === "POST" && mc) { const r = st.requests.find((x) => x.id === mc[1]); if (r) r.status = "cancelled"; return [200, { success: true, data: { id: mc[1], status: "cancelled" } }]; }
    if (method === "POST" && path === "/visit/alive") { st.timing = timing(); return [200, { success: true, data: st.timing }]; }
    if (method === "POST" && path === "/visit/end") { st.closed = "guest"; return [200, { success: true, data: { closed: true, cancelled: st.requests.filter((r) => r.status === "requested").length, tab_open: true } }]; }
    return [404, { success: false, code: "not_found" }];
  };
  return st;
}

const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });
async function open(st, { t = "", lang = "en", width = 360 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 740 }, locale: lang === "en" ? "en-US" : "fr-FR" });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    const m = u.pathname.match(/^\/api\/public\/bar\/[^/]+(\/.*)?$/);
    if (m) {
      let body = null; try { body = route.request().postDataJSON(); } catch {}
      const [s, b] = st.handle(route.request().method(), m[1] || "", body);
      return route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
    }
    if (u.origin !== new URL(BASE).origin) return route.abort();
    return route.continue();
  });
  await page.goto(`${BASE}/order/${CODE}${t ? "?t=" + t : ""}`, { waitUntil: "domcontentloaded" });
  return { page, ctx, errs };
}
const txt = async (page) => (await page.locator("#app").innerText()).replace(/\s+/g, " ");
const noHScroll = (page) => page.evaluate(() => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth + 1);
const run = (name) => !ONLY || ONLY === name;

try {
  for (const C of ["O1", "O1F"]) if (run(C)) {
    console.log(`── ${C} table QR, locked (${C === "O1F" ? "FR" : "EN"}) ──`);
    const fr = C === "O1F", st = fake(), { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#atTable").waitFor({ timeout: 15000 });
    const s = await txt(page);
    check(`${C}a shop + branch, "${fr ? "Vous êtes à la table" : "You're at"} 👑 T2", no table picker, 360 px no side scroll`, s.includes("Chez Ada") && s.includes("Bonaberri")
      && s.includes(fr ? "Vous êtes à la table 👑 T2" : "You're at 👑 T2") && (await page.locator("#picker").count()) === 0 && (await noHScroll(page)), s.slice(0, 300));
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    const claim = st.calls.find((c) => c.path === "/visits");
    const m = await txt(page);
    check(`${C}b Continue → claim { table_id: t2, link_table_id: t2 }; menu by category (${fr ? "Boissons / Grillades" : "Drinks / Grill"}), VIP price 👑 1 500 FCFA; 360 px no side scroll`,
      claim?.body?.table_id === "t2" && claim?.body?.link_table_id === "t2" && m.includes(fr ? "BOISSONS" : "DRINKS") && m.includes(fr ? "GRILLADES" : "GRILL")
      && m.includes("👑 1 500 FCFA") && m.includes(fr ? "Bière 33cl" : "Beer 33cl") && (await noHScroll(page)), JSON.stringify(claim) + " | " + m.slice(0, 300));
    check(`${C} no page errors`, !errs.length, errs.join(" | ")); await ctx.close();
  }
  if (run("O2")) {
    console.log("── O2 shop-wide QR: picker ──");
    const st = fake(), { page, ctx, errs } = await open(st);
    await page.locator("#picker").waitFor({ timeout: 15000 });
    const picks = await page.locator(".pick").evaluateAll((b) => b.map((x) => ({ id: x.dataset.id, dis: x.disabled, t: x.innerText.replace(/\s+/g, " ") })));
    check("O2a picker: T1 taken (disabled, \"Taken — ask a waiter\"), T2 / T3 free", picks.length === 3 && picks[0].dis && picks[0].t.includes("Taken — ask a waiter") && !picks[1].dis && !picks[2].dis, JSON.stringify(picks));
    await page.locator('.pick[data-id="t3"]').click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    const claim = st.calls.find((c) => c.path === "/visits");
    check("O2b pick T3 → claim { table_id: t3 } with NO link_table_id", claim?.body?.table_id === "t3" && !("link_table_id" in (claim?.body || {})), JSON.stringify(claim));
    check("O2 no page errors", !errs.length, errs.join(" | ")); await ctx.close();
  }
  if (run("O3")) {
    console.log("── O3 cart, send, my orders, cancel ──");
    const st = fake(), { page, ctx, errs } = await open(st, { t: "t2" });
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    await page.locator('.plus[data-id="p1"]').click(); await page.locator('.plus[data-id="p1"]').click(); await page.locator('.plus[data-id="p3"]').click(); await page.locator('.minus[data-id="p3"]').click();
    const sendT = (await page.locator("#send").innerText()).replace(/\s+/g, " ");
    await page.locator("#send").click(); await page.locator(".req").first().waitFor({ timeout: 15000 });
    const post = st.calls.find((c) => c.path === "/requests");
    const mine = await txt(page);
    check("O3a + + on beer, + − on skewers → Send · 2 · 3 000 FCFA → ONE POST lines [p1 × 2]; My orders: ⏳ Waiting, 2 × Beer 33cl, Cancel; \"Sent — a waiter confirms\"",
      sendT.includes("2") && sendT.includes("3 000 FCFA") && JSON.stringify(post?.body) === JSON.stringify({ lines: [{ product_id: "p1", quantity: 2 }] })
      && mine.includes("⏳ Waiting") && mine.includes("2 × Beer 33cl") && mine.includes("Sent — a waiter confirms") && (await page.locator(".cancel").count()) === 1, sendT + " | " + JSON.stringify(post?.body) + " | " + mine.slice(0, 300));
    check("O3b My orders at 360 px: no side scroll; \"My tab\" + \"Pay at the bar.\"", (await noHScroll(page)) && mine.includes("My tab") && mine.includes("Pay at the bar."), mine.slice(0, 200));
    await page.locator(".cancel").click(); await page.waitForTimeout(800);
    check("O3c Cancel → POST /requests/rq1/cancel; shows ✕ Cancelled", st.calls.some((c) => c.method === "POST" && c.path === "/requests/rq1/cancel") && (await txt(page)).includes("✕ Cancelled"), JSON.stringify(st.calls.map((c) => c.path)));
    check("O3 no page errors", !errs.length, errs.join(" | ")); await ctx.close();
  }
  for (const C of ["O4", "O4F"]) if (run(C)) {
    console.log(`── ${C} paused (${C === "O4F" ? "FR" : "EN"}) ──`);
    const fr = C === "O4F", st = fake({ paused: true }), { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#busy").waitFor({ timeout: 15000 });
    const msg = fr ? "Nous sommes très occupés — merci de commander auprès d'un serveur." : "We're busy — please order with a waiter.";
    check(`${C}a start: the busy banner "${msg}"; Continue disabled`, (await page.locator("#busy").innerText()).trim() === msg && (await page.locator("#go").isDisabled()), await txt(page));
    // a phone already in (saved token): menu + tab stay, Send off
    st.paused = true;
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ token: "tok_" + "y".repeat(40), table: { id: "t2", label: "T2", vip: true } })), "so-tok:" + CODE);
    await page.reload(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    await page.locator('.plus[data-id="p2"]').click();
    check(`${C}b a phone already ordering: menu still shown + the banner; Send DISABLED; no POST /requests`, (await page.locator("#busy").innerText()).trim() === msg
      && (await page.locator("#send").isDisabled()) && !st.calls.some((c) => c.path === "/requests"), await txt(page));
    check(`${C} no page errors`, !errs.length, errs.join(" | ")); await ctx.close();
  }
  for (const C of ["O5", "O5F"]) if (run(C)) {
    console.log(`── ${C} I'm done (${C === "O5F" ? "FR" : "EN"}) ──`);
    const fr = C === "O5F";
    const st = fake({ requests: [{ id: "rqa", status: "accepted", reason: null, lines: [{ product_id: "p1", name: "Bière 33cl", name_en: "Beer 33cl", quantity: 1 }], total: 1500 },
      { id: "rqb", status: "requested", reason: null, lines: [{ product_id: "p2", name: "Jus d'orange", name_en: "Orange juice", quantity: 1 }], total: null }] });
    const { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#go").click(); await page.locator("#tabMine").click(); await page.locator("#end").waitFor({ timeout: 15000 });
    const endT = (await page.locator("#end").innerText()).trim();
    await page.locator("#end").click();
    const box = (await page.locator("#endBox").innerText()).replace(/\s+/g, " ");
    const want = fr ? ["Arrêter de commander depuis ce téléphone ?", "Votre note reste ouverte — payez au comptoir.", "1 commande en attente sera annulée.", "Pour recommander ensuite, demandez à un serveur."]
      : ["Stop ordering from this phone?", "Your tab stays open — pay at the bar.", "1 waiting order will be cancelled.", "To order more later, ask a waiter."];
    check(`${C}a "${fr ? "J'ai fini de commander" : "I'm done ordering"}" → the honest confirm (tab stays open, 1 waiting cancelled, ask a waiter; never "free"); nothing sent yet`,
      endT === (fr ? "J'ai fini de commander" : "I'm done ordering") && want.every((w) => box.includes(w)) && !/free|libre|libér/i.test(box) && !st.calls.some((c) => c.path === "/visit/end"), endT + " | " + box);
    await page.locator("#endYes").click(); await page.locator("#closed").waitFor({ timeout: 15000 });
    const c = await txt(page);
    check(`${C}b Yes → ONE POST /visit/end → closed screen: ${fr ? "« Merci — cette visite est terminée »" : "\"Thank you — this visit is closed\""} + tab stays open, ask a waiter`,
      st.calls.filter((x) => x.path === "/visit/end").length === 1 && c.includes(fr ? "Merci — cette visite est terminée" : "Thank you — this visit is closed")
      && c.includes(fr ? "Votre note reste ouverte — payez au comptoir." : "Your tab stays open — pay at the bar.") && c.includes(fr ? "demandez à un serveur" : "ask a waiter")
      && (await page.locator("#why").getAttribute("data-why")) === "guest", c);
    check(`${C} no page errors`, !errs.length, errs.join(" | ")); await ctx.close();
  }
  if (run("O6")) {
    console.log("── O6 are you still there? ──");
    const st = fake({ timing: timing(-1000, 60000) }), { page, ctx, errs } = await open(st, { t: "t2" });
    await page.locator("#go").click(); await page.locator("#ask").waitFor({ timeout: 15000 });
    const a = (await page.locator("#ask").innerText()).replace(/\s+/g, " ");
    await page.locator("#alive").click(); await page.waitForTimeout(1500);
    check("O6a at ask_at: \"Are you still there?\" + countdown; \"Yes, I'm here\" → ONE POST /visit/alive; the question goes", a.includes("Are you still there?") && /\d:\d\d/.test(a)
      && st.calls.filter((c) => c.path === "/visit/alive").length === 1 && (await page.locator("#ask").count()) === 0, a);
    st.closed = "idle";   // the server has closed the visit (idle)
    await page.locator("#tabMine").click(); await page.locator("#closed").waitFor({ timeout: 15000 });
    check("O6b past ends_at → the server says idle → closed screen \"This phone was inactive for too long.\"", (await txt(page)).includes("This phone was inactive for too long."), await txt(page));
    check("O6 no page errors", !errs.length, errs.join(" | ")); await ctx.close();
  }
  if (run("O7")) {
    console.log("── O7 unknown code ──");
    const st = fake({ badCode: true }), { page, ctx, errs } = await open(st);
    await page.locator("#bad").waitFor({ timeout: 15000 });
    check("O7 unknown / off code → \"This QR code no longer works\" + ask a waiter", (await txt(page)).includes("This QR code no longer works") && (await txt(page)).includes("Please ask a waiter."), await txt(page));
    check("O7 no page errors", !errs.length, errs.join(" | ")); await ctx.close();
  }
  if (run("O8")) {
    console.log("── O8 table QR of a taken table ──");
    const st = fake(), { page, ctx, errs } = await open(st, { t: "t1" });
    await page.locator("#taken").waitFor({ timeout: 15000 });
    check("O8 T1's QR while T1 is taken → \"This table is taken — ask a waiter.\"; no Continue; no claim", (await txt(page)).includes("This table is taken — ask a waiter.")
      && (await page.locator("#go").count()) === 0 && !st.calls.some((c) => c.path === "/visits"), await txt(page));
    check("O8 no page errors", !errs.length, errs.join(" | ")); await ctx.close();
  }
} catch (e) { check("harness ran to the end", false, e.stack || e.message); }
await browser.close(); if (server) server.close();
console.log(`\n${fails ? "FAIL" : "PASS"} — ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
