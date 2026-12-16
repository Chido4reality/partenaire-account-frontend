// VAT PHASE 1 — "price includes VAT" (Peter 2026-12-16). The app's copy of the ONE rule; the server has the same
// in backend src/lib/vat.js and the database in pa_vat_included(). scripts/vat-check.mjs runs the same cases on all.
//   VAT inside an amount = round_half_up(amount × bp / (10000 + bp)), whole units; bp = rate in hundredths of a %
// Phase 1 changes NO money: the total the cashier collects is the same; we only show the VAT inside it.

// → whole-unit VAT inside `amount` at `bp` (0 for missing / zero / negative input)
export function vatIncluded(amount, bp) {
  const a = Math.round(Number(amount) || 0);
  const r = Math.round(Number(bp) || 0);
  if (!(a > 0) || !(r > 0)) return 0;
  const A = BigInt(a), R = BigInt(r), D = 10000n + R;
  return Number((2n * A * R + D) / (2n * D));
}

// 750 → "7.5" (EN) / "7,5" (FR); 1925 → "19.25" / "19,25"
export function rateText(bp, lang = "en") {
  const r = Math.round(Number(bp) || 0);
  const whole = Math.floor(r / 100), frac = r % 100;
  const s = frac ? `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}` : String(whole);
  return lang === "fr" ? s.replace(".", ",") : s;
}
// "7.5" / "7,5" → 750; null when not 0 < rate ≤ 50 with at most 2 decimals
export function parseRate(v) {
  const s = String(v == null ? "" : v).trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  const bp = Number(w) * 100 + Number((f + "00").slice(0, 2));
  return bp > 0 && bp <= 5000 ? bp : null;
}

// The shop's label (owner's text) or VAT / TVA
export function taxLabel(org, lang = "en") {
  const l = org && String(org.tax_label || "").trim();
  return l || (lang === "en" ? "VAT" : "TVA");
}
// "VAT 7.5% (incl.)" / "dont TVA 19,25 %"
export function vatLineLabel(org, bp, lang = "en") {
  const lab = taxLabel(org, lang);
  return lang === "en" ? `${lab} ${rateText(bp, "en")}% (incl.)` : `dont ${lab} ${rateText(bp, "fr")} %`;
}
// "TIN: …" / "NIU : …" — the shop's tax number line
export function taxNumberLine(org, lang = "en") {
  const n = org && String(org.tax_number || "").trim();
  if (!n) return "";
  const c = String((org && org.country) || "").toLowerCase();
  if (lang === "en") return `${c.includes("niger") ? "TIN" : "Tax no."}: ${n}`;
  return `${c.includes("camer") ? "NIU" : "N° fiscal"} : ${n}`;
}

// The till: does VAT apply to a new sale right now? (the cached GET /settings/tax shape)
export function tillVat(tax) {
  return !!(tax && tax.tax_available !== false && tax.tax_enabled && Number(tax.tax_rate_bp) > 0 && (tax.tax_mode || "included") === "included");
}
// The cart's VAT, from the goods money after discounts (old-debt lines excluded — never taxed). null when VAT is
// off or the cart has no goods money (an old-debt-only cart records no VAT — the server applies the same rule).
export function cartVat(tax, goodsNet) {
  if (!tillVat(tax)) return null;
  const bp = Number(tax.tax_rate_bp);
  const base = Math.max(0, Math.round(Number(goodsNet) || 0));
  if (!(base > 0)) return null;
  return { mode: "included", rate_bp: bp, base, amount: vatIncluded(base, bp) };
}

// A RECORDED sale's VAT (receipts, reprints): only what the sale itself recorded — a sale made before VAT was
// switched on (or with VAT off) has none, so its receipt reprints exactly as before. The shop's "show on
// receipts" switch can hide the line. → null | { rate_bp, base, amount }
export function saleVat(sale, org) {
  if (!sale || !sale.tax_mode || !(Number(sale.tax_rate_bp) > 0)) return null;
  if (org && org.tax_on_receipt === false) return null;
  const base = Number(sale.tax_base);
  const amount = sale.tax_amount != null ? Number(sale.tax_amount) : vatIncluded(base, sale.tax_rate_bp);
  return { rate_bp: Number(sale.tax_rate_bp), base: Number.isFinite(base) ? base : null, amount: Number(amount) || 0 };
}
