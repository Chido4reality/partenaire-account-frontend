// PUBLIC LINKS — table QR codes point at the PUBLIC site, never at the page's own address (Peter 2026-12-17, prod bug:
// Dozie Tube & Tyre · Bependa Shop T1/T2 QR codes printed from the Android tablet held https://localhost/order/…).
//   1. the rule (utils/publicUrl.js): https + a real host only; anything else → https://book.stenamo.com
//   2. the REAL SelfOrder module, built with .env.production and with .env.staging, running where the page's own
//      address is https://localhost (= inside the Android app): guestOrderUrl → the public site; the QR image the
//      sheet makes (same "qrcode" call) DECODES back to exactly that link
//   3. the source: no link that leaves the device is built from location.origin (the two remaining uses are listed and
//      checked to be safe: an absolute API address, and parsing a server answer)
// Run: node scripts/public-url-check.mjs
// Teeth: PU_TEETH=1 guestOrderUrl uses window.location.origin again · 2 .env.staging without VITE_PUBLIC_APP_URL
//        (a staging QR would point at prod) · 3 the rule lets localhost through
import { build } from "esbuild";
import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = resolve(ROOT, "src");
const require = createRequire(import.meta.url);
const TEETH = process.env.PU_TEETH || "";
let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 400)}]` : ""}`); };

const MUT = {
  1: ["src/components/bar/SelfOrder.jsx", "export const guestOrderUrl = (code, tableId) => publicLink(`/order/${encodeURIComponent(code)}${tableId ? `?t=${encodeURIComponent(tableId)}` : \"\"}`);",
    "export const guestOrderUrl = (code, tableId) => `${window.location.origin}/order/${code}${tableId ? `?t=${tableId}` : \"\"}`;"],
  3: ["src/utils/publicUrl.js", "if (u.protocol !== \"https:\" || !h.includes(\".\") || h === \"localhost\" ||", "if (u.protocol !== \"https:\" ||"],
};
const swapped = {};
if (MUT[TEETH]) {
  const [f, a, b] = MUT[TEETH]; const t = readFileSync(resolve(ROOT, f), "utf8");
  if (t.split(a).length !== 2) { console.error(`tooth ${TEETH} did not land`); process.exit(3); }
  swapped[f] = t.replace(a, b);
}
if (TEETH) console.log(`!! TEETH ${TEETH} — must FAIL`);

const envOf = (file) => {
  let txt = readFileSync(resolve(ROOT, file), "utf8");
  if (TEETH === "2" && file === ".env.staging") txt = txt.split("\n").filter((l) => !l.startsWith("VITE_PUBLIC_APP_URL=")).join("\n");
  const o = {}; for (const l of txt.split(/\r?\n/)) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m) o[m[1]] = m[2].trim(); } return o;
};

async function load(envFile, tag) {
  const env = envOf(envFile);
  const out = resolve(HERE, `__pu_${tag}.mjs`);
  await build({
    stdin: { contents: `export { guestOrderUrl } from "./components/bar/SelfOrder"; export { cleanPublicUrl, PUBLIC_APP_URL, DEFAULT_PUBLIC_APP_URL } from "./utils/publicUrl";`,
      resolveDir: SRC, loader: "jsx", sourcefile: "pu-entry.jsx" },
    bundle: true, format: "esm", outfile: out, platform: "node", jsx: "automatic", logLevel: "silent",
    banner: { js: `import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);` },
    loader: { ".js": "jsx", ".png": "dataurl", ".svg": "dataurl" },
    external: ["react", "react-dom", "react/jsx-runtime", "@tanstack/react-query", "qrcode", "axios", "zustand", "zustand/*"],
    define: { "import.meta.env": JSON.stringify({ MODE: tag, DEV: false, PROD: true, ...env }) },
    plugins: [{ name: "stub-ui", setup(b) {   // toasts, native plugins and the API client (offline queue, listeners) run at import; none of them makes the link
      b.onResolve({ filter: /^(react-hot-toast|@capacitor\/.*|\.\.\/\.\.\/utils\/api)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "const t = new Proxy(function(){}, { get: () => t, apply: () => t }); export default t; export const toast = t, Capacitor = { isNativePlatform: () => false, getPlatform: () => \"web\" }, registerPlugin = () => t, Preferences = t, App = t, Browser = t;", loader: "js" }));
    } }, { name: "swap", setup(b) {
      b.onLoad({ filter: /src[\\/].*\.(jsx?|mjs)$/ }, (a) => {
        const rel = "src/" + a.path.split("\\").join("/").split("/src/").pop();
        return swapped[rel] === undefined ? undefined : { contents: swapped[rel], loader: "jsx" };
      });
    } }],
  });
  try { return { M: await import(pathToFileURL(out).href + `?t=${Date.now()}`), env }; } finally { rmSync(out, { force: true }); }
}

