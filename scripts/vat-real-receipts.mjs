// VAT PHASE 1 — REAL STAGING SALES through the 4 receipt paths + the VAT report (Peter 2026-12-17, after the migrations).
// Input: the JSON the backend probes dump (VAT_DUMP) — GET /sales/:id for every sale the probe rang, GET /settings,
// GET /reports/vat. Nothing is mocked: the sale data is what the staging server returned.
//   ON  dumps (vat-on-probe): a sale that recorded VAT shows "VAT 19.25% (incl.)" / "dont TVA 19,25 %" with ITS recorded
//       amount and the tax number on all 8 outputs (screen, A4, A4 inner, thermal 58/80, Bluetooth 58/80, WhatsApp),
//       EN + FR; a sale that recorded none (before VAT, old-debt only, offline rung before VAT) shows no VAT line.
//       The 36 000 / 38 500 sales show 2 512 / 6 215. The VAT report screen (EN + FR) shows the server's totals,
//       and its CSV = header + one row per day + TOTAL with the same figures.
//   OFF dumps (vat-off-identical-probe, new tree): no VAT line and no tax number anywhere, EN + FR, and every output
//       byte-identical to the tree before VAT (VAT_BASE, e6dfa99).
// Run: VAT_REAL_ON=a.json,b.json VAT_REAL_OFF=c.json,d.json node scripts/vat-real-receipts.mjs
// Teeth (must FAIL): VAT_REAL_TEETH=1 saleVat invents VAT for a sale that recorded none (OFF + no-VAT sales change)
//                    2 the WhatsApp VAT line is dropped · 3 the report CSV loses its TOTAL row
import { build } from "esbuild";
import { rmSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = resolve(ROOT, "src");
const BASE = process.env.VAT_BASE || "e6dfa99";
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 500)}]` : ""}`); };
const list = (v) => (v || "").split(",").map((s) => s.trim()).filter(Boolean);
const ON = list(process.env.VAT_REAL_ON).map((f) => JSON.parse(readFileSync(f, "utf8")));
const OFF = list(process.env.VAT_REAL_OFF).map((f) => JSON.parse(readFileSync(f, "utf8")));
if (!ON.length && !OFF.length) { console.error("give VAT_REAL_ON and/or VAT_REAL_OFF"); process.exit(2); }

