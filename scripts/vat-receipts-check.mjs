// VAT PHASE 1 — THE 4 RECEIPT PATHS (Peter 2026-12-16): on-screen receipt (PaymentEventReceipt), A4 + thermal
// facture (factureReceipt.js — the browser print), Bluetooth ESC/POS (escpos.js), WhatsApp text (receiptText.js).
//   OFF = BYTE-IDENTICAL: every path is built TWICE — by this tree and by the tree at VAT_BASE (e6dfa99, staging
//   before VAT; every src file changed since is bundled as it was there) — for sales with NO recorded VAT (VAT off;
//   a sale made before VAT was switched on, while the shop now has VAT on), EN + FR, paid / partial / credit /
//   discount / old-debt line / damaged / bar bill. The output must be the same, byte for byte.
//   ON: a sale that recorded VAT shows "VAT 7.5% (incl.)" / "dont TVA 19,25 %" with the amount, and the tax number,
//   on all 4 paths, EN + FR; the total and every other line stay exactly as on the base tree (only the VAT lines and
//   the tax number are added); "show VAT on receipts" off → identical to the base again.
//   WIRING: the component hands the sale's VAT to the thermal + Bluetooth print (saleReceiptOpts) and the A4 print
//   — asserted on the source, since a click handler never runs under renderToString.
// Run: node scripts/vat-receipts-check.mjs
// Teeth: VAT_RC_TEETH=1 receipts show VAT from the SHOP's setting instead of the sale's (old sales would change)
//        2 the WhatsApp VAT line is dropped · 3 the print paths no longer get the VAT (saleReceiptOpts)
import { build } from "esbuild";
import { rmSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SRC = resolve(ROOT, "src");
const BASE = process.env.VAT_BASE || "e6dfa99";
const TEETH = process.env.VAT_RC_TEETH || "";
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
let fails = 0, passes = 0;
const check = (label, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${label}${!ok && detail !== "" ? `  [${String(detail).slice(0, 400)}]` : ""}`); };

const TEETH_MUT = {
  1: [{ file: /utils\/vat\.js$/, from: "if (!sale || !sale.tax_mode || !(Number(sale.tax_rate_bp) > 0)) return null;", to: "if (!sale) return null; if (!sale.tax_mode && org && org.tax_enabled) sale = { ...sale, tax_mode: 'included', tax_rate_bp: org.tax_rate_bp, tax_base: sale.total_amount };" }],
  2: [{ file: /utils\/receiptText\.js$/, from: "if (vat) L.push(amountLine(vatLineLabel(org, vat.rate_bp, en ? \"en\" : \"fr\"), vat.amount));", to: "" }],
  3: [{ file: /components\/common\/PaymentEventReceipt\.jsx$/, from: "vat: isBill ? null : saleVat(data, org),", to: "vat: null," }],
};
const ENTRY = `
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import PaymentEventReceipt from "./components/common/PaymentEventReceipt";
export { buildFactureHtml, buildFactureInner, buildThermalReceipt } from "./utils/factureReceipt";
export { buildSaleEscposBytes } from "./utils/escpos";
export { buildMonospaceReceipt } from "./utils/receiptText";
export const screen = (eventType, data, lang, org) => renderToString(createElement(PaymentEventReceipt, { eventType, data, lang, org, onClose() {} }));
`;
async function bundle(out, files) {   // files: { "src/…": contents } bundled instead of the tree's file
  await build({
    stdin: { contents: ENTRY, resolveDir: SRC, loader: "jsx", sourcefile: "vat-rc-entry.jsx" },
    bundle: true, format: "esm", outfile: out, platform: "node", jsx: "automatic", logLevel: "silent",
    banner: { js: `import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);` },
    loader: { ".js": "jsx", ".png": "dataurl", ".svg": "dataurl", ".jpg": "dataurl", ".webp": "dataurl", ".mp3": "dataurl" },
    external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime", "qrcode", "jsbarcode", "@capacitor/*", "react-hot-toast"],
    define: { "import.meta.env": JSON.stringify({ MODE: "vat-rc", DEV: false, PROD: true, VITE_API_URL: "/api" }) },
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

// the base tree: every src file that differs from BASE, as it was at BASE
const baseFiles = {};
for (const f of git("diff", "--name-only", BASE, "--", "src").split("\n").filter(Boolean)) {
  try { baseFiles[f] = git("show", `${BASE}:${f}`); } catch { /* new since BASE: the base never imports it */ }
}
check(`base ${BASE}: the receipt files differ from it (so the comparison compares something)`,
  ["src/utils/factureReceipt.js", "src/utils/escpos.js", "src/utils/receiptText.js", "src/components/common/PaymentEventReceipt.jsx"].every((f) => baseFiles[f] !== undefined), Object.keys(baseFiles).join(", "));
const nowFiles = {};
const hits = (TEETH_MUT[TEETH] || []).map(() => 0);
for (const [i, m] of (TEETH_MUT[TEETH] || []).entries()) {
  const f = ["src/utils/vat.js", "src/utils/receiptText.js", "src/components/common/PaymentEventReceipt.jsx"].find((p) => m.file.test(p));
  let s = readFileSync(resolve(ROOT, f), "utf8"); const n = s.split(m.from).length - 1;
  if (n !== 1) throw new Error(`teeth ${TEETH}: ${n} copies`); nowFiles[f] = s.replace(m.from, m.to); hits[i]++;
}
if (TEETH && hits.some((h) => h !== 1)) { console.error("teeth mutation did not land"); process.exit(3); }
const OUTB = resolve(HERE, "__vat_rc_base.mjs"), OUTN = resolve(HERE, "__vat_rc_now.mjs");
let B, N;
try { B = await bundle(OUTB, baseFiles); N = await bundle(OUTN, nowFiles); }
finally { rmSync(OUTB, { force: true }); rmSync(OUTN, { force: true }); }

// ── fixtures ──────────────────────────────────────────────────────────────────────────────────────────────────
const ORG_CM = { id: "o1", name: "EST LE SOLDEUR", country: "Cameroun", currency: "XAF", phone: "699000000", address: "Akwa", city: "Douala" };
const ORG_NG = { id: "o2", name: "Dozie Tube Nigeria", country: "Nigeria", currency: "NGN", phone: "08030000000" };
const VAT_CM = { tax_enabled: true, tax_rate_bp: 1925, tax_mode: "included", tax_label: "", tax_number: "M0123456789X", tax_on_receipt: true };
const VAT_NG = { tax_enabled: true, tax_rate_bp: 750, tax_mode: "included", tax_label: "", tax_number: "12345678-0001", tax_on_receipt: true };
const items = [{ product_id: "p1", name: "Pneu 300-17 Duro", quantity: 2, unit_price: 12000, discount_amount: 0 },
  { product_id: "p2", name: "Chambre à air 17", quantity: 1, unit_price: 3500, discount_amount: 500 }];
const debtLine = { product_id: null, line_type: "debt_payment", name: "Old debt", quantity: 1, unit_price: 5000, discount_amount: 0 };
const dmg = { product_id: "p3", name: "Tyre 300-17 cst smooth", quantity: 1, unit_price: 6000, is_damaged: true, discount_amount: 0 };
const sale = (over = {}) => ({ id: "s1", sale_number: "VNT-20261216-0042", created_at: "2026-12-16T10:15:00.000Z", sale_date: "2026-12-16",
  cashier_name: "Kosi", items, total_amount: 26500, paid_amount: 26500, payment_status: "paid", payment_method: "cash", discount_amount: 500, ...over });
const SALES = {
  paid: sale(),
  partial: sale({ paid_amount: 10000, payment_status: "partial", customer_name: "Ngono Marie", balance_due: 16500 }),
  credit: sale({ paid_amount: 0, payment_status: "credit", customer_name: "Ngono Marie", balance_due: 26500 }),
  debtline: sale({ items: [...items, debtLine], total_amount: 31500, paid_amount: 31500 }),
  damaged: sale({ items: [...items, dmg], total_amount: 32500, paid_amount: 32500 }),
  momo: sale({ payment_method: "mobile_money" }),
};

// every path for one (data, lang, org); vat passed to the builders the way the component passes it (saleVat)
const paths = (M, data, lang, org, vatArg) => {
  const common = { org, lang, saleNumber: data.sale_number, saleDate: "16/12/2026 11:15", customerName: data.customer_name, cashierName: data.cashier_name,
    items: data.items.map((i) => ({ name: i.name, quantity: i.quantity, unit_price: i.unit_price, discount_amount: i.discount_amount || 0 })), discountTotal: data.discount_amount || 0 };
  const v = vatArg === undefined ? {} : { vat: vatArg };
  const pay = { paidAmount: data.paid_amount, balanceDue: data.balance_due ?? null, paymentMethod: data.payment_method || "" };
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

// ── 1. OFF = byte-identical to the base tree ───────────────────────────────────────────────────────────────────
for (const [orgName, org0, vatOrg] of [["CM", ORG_CM, VAT_CM], ["NG", ORG_NG, VAT_NG]])
for (const shopState of ["VAT off", "VAT on now, sale made before"])
for (const lang of ["en", "fr"]) {
  const org = shopState === "VAT off" ? org0 : { ...org0, ...vatOrg };
  for (const [name, data] of Object.entries(SALES)) {
    const b = paths(B, data, lang, org), n = paths(N, data, lang, org, null);
    const nNoArg = paths(N, data, lang, org);   // a caller that passes no vat at all
    const diff = Object.keys(b).filter((k) => b[k] !== n[k] || b[k] !== nNoArg[k]);
    check(`${orgName} ${shopState} ${lang.toUpperCase()} ${name}: all 8 outputs byte-identical to ${BASE}`, diff.length === 0, diff.join(", ") + (diff[0] ? ` → ${firstDiff(b[diff[0]], n[diff[0]])}` : ""));
  }
}
// a bar bill (not a sale) never shows VAT, even with VAT recorded on the data
{
  const org = { ...ORG_CM, ...VAT_CM };
  const bill = { ...SALES.paid, tax_mode: "included", tax_rate_bp: 1925, tax_base: 26500, tax_amount: 4278 };
  for (const lang of ["en", "fr"]) check(`bar bill ${lang.toUpperCase()}: on-screen identical to ${BASE} (no VAT on a bill)`, B.screen("bar_bill", bill, lang, org) === N.screen("bar_bill", bill, lang, org));
}

function firstDiff(a, b) {
  a = String(a); b = String(b); let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return JSON.stringify(a.slice(Math.max(0, i - 40), i + 60)) + " vs " + JSON.stringify(b.slice(Math.max(0, i - 40), i + 60));
}

// ── 2. ON: the VAT line + tax number on all 4 paths, EN + FR; nothing else moves ──────────────────────────────
const vatOf = (a, bp) => Number((2n * BigInt(a) * BigInt(bp) + 10000n + BigInt(bp)) / (2n * (10000n + BigInt(bp))));
for (const [orgName, org0, vatOrg, bp] of [["CM", ORG_CM, VAT_CM, 1925], ["NG", ORG_NG, VAT_NG, 750]])
for (const lang of ["en", "fr"]) {
  const org = { ...org0, ...vatOrg };
  for (const [name, s0] of Object.entries(SALES)) {
    const base = name === "debtline" ? 26500 : s0.total_amount;   // old debt is never taxed
    const amount = vatOf(base, bp);
    const data = { ...s0, tax_mode: "included", tax_rate_bp: bp, tax_base: base, tax_amount: amount };
    const vat = { rate_bp: bp, base, amount };
    const n = paths(N, data, lang, org, vat);
    const b = paths(B, data, lang, org);
    const rate = lang === "en" ? String(bp / 100) : String(bp / 100).replace(".", ",");
    const label = lang === "en" ? `VAT ${rate}% (incl.)` : `dont TVA ${rate} %`;
    const fold = (t) => t.replace(/N°/g, "No").normalize("NFD").replace(/[\u0300-\u036f]/g, "");   // the printer's ASCII ("N°" → "No")
    const amt = new RegExp(String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, "[\\s\\u00a0\\u202f.,]?"));
    const taxNo = lang === "en" ? (orgName === "NG" ? "TIN: 12345678-0001" : "Tax no.: M0123456789X") : (orgName === "CM" ? "NIU : M0123456789X" : "N° fiscal : 12345678-0001");
    for (const k of Object.keys(n)) {
      const esc = k.startsWith("escpos");
      const txt = esc ? n[k] : n[k].replace(/&nbsp;|&#x27;|&amp;/g, (m) => ({ "&nbsp;": " ", "&#x27;": "'", "&amp;": "&" }[m]));
      const lab = esc ? fold(label) : label;
      const at = txt.indexOf(lab);
      check(`ON ${orgName} ${lang.toUpperCase()} ${name} · ${k}: "${label}" ${amount} + the tax number`, at >= 0 && amt.test(txt.slice(at, at + 400)) && txt.includes(esc ? fold(taxNo) : taxNo),
        `label@${at} ${JSON.stringify(txt.slice(Math.max(0, at), at + 120))} taxno=${txt.includes(esc ? fold(taxNo) : taxNo)}`);
    }
    for (const k of ["escpos", "escpos80"]) { const vatPart = n[k].split("\n").filter((l) => l.includes(fold(label)) || l.includes(fold(taxNo))).join("\n");
      check(`ON ${orgName} ${lang.toUpperCase()} ${name} · ${k}: the VAT lines print without a "?" (ASCII-safe)`, vatPart && !vatPart.includes("?"), JSON.stringify(vatPart)); }
    // only ADDED: remove the new VAT line(s) + tax-number line(s) from the WhatsApp text → identical to the base
    const wa = n.whatsapp.split("\n").filter((l) => !l.includes(label) && !l.includes(taxNo)).join("\n");
    check(`ON ${orgName} ${lang.toUpperCase()} ${name} · WhatsApp: every other line exactly as on ${BASE} (total unchanged)`, wa === b.whatsapp, firstDiff(b.whatsapp, wa));
    const scr = paths(N, { ...data }, lang, { ...org, tax_on_receipt: false }, null);
    const scrB = paths(B, data, lang, { ...org, tax_on_receipt: false });
    check(`ON ${orgName} ${lang.toUpperCase()} ${name}: "show VAT on receipts" OFF → all outputs identical to ${BASE}`, Object.keys(scr).every((k) => scr[k] === scrB[k]),
      Object.keys(scr).filter((k) => scr[k] !== scrB[k]).join(","));
  }
}

// ── 3. WIRING in the component (the print buttons) ────────────────────────────────────────────────────────────
{
  const src = nowFiles["src/components/common/PaymentEventReceipt.jsx"] ?? readFileSync(resolve(SRC, "components/common/PaymentEventReceipt.jsx"), "utf8");
  const opts = src.slice(src.indexOf("const saleReceiptOpts"), src.indexOf("const printThermal"));
  check("thermal + Bluetooth print: saleReceiptOpts hands over the sale's VAT (never on a bill)", /vat: isBill \? null : saleVat\(data, org\),/.test(opts), opts.slice(-300));
  check("A4 print: buildFactureInner gets the sale's VAT", /buildFactureInner\(\{[\s\S]{0,1500}?vat: saleVat\(data, org\)/.test(src));
  const bt = readFileSync(resolve(SRC, "utils/btPrint.js"), "utf8");
  check("Bluetooth: printSaleViaBluetooth passes its opts whole to the ESC/POS builder (so vat reaches it)", /buildSaleEscposBase64\(saleOpts\)/.test(bt), (bt.match(/buildSaleEscpos\w*\([^)]{0,80}/) || [""])[0]);
}

if (TEETH) { console.log(`\nTEETH ${TEETH}: ${fails ? `RED as required (${fails} failed)` : "STILL GREEN — the check has no teeth"}`); process.exit(fails ? 0 : 1); }
console.log(fails ? `\nFAIL — ${fails} failed, ${passes} passed` : `\nPASS — ${passes}/${passes}`);
process.exit(fails ? 1 : 0);
