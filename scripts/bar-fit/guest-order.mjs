// JOB 3 PHASE 4b — browser cases for the GUEST page /order/<code> (public/order.html). Every /api/public/bar call is
// answered by a mock below (a small fake server per case); nothing reaches the staging server.
//   ORDER_URL=https://staging.stenamo.com → the DEPLOYED page; unset → a local server serving public/order.html.
//   ORDER_ONLY=<case> → one case (run one per call). Cases:
//   O1 / O1F  table QR (?t=): shop + branch, "You're at T2", NO picker; Continue → claim with link_table_id; the menu
//             comes IN the claim answer (fix #4: no GET /menu); VIP prices with the gold line-crown SVG (no emoji) by category; "Staff log in" /
//             "Connexion du personnel" (fix #6); 360 px: no horizontal scroll (start, menu)
//   O2        shop-wide QR: picker = free tables enabled, taken disabled "Taken — ask a waiter"; no link_table_id sent
//   O3        cart + / −, Send → POST lines; My orders: the card's own total; "Waiting: X · Confirmed: Y" (fix #2);
//             Cancel → POST cancel → "My tab"; 360 px (My orders)
//   O4 / O4F  paused (fix #3): start banner, no Continue; "See the menu" → GET /preview → read-only menu (prices, no
//             + / Send), no claim; a phone already in: banner + Send disabled
//   O5 / O5F  "I'm done" (fix #1): "Finish ordering?" — orders already sent still prepared, tab open; nothing about
//             cancelling; Yes → POST /visit/end → closed screen (reason guest) with the same words + scan the QR again
//   O6        "Are you still there?" at ask_at → Yes → POST /visit/alive → gone; past ends_at → closed (idle)
//   O7        unknown code → "This QR code no longer works"
//   O8        table QR of a TAKEN table → "This table is taken — ask a waiter", no Continue, no claim
//   O10/O10F  REJOIN LINK (Peter's failing sequence): plain claim; the server then links the visit to T2's tab →
//             within one 10 s poll the menu shows "You're joining T2's open tab"; My orders: "Already on the tab" round
//             2 000 + "My tab : 2 000 FCFA"; 360 px
//   O11 / O11F LUXURY look: every box + button has a GOLD border (computed colour, no grey), the crown is an SVG, closed + bad
//             link carry the gold rule; FR/EN; 360 px
//   O12 / O12F TABLE PAD (4c): /order/pad + the key in storage → GET /pad (X-Pad-Key) → T2's start screen, no picker; the staff
//             link carries the REAL code; the claim sends X-Pad-Key; I'm done → "Still waiting for the staff" list + "Next
//             guest", no "scan the QR again"; back to Welcome BY ITSELF (8 s), the last guest's orders gone; a revoked pad
//             (404) → "switched off", no claim; no key on the device → "switched off" without asking the server
//   O13       DUPLICATE GUARD (4c): a phone's I'm done with an order still waiting → the closed screen lists it (+ "no need to
//             order them again. Pay at the bar."); nothing kept → no list
//   O9 / O9F  rejoin (fix #5): table QR of a joinable table → "You're joining T2's open tab"; Continue → "You joined
//             T2's open tab."; the picker labels it "Open tab — join"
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
    if (method === "POST" && path === "/visits") {
      const tb = (o.tables || TABLES).find((t) => t.id === body.table_id) || {};
      return [201, { success: true, data: { token: "tok_" + "x".repeat(40), table: { id: body.table_id, label: tb.label, vip: body.table_id === "t2" }, joined_tab: tb.join === true, ...st.timing,
        menu: { table: { label: tb.label, vip: body.table_id === "t2" }, ...pz(), items: ITEMS } } }];   // fix #4: the claim answer carries the menu
    }
    if (method === "GET" && path === "/menu") return [200, { success: true, data: { table: { label: "T2", vip: true }, ...pz(), items: ITEMS } }];
    if (method === "GET" && path.startsWith("/preview")) return st.paused ? [200, { success: true, data: { read_only: true, table: { label: "T2", vip: true }, ...pz(), items: ITEMS } }]
      : [409, { success: false, code: "not_paused" }];
    if (method === "GET" && path === "/visit") {
      if (o.idleAfter && Date.now() > o.idleAfter) { st.closed = "idle"; return [401, { success: false, code: "visit_closed", reason: "idle" }]; }
      const sum = (f) => st.requests.filter(f).reduce((s, r) => s + (r.total || 0), 0);
      const lk = st.linked;   // REJOIN: the server linked this visit to a tab that already has rounds
      return [200, { success: true, data: { table: { label: "T2", vip: true }, requests: st.requests, total: (lk ? lk.total : 0) + sum((r) => r.status === "accepted" || r.status === "served"),
        tab_rounds: lk ? lk.tab_rounds : [], joined: !!lk,
        waiting_total: sum((r) => r.status === "requested"), waiting_count: st.requests.filter((r) => r.status === "requested").length, ...pz(), ...st.timing } }];
    }
    if (method === "POST" && path === "/requests") {
      const id = "rq" + (st.requests.length + 1);
      st.requests.push({ id, status: "requested", reason: null, lines: body.lines.map((l) => ({ ...l, name: ITEMS.find((i) => i.id === l.product_id).name, name_en: ITEMS.find((i) => i.id === l.product_id).name_en })),
        total: body.lines.reduce((s, l) => s + ITEMS.find((i) => i.id === l.product_id).price * l.quantity, 0), estimate: true });
      return [201, { success: true, data: { id, status: "requested" } }];
    }
    const mc = path.match(/^\/requests\/([^/]+)\/cancel$/);
    if (method === "POST" && mc) { const r = st.requests.find((x) => x.id === mc[1]); if (r) { r.status = "cancelled"; r.total = null; delete r.estimate; } return [200, { success: true, data: { id: mc[1], status: "cancelled" } }]; }
    if (method === "POST" && path === "/visit/alive") { st.timing = timing(); return [200, { success: true, data: st.timing }]; }
    if (method === "POST" && path === "/visit/end") { st.closed = "guest"; return [200, { success: true, data: { closed: true, kept: st.requests.filter((r) => r.status === "requested").length, tab_open: true } }]; }
    return [404, { success: false, code: "not_found" }];
  };
  return st;
}

