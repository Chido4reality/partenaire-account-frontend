// PAY-RETURN CHECK (2026-12-13) — the app payer's way back from PayPal / Flutterwave.
//   1. utils/payReturn (bundled with the REAL flwPending / paypalPending; only utils/api is a recording stub):
//      parsing (?pp_return / ?pp_cancel / ?flw_tx, only OUR /pay-return path from an App Link), the server call each
//      return makes (PayPal → /subscriptions/paypal/capture {order_id}; Flutterwave → /subscriptions/flw/confirm-return),
//      a cancel calls nothing for PayPal and clears the remembered order, the app package per host, EN/FR wording.
//   2. the wiring: AndroidManifest App Link (autoVerify, https, pos + staging hosts, /pay-return), assetlinks.json (both
//      packages, the upload-key fingerprint, valid JSON), vercel.json serves /.well-known (not index.html), the SW
//      denylist, App.jsx route + appUrlOpen + launch URL + the two mount handlers skip /pay-return.
// Teeth: PR_TEETH=1 the manifest filter without autoVerify · 2 assetlinks without the staging package · 5 the Play app-signing key missing from the prod package · 6 the debug key missing from the staging package ·
//        3 parsePayReturnUrl accepts any path · 4 a PayPal cancel still captures
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEETH = process.env.PR_TEETH || "";
let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 300)}]` : ""}`); };
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");
const mut = (n, s, from, to) => { if (TEETH !== String(n)) return s; if (!s.includes(from)) { console.error(`teeth ${n}: mutation anchor missing`); process.exit(3); } return s.split(from).join(to); };

// ── 1. utils/payReturn ──────────────────────────────────────────────────────
const TMP = resolve(ROOT, "scripts", "__payreturn"); mkdirSync(TMP, { recursive: true });
writeFileSync(resolve(TMP, "api-stub.js"), `
export const calls = [];
export const answers = { "/subscriptions/paypal/capture": { status: "approved" }, "/subscriptions/flw/confirm-return": { status: "not_paid_yet" } };
const api = { post: async (url, body) => { calls.push({ url, body }); return { data: answers[url] || { status: "error" } }; } };
export default api;`);
writeFileSync(resolve(TMP, "entry.js"), `
export * from "../../src/utils/payReturn.js";
export { calls, answers } from "./api-stub.js";
export { rememberPaypalOrder, pendingPaypalOrder } from "../../src/utils/paypalPending.js";
export { rememberPendingPayment, pendingPayment } from "../../src/utils/flwPending.js";`);
const out = resolve(TMP, "bundle.mjs");
await build({ entryPoints: [resolve(TMP, "entry.js")], outfile: out, bundle: true, format: "esm", platform: "node", logLevel: "error",
  plugins: [{ name: "stub-api", setup(b) {
    b.onResolve({ filter: /^\.\/api(\.js)?$/ }, (a) => (a.importer.includes(`${"src"}`) ? { path: resolve(TMP, "api-stub.js") } : undefined));
    if (TEETH === "3" || TEETH === "4") b.onLoad({ filter: /payReturn\.js$/ }, (a) => {
      let s = readFileSync(a.path, "utf8");
      s = mut(3, s, 'if (u.pathname.replace(/\\/+$/, "") !== PAY_RETURN_PATH) return null;', "");
      s = mut(4, s, 'if (ret.cancelled) { forgetPaypalOrder(); return "cancelled"; }', "");
      return { contents: s, loader: "js" };
    });
  } }] });
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const M = await import(pathToFileURL(out).href);
rmSync(TMP, { recursive: true, force: true });

check("parse PayPal return", JSON.stringify(M.parsePayReturn("?pp_return=1&token=ABC123DEF456&PayerID=X")) === JSON.stringify({ kind: "paypal", cancelled: false, ref: "ABC123DEF456", transactionId: null }));
check("parse PayPal cancel", M.parsePayReturn("?pp_cancel=1&token=ABC123DEF456")?.cancelled === true);
check("parse Flutterwave return (status, transaction_id)", JSON.stringify(M.parsePayReturn("?flw_tx=MPFLW-1&status=successful&tx_ref=MPFLW-1&transaction_id=4242")) === JSON.stringify({ kind: "flutterwave", cancelled: false, ref: "MPFLW-1", transactionId: "4242" }));
check("parse Flutterwave cancelled", M.parsePayReturn("?flw_tx=MPFLW-1&status=cancelled")?.cancelled === true);
check("parse nothing → null", M.parsePayReturn("?foo=1") === null && M.parsePayReturn("") === null);
check("App Link URL: /pay-return on our sites → parsed", M.parsePayReturnUrl("https://pos.partenairedozie.com/pay-return?pp_return=1&token=AAA111BBB222")?.ref === "AAA111BBB222"
  && M.parsePayReturnUrl("https://staging.stenamo.com/pay-return/?flw_tx=MPFLW-9")?.kind === "flutterwave");
