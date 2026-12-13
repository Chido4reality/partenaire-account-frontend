// PAY-RETURN (2026-12-13): one place that finishes a payment return, whatever brought the payer back:
//   • the Android App Link — https://<site>/pay-return?… opens the app (App.jsx appUrlOpen / launch URL)
//   • the browser fallback page /pay-return (an app without the link, or a phone that did not verify it)
// The server sends the APP's payers to /pay-return (web payers keep /?pp_return=1 · /?flw_tx=…, handled in App.jsx).
// Both confirm endpoints are public and idempotent: the SERVER asks PayPal / Flutterwave and activates only what the
// provider reports paid in full. The server's 10-minute sweep finishes anything nobody came back for.
import { confirmPayment, forgetPendingPayment } from "./flwPending";
import { capturePaypalOrder, forgetPaypalOrder } from "./paypalPending";

export const PAY_RETURN_PATH = "/pay-return";

// The Android package that owns this site's App Link (the staging app has its own id).
export function appPackageFor(host) {
  return /(^|\.)staging\.stenamo\.com$/i.test(String(host || "")) ? "com.partenaire.monpartenaire.staging" : "com.partenaire.monpartenaire";
}

// → { kind: "paypal" | "flutterwave", cancelled, ref, transactionId } | null
export function parsePayReturn(search) {
  const p = new URLSearchParams(search || "");
  if (p.get("pp_cancel")) return { kind: "paypal", cancelled: true, ref: p.get("token") || null, transactionId: null };
  if (p.get("pp_return")) return { kind: "paypal", cancelled: false, ref: p.get("token") || null, transactionId: null };
  if (p.get("flw_tx")) {
    const st = String(p.get("status") || "").toLowerCase();
    return { kind: "flutterwave", cancelled: st === "cancelled", ref: p.get("flw_tx"),
      transactionId: p.get("transaction_id") || p.get("tx_id") || null };
  }
  return null;
}

// Same, from a full URL (the App Link). Only OUR /pay-return path counts.
export function parsePayReturnUrl(url) {
  try {
    const u = new URL(url);
    if (u.pathname.replace(/\/+$/, "") !== PAY_RETURN_PATH) return null;
    return parsePayReturn(u.search);
  } catch { return null; }
}

// → "approved" | "cancelled" | "not_paid_yet" | "pending" | "unknown" | "error"
export async function finishPayReturn(ret) {
  if (!ret) return "unknown";
  if (ret.kind === "paypal") {
    if (ret.cancelled) { forgetPaypalOrder(); return "cancelled"; }
    return ret.ref ? capturePaypalOrder(ret.ref) : "unknown";
  }
  if (ret.kind === "flutterwave") {
    if (!ret.ref) return "unknown";
    // A Flutterwave "cancelled" redirect is still checked once — the provider is the source of truth.
    const s = await confirmPayment(ret.ref, ret.transactionId);
    if (ret.cancelled && s !== "approved") { forgetPendingPayment(); return "cancelled"; }
    return s;
  }
  return "unknown";
}

// The toast / page wording for each outcome (EN / FR).
export function payReturnMessage(status, kind, en) {
  const who = kind === "paypal" ? "PayPal" : "Flutterwave";
  switch (status) {
    case "approved": return en ? `✅ ${who} payment confirmed — your plan is active` : `✅ Paiement ${who} confirmé — votre formule est active`;
    case "cancelled": return en ? `${who} payment cancelled — nothing was charged` : `Paiement ${who} annulé — rien n'a été débité`;
    case "not_paid_yet": return en ? `${who} has not confirmed this payment — nothing was charged yet` : `${who} n'a pas confirmé ce paiement — rien n'a encore été débité`;
    default: return en ? `⏳ Your ${who} payment is still being confirmed — your plan will update within minutes` : `⏳ Paiement ${who} en cours de confirmation — votre formule sera mise à jour dans quelques minutes`;
  }
}
