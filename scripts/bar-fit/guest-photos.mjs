// PRODUCT PHOTOS (Peter 2026-12-02) — browser cases for the guest page /order/<code> (public/order.html) with photos.
// ONE local server per run serves the page, a fake guest API (gzip, like the real one) and the thumbnails, so Chrome's
// own network throttling (CDP) applies to every byte. Nothing reaches staging. One case per call: PHOTO_ONLY=<case>.
//   T0   the upload thumbnail (src/utils/photoThumb.js, run in the browser): a 1600×1200 photo-like JPEG and a PNG →
//        WebP 128×128 ≤ 15 KB; not an image → none
//   P1   EN 360 px, switch OFF (no "thumb" key): no frame, ZERO image requests, no horizontal scroll
//   P2   EN 360 px, switch ON, 30 items, every thumbnail HELD 4 s by the server: after Continue the 30 names + prices +
//        "+" are on screen and a "+" tap works while NO image has arrived; no image request starts before the menu has
//        PAINTED (in-page clock); every frame 48×48; when the images arrive no row moves (no layout jump)
//   P3   FR 360 px, switch ON: one thumbnail 404 → its frame stays empty (no <img>, no broken icon); the others show;
//        no horizontal scroll
//   P4   SLOW 3G (CDP: 400 ms RTT, 400 kbit/s down, 400 kbit/s up), 30 items, switch OFF vs ON (2 runs each): first
//        contentful paint, "menu after Continue" (tap → 30 items drawn), the claim answer's bytes, and the image bytes
//        for all 30 (scrolled to the end). Reported, and ON must not be slower than OFF by more than 10 % / 150 ms.
// Teeth: PHOTO_MUTATE=wait (the menu waits for the images) → P2 RED · PHOTO_MUTATE=nosize (no fixed frame) → P2 RED ·
//        PHOTO_MUTATE=eager (thumbnails requested in the same render) → P2 RED
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../..");
const PW = process.env.PW_MODULE || "C:/Users/Admin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
const CHROME = process.env.PW_CHROME || resolve(os.homedir(), "AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe");
const { chromium } = await import(pathToFileURL(PW).href);
const ONLY = process.env.PHOTO_ONLY || "";
const MUT = process.env.PHOTO_MUTATE || "";
const CODE = "AbCdEfGhIjKlMnOpQrStUv12";
let passes = 0, fails = 0;
const check = (name, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : "  [" + String(detail).slice(0, 500) + "]"}`); };

// ── the page (a mutation applies to the served COPY only; a "from" not found exactly once throws) ──
const MUTATIONS = {
  wait: [`if (d.menu && d.menu.items) { S.menu = d.menu;`, `if (d.menu && d.menu.items) { return Promise.all(d.menu.items.filter(function (i) { return i.thumb; }).map(function (i) { return new Promise(function (ok) { var im = new Image(); im.onload = im.onerror = ok; im.src = i.thumb; }); })).then(function () { S.menu = d.menu; render(); return loadVisit(); }); S.menu = d.menu;`],
  nosize: [`.it .pic{flex:0 0 48px;width:48px;height:48px;`, `.it .pic{`],
  eager: [`if (u && PIC.ok[u]) return`, `if (u) return`],
};
let HTML = readFileSync(resolve(ROOT, "public/order.html"), "utf8");
if (MUT) {
  const [from, to] = MUTATIONS[MUT] || [];
  if (!from || HTML.split(from).length !== 2) throw new Error(`mutation ${MUT}: anchor not found exactly once`);
  HTML = HTML.replace(from, () => to);
  console.log(`MUTATED: ${MUT}`);
}

// ── a fake guest API: 30 items in 3 categories ──
const CATS = [{ name: "Boissons", name_en: "Drinks" }, { name: "Grillades", name_en: "Grill" }, { name: "Snacks", name_en: "Snacks" }];
const items = (photos, { bad = -1 } = {}) => Array.from({ length: 30 }, (_, k) => ({
  id: "p" + k, name: `Produit ${k + 1}`, name_en: `Product ${k + 1}`, unit: null, category: CATS[k % 3], price: 500 + k * 100, vip: false,
  ...(photos ? { thumb: k === bad ? `${BASE}/img/missing.webp` : `${BASE}/img/${k}.webp` } : {}),
}));
const TABLES = [{ id: "t1", label: "T1", vip: false, free: true }, { id: "t2", label: "T2", vip: false, free: true }];
const timing = () => { const t = Date.now(); return { idle_min: 30, confirm_min: 5, last_active_at: new Date(t).toISOString(), ask_at: new Date(t + 1.8e6).toISOString(), ends_at: new Date(t + 2.1e6).toISOString() }; };
let ST = null;   // per case: { photos, bad, holdMs, imgs:[Buffer], log:[] }
function api(method, path, body) {
  if (method === "GET" && path.startsWith("?")) return api(method, "", body);
  if (method === "GET" && path === "") return [200, { success: true, data: { business: "Chez Ada", branch: "Bonaberri", languages: ["fr", "en"], paused: false, idle_min: 30, confirm_min: 5, tables: TABLES } }];
  if (method === "POST" && path === "/visits") return [201, { success: true, data: { token: "tok_" + "x".repeat(40), table: { id: body.table_id, label: "T1", vip: false }, joined_tab: false, ...timing(),
    menu: { table: { label: "T1", vip: false }, paused: false, items: items(ST.photos, ST) } } }];
  if (method === "GET" && path === "/menu") return [200, { success: true, data: { table: { label: "T1", vip: false }, paused: false, items: items(ST.photos, ST) } }];
  if (method === "GET" && path === "/visit") return [200, { success: true, data: { table: { label: "T1", vip: false }, requests: [], total: 0, tab_rounds: [], joined: false, waiting_total: 0, waiting_count: 0, paused: false, ...timing() } }];
  return [404, { success: false, code: "not_found" }];
}
const server = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const gz = /gzip/.test(req.headers["accept-encoding"] || "");
  const out = (status, type, buf, extra = {}) => {
    const b = gz && /json|html/.test(type) ? gzipSync(buf) : buf;
    res.writeHead(status, { "content-type": type, "content-length": b.length, ...(gz && /json|html/.test(type) ? { "content-encoding": "gzip" } : {}), ...extra });
    res.end(b);
    if (ST) ST.log.push({ at: Date.now(), path: u.pathname, bytes: b.length });
  };
  if (u.pathname.startsWith("/img/")) {
    const m = u.pathname.match(/^\/img\/(\d+)\.webp$/);
    if (ST) ST.imgReq = (ST.imgReq || 0) + 1;
    const send = () => (m && ST && ST.imgs[+m[1]] ? out(200, "image/webp", ST.imgs[+m[1]], { "cache-control": "public, max-age=31536000" }) : out(404, "text/plain", Buffer.from("no")));
    return ST && ST.holdMs ? setTimeout(send, ST.holdMs) : send();
  }
  const m = u.pathname.match(/^\/api\/public\/bar\/[^/]+(\/.*)?$/);
  if (m) {
    let raw = ""; req.on("data", (c) => (raw += c));
    return req.on("end", () => { let body = null; try { body = JSON.parse(raw || "null"); } catch {}
      const [s, b] = api(req.method, (m[1] || "") + u.search, body); out(s, "application/json", Buffer.from(JSON.stringify(b))); });
  }
  if (u.pathname.startsWith("/order/")) return out(200, "text/html; charset=utf-8", Buffer.from(HTML));
  out(404, "text/plain", Buffer.from("no"));
});
await new Promise((r) => server.listen(5198, r));
const BASE = "http://localhost:5198";

const browser = await chromium.launch({ executablePath: existsSync(CHROME) ? CHROME : undefined, args: ["--disable-gpu", "--disable-extensions", "--renderer-process-limit=1", "--disable-dev-shm-usage"] });
// in-page clocks: when the first menu row appeared, the frame it painted in, and every image request's start
const CLOCK = () => {
  window.__t = { rowAt: null, paintAt: null };
  new MutationObserver(() => {
    if (window.__t.rowAt == null && document.querySelector(".it [data-q], .it button, .it")) {
      window.__t.rowAt = performance.now(); requestAnimationFrame(() => { window.__t.paintAt = performance.now(); });
    }
  }).observe(document, { childList: true, subtree: true });   // document: documentElement does not exist yet at init
};
async function open({ lang = "en", width = 360, slow = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 740 }, locale: lang === "en" ? "en-US" : "fr-FR" });
  await ctx.addInitScript(CLOCK);
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  if (slow) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 400000 / 8, uploadThroughput: 400000 / 8 });
  }
  await page.goto(`${BASE}/order/${CODE}?t=t1`, { waitUntil: "domcontentloaded" });
  return { page, ctx, errs };
}
// a photo-like 128 px WebP per item, made by Chrome itself (gradients + shapes + light grain, quality 0.7 like the app)
async function makeImgs() {
  const { page, ctx } = await open();
  const b64 = await page.evaluate(() => Array.from({ length: 30 }, (_, k) => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, `hsl(${k * 12},60%,30%)`); g.addColorStop(1, `hsl(${k * 12 + 60},70%,70%)`);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 6; i++) { x.fillStyle = `hsla(${(k * 37 + i * 50) % 360},70%,${30 + i * 8}%,.8)`; x.beginPath(); x.arc(20 + i * 18, 40 + ((i * 29 + k) % 60), 10 + i * 3, 0, 7); x.fill(); }
    const d = x.getImageData(0, 0, 128, 128); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 24; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0);
    return c.toDataURL("image/webp", 0.7).split(",")[1];
  }));
  await ctx.close();
  return b64.map((s) => Buffer.from(s, "base64"));
}
const start = async (page) => { await page.waitForSelector("#go", { timeout: 30000 }); };
const pickContinue = async (page) => { await page.locator("#go").click(); };   // the table QR (?t=t1): "Continue without login"
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

const CASES = {
  async T0() {
    const { page, ctx } = await open();
    const src = readFileSync(resolve(ROOT, "src/utils/photoThumb.js"), "utf8").replace(/^export /gm, "");
    await page.addScriptTag({ content: src + "\nwindow.makeThumb = makeThumb;" });
    const r = await page.evaluate(async () => {
      const photo = (w, h, type) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
        const g = x.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w); g.addColorStop(0, "#d94"); g.addColorStop(1, "#124"); x.fillStyle = g; x.fillRect(0, 0, w, h);
        const d = x.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 60; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0);
        return c.toDataURL(type, 0.9); };
      const size = (u) => Math.floor(((u.length - u.indexOf(",") - 1) * 3) / 4);
      const dims = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = u; });
      const out = {};
      for (const [k, w, h, t] of [["jpeg", 1600, 1200, "image/jpeg"], ["png", 900, 1400, "image/png"]]) {
        const p = photo(w, h, t), th = await window.makeThumb(p);
        out[k] = { in: size(p), type: th && th.slice(5, th.indexOf(";")), bytes: th && size(th), dims: th && (await dims(th)) };
      }
      out.junk = await window.makeThumb("data:text/plain;base64,aGVsbG8=");
      return out;
    });
    for (const k of ["jpeg", "png"]) check(`T0 ${k} photo (${Math.round(r[k].in / 1024)} KB) → WebP 128×128 ≤ 15 KB`,
      r[k].type === "image/webp" && r[k].bytes <= 15360 && r[k].dims && r[k].dims[0] === 128 && r[k].dims[1] === 128, JSON.stringify(r[k]));
    console.log(`        thumbnail sizes: jpeg → ${r.jpeg.bytes} B, png → ${r.png.bytes} B (noisy worst case)`);
    check("T0 not an image → no thumbnail (the photo still uploads)", r.junk === null, JSON.stringify(r.junk));
    await ctx.close();
  },
  async P1() {
    ST = { photos: false, imgs: [], log: [] };
    const { page, ctx, errs } = await open();
    await start(page); await pickContinue(page);
    await page.waitForFunction(() => document.querySelectorAll(".it").length === 30, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const frames = await page.locator(".pic").count();
    check("P1 switch OFF: no frame, ZERO image requests, no horizontal scroll, no error",
      frames === 0 && !(ST.imgReq > 0) && (await noHScroll(page)) && !errs.length, JSON.stringify({ frames, img: ST.imgReq, errs }));
    await ctx.close();
  },
  async P2() {
    ST = { photos: true, imgs: await makeImgs(), log: [], holdMs: 4000 };
    const { page, ctx, errs } = await open();
    await start(page);
    const t0 = Date.now();
    await pickContinue(page);
    await page.waitForFunction(() => document.querySelectorAll(".it").length === 30, null, { timeout: 3500 }).catch(() => {});
    const shown = await page.locator(".it").count(), at = Date.now() - t0;
    const txtNow = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
    const imgsDone = ST.log.filter((l) => l.path.startsWith("/img/")).length;
    let tapOk = false;
    if (shown === 30) { await page.locator('.plus[data-id="p0"]').click({ timeout: 2000 }).catch(() => {}); tapOk = (await page.locator('.it[data-item="p0"] .q span').innerText().catch(() => "")) === "1"; }
    const imgsAtTap = ST.log.filter((l) => l.path.startsWith("/img/")).length;
    check(`P2 menu on screen (${shown}/30 rows in ${at} ms) with names + prices, and a "+" tap works, while NO image has arrived`,
      shown === 30 && /Product 1\b/.test(txtNow) && /Product 30/.test(txtNow) && /FCFA|F\b/.test(txtNow) && tapOk && imgsDone === 0 && imgsAtTap === 0,
      JSON.stringify({ shown, at, imgsDone, imgsAtTap, tapOk }));
    const box = () => page.evaluate(() => ({ frames: [...document.querySelectorAll(".it .pic")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }),
      rows: [...document.querySelectorAll(".it")].slice(0, 8).map((e) => Math.round(e.getBoundingClientRect().top)), imgs: document.querySelectorAll(".it .pic img").length }));
    const before = await box();
    await page.waitForFunction(() => document.querySelectorAll(".it .pic img").length >= 6, null, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(300);
    const after = await box();
    check("P2 every frame 48×48; when the images arrive no row moves (no layout jump); no horizontal scroll",
      before.frames.length === 30 && before.frames.every(([w, h]) => w === 48 && h === 48) && after.imgs >= 6 && JSON.stringify(before.rows) === JSON.stringify(after.rows)
      && (await noHScroll(page)) && !errs.length, JSON.stringify({ before, after, errs }));
    // when did the first image REQUEST start, against the frame the menu painted in? (a resource entry is written when
    // its answer ends — read after the server has ANSWERED ≥ 6 held images; startTime is still the request's start)
    for (let i = 0; i < 40 && ST.log.filter((l) => l.path.startsWith("/img/")).length < 6; i++) await page.waitForTimeout(250);
    await page.waitForTimeout(300);
    const clk = await page.evaluate(() => { const s = performance.getEntriesByType("resource").filter((e) => /\/img\//.test(e.name)).map((e) => e.startTime);
      return { ...window.__t, n: s.length, first: s.length ? Math.min(...s) : null }; });
    check(`P2 no image request before the menu has PAINTED (menu painted ${clk.paintAt && clk.paintAt.toFixed(0)} ms, first image request ${clk.first && clk.first.toFixed(0)} ms)`,
      clk.paintAt != null && clk.first != null && clk.first >= clk.paintAt, JSON.stringify(clk));
    await ctx.close();
  },
  async P3() {
    ST = { photos: true, imgs: await makeImgs(), log: [], bad: 0 };
    const { page, ctx, errs } = await open({ lang: "fr" });
    await start(page); await pickContinue(page);
    await page.waitForFunction(() => document.querySelectorAll(".it .pic img").length >= 5, null, { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => { const f = document.querySelector('.it[data-item="p0"] .pic'); return { badImg: f ? f.querySelectorAll("img").length : -1, badPending: f ? f.hasAttribute("data-pic") : null,
      shown: document.querySelectorAll(".it .pic img").length, broken: [...document.querySelectorAll(".it .pic img")].filter((i) => i.complete && i.naturalWidth === 0).length,
      txt: document.body.innerText } });
    check("P3 (FR) a 404 thumbnail keeps its empty frame (no <img>, no broken icon); the others show; French menu; no horizontal scroll",
      r.badImg === 0 && r.badPending === false && r.shown >= 5 && r.broken === 0 && /Produit 2\b/.test(r.txt) && /boissons/i.test(r.txt) && (await noHScroll(page)) && !errs.length,
      JSON.stringify({ ...r, txt: r.txt.slice(0, 80), errs }));
    await ctx.close();
  },
  async P4() {
    const imgs = await makeImgs();
    const runs = { off: [], on: [] };
    for (const mode of ["off", "on", "off", "on"]) {
      ST = { photos: mode === "on", imgs, log: [] };
      const { page, ctx } = await open({ slow: true });
      await start(page);
      const fcp = await page.evaluate(() => (performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime || null);
      const htmlBytes = (ST.log.find((l) => l.path.startsWith("/order/")) || {}).bytes;
      const t0 = Date.now(); await pickContinue(page);
      await page.waitForFunction(() => document.querySelectorAll(".it").length === 30, null, { timeout: 30000 });
      const menuMs = Date.now() - t0;
      const claimBytes = (ST.log.filter((l) => l.path.endsWith("/visits")).pop() || {}).bytes;
      let imgBytes = 0, imgN = 0;
      if (mode === "on") {
        for (let y = 0; y < 8; y++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(250); }
        await page.waitForFunction(() => document.querySelectorAll(".it .pic img").length === 30, null, { timeout: 60000 }).catch(() => {});
        const L = ST.log.filter((l) => l.path.startsWith("/img/")); imgBytes = L.reduce((s, l) => s + l.bytes, 0); imgN = L.length;
      }
      runs[mode].push({ fcp: Math.round(fcp), menuMs, htmlBytes, claimBytes, imgN, imgBytes });
      await ctx.close();
    }
    const avg = (a, k) => Math.round(a.reduce((s, x) => s + x[k], 0) / a.length);
    console.log(`        SLOW 3G (400 ms RTT, 400 kbit/s) · page ${runs.off[0].htmlBytes} B gz`);
    for (const m of ["off", "on"]) console.log(`        photos ${m.toUpperCase().padEnd(3)}: first paint ${runs[m].map((r) => r.fcp).join(" / ")} ms · menu after Continue ${runs[m].map((r) => r.menuMs).join(" / ")} ms · claim answer ${runs[m][0].claimBytes} B gz` +
      (m === "on" ? ` · images ${runs.on[0].imgN} = ${runs.on[0].imgBytes} B (${(runs.on[0].imgBytes / 1024).toFixed(1)} KB) for 30 items` : ""));
    const fOff = avg(runs.off, "fcp"), fOn = avg(runs.on, "fcp"), mOff = avg(runs.off, "menuMs"), mOn = avg(runs.on, "menuMs");
    check(`P4 first paint ON ${fOn} ms vs OFF ${fOff} ms; menu after Continue ON ${mOn} ms vs OFF ${mOff} ms — within 10 % / 150 ms`,
      fOn <= Math.max(fOff * 1.1, fOff + 150) && mOn <= Math.max(mOff * 1.1, mOff + 150) && runs.on[0].imgN === 30, JSON.stringify(runs));
  },
};

try {
  for (const [k, fn] of Object.entries(CASES)) { if (ONLY && k !== ONLY) continue; console.log(`== ${k}`); await fn(); }
} catch (e) { check("no crash", false, e && e.stack); }
await browser.close(); server.close();
console.log(`\nRESULT ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