check("App Link URL: another path → ignored (the app only acts on /pay-return)", M.parsePayReturnUrl("https://pos.partenairedozie.com/?pp_return=1&token=AAA111BBB222") === null
  && M.parsePayReturnUrl("https://pos.partenairedozie.com/settings?pp_return=1&token=X") === null && M.parsePayReturnUrl("not a url") === null);

M.calls.length = 0;
const s1 = await M.finishPayReturn(M.parsePayReturn("?pp_return=1&token=ORDER1234567"));
check("PayPal return → POST /subscriptions/paypal/capture {order_id} → approved", s1 === "approved" && M.calls.length === 1 && M.calls[0].url === "/subscriptions/paypal/capture"
  && M.calls[0].body.order_id === "ORDER1234567", JSON.stringify(M.calls));
M.calls.length = 0; M.rememberPaypalOrder("ORDER1234567");
const s2 = await M.finishPayReturn(M.parsePayReturn("?pp_cancel=1&token=ORDER1234567"));
check("PayPal cancel → no server call, 'cancelled', the remembered order is cleared", s2 === "cancelled" && M.calls.length === 0 && M.pendingPaypalOrder() === null, `${s2} ${JSON.stringify(M.calls)}`);
M.calls.length = 0;
const s3 = await M.finishPayReturn(M.parsePayReturn("?flw_tx=MPFLW-77&status=successful&transaction_id=555"));
check("Flutterwave return → POST /subscriptions/flw/confirm-return {tx_ref, transaction_id}", s3 === "not_paid_yet" && M.calls[0]?.url === "/subscriptions/flw/confirm-return"
  && M.calls[0].body.tx_ref === "MPFLW-77" && M.calls[0].body.transaction_id === "555", JSON.stringify(M.calls));
M.calls.length = 0; M.rememberPendingPayment("MPFLW-78");
const s4 = await M.finishPayReturn(M.parsePayReturn("?flw_tx=MPFLW-78&status=cancelled"));
check("Flutterwave cancelled → still checked once with the server; not paid → 'cancelled', remembered ref cleared",
  s4 === "cancelled" && M.calls.length === 1 && M.pendingPayment() === null, `${s4} ${JSON.stringify(M.calls)}`);
M.answers["/subscriptions/flw/confirm-return"] = { status: "approved" }; M.calls.length = 0;
const s5 = await M.finishPayReturn(M.parsePayReturn("?flw_tx=MPFLW-79&status=cancelled"));
check("Flutterwave 'cancelled' redirect but the provider says PAID → approved (the provider wins)", s5 === "approved", s5);
check("app package per host: staging → .staging, pos/book → prod", M.appPackageFor("staging.stenamo.com") === "com.partenaire.monpartenaire.staging"
  && M.appPackageFor("pos.partenairedozie.com") === "com.partenaire.monpartenaire" && M.appPackageFor("book.stenamo.com") === "com.partenaire.monpartenaire");
check("wording EN + FR for every outcome, provider named", ["approved", "cancelled", "not_paid_yet", "pending", "error"].every((s) =>
  /PayPal/.test(M.payReturnMessage(s, "paypal", true)) && /PayPal/.test(M.payReturnMessage(s, "paypal", false)) && M.payReturnMessage(s, "paypal", true) !== M.payReturnMessage(s, "paypal", false))
  && /Flutterwave/.test(M.payReturnMessage("approved", "flutterwave", false)));

// ── 2. wiring ───────────────────────────────────────────────────────────────
let manifest = read("android/app/src/main/AndroidManifest.xml");
manifest = mut(1, manifest, '<intent-filter android:autoVerify="true">', "<intent-filter>");
const filt = (manifest.match(/<intent-filter[^>]*>(?:(?!<\/intent-filter>)[\s\S])*android\.intent\.action\.VIEW[\s\S]*?<\/intent-filter>/) || [""])[0];
check("manifest: an App Link filter — autoVerify, VIEW + DEFAULT + BROWSABLE, https, pos + staging hosts, /pay-return only",
  /android:autoVerify="true"/.test(filt) && /category\.DEFAULT/.test(filt) && /category\.BROWSABLE/.test(filt) && /android:scheme="https"/.test(filt)
  && /android:host="pos\.partenairedozie\.com"/.test(filt) && /android:host="staging\.stenamo\.com"/.test(filt) && /android:pathPrefix="\/pay-return"/.test(filt)
  && !/android:scheme="http"/.test(filt) && !/pathPattern|android:path="\/"/.test(filt), filt.replace(/\s+/g, " ").slice(0, 300));
check("manifest: the launcher filter is still there, the activity stays singleTask", /category\.LAUNCHER/.test(manifest) && /launchMode="singleTask"/.test(manifest));