const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });
async function open(st, { t = "", lang = "en", width = 360, pad = null, path = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 740 }, locale: lang === "en" ? "en-US" : "fr-FR" });
  if (pad) await ctx.addInitScript((k) => { try { localStorage.setItem("stenamo-pad-v1", JSON.stringify({ key: k, id: "pad1", table: "T2" })); } catch {} }, pad);
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/public/bar/pad") {   // 4c: the pad's table + the branch's current code
      st.padReads = (st.padReads || []).concat([route.request().headers()["x-pad-key"] || null]);
      const a = st.pad || [404, { success: false, code: "pad_off" }];
      return route.fulfill({ status: a[0], contentType: "application/json", body: JSON.stringify(a[1]) });
    }
    if (u.pathname.endsWith("/visits") && route.request().method() === "POST") st.claimPadKey = route.request().headers()["x-pad-key"] || null;
    const m = u.pathname.match(/^\/api\/public\/bar\/[^/]+(\/.*)?$/);
    if (m) {
      let body = null; try { body = route.request().postDataJSON(); } catch {}
      const [s, b] = st.handle(route.request().method(), (m[1] || "") + u.search, body);   // the query string kept (GET /preview?table_id=)
      return route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
    }
    if (u.origin !== new URL(BASE).origin) return route.abort();
    return route.continue();
  });
  await page.goto(path ? `${BASE}${path}` : `${BASE}/order/${CODE}${t ? "?t=" + t : ""}`, { waitUntil: "domcontentloaded" });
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
    check(`${C}a shop + branch, "${fr ? "Vous êtes à la table" : "You're at"} [crown] T2" (SVG crown, no emoji), the gold line "${fr ? "Commandez depuis votre table — nous vous servons." : "Order from your table — we bring it to you."}", no table picker, 360 px no side scroll`, s.includes("Chez Ada") && s.includes("Bonaberri")
      && s.includes(fr ? "Vous êtes à la table T2" : "You're at T2") && (await page.locator("#atTable svg.cr").count()) === 1 && !(await page.content()).includes("👑")
      && (await page.locator("#lead").innerText()).trim() === (fr ? "Commandez depuis votre table — nous vous servons." : "Order from your table — we bring it to you.") && (await page.locator("#picker").count()) === 0 && (await noHScroll(page)), s.slice(0, 300));
    const staff = (await page.locator("#staff").innerText()).trim();
    check(`${C}c the staff link reads "${fr ? "Connexion du personnel" : "Staff log in"}" → /login?next=/bar?code=<this branch's code> (4c: Bar Mode on THIS branch)`, staff === (fr ? "Connexion du personnel" : "Staff log in")
      && (await page.locator("#staff").getAttribute("href")) === "/login?next=" + encodeURIComponent("/bar?code=" + CODE), staff + " " + (await page.locator("#staff").getAttribute("href")));
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    const claim = st.calls.find((c) => c.path === "/visits");
    const m = await txt(page);
    check(`${C}b Continue → claim { table_id: t2, link_table_id: t2 }; the menu from the claim answer (NO GET /menu); by category (${fr ? "Boissons / Grillades" : "Drinks / Grill"}), VIP price [crown] 1 500 FCFA; 360 px no side scroll`,
      claim?.body?.table_id === "t2" && claim?.body?.link_table_id === "t2" && m.includes(fr ? "BOISSONS" : "DRINKS") && m.includes(fr ? "GRILLADES" : "GRILL")
      && !st.calls.some((c) => c.path === "/menu")
      && m.includes("1 500 FCFA") && (await page.locator('.it[data-item="p1"] .pr svg.cr').count()) === 1 && (await page.locator('.it[data-item="p2"] .pr svg.cr').count()) === 0 && !(await page.content()).includes("👑") && m.includes(fr ? "Bière 33cl" : "Beer 33cl") && (await noHScroll(page)), JSON.stringify(claim) + " | " + JSON.stringify(st.calls.map((c) => c.path)) + " | " + m.slice(0, 300));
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
    const card = (await page.locator(".req").first().innerText()).replace(/\s+/g, " "), box = (await page.locator("#total").innerText()).replace(/\s+/g, " ");
    check("O3b My orders at 360 px: no side scroll; the waiting card shows its own total 3 000 FCFA; the tab box \"Waiting : 3 000 FCFA · Confirmed : 0 FCFA\" (not \"My tab: 0\") + \"Pay at the bar.\"",
      (await noHScroll(page)) && card.includes("3 000 FCFA") && box.includes("Waiting : 3 000 FCFA · Confirmed : 0 FCFA") && !box.includes("My tab") && box.includes("Pay at the bar."), card + " | " + box);
    await page.locator(".cancel").click(); await page.waitForTimeout(800);
    const box2 = (await page.locator("#total").innerText()).replace(/\s+/g, " ");
    check("O3c Cancel → POST /requests/rq1/cancel; shows ✕ Cancelled; nothing waits → \"My tab : 0 FCFA\"", st.calls.some((c) => c.method === "POST" && c.path === "/requests/rq1/cancel") && (await txt(page)).includes("✕ Cancelled")
      && box2.includes("My tab : 0 FCFA") && !box2.includes("Waiting"), JSON.stringify(st.calls.map((c) => c.path)) + " | " + box2);
    check("O3 no page errors", !errs.length, errs.join(" | ")); await ctx.close();
  }
  for (const C of ["O4", "O4F"]) if (run(C)) {
    console.log(`── ${C} paused (${C === "O4F" ? "FR" : "EN"}) ──`);
    const fr = C === "O4F", st = fake({ paused: true }), { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#busy").waitFor({ timeout: 15000 });
    const msg = fr ? "Nous sommes très occupés — merci de commander auprès d'un serveur." : "We're busy — please order with a waiter.";
    check(`${C}a start: the busy banner "${msg}"; no Continue; "${fr ? "Voir le menu" : "See the menu"}"`, (await page.locator("#busy").innerText()).trim() === msg
      && (await page.locator("#go").count()) === 0 && (await page.locator("#peek").innerText()).trim() === (fr ? "Voir le menu" : "See the menu"), await txt(page));
    await page.locator("#peek").click(); await page.locator(".it.ro").first().waitFor({ timeout: 15000 });
    const ro = await txt(page), pv = st.calls.find((c) => c.path.startsWith("/preview"));
    check(`${C}c See the menu → GET /preview?table_id=t2 → READ-ONLY menu: prices ([crown] 1 500 FCFA), banner, NO + / − / Send, no claim; 360 px no side scroll`,
      pv?.method === "GET" && pv.path === "/preview?table_id=t2" && ro.includes("1 500 FCFA") && (await page.locator('.it.ro[data-item="p1"] .pr svg.cr').count()) === 1 && ro.includes(msg) && (await page.locator(".plus, .minus, #send").count()) === 0
      && !st.calls.some((c) => c.path === "/visits") && (await noHScroll(page)), JSON.stringify(st.calls.map((c) => c.path)) + " | " + ro.slice(0, 300));
    await page.locator("#back").click(); await page.locator("#peek").waitFor({ timeout: 15000 });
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
    const want = fr ? ["Terminer la commande ?", "Vos commandes déjà envoyées seront quand même préparées.", "Votre note reste ouverte — payez au comptoir."]
      : ["Finish ordering?", "Your orders already sent will still be prepared.", "Your tab stays open — pay at the bar."];
    check(`${C}a "${fr ? "J'ai fini de commander" : "I'm done ordering"}" → "${want[0]}" (sent orders still prepared, tab open; NOTHING about cancelling; never "free"); nothing sent yet`,
      endT === (fr ? "J'ai fini de commander" : "I'm done ordering") && want.every((w) => box.includes(w)) && !/free|libre|libér|cancel|annul/i.test(box) && !st.calls.some((c) => c.path === "/visit/end"), endT + " | " + box);
    await page.locator("#endYes").click(); await page.locator("#closed").waitFor({ timeout: 15000 });
    const c = await txt(page);
    check(`${C}b Yes → ONE POST /visit/end → closed screen: sent orders still prepared, tab open, scan the table's QR again to order more (no cancel words)`,
      st.calls.filter((x) => x.path === "/visit/end").length === 1 && c.includes(fr ? "Merci — cette visite est terminée" : "Thank you — this visit is closed")
      && c.includes(want[1]) && c.includes(want[2]) && c.includes(fr ? "scannez à nouveau le QR de la table" : "scan the table's QR again") && !/cancel|annul/i.test(c)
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
  for (const C of ["O9", "O9F"]) if (run(C)) {
    console.log(`── ${C} rejoin an open tab (${C === "O9F" ? "FR" : "EN"}) ──`);
    const fr = C === "O9F", tables = [{ id: "t1", label: "T1", vip: false, free: false }, { id: "t2", label: "T2", vip: true, free: true, join: true }, { id: "t3", label: "T3", vip: false, free: true }];
    const st = fake({ tables }), { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#join").waitFor({ timeout: 15000 });
    const j = (await page.locator("#join").innerText()).trim();
    check(`${C}a T2's QR, T2 joinable → "${fr ? "Vous rejoignez la note ouverte de T2." : "You're joining T2's open tab."}" + Continue`, j === (fr ? "Vous rejoignez la note ouverte de T2." : "You're joining T2's open tab.")
      && (await page.locator("#go").count()) === 1 && (await noHScroll(page)), j);
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    const n = (await page.locator("#note").innerText()).trim();
    check(`${C}b Continue → claim → joined_tab → "${fr ? "Vous avez rejoint la note ouverte de T2." : "You joined T2's open tab."}"`, n === (fr ? "Vous avez rejoint la note ouverte de T2." : "You joined T2's open tab."), n);
    const p = await open(fake({ tables }), { lang: fr ? "fr" : "en" });
    await p.page.locator("#picker").waitFor({ timeout: 15000 });
    const t2 = (await p.page.locator('.pick[data-id="t2"]').innerText()).replace(/\s+/g, " ");
    check(`${C}c the shop-wide picker labels T2 "${fr ? "Note ouverte — rejoindre" : "Open tab — join"}" (enabled)`, t2.includes(fr ? "Note ouverte — rejoindre" : "Open tab — join")
      && !(await p.page.locator('.pick[data-id="t2"]').isDisabled()), t2);
    check(`${C} no page errors`, !errs.length && !p.errs.length, errs.concat(p.errs).join(" | ")); await p.ctx.close(); await ctx.close();
  }
  for (const C of ["O10", "O10F"]) if (run(C)) {
    console.log(`── ${C} linked after the claim (${C === "O10F" ? "FR" : "EN"}) ──`);
    const fr = C === "O10F", st = fake(), { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    const before = await page.locator("#joinedLine").count();
    st.linked = { total: 2000, tab_rounds: [{ id: "rd1", round_no: 1, status: "accepted", total: 2000, lines: [{ product_id: "p3", name: "Brochettes", name_en: "Skewers", quantity: 1 }] }] };
    await page.locator("#joinedLine").waitFor({ timeout: 15000 });
    const jl = (await page.locator("#joinedLine").innerText()).trim();
    const want = fr ? "Vous rejoignez la note ouverte de T2." : "You're joining T2's open tab.";
    check(`${C}a plain claim (no line yet) → the server links the visit → within one poll the MENU shows "${want}"; the menu still usable; 360 px`,
      before === 0 && jl === want && (await page.locator(".plus").count()) === 3 && (await noHScroll(page)), jl);
    await page.locator("#tabMine").click(); await page.locator(".tabround").waitFor({ timeout: 15000 });
    const m = await txt(page), box = (await page.locator("#total").innerText()).replace(/\s+/g, " ");
    check(`${C}b My orders: "${fr ? "Déjà sur la note" : "Already on the tab"}" round 1 × ${fr ? "Brochettes" : "Skewers"} 2 000 FCFA; "${fr ? "Ma note" : "My tab"} : 2 000 FCFA"; never "No orders yet."; 360 px`,
      m.includes(fr ? "DÉJÀ SUR LA NOTE" : "ALREADY ON THE TAB") && m.includes(fr ? "1 × Brochettes" : "1 × Skewers") && m.includes("2 000 FCFA")
      && box.includes((fr ? "Ma note" : "My tab") + " : 2 000 FCFA") && !m.includes(fr ? "Pas encore de commande." : "No orders yet.") && (await noHScroll(page)), m.slice(0, 400) + " | " + box);
    check(`${C} no page errors`, !errs.length, errs.join(" | ")); await ctx.close();
  }
  for (const C of ["O12", "O12F"]) if (run(C)) {
    console.log(`── ${C} table pad (${C === "O12F" ? "FR" : "EN"}) ──`);
    const fr = C === "O12F", KEY = "padkey_" + "k".repeat(40);
    const st = fake(); st.pad = [200, { success: true, data: { code: CODE, table: { id: "t2", label: "T2", vip: true } } }];
    const { page, ctx, errs } = await open(st, { lang: fr ? "fr" : "en", pad: KEY, path: "/order/pad" });
    await page.locator("#go").waitFor({ timeout: 15000 });
    const s0 = await txt(page), href = await page.locator("#staff").getAttribute("href");
    check(`${C}a /order/pad: GET /pad with X-Pad-Key → T2's start screen (no picker); the staff link carries the REAL code`, (st.padReads || [])[0] === KEY
      && s0.includes(fr ? "Vous êtes à la table T2" : "You're at T2") && (await page.locator("#picker").count()) === 0
      && href === "/login?next=" + encodeURIComponent("/bar?code=" + CODE) && (await noHScroll(page)), JSON.stringify({ reads: st.padReads, href }) + " " + s0.slice(0, 160));
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    const claim = st.calls.find((c) => c.method === "POST" && c.path === "/visits");
    check(`${C}b Continue → the claim carries X-Pad-Key + link_table_id t2`, st.claimPadKey === KEY && claim?.body?.link_table_id === "t2" && claim?.body?.table_id === "t2",
      JSON.stringify({ k: st.claimPadKey, claim }));
    await page.locator('.plus[data-id="p1"]').click(); await page.locator("#send").click();
    await page.locator(".req").first().waitFor({ timeout: 15000 });
    await page.locator("#end").click(); await page.locator("#endYes").click(); await page.locator("#closed").waitFor({ timeout: 15000 });
    const c1 = await txt(page);
    check(`${C}c I'm done → "${fr ? "Toujours en attente du personnel" : "Still waiting for the staff"}" lists 1 × ${fr ? "Bière 33cl" : "Beer 33cl"}; "${fr ? "Client suivant" : "Next guest"}"; no "scan" words`,
      c1.includes(fr ? "Toujours en attente du personnel" : "Still waiting for the staff") && c1.includes(fr ? "1 × Bière 33cl" : "1 × Beer 33cl")
      && (await page.locator("#again").innerText()).trim() === (fr ? "Client suivant" : "Next guest") && !/scan|QR/i.test(await page.locator("#why").innerText()) && (await noHScroll(page)), c1.slice(0, 400));
    st.closed = null; st.requests = [];   // the server: the visit is over; the next guest starts fresh
    await page.locator("#welcome").waitFor({ timeout: 12000 }).catch(() => {});
    const s2 = await txt(page);
    check(`${C}d back to Welcome BY ITSELF (≈ 8 s, no tap); the last guest's orders not on screen`, (await page.locator("#welcome").count()) === 1 && (await page.locator("#go").count()) === 1
      && !s2.includes(fr ? "Bière" : "Beer"), s2.slice(0, 200));
    check(`${C} no page errors`, !errs.length, errs.join(" | ")); await ctx.close();
    const st2 = fake(); st2.pad = [404, { success: false, code: "pad_off" }];
    const b = await open(st2, { lang: fr ? "fr" : "en", pad: KEY, path: "/order/pad" });
    await b.page.locator("#padoff").waitFor({ timeout: 15000 });
    const st3 = fake(); const c = await open(st3, { lang: fr ? "fr" : "en", path: "/order/pad" });
    await c.page.locator("#padoff").waitFor({ timeout: 15000 });
    check(`${C}e a revoked pad → "${fr ? "Cette tablette de table est désactivée" : "This table pad is switched off"}", nothing claimed; no key on the device → the same, the server not asked`,
      (await b.page.locator("#padoff").innerText()).trim() === (fr ? "Cette tablette de table est désactivée" : "This table pad is switched off") && !st2.calls.length
      && (await c.page.locator("#padoff").count()) === 1 && !(st3.padReads || []).length && !st3.calls.length && (await noHScroll(b.page)),
      JSON.stringify({ c2: st2.calls, r3: st3.padReads, c3: st3.calls }));
    check(`${C}e no page errors`, !b.errs.length && !c.errs.length, b.errs.concat(c.errs).join(" | ")); await b.ctx.close(); await c.ctx.close();
  }
  if (run("O13")) {
    console.log("── O13 the closed screen lists the orders still waiting (EN) ──");
    const st = fake(), { page, ctx, errs } = await open(st, { t: "t2" });
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 });
    await page.locator('.plus[data-id="p2"]').click(); await page.locator("#send").click(); await page.locator(".req").first().waitFor({ timeout: 15000 });
    await page.locator("#end").click(); await page.locator("#endYes").click(); await page.locator("#closed").waitFor({ timeout: 15000 });
    const box = (await page.locator("#stillWaiting").innerText({ timeout: 3000 }).catch(() => "")).replace(/\s+/g, " ");
    check("O13a I'm done with 1 order waiting → \"Still waiting for the staff: 1 × Orange juice · 1 000 FCFA … no need to order them again. Pay at the bar.\"; Start again (a phone)",
      /Still waiting for the staff/.test(box) && /1 × Orange juice/.test(box) && /1 000 FCFA/.test(box) && /no need to order them again\. Pay at the bar\./.test(box)
      && (await page.locator("#again").innerText()).trim() === "Start again" && (await noHScroll(page)), box);
    await ctx.close();
    const st2 = fake(), o2 = await open(st2, { t: "t2" });
    await o2.page.locator("#go").click(); await o2.page.locator(".it").first().waitFor({ timeout: 15000 });
    await o2.page.locator("#tabMine").click(); await o2.page.locator("#end").click(); await o2.page.locator("#endYes").click(); await o2.page.locator("#closed").waitFor({ timeout: 15000 });
    check("O13b nothing kept (no order) → no \"Still waiting\" list", (await o2.page.locator("#stillWaiting").count()) === 0, "");
    check("O13 no page errors", !errs.length && !o2.errs.length, errs.concat(o2.errs).join(" | ")); await o2.ctx.close();
  }
  for (const C of ["O11", "O11F"]) if (run(C)) {
    console.log(`── ${C} luxury look on every screen (${C === "O11F" ? "FR" : "EN"}) ──`);
    const fr = C === "O11F";
    // every visible box / button: its border colour must be GOLD-ish (r > g > b, warm) — never a grey (r ≈ g ≈ b)
    const greyBorders = (page) => page.evaluate(() => [...document.querySelectorAll("#app button, #app .card, #app .busy, #app .tabs button, header #tbl")]
      .filter((e) => e.offsetParent !== null).map((e) => { const c = getComputedStyle(e).borderTopColor.match(/[\d.]+/g).map(Number); return { el: (e.id || e.className || e.tagName).toString().slice(0, 20), c }; })
      .filter(({ c }) => !(c[0] > c[2] + 40 && c[1] > c[2] + 20)));   // warm gold: red and green well above blue
    const st = fake({ requests: [{ id: "rqa", status: "accepted", reason: null, lines: [{ product_id: "p1", name: "Bière 33cl", name_en: "Beer 33cl", quantity: 1 }], total: 1500 },
      { id: "rqb", status: "requested", reason: null, lines: [{ product_id: "p2", name: "Jus d'orange", name_en: "Orange juice", quantity: 1 }], total: 1000, estimate: true }] });
    const { page, ctx, errs } = await open(st, { t: "t2", lang: fr ? "fr" : "en" });
    await page.locator("#go").waitFor({ timeout: 15000 });
    const bad = [];
    bad.push(...(await greyBorders(page)).map((x) => "start:" + JSON.stringify(x)));
    await page.locator("#go").click(); await page.locator(".it").first().waitFor({ timeout: 15000 }); await page.locator('.plus[data-id="p1"]').click();
    bad.push(...(await greyBorders(page)).map((x) => "menu:" + JSON.stringify(x)));
    await page.locator("#tabMine").click(); await page.locator(".req").first().waitFor({ timeout: 15000 });
    bad.push(...(await greyBorders(page)).map((x) => "mine:" + JSON.stringify(x)));
    await page.locator("#end").click(); await page.locator("#endBox").waitFor({ timeout: 15000 });
    bad.push(...(await greyBorders(page)).map((x) => "confirm:" + JSON.stringify(x)));
    const hs1 = await noHScroll(page);
    await page.locator("#endYes").click(); await page.locator("#closed").waitFor({ timeout: 15000 });
    bad.push(...(await greyBorders(page)).map((x) => "closed:" + JSON.stringify(x)));
    const closedOrn = await page.locator(".orn").count();
    check(`${C}a gold borders on every box + button (start, menu, My orders, confirm, closed) — none grey; closed has the gold rule; no 👑 emoji; 360 px`,
      !bad.length && closedOrn === 1 && hs1 && (await noHScroll(page)) && !(await page.content()).includes("👑"), bad.slice(0, 6).join(" | "));
    const b = await open(fake({ badCode: true }), { lang: fr ? "fr" : "en" });
    await b.page.locator("#bad").waitFor({ timeout: 15000 });
    check(`${C}b bad link: serif title + gold rule, no grey border; 360 px`, (await b.page.locator(".orn").count()) === 1 && !(await greyBorders(b.page)).length && (await noHScroll(b.page)),
      JSON.stringify(await greyBorders(b.page)));
    check(`${C} no page errors`, !errs.length && !b.errs.length, errs.concat(b.errs).join(" | ")); await b.ctx.close(); await ctx.close();
  }
} catch (e) { check("harness ran to the end", false, e.stack || e.message); }
await browser.close(); if (server) server.close();
console.log(`\n${fails ? "FAIL" : "PASS"} — ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
