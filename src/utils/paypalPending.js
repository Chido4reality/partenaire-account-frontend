// PAYPAL (2026-12-11): a PayPal order the owner left for, remembered on THIS device — the FLW-PAY-FIX pattern
// (utils/flwPending.js). PayPal sends the payer back to ?pp_return=1&token=<order id>; the Android app opens the
// checkout in the system browser, so it also re-checks the remembered order when it comes back to the foreground.
// The capture endpoint is public and idempotent: the SERVER captures OUR order and activates only if PayPal reports
// the capture COMPLETED for the stored EUR amount. The client never sends an amount.
import api from "./api";

const KEY = "mp-paypal-pending";
const MAX_AGE_MS = 24 * 3600e3;

export function rememberPaypalOrder(orderId) {
  try { if (orderId) localStorage.setItem(KEY, JSON.stringify({ order_id: orderId, at: Date.now() })); } catch { /* storage off */ }
}
export function pendingPaypalOrder() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || "null");
    if (p && p.order_id && Date.now() - p.at < MAX_AGE_MS) return p;
    localStorage.removeItem(KEY);
  } catch { /* storage off */ }
  return null;
}
export function forgetPaypalOrder() { try { localStorage.removeItem(KEY); } catch { /* storage off */ } }

// → "approved" | "not_paid_yet" | "pending" | "unknown" | "error"
export async function capturePaypalOrder(orderId) {
  try {
    const r = await api.post("/subscriptions/paypal/capture", { order_id: orderId }, { timeout: 30000 });
    const status = r.data?.status || "error";
    if (status === "approved") forgetPaypalOrder();
    return status;
  } catch (e) {
    const s = e?.response?.data?.status;
    if (s === "unknown_reference" || s === "bad_reference") { forgetPaypalOrder(); return "unknown"; }
    return "error";
  }
}

// Returning from PayPal: ?pp_return=1&token=<order id> (approved) or ?pp_cancel=1 (the payer cancelled).
export function paypalReturnParams(search) {
  const p = new URLSearchParams(search);
  if (p.get("pp_cancel")) return { cancelled: true, orderId: p.get("token") || null };
  if (p.get("pp_return")) return { cancelled: false, orderId: p.get("token") || null };
  return null;
}