let links = read("public/.well-known/assetlinks.json");
if (TEETH === "2") links = JSON.stringify(JSON.parse(links).filter((s) => !s.target.package_name.endsWith(".staging")));
if (TEETH === "5") links = JSON.stringify(JSON.parse(links).map((s) => ({ ...s, target: { ...s.target, sha256_cert_fingerprints: s.target.sha256_cert_fingerprints.filter((x) => !x.startsWith("09:AC")) } })));
if (TEETH === "6") links = JSON.stringify(JSON.parse(links).map((s) => ({ ...s, target: { ...s.target, sha256_cert_fingerprints: s.target.sha256_cert_fingerprints.filter((x) => !x.startsWith("2B:92")) } })));
let L = null; try { L = JSON.parse(links); } catch { /* invalid */ }
const UPLOAD = "18:87:82:49:6C:45:B9:9F:B2:CD:6A:56:89:A7:DB:F1:53:57:80:64:70:B5:17:C6:B4:6F:38:CB:FE:6C:76:D7";
// Play App Signing is enrolled: users get the app re-signed by Google (app-signing key) — the PROD package needs that one too.
const PLAY = "09:AC:51:73:C2:A0:BA:1F:FA:DB:21:A4:91:56:FA:8A:3C:DE:77:E6:D0:D4:44:19:1F:B5:5E:FA:D7:FB:70:B4";
// The STAGING APK is debug-signed (assembleDebug, this PC's ~/.android/debug.keystore) — same key as every earlier staging APK, so it installs over them.
const STAGING_DEBUG = "2B:92:C4:5C:19:B9:F5:06:65:CC:44:E6:B6:0C:95:68:2E:6B:30:8C:34:AC:F0:F9:D7:08:70:90:C5:28:3B:E2";
const pk = (name) => (L || []).find((s) => s.target?.package_name === name);
const fpOk = (s) => s && s.relation?.includes("delegate_permission/common.handle_all_urls") && s.target.namespace === "android_app"
  && s.target.sha256_cert_fingerprints.every((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f)) && s.target.sha256_cert_fingerprints.includes(UPLOAD);
check("assetlinks.json: valid JSON; prod + staging packages; handle_all_urls; the upload-key fingerprint; every fingerprint well-formed",
  Array.isArray(L) && fpOk(pk("com.partenaire.monpartenaire")) && fpOk(pk("com.partenaire.monpartenaire.staging")), links.slice(0, 200));
check("assetlinks.json: the prod package also lists the Play app-signing key (what Play-installed phones carry)", !!pk("com.partenaire.monpartenaire")?.target.sha256_cert_fingerprints.includes(PLAY), links.slice(0, 300));
check("assetlinks.json: the staging package lists the debug key the staging APK is signed with; the prod package never does", !!pk("com.partenaire.monpartenaire.staging")?.target.sha256_cert_fingerprints.includes(STAGING_DEBUG) && !pk("com.partenaire.monpartenaire")?.target.sha256_cert_fingerprints.includes(STAGING_DEBUG), links.slice(0, 300));

const vercel = JSON.parse(read("vercel.json"));
const spa = new RegExp("^" + vercel.rewrites.at(-1).source + "$");
check("vercel.json: /.well-known/assetlinks.json is served as the file (not index.html), as application/json; /pay-return → the app",
  !spa.test("/.well-known/assetlinks.json") && spa.test("/pay-return") && (vercel.headers || []).some((h) => h.source === "/.well-known/assetlinks.json"
    && h.headers.some((x) => x.key === "Content-Type" && x.value === "application/json")));
check("service worker: /.well-known is not answered with index.html", /navigateFallbackDenylist:[^\n]*\/\^\\\/\\\.well-known\//.test(read("vite.config.js")));

const app = read("src/App.jsx");
check("App.jsx: public route /pay-return outside the login Guard", /<Route path=\{PAY_RETURN_PATH\} element=\{<PayReturnPage \/>\} \/>/.test(app)
  && app.indexOf("<Route path={PAY_RETURN_PATH}") < app.indexOf('<Route path="/" element={<Guard>'));
check("App.jsx: appUrlOpen + the launch URL both run the App Link handler", /addListener\("appUrlOpen", \(\{ url \}\) => onPayReturnUrl\(url\)\)/.test(app) && /getLaunchUrl\(\)/.test(app));
check("App.jsx: the two mount handlers (Flutterwave, PayPal) skip /pay-return — PayReturnPage owns it",
  (app.match(/if \(window\.location\.pathname === PAY_RETURN_PATH\) return;/g) || []).length === 2);
check("PayReturnPage: no login needed (no Guard / useAuthStore), strips the provider params, offers the app (Android) + the website",
  (() => { const p = read("src/pages/PayReturnPage.jsx"); return !/Guard|useAuthStore/.test(p) && /replaceState/.test(p) && /intent:#Intent/.test(p) && /data-open-app/.test(p) && /href="\/"/.test(p); })());

if (TEETH) { console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — the check has no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes}: the app payer comes back through /pay-return (App Link + browser page)`);
process.exit(fails ? 1 : 0);