const ENTRY = `
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PaymentEventReceipt from "./components/common/PaymentEventReceipt";
import { useAuthStore } from "./store";
export { buildFactureHtml, buildFactureInner, buildThermalReceipt } from "./utils/factureReceipt";
export { buildSaleEscposBytes } from "./utils/escpos";
export { buildMonospaceReceipt } from "./utils/receiptText";
export const screen = (eventType, data, lang, org) => renderToString(createElement(PaymentEventReceipt, { eventType, data, lang, org, onClose() {} }));
export async function report(data, lang, org, from, to) {
  const { default: Tab } = await import("./components/VatReportTab.jsx");
  const { toCsv, buildVatRows } = await import("./utils/reportExports.js");
  useAuthStore.setState({ org });
  const qc = new QueryClient();
  qc.setQueryData(["reports-vat", from, to, ""], data);
  const html = renderToString(createElement(QueryClientProvider, { client: qc }, createElement(Tab, { from, to, lang })));
  return { html, csv: toCsv(buildVatRows(data)), rows: buildVatRows(data) };
}
export { saleVat } from "./utils/vat";
`;
async function bundle(out, files, withReport) {
  await build({
    stdin: { contents: withReport ? ENTRY : ENTRY.split("export async function report")[0].replace(/import \{ QueryClient[^\n]*\n|import \{ useAuthStore[^\n]*\n/g, ""), resolveDir: SRC, loader: "jsx", sourcefile: "vat-real-entry.jsx" },
    bundle: true, format: "esm", outfile: out, platform: "node", jsx: "automatic", logLevel: "silent",
    banner: { js: `import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);` },
    loader: { ".js": "jsx", ".png": "dataurl", ".svg": "dataurl", ".jpg": "dataurl", ".webp": "dataurl", ".mp3": "dataurl" },
    external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime", "@tanstack/react-query", "qrcode", "jsbarcode", "@capacitor/*", "react-hot-toast"],
    define: { "import.meta.env": JSON.stringify({ MODE: "vat-real", DEV: false, PROD: true, VITE_API_URL: "/api" }) },
    plugins: [{ name: "swap", setup(b) {
      b.onLoad({ filter: /src[\\/].*\.(jsx?|mjs)$/ }, (a) => {
        const rel = "src/" + a.path.split("\\").join("/").split("/src/").pop();
        if (files[rel] === undefined) return undefined;
        return { contents: files[rel], loader: "jsx" };
      });
    } }],
  });
  return import(pathToFileURL(out).href + `?t=${Date.now()}`);
}
const baseFiles = {};
for (const f of git("diff", "--name-only", BASE, "--", "src").split("\n").filter(Boolean)) { try { baseFiles[f] = git("show", `${BASE}:${f}`); } catch { /* new */ } }
const OUTB = resolve(HERE, "__vat_real_base.mjs"), OUTN = resolve(HERE, "__vat_real_now.mjs");
const TEETH = process.env.VAT_REAL_TEETH || "";
const MUT = {
  1: ["src/utils/vat.js", "if (!sale || !sale.tax_mode || !(Number(sale.tax_rate_bp) > 0)) return null;", "if (!sale) return null; if (!sale.tax_mode) sale = { ...sale, tax_mode: \"included\", tax_rate_bp: 1925, tax_base: sale.total_amount, tax_amount: null };"],
  2: ["src/utils/receiptText.js", "if (vat) L.push(amountLine(vatLineLabel(org, vat.rate_bp, en ? \"en\" : \"fr\"), vat.amount));", ""],
  3: ["src/utils/reportExports.js", "rows.push([\"TOTAL\"", "if (0) rows.push([\"TOTAL\""],
};
const nowFiles = {};
if (TEETH) { const [f, a, b] = MUT[TEETH]; const t = readFileSync(resolve(ROOT, f), "utf8"); if (t.split(a).length !== 2) { console.error("tooth did not land"); process.exit(3); } nowFiles[f] = t.replace(a, b); console.log("!! TEETH " + TEETH + " — must FAIL"); }
let B, N;
try { B = await bundle(OUTB, baseFiles, false); N = await bundle(OUTN, nowFiles, true); }
finally { rmSync(OUTB, { force: true }); rmSync(OUTN, { force: true }); }

// the real sale → the 8 outputs, the way the app hands them over (component: saleVat(data, org))
const itemsOf = (d) => (d.items || d.pa_sale_items || d.sale_items || []).map((i) => ({
  name: i.name || i.product_name || i.pa_products?.name || (i.line_type === "debt_payment" || i.type === "debt_payment" ? "Old debt" : "?"),
  quantity: Number(i.quantity), unit_price: Number(i.unit_price), discount_amount: Number(i.discount_amount || 0) }));
const paths = (M, data, lang, org, vatArg) => {
  const common = { org, lang, saleNumber: data.sale_number, saleDate: "17/12/2026 10:00", customerName: data.customer_name || data.pa_customers?.name,
    cashierName: data.cashier_name, items: itemsOf(data), discountTotal: Number(data.discount_amount || 0) };
  const v = vatArg === undefined ? {} : { vat: vatArg };
  const pay = { paidAmount: Number(data.paid_amount), balanceDue: data.balance_due ?? null, paymentMethod: data.payment_method || "" };
  return {
    screen: M.screen("sale", data, lang, org),
    a4: M.buildFactureHtml({ ...common, ...v }),
    a4inner: M.buildFactureInner({ ...common, ...v }),
    thermal58: M.buildThermalReceipt({ ...common, widthMm: 58, ...pay, paymentStatus: data.payment_status, ...v }),
    thermal80: M.buildThermalReceipt({ ...common, widthMm: 80, ...pay, paymentStatus: data.payment_status, ...v }),
    escpos: Buffer.from(M.buildSaleEscposBytes({ ...common, widthMm: 58, ...pay, ...v })).toString("latin1"),
    escpos80: Buffer.from(M.buildSaleEscposBytes({ ...common, widthMm: 80, ...pay, ...v })).toString("latin1"),
    whatsapp: M.buildMonospaceReceipt("sale", data, lang, org),
  };
};
const unhtml = (t) => t.replace(/&nbsp;|&#x27;|&amp;/g, (m) => ({ "&nbsp;": " ", "&#x27;": "'", "&amp;": "&" }[m]));
const fold = (t) => t.replace(/N°/g, "No").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const amtRe = (n) => new RegExp("(^|[^0-9])" + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "[\\s\\u00a0\\u202f.,]?") + "($|[^0-9])");
const VAT_WORD = /VAT \d|TVA \d|\(incl\.\)/;

for (const d of ON) {
  const org = { ...d.settings };
  check(`${d.shape} ON dump: the shop reads VAT on at the time of the dump (${org.tax_rate_bp} bp, number ${org.tax_number})`, org.tax_enabled === true && org.tax_number);
  for (const [k, s] of Object.entries(d.details)) {
    if (!s) { check(`${d.shape} ${k}: GET /sales/:id returned the sale`, false, "null"); continue; }
    const vat = N.saleVat(s, org);
    for (const lang of ["en", "fr"]) {
      const out = paths(N, s, lang, org, vat);
      const L = lang.toUpperCase();
      if (s.tax_mode) {
        const bp = Number(s.tax_rate_bp), rate = lang === "en" ? String(bp / 100) : String(bp / 100).replace(".", ",");
        const label = lang === "en" ? `VAT ${rate}% (incl.)` : `dont TVA ${rate} %`;
        const taxNo = lang === "en" ? "Tax no.: " + org.tax_number : "NIU : " + org.tax_number;
        const bad = [];
        for (const [p, raw] of Object.entries(out)) {
          const esc = p.startsWith("escpos"); const txt = esc ? raw : unhtml(raw);
          const lab = esc ? fold(label) : label, tn = esc ? fold(taxNo) : taxNo;
          const at = txt.indexOf(lab);
          if (!(at >= 0 && amtRe(Number(s.tax_amount)).test(txt.slice(at, at + 400)) && txt.includes(tn))) bad.push(`${p}@${at}:${JSON.stringify(txt.slice(Math.max(0, at), at + 90))} tn=${txt.includes(tn)}`);
        }
        check(`${d.shape} ${k} ${s.sale_number} ${L}: "${label}" ${s.tax_amount} + tax number on all 8 outputs (total ${s.total_amount})`, bad.length === 0, bad.join(" | "));
      } else {
        const bad = Object.entries(out).filter(([p, raw]) => VAT_WORD.test(p.startsWith("escpos") ? raw : unhtml(raw))).map(([p]) => p);
        check(`${d.shape} ${k} ${s.sale_number} ${L}: recorded NO VAT → no VAT line on any output`, bad.length === 0, bad.join(","));
      }
    }
  }
  const want = { fig750: 2512, fig1925: 6215 };
  for (const [k, v] of Object.entries(want)) {
    const s = d.details[k];
    const wa = s ? N.buildMonospaceReceipt("sale", s, "fr", org) : "";
    check(`${d.shape} ${k} ${s?.sale_number}: the receipt shows ${v} (WhatsApp FR line: ${JSON.stringify((wa.split("\n").find((l) => l.includes("TVA")) || "").trim())})`, !!s && Number(s.tax_amount) === v && amtRe(v).test(wa));
  }
  // the VAT report screen + CSV from the server's real answer
  const rep = d.report;
  const day = rep.days[0]?.date;
  for (const lang of ["en", "fr"]) {
    const { html, rows } = await N.report(rep, lang, { currency: "XAF", ...org }, day, day);
    const txt = unhtml(html);
    const miss = ["vat", "returns_vat", "net_vat", "taxable"].filter((f) => !amtRe(rep.totals[f]).test(txt));
    check(`${d.shape} report screen ${lang.toUpperCase()}: VAT ${rep.totals.vat} · given back ${rep.totals.returns_vat} · net ${rep.totals.net_vat} · taxable ${rep.totals.taxable} all shown`, miss.length === 0 && html.includes("data-vat-report"), miss.join(","));
    check(`${d.shape} report screen ${lang.toUpperCase()}: rate line ${lang === "en" ? "Rate: … 19.25%" : "Taux : … 19,25 %"}`, lang === "en" ? /Rate: [^<]*19\.25%/.test(txt) : /Taux : [^<]*19,25 %/.test(txt), (txt.match(/(Rate|Taux)[^<]{0,60}/) || [""])[0]);
    if (lang === "en") {
      const tot = rows[rows.length - 1];
      check(`${d.shape} CSV: header + ${rep.days.length} day row(s) + TOTAL = [${tot.join(", ")}]`, rows.length === rep.days.length + 2 && tot[0] === "TOTAL" && tot[3] === rep.totals.vat && tot[5] === rep.totals.returns_vat && tot[6] === rep.totals.net_vat && rows[1][3] === rep.days[0].vat, JSON.stringify(rows));
    }
  }
}

for (const d of OFF) {
  const org = { name: d.org, country: "Cameroun", currency: "XAF", tax_enabled: false, tax_rate_bp: 0, tax_number: null, tax_on_receipt: true };
  for (const [k, s] of Object.entries(d.details)) {
    if (!s) { check(`${d.shape} OFF ${k}: GET /sales/:id returned the sale`, false, "null"); continue; }
    check(`${d.shape} OFF ${k} ${s.sale_number}: the stored sale carries no VAT (tax_mode ${s.tax_mode ?? "null"}, tax_amount ${s.tax_amount ?? "null"})`, s.tax_mode == null && s.tax_amount == null);
    for (const lang of ["en", "fr"]) {
      const n = paths(N, s, lang, org, N.saleVat(s, org)), b = paths(B, s, lang, org);
      const vatShown = Object.entries(n).filter(([p, raw]) => VAT_WORD.test(p.startsWith("escpos") ? raw : unhtml(raw)) || /NIU|Tax no\.|N° fiscal|No fiscal/.test(raw)).map(([p]) => p);
      const diff = Object.keys(b).filter((p) => b[p] !== n[p]);
      check(`${d.shape} OFF ${k} ${s.sale_number} ${lang.toUpperCase()}: no VAT line / tax number, all 8 outputs byte-identical to ${BASE}`, vatShown.length === 0 && diff.length === 0, `vat:${vatShown} diff:${diff}`);
    }
  }
}
if (TEETH) { console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes}`);
process.exit(fails ? 1 : 0);