// inside the Android app the page's own address is https://localhost — the bug's condition
globalThis.window = globalThis.window || {};
globalThis.window.location = { origin: "https://localhost", hostname: "localhost", href: "https://localhost/bar", protocol: "https:" };
globalThis.location = globalThis.window.location;
globalThis.localStorage = globalThis.localStorage || { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.sessionStorage || globalThis.localStorage;

// ── QR decode (zxing, the library the app's scanner already ships) ──
const { PNG } = require("pngjs");
const Z = require("@zxing/library");
const QR = require("qrcode");
function decodeDataUrl(dataUrl) {
  const png = PNG.sync.read(Buffer.from(dataUrl.split(",")[1], "base64"));
  const lum = new Uint8ClampedArray(png.width * png.height);
  for (let i = 0; i < lum.length; i++) lum[i] = (png.data[i * 4] * 299 + png.data[i * 4 + 1] * 587 + png.data[i * 4 + 2] * 114) / 1000;
  const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(lum, png.width, png.height)));
  return new Z.QRCodeReader().decode(bmp).getText();
}

const CODE = "nJmpTESTcodeXXXXXXXXXXXX";   // shape of a real code (24 chars); not a live one
const T1 = "bd510c79-3b5d-4b95-ae04-da196b55aeb6", T2 = "370dfbe7-eeb8-4868-afa6-a65f72459af2";

// 1. the rule
{
  const { M } = await load(".env.production", "rule");
  const c = M.cleanPublicUrl;
  const cases = [["https://book.stenamo.com", "https://book.stenamo.com"], ["https://book.stenamo.com/", "https://book.stenamo.com"],
    ["https://staging.stenamo.com", "https://staging.stenamo.com"], ["", "https://book.stenamo.com"], [undefined, "https://book.stenamo.com"],
    ["https://localhost", "https://book.stenamo.com"], ["http://localhost", "https://book.stenamo.com"], ["capacitor://localhost", "https://book.stenamo.com"],
    ["http://book.stenamo.com", "https://book.stenamo.com"], ["https://192.168.1.5", "https://book.stenamo.com"], ["https://app.localhost", "https://book.stenamo.com"],
    ["https://book.stenamo.com/x", "https://book.stenamo.com"], ["nonsense", "https://book.stenamo.com"]];
  const bad = cases.filter(([i, o]) => c(i) !== o).map(([i, o]) => `${i} → ${c(i)} (want ${o})`);
  check(`the rule: ${cases.length} cases (https + a real host only; localhost / IP / http / a path → book.stenamo.com)`, bad.length === 0, bad.join(" | "));
}

// 2. the real module, prod + staging builds, page address https://localhost
for (const [file, want] of [[".env.production", "https://book.stenamo.com"], [".env.staging", "https://staging.stenamo.com"]]) {
  const { M, env } = await load(file, file.slice(5));
  check(`${file}: VITE_PUBLIC_APP_URL = ${want}`, env.VITE_PUBLIC_APP_URL === want && M.PUBLIC_APP_URL === want, `${env.VITE_PUBLIC_APP_URL} / ${M.PUBLIC_APP_URL}`);
  for (const [lbl, t] of [["T1", T1], ["T2", T2]]) {
    const url = M.guestOrderUrl(CODE, t);
    const exp = `${want}/order/${CODE}?t=${t}`;
    check(`${file} · ${lbl} on a page at https://localhost (the Android app): link = ${exp}`, url === exp, url);
    const img = await QR.toDataURL(url, { margin: 1, width: 220 });   // the same call the QR sheet makes
    let got = null; try { got = decodeDataUrl(img); } catch (e) { got = "decode failed: " + e.message; }
    check(`${file} · ${lbl}: the printed QR decodes to ${exp}`, got === exp && !/localhost/.test(got), got);
  }
  check(`${file}: no table → ${want}/order/<code>`, M.guestOrderUrl(CODE) === `${want}/order/${CODE}`, M.guestOrderUrl(CODE));
}

// 3. the source: links that leave the device are not built from the page's own address
{
  const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => /\.(jsx?|mjs)$/.test(f));
  const hits = [];
  for (const f of files) {
    const t = swapped[f] ?? readFileSync(resolve(ROOT, f), "utf8");
    t.split("\n").forEach((line, i) => { if (/location\.origin/.test(line) && !/^\s*\/\//.test(line)) hits.push(`${f}:${i + 1}`); });
  }
  const SAFE = {   // each one read and judged; a NEW use fails this check until it is judged too
    "src/components/common/SubscriptionReceiptsCard.jsx": "new URL(<API base + path>, origin): the API base is an absolute https address in the app and on staging; on the prod web it is /api on book.stenamo.com / pos.partenairedozie.com — a real public site",
    "src/pages/OnlineCartPage.jsx": "parses the server's relative redirect (/cart?from_online=…) to read two query values; never shown or shared",
  };
  const unknown = hits.filter((h) => !SAFE[h.split(":")[0]]);
  check(`source: every location.origin use is a judged safe one (${hits.length}: ${hits.join(", ")})`, unknown.length === 0, unknown.join(", "));
  const so = swapped["src/components/bar/SelfOrder.jsx"] ?? readFileSync(resolve(SRC, "components/bar/SelfOrder.jsx"), "utf8");
  check("SelfOrder.jsx: the QR sheet calls guestOrderUrl (the one place the link is made)", /QRCode\.toDataURL\(guestOrderUrl\(code, t\.id\)/.test(so));
}

if (TEETH) { console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes}`);
process.exit(fails ? 1 : 0);
