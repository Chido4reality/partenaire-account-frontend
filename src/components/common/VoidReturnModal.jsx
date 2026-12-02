import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import api from "../../utils/api";
import { useMyPermissions } from "../../utils/useMyPermissions";
import { useCurrency } from "../../utils/useCurrency";
import { momoLabel } from "../../utils/paymentLabels";
import ClearButton from "./ClearButton";
import OwnerPIN from "./OwnerPIN";
import TransactionTimeline from "./TransactionTimeline";
import { useSettingsStore, useAuthStore } from "../../store";
import useOwnerApproval from "../../hooks/useOwnerApproval";
import { isPendingApproval, keepWorkingToast } from "../../utils/approval";
import { useNetworkStatus } from "../../utils/useNetworkStatus";
import RestrictedAction from "./RestrictedAction";
import { SHOP_TZ } from "../../utils/shopTime";

/**
 * VoidReturnModal — handles void, refund, exchange
 * Props:
 *   sale: the sale object with pa_sale_items
 *   onClose: function
 *   lang: "en" | "fr"
 */
// MP-PAYMENT-EVENT-RECEIPTS Phase 3: onSuccess({ mode, data })
// bubbles the response back up so the parent page can open a
// PaymentEventReceipt. mode is 'void' / 'refund' / 'exchange';
// data is the backend's enriched response payload.
// F2: a v4 uuid for the refund's local_id (pa_returns.local_id)
function newRefundId() {
  if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export default function VoidReturnModal({ sale, onClose, lang = "fr", onSuccess }) {
  const qc = useQueryClient();
  const fmt = useCurrency();
  const { selectedLocation } = useSettingsStore();
  const { user, impersonating, impersonation } = useAuthStore();
  // MP-VOID-OPTION-REGATE: the Void choice is shown ONLY for the roles the
  // backend actually permits — owner | manager | cashier (POST /returns/void
  // 403s accountant + warehouse). Showing it to a forbidden role meant an
  // accountant could open Void, enter the owner-approval PIN, and only THEN hit
  // a 403 — a dead PIN prompt. Refund + Exchange stay unconditional.
  //
  // Effective-role resolution (the original "Void disappeared for owners" bug):
  // user.role comes from the backend session object stored at login /
  // loginImpersonated (store/index.js). On the admin "View as owner"
  // impersonation path (App.jsx impersonate-exchange) the stored user object can
  // arrive WITHOUT a populated role, so user?.role alone wrongly hid Void from a
  // legitimate owner. The reliable signal there is the impersonation metadata's
  // target_user_role; and an active impersonation with no resolvable role is, by
  // definition, an admin viewing AS the owner → treat as owner. So:
  //   effectiveRole = user.role  ??  impersonation.target_user_role  ??  (impersonating ? "owner")
  // Authorisation is still enforced server-side (same-day rule + owner-PIN /
  // approval-token flow); this gate only avoids offering a dead action.
  const effectiveRole =
    user?.role || impersonation?.target_user_role || (impersonating ? "owner" : null);
  const canVoid = ["owner", "manager", "cashier"].includes(effectiveRole);
  const { requestApproval, modal: approvalModal } = useOwnerApproval();
  // The return inherits the sale's location. Some report payloads
  // don't include location_id (pre-multi-location / trimmed select),
  // so fall back to the cashier's currently selected location.
  const returnLocationId = sale.location_id || selectedLocation?.id || null;
  const [mode, setMode] = useState(null); // "void" | "refund" | "exchange"
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [reason, setReason] = useState("");
  const [refundAmount, setRefundAmount] = useState(sale.total_amount || "");
  const [refundMethod, setRefundMethod] = useState("cash");
  const [restock, setRestock] = useState(true);
  // MP-DEBT-LINE-FULL-VISIBILITY: debt-payment rows are not stock-
  // returnable items — they belong to the customer-debt ledger, not
  // the product ledger. Keep them OUT of the refund/exchange item
  // selection so a cashier can't accidentally try to "return" a debt
  // repayment. (Voiding a sale that includes debt rows: see void mode
  // banner below.)
  const [selectedItems, setSelectedItems] = useState(
    (sale.pa_sale_items || [])
      .filter(i => i.line_type !== "debt_payment" && i.product_id !== null)
      .map(i => ({ ...i, returnQty: i.quantity, selected: true, retReason: "changed_mind" }))
  );
  const [overrideReason, setOverrideReason] = useState("");
  const [loading, setLoading] = useState(false);
  // MP-VOID-OPTION-RESTORE: two-step confirm for the destructive void.
  // First "Confirm Void" press arms it (shows the warning banner +
  // changes the button to "Yes, cancel the sale"); the second press
  // actually submits. Reset whenever the user leaves the void screen.
  const [voidConfirm, setVoidConfirm] = useState(false);

  // Sprint L: return-window banner. <30d OK, 30d–1y needs an
  // override reason, >1y the server rejects.
  const saleAgeDays = Math.floor(
    (Date.now() - new Date(sale.created_at || sale.sale_date || Date.now()).getTime()) / 86400000
  );
  const pastWindow = saleAgeDays > 30;
  const RET_REASONS = [
    ["defective",   lang === "en" ? "Defective"     : "Défectueux"],
    ["wrong_item",  lang === "en" ? "Wrong item"    : "Mauvais article"],
    ["changed_mind",lang === "en" ? "Changed mind"  : "A changé d'avis"],
    ["damaged",     lang === "en" ? "Damaged"       : "Endommagé"],
    ["other",       lang === "en" ? "Other"         : "Autre"],
  ];
  const setItemReason = (idx, r) =>
    setSelectedItems(prev => prev.map((it, i) => i === idx ? { ...it, retReason: r } : it));

  // Exchange-specific state
  const [newItems, setNewItems] = useState([]);
  const [exchSearch, setExchSearch] = useState("");

  const { data: productsData } = useQuery({
    queryKey: ["products-all"],
    queryFn: () => api.get("/products?limit=500").then(r => r.data),
    enabled: mode === "exchange",
  });

  // Part C: the staffer's own void policy decides how a void is gated:
  //   'approve' → skip the PIN modal, route through the async request queue.
  //   'allow'/unset → existing on-the-spot owner-PIN modal.  'block' → blocked.
  // MP-MY-PERMISSIONS-ONE-SHAPE: shared hook, one unwrap (see useMyPermissions.js).
  const { perms: myPerms } = useMyPermissions({ enabled: user?.role !== "owner", retry: 1 });
  const voidPolicy = myPerms?.void_policy || "allow";
  const allProducts = productsData?.data || [];
  const filteredProducts = exchSearch.trim().length > 0
    ? allProducts.filter(p => p.name.toLowerCase().includes(exchSearch.toLowerCase()) && p.is_active !== false)
    : [];

  const addNewItem = (product) => {
    setNewItems(prev => {
      const existing = prev.find(i => i.product_id === product.id);
      if (existing) return prev.map(i => i.product_id === product.id ? { ...i, quantity: i.quantity + 1 } : i);
      return [...prev, { product_id: product.id, name: product.name,
        sell_price: product.sell_price || 0,
        min_price: product.min_price || product.cost_price || 0,
        quantity: 1 }];
    });
    setExchSearch("");
  };

  const updateNewItemQty = (idx, qty) => {
    const q = Math.max(1, +qty || 1);
    setNewItems(prev => prev.map((it, i) => i === idx ? { ...it, quantity: q } : it));
  };
  // Exchange-time negotiation: the replacement price is editable.
  // Empty is tolerated mid-typing (treated as 0 for live totals).
  const updateNewItemPrice = (idx, price) => {
    const p = price === "" ? "" : Math.max(0, +price || 0);
    setNewItems(prev => prev.map((it, i) => i === idx ? { ...it, sell_price: p } : it));
  };

  const removeNewItem = (idx) => setNewItems(prev => prev.filter((_, i) => i !== idx));

  // LAUNCH-BATCH-2 M3: preview what the server will actually refund — each line's NET
  // value (after its own discount), scaled by the sale-level discount. The preview used
  // the gross unit price: a 2 × 5,000 sale with 1,000 off showed 5,000 back for one unit
  // while the refund is 4,500. (The server also gives the last unit the exact remainder;
  // the preview can differ from it by rounding only.)
  const _lineNet = (si) => (si.net_amount != null
    ? Number(si.net_amount)
    : Number(si.unit_price || 0) * Number(si.quantity || 0) - Number(si.discount_amount || 0));
  const _productLines = (sale.pa_sale_items || []).filter(si => (si.line_type || "product") === "product" && si.product_id);
  const _lineSubtotal = _productLines.reduce((s, si) => s + _lineNet(si), 0);
  const _saleDiscount = Math.max(0, Number(sale.discount_amount || 0));
  const _discountFactor = _lineSubtotal > 0 && _saleDiscount > 0 ? Math.max(0, (_lineSubtotal - _saleDiscount) / _lineSubtotal) : 1;
  const refundUnit = (it) => {
    const q = Number(it.quantity || 0);
    return (q > 0 ? _lineNet(it) / q : Number(it.unit_price || 0)) * _discountFactor;
  };
  const returnedTotal = Math.round(selectedItems.filter(i => i.selected).reduce((s, i) => s + i.returnQty * refundUnit(i), 0) * 100) / 100;
  const newTotal = newItems.reduce((s, i) => s + i.quantity * i.sell_price, 0);
  const cashDiff = newTotal - returnedTotal;

  const items = sale.pa_sale_items || [];
  const total = items.reduce((s, i) => s + i.quantity * i.unit_price, 0);

  // MP-TXN-HISTORY: remaining-returnable per product, from GET /sales/:id history —
  // mirrors the RPC over-return guard EXACTLY (returnable = sold qty − already-returned qty
  // per line). Drives the "Returned" annotation on Sale contents, the Return/Exchange button
  // gating, and the per-line qty cap so a fully-refunded item can NEVER be paid out twice.
  const returnableByProduct = {};
  for (const r of (sale.history?.returnable || [])) returnableByProduct[r.product_id] = r;
  const hasReturnableData = Array.isArray(sale.history?.returnable);
  // returnable_qty for a product; null ⇒ unknown (no history yet, offline) → don't cap in
  // the UI (the backend RPC still enforces it).
  const returnableQtyFor = (pid) => (returnableByProduct[pid] ? returnableByProduct[pid].returnable_qty : null);
  // Nothing left to return ⇒ gate the money actions. Absent history (offline / not yet
  // enriched) leaves actions enabled — the atomic RPC is the hard backstop either way.
  const nothingReturnable = hasReturnableData && sale.history?.summary?.any_returnable === false;
  const returnableKey = (sale.history?.returnable || []).map(r => `${r.product_id}:${r.returnable_qty}`).join(",");

  // When the history (and its per-product caps) arrives via enrichment, clamp the pre-seeded
  // return quantities to what's actually returnable and de-select fully-returned lines.
  useEffect(() => {
    if (!hasReturnableData) return;
    setSelectedItems(prev => prev.map(it => {
      const cap = returnableQtyFor(it.product_id);
      if (cap == null) return it;
      return { ...it, returnQty: cap > 0 ? Math.max(1, Math.min(it.returnQty, cap)) : 0, selected: it.selected && cap > 0 };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnableKey]);

  const toggleItem = (idx) => {
    setSelectedItems(prev => prev.map((it, i) => i === idx ? { ...it, selected: !it.selected } : it));
  };

  // MP-RETURN-QTY-EDITABLE: QtyInput commits an already-validated integer, but
  // stay defensive — a NaN in returnQty poisons returnedTotal AND the submit
  // payload, and neither shows up until the server 400s.
  const setReturnQty = (idx, qty) => {
    const n = Math.max(0, Math.floor(Number(qty) || 0));
    setSelectedItems(prev => prev.map((it, i) => i === idx ? { ...it, returnQty: n } : it));
  };

  // MP-VOID-REASON-REQUIRED-FIELD: derived validity for the void
  // path's reason field. Min 3 trimmed chars matches the backend
  // 400 VOID_REASON_REQUIRED + DB CHECK void_reason_when_voided.
  const voidReasonValid = reason.trim().length >= 3;

  // MP-REFUNDS-ONLINE-ONLY: void / refund / exchange all run through the
  // server-side atomic RPC (process_return_exchange / void_sale) and CANNOT be
  // done offline or against an unsynced sale. Gate on real connectivity AND on
  // the target sale being a synced server row (UUID id + a real sale_number,
  // not an OFFLINE-/temp placeholder).
  const { isOnline } = useNetworkStatus();
  const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const saleSynced = !!sale
    && UUID_RX.test(String(sale.id || ""))
    && !!sale.sale_number
    && !String(sale.id || "").toUpperCase().startsWith("OFFLINE")
    && !String(sale.sale_number || "").toUpperCase().startsWith("OFFLINE");
  const canProcess = isOnline && saleSynced;
  const blockMsg = !isOnline
    ? (lang === "en"
        ? "Refunds need an internet connection. Reconnect to process this refund."
        : "Les remboursements nécessitent une connexion Internet. Reconnectez-vous pour effectuer ce remboursement.")
    : (!saleSynced
        ? (lang === "en"
            ? "This sale hasn't finished syncing yet. It must sync before it can be refunded."
            : "Cette vente n'est pas encore synchronisée. Elle doit se synchroniser avant tout remboursement.")
        : "");
  const blockBanner = !canProcess ? (
    <div style={{ background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.30)", color: "#f87171", borderRadius: 10, padding: "10px 12px", fontSize: 12.5, fontWeight: 600, marginBottom: 10 }}>
      🔌 {blockMsg}
    </div>
  ) : null;

  // MP-VOID-OPTION-RESTORE: sale-state guard for the Void option. Void is
  // disabled (with a reason shown) when the sale is ALREADY voided, or when it
  // already has a return/refund/exchange recorded against it — a partially
  // returned sale can't be cleanly cancelled, so the staffer is steered to
  // Return + Refund for the remaining items instead. Detection is tolerant of
  // both payload shapes the modal receives: RefundsPage's `has_existing_refund`
  // and ReportsPage's `refunded_total` / embedded `pa_returns`.
  const alreadyVoided = sale?.is_voided === true;
  const priorReturnsTotal = Number(sale?.refunded_total) || 0;
  const hasReturns =
    sale?.has_existing_refund === true ||
    priorReturnsTotal > 0 ||
    (Array.isArray(sale?.pa_returns) && sale.pa_returns.length > 0);
  const voidOptionDisabled = alreadyVoided || hasReturns;
  const voidBlockedReason = alreadyVoided
    ? (lang === "en" ? "This sale is already voided." : "Cette vente est déjà annulée.")
    : hasReturns
      ? (lang === "en"
          ? "This sale already has a return/refund — void is disabled. Use Return + Refund for the rest."
          : "Cette vente a déjà un retour/remboursement — annulation désactivée. Utilisez Retour + Remboursement pour le reste.")
      : "";

  // ── MP-UNDO-TO-CART: "↩ Undo / edit sale" = void this sale AND reload its items
  // into the POS cart to re-checkout (e.g. picked full-pay instead of partial).
  // Pro/Pro Plus only; owner/manager any same-day; cashier own-sale within 30 min
  // (the server re-checks all of this + blocks refunded/unsynced sales).
  const navigate = useNavigate();
  const { data: undoPlanData } = useQuery({
    queryKey: ["my-plan"], queryFn: () => api.get("/subscriptions/my-plan").then(r => r.data), staleTime: 60000,
  });
  const undoIsPro = ["pro", "pro_plus"].includes(undoPlanData?.data?.effective_plan || "");
  const _today = new Date().toISOString().split("T")[0];
  const undoWindowOk = effectiveRole === "cashier"
    ? (sale?.cashier_id === user?.id && !!sale?.created_at && (Date.now() - new Date(sale.created_at).getTime()) / 60000 <= 30)
    : (sale?.sale_date === _today); // owner/manager: same-day
  const canUndo = undoIsPro && canProcess && !voidOptionDisabled
    && ["owner", "manager", "cashier"].includes(effectiveRole) && undoWindowOk;
  const undoRef = useRef(false);
  // F2 (2026-12-02): ONE local_id per refund / exchange in this modal. If the server recorded it but its answer was lost,
  // the silent retry (and any second tap) carries the SAME id → the server answers the recorded refund, never a second one.
  const refundIdRef = useRef(null);
  const handleUndoClick = () => {
    if (!canProcess) { toast.error(blockMsg); return; }
    if (!voidReasonValid) {
      toast.error(lang === "en" ? "Reason required." : "Raison obligatoire.");
      return;
    }
    undoRef.current = true;
    handleSubmit();
  };

  // MP-VOID-OPTION-RESTORE: gate the destructive void behind a two-step
  // confirm. First click arms (banner + relabel); second click submits.
  const handleVoidClick = () => {
    if (!canProcess) { toast.error(blockMsg); return; }
    if (!voidReasonValid) {
      toast.error(lang === "en"
        ? "Reason required (helps the owner understand voids)."
        : "Raison obligatoire (aide le patron à comprendre les annulations).");
      return;
    }
    if (!voidConfirm) { setVoidConfirm(true); return; }
    handleSubmit();
  };

  const handleSubmit = async () => {
    // MP-REFUNDS-ONLINE-ONLY: hard backstop — never process a return-family
    // action offline or against an unsynced sale (buttons are also disabled).
    if (!canProcess) { toast.error(blockMsg); return; }
    // MP-OWNER-PIN-APPROVAL (Wave 3): refund + exchange now use the
    // same useOwnerApproval flow as void (Wave 2). No inline PIN
    // input anywhere in this modal; the PIN modal pops on submit.
    setLoading(true);
    setPinError("");

    // Sprint L: returns past 30 days require an override reason
    // (the server also enforces this; fail fast for clearer UX).
    if (mode !== "void" && pastWindow && !overrideReason.trim()) {
      setPinError(lang === "en"
        ? "This sale is past 30 days — an override reason is required."
        : "Vente de plus de 30 jours — une raison de dérogation est requise.");
      setLoading(false);
      return;
    }

    // MP-VOID-REASON-REQUIRED-FIELD: void requires a reason. Frontend
    // disables Confirm Void until voidReasonValid, but a stray
    // keyboard-submit could still reach here — backstop.
    if (mode === "void" && !voidReasonValid) {
      toast.error(lang === "en"
        ? "Reason required (helps the owner understand voids)."
        : "Raison obligatoire (aide le patron à comprendre les annulations).");
      setLoading(false);
      return;
    }

    try {
      let res;
      if (mode === "void") {
        // MP-OWNER-PIN-APPROVAL: owner direct; manager + cashier
        // surface an Approval-Token via the PIN modal. Cancelling
        // the modal throws code:'cancelled' which we swallow.
        const headers = {};
        if (user?.role !== "owner") {
          if (voidPolicy === "block") {
            toast.error(lang === "en" ? "You don't have permission to do this. Ask the shop owner." : "Vous n'avez pas la permission. Demandez au propriétaire.");
            setLoading(false); return;
          }
          // Part C: 'approve' policy → route async (no PIN modal, no token). The
          // backend returns 202 pending; the held-handler below parks it.
          if (voidPolicy !== "approve") {
            // 'allow'/unset → keep the existing on-the-spot owner-PIN flow.
            try {
              const { token } = await requestApproval({
                actionType:  "void_sale",
                targetTable: "pa_sales",
                targetId:    sale.id,
                context:     { sale_number: sale.sale_number, total: sale.total_amount, reason: reason.trim() },
                description: (lang === "fr"
                  ? `Annuler la vente ${sale.sale_number || ""}`
                  : `Void sale ${sale.sale_number || ""}`) + ` (${fmt(sale.total_amount || 0)})`,
              });
              headers["Approval-Token"] = token;
            } catch (e) {
              if (e?.code === "cancelled") { setLoading(false); return; }
              throw e;
            }
          }
        }
        res = await api.post(`/returns/void/${sale.id}`, { reason, undo_to_cart: undoRef.current }, { headers });
      } else {
        // Unified return/replace contract (Sprint L). Exchange =
        // refund + replacement_items; backend computes price_difference.
        // MP-RETURN-QTY-EDITABLE: final clamp at the wire. Never send a qty above
        // what's still returnable (sold − already returned) or at/below 0, and drop
        // emptied lines entirely. The server re-validates both (returns.js:
        // "Return qty must be greater than 0" / code qty_exceeds) and the
        // process_return_exchange RPC is the DB backstop — this is fail-fast UX,
        // NOT the enforcement.
        const items_returned = selectedItems
          .filter(i => i.selected)
          .map(i => {
            const cap = returnableQtyFor(i.product_id);
            const lineMax = cap == null ? Math.floor(Number(i.quantity) || 0) : cap;
            const qty = Math.min(Math.max(Math.floor(Number(i.returnQty) || 0), 0), lineMax);
            // RC3 item 6: name the sale LINE — a good unit and a damaged unit of the same
            // product are different lines, and only the damaged one goes back to the pile.
            return { product_id: i.product_id, qty, ...(i.id ? { sale_item_id: i.id } : {}),
              unit_price: +i.unit_price, reason: i.retReason || "other" };
          })
          .filter(i => i.qty > 0);
        if (!items_returned.length) {
          toast.error(lang === "en"
            ? "Pick at least one item with a quantity above 0."
            : "Choisissez au moins un article avec une quantité supérieure à 0.");
          setLoading(false);
          return;
        }
        const replacement_items = mode === "exchange"
          ? newItems.map(i => ({ product_id: i.product_id, qty: +i.quantity, unit_price: +i.sell_price }))
          : [];
        // MP-OWNER-PIN-APPROVAL (Wave 3): legacy pin in body is gone;
        // owner/manager PIN comes via the approval modal and rides as
        // an Approval-Token header. Owner role skips the modal entirely.
        const body = {
          reason, location_id: returnLocationId,
          return_type: mode === "exchange" ? "replace_different" : "refund",
          items_returned, replacement_items,
          refund_method: refundMethod,
          return_window_override: pastWindow,
          override_reason: overrideReason || null,
          notes: reason || null,
          local_id: refundIdRef.current || (refundIdRef.current = newRefundId()),
        };
        const headers = {};
        // MP-CASHIER-REFUNDS: owner AND cashier process refunds/exchanges
        // directly — no PIN modal. (Manager still requires approval; void is
        // unchanged.) Mirrors the backend, which no longer requires an
        // Approval-Token from cashiers on /returns/return + /exchange.
        if (user?.role !== "owner" && user?.role !== "cashier") {
          try {
            // M3: the approver sees the refund the server will pay (discounts included).
            const refundTotal = returnedTotal;
            const { token } = await requestApproval({
              actionType:  mode === "exchange" ? "exchange_sale" : "refund_sale",
              targetTable: "pa_sales",
              targetId:    sale.id,
              context: {
                sale_number: sale.sale_number,
                return_type: body.return_type,
                refund_amount: refundTotal,
                item_count: items_returned.length,
                replacement_count: replacement_items.length,
              },
              description: (lang === "fr"
                ? `${mode === "exchange" ? "Échanger" : "Rembourser"} la vente ${sale.sale_number || ""}`
                : `${mode === "exchange" ? "Exchange" : "Refund"} sale ${sale.sale_number || ""}`)
                + ` (${fmt(refundTotal)})`,
            });
            headers["Approval-Token"] = token;
          } catch (e) {
            if (e?.code === "cancelled") { setLoading(false); return; }
            throw e;
          }
        }
        // Both legacy paths delegate to one server handler.
        // F2: no answer / a server error → the refund may be RECORDED already; the same body (same local_id) again, up to
        // 2 more times, quietly — the server answers the recorded refund. A refusal (4xx) is final and shown as before.
        const postReturn = async (h) => {
          for (let i = 0; ; i++) {
            try { return await api.post(`/returns/${mode === "exchange" ? "exchange" : "return"}/${sale.id}`, body, { headers: h }); }
            catch (e) {
              const st = e?.response?.status;
              if (i >= 2 || (st && st < 500)) throw e;
              await new Promise((r) => setTimeout(r, i === 0 ? 1200 : 2500));
            }
          }
        };
        try {
          res = await postReturn(headers);
        } catch (err) {
          // Q1 MP-EXCHANGE-OVERSELL-GATE: the replacement would push stock negative,
          // so the server asks for an oversell approval PIN (owner enters his OWN;
          // a cashier gets a boss PIN). A hard 'block' comes back as
          // code:"oversell_not_allowed" instead and is NOT retried — it just shows.
          const d = err?.response?.data;
          const needsOversellPin = err?.response?.status === 403 && d?.error === "token_required"
            && d?.detail?.expected?.action_type === "exchange_oversell";
          if (!needsOversellPin) throw err;
          try {
            const { token: ovToken } = await requestApproval({
              actionType: "exchange_oversell", targetTable: "pa_sales", targetId: sale.id,
              context: { sale_number: sale.sale_number, replacement_count: replacement_items.length },
              description: lang === "fr"
                ? `Autoriser un remplacement en rupture de stock — ${sale.sale_number || ""}`
                : `Approve an out-of-stock replacement — ${sale.sale_number || ""}`,
            });
            res = await postReturn({ ...headers, "Approval-Token": ovToken });
          } catch (e2) {
            if (e2?.code === "cancelled") { setLoading(false); return; }
            throw e2;
          }
        }
      }

      // Non-blocking model: action PARKED for owner approval → nothing executed,
      // no receipt. Brief toast + return to normal workflow immediately; it lives
      // in My Requests until the owner approves and the staffer finalizes there.
      if (isPendingApproval(res?.data)) {
        // MP-UNDO-TO-CART: an undo routed for async approval can't auto-restore the
        // cart now (the void executes later, on approval). Tell the seller.
        toast(undoRef.current
          ? (lang === "en" ? "Sent for approval — re-ring the sale once it's approved." : "Envoyé pour approbation — refaites la vente une fois approuvée.")
          : keepWorkingToast(lang === "en"), { icon: "⏳", duration: 4500 });
        undoRef.current = false;
        setLoading(false);
        onClose();
        return;
      }

      // MP-UNDO-TO-CART: void succeeded AND this was an undo → skip the void receipt
      // and go straight to POS with the sale's items reloaded (?restore_from).
      if (undoRef.current) {
        undoRef.current = false;
        toast.success(lang === "en" ? "↩ Sale undone — cart reloaded to re-checkout" : "↩ Vente annulée — panier rechargé");
        qc.invalidateQueries(["reports-sales-detail"]);
        qc.invalidateQueries(["stock"]);
        qc.invalidateQueries(["pos-customers"]);
        onClose();
        navigate(`/pos?restore_from=${sale.id}`);
        return;
      }

      const ref = res?.data?.data?.return_ref;
      toast.success(ref
        ? (lang === "en" ? `✓ Return ${ref} recorded` : `✓ Retour ${ref} enregistré`)
        : (lang === "en" ? "✓ Done!" : "✓ Effectué!"));

      // MP-PAYMENT-EVENT-RECEIPTS Phase 3: the old wa_message
      // confirm-dialog flow (window.confirm → wa.me deeplink) is
      // replaced by the parent's PaymentEventReceipt modal, which
      // owns both print + WhatsApp share. Bubble the response up
      // so the parent can mount the receipt; the parent decides
      // when to close THIS modal.

      qc.invalidateQueries(["reports-sales-detail"]);
      qc.invalidateQueries(["reports-returns"]);
      qc.invalidateQueries(["stock"]);
      qc.invalidateQueries(["pos-customers"]);

      const payload = res?.data?.data || {};
      if (onSuccess) onSuccess({ mode, data: payload });
      onClose();
    } catch (err) {
      const msg = err.response?.data?.message || "Error";
      if (msg.includes("PIN")) setPinError(msg);
      else toast.error(msg);
    } finally { setLoading(false); undoRef.current = false; }
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      {/* MP-OWNER-PIN-APPROVAL (Wave 2): PIN modal for void flow.
          Renders inside this dialog's portal stack so its z:2500
          stays above the outer modal (z:300). */}
      {approvalModal}
      <div style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 16, padding: 24, maxWidth: 500, width: "100%", maxHeight: "90vh", overflowY: "auto" }}>

        {/* Header */}
        <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 4 }}>
          {lang === "en" ? "Void / Return" : "Annulation / Retour"}
        </div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
          {sale.sale_number} · {fmt(total)}
          {sale.pa_customers?.name && ` · ${sale.pa_customers.name}`}
          {sale.channel === "online" && sale.dozie_order_ref && (
            <> · <span style={{ fontFamily: "monospace" }}>{sale.dozie_order_ref}</span></>
          )}
        </div>
        {/* MP-OPS-MONEY-EXPLAINABLE: the receipt's issued time (pa_sales.created_at). */}
        {(sale.created_at || sale.sale_date) && (
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: sale.sold_date_note ? 8 : 20 }}>
            {lang === "en" ? "Issued " : "Émis le "}
            {new Date(sale.created_at || sale.sale_date).toLocaleString(lang === "en" ? "en-GB" : "fr-FR",
              { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ })}
          </div>
        )}
        {/* MP-SOLD-DATE-NOTE (Peter, 2026-07-18): full provenance on the return ticket —
            the manual sold date, who recorded it, and the true record stamp, distinct from
            "Issued" above. Data rides the /sales search `*` select. */}
        {sale.sold_date_note && (
          <div style={{ fontSize: 11.5, padding: "6px 8px", borderRadius: 6, marginBottom: 20, background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.4)", color: "#fbbf24", lineHeight: 1.5 }}>
            {lang === "en" ? "NOTE — Sold Date: " : "NOTE — Date de vente : "}
            <strong>{(() => { const [y, m, d] = String(sale.sold_date_note).slice(0, 10).split("-"); return (y && m && d) ? `${d}/${m}/${y}` : String(sale.sold_date_note); })()}</strong>
            {sale.sold_date_note_by_name ? (lang === "en" ? ` · recorded by ${sale.sold_date_note_by_name}` : ` · saisi par ${sale.sold_date_note_by_name}`) : ""}
            {sale.sold_date_note_at ? (lang === "en"
              ? ` · recorded ${new Date(sale.sold_date_note_at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ })}`
              : ` · enregistré ${new Date(sale.sold_date_note_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ })}`) : ""}
          </div>
        )}

        {/* MP-TXN-HISTORY: full chronological timeline + net-money summary of this
            transaction (sold → swap → refund, any depth). Renders only when the sale
            has evolved (returns/swaps exist); a plain sale shows nothing here. Reads the
            `history` payload from GET /sales/:id — display-only, no writes. */}
        <TransactionTimeline history={sale.history} lang={lang} fmt={fmt} />

        {/* MP-REFUND-SEARCH-ENHANCED: online-channel warning. Cashier
            refunds CASH from the till; original-channel re-refund
            (Mobile Money / card) is the owner's manual job. Proper
            channel-aware refund routing is deferred to a future
            task. */}
        {sale.channel === "online" && (
          <div style={{
            background: "rgba(249,115,22,0.10)", border: "1px solid rgba(249,115,22,0.40)",
            borderRadius: 10, padding: "10px 14px", marginBottom: 16,
            fontSize: 12, color: "#fb923c", lineHeight: 1.5,
          }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              ⚠ {lang === "en" ? "Online sale" : "Vente en ligne"}
              {sale.dozie_payment_mode && (
                <span style={{ marginLeft: 8, padding: "1px 8px", borderRadius: 8, background: "rgba(249,115,22,0.15)", fontSize: 11, textTransform: "uppercase" }}>
                  {sale.dozie_payment_mode}
                </span>
              )}
            </div>
            <div style={{ color: "var(--text-secondary)" }}>
              {lang === "en"
                ? `Refund will be processed as cash from the till. The owner needs to refund the customer on the original channel (${momoLabel(fmt.currency, true)} / card) separately.`
                : `Le remboursement sera traité en espèces depuis la caisse. Le propriétaire devra rembourser le client sur le canal d'origine (${momoLabel(fmt.currency, false)} / carte) séparément.`}
            </div>
          </div>
        )}

        {/* MP-CASHIER-VIEW-ITEMS: read-only itemized contents, shown the
            moment the sale opens — for EVERY role. A cashier looking up a
            receipt by number needs to SEE what was sold (a picking list for
            the magasin): product names + quantities + the location. This is
            VIEW-ONLY and reads from the already-permitted GET /sales/:id
            payload — it is NOT coupled to the reports plan-section gate
            (which only guards the bulk /reports/sales-detail listing). All
            money actions (refund/exchange/void) stay gated exactly as before.
            Rendered above the mode buttons so viewing needs no action at all. */}
        {!mode && (
          <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "12px 14px", marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                🧾 {lang === "en" ? "Sale contents" : "Contenu de la vente"}
              </div>
              {sale.pa_locations?.name && (
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  📍 {sale.pa_locations.name}
                </div>
              )}
            </div>
            {items.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "6px 0" }}>
                {lang === "en"
                  ? "Items not loaded — reconnect to see the full list."
                  : "Articles non chargés — reconnectez-vous pour voir la liste complète."}
              </div>
            ) : (
              <>
                {items.map((item, i) => {
                  const isDebt = item.line_type === "debt_payment" || item.product_id === null;
                  const pname = (lang === "en" && item.pa_products?.name_en)
                    ? item.pa_products.name_en
                    : item.pa_products?.name;
                  // MP-TXN-HISTORY: reflect what's already come back — a fully-returned line
                  // is struck through + tagged "Returned" (never reads as live, sellable
                  // contents); a partial line shows "X of Y returned".
                  const rinfo = item.product_id ? returnableByProduct[item.product_id] : null;
                  const returnedQty = rinfo ? rinfo.returned_qty : 0;
                  const fullyReturned = !isDebt && rinfo && rinfo.returnable_qty === 0 && returnedQty > 0;
                  const partiallyReturned = !isDebt && rinfo && rinfo.returnable_qty > 0 && returnedQty > 0;
                  return (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "6px 0", fontSize: 13, borderBottom: i < items.length - 1 ? "1px solid var(--border)" : "none", opacity: fullyReturned ? 0.6 : 1 }}>
                      {isDebt ? (
                        <span style={{ color: "var(--text-secondary)" }}>💰 {lang === "en" ? "Debt repayment" : "Remboursement dette"}</span>
                      ) : (
                        <span style={{ fontWeight: 600, textDecoration: fullyReturned ? "line-through" : "none", color: fullyReturned ? "var(--text-muted)" : undefined }}>
                          {pname || (lang === "en" ? "Item" : "Article")}
                          <span style={{ color: fullyReturned ? "var(--text-muted)" : "var(--brand-light)", fontWeight: 700 }}> × {item.quantity}</span>
                          {item.pa_products?.unit && <span style={{ color: "var(--text-muted)", fontSize: 11 }}> {item.pa_products.unit}</span>}
                          {fullyReturned && (
                            <span style={{ marginLeft: 8, padding: "1px 7px", borderRadius: 8, background: "rgba(248,113,113,0.15)", color: "#f87171", fontSize: 10, fontWeight: 700, textDecoration: "none", verticalAlign: "middle" }}>
                              {lang === "en" ? "RETURNED" : "RETOURNÉ"}
                            </span>
                          )}
                          {partiallyReturned && (
                            <span style={{ marginLeft: 8, padding: "1px 7px", borderRadius: 8, background: "rgba(251,191,36,0.15)", color: "#fbbf24", fontSize: 10, fontWeight: 700, verticalAlign: "middle" }}>
                              {lang === "en" ? `${returnedQty} of ${item.quantity} returned` : `${returnedQty} sur ${item.quantity} retourné`}
                            </span>
                          )}
                        </span>
                      )}
                      <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap", textDecoration: fullyReturned ? "line-through" : "none" }}>{fmt(item.quantity * item.unit_price)}</span>
                    </div>
                  );
                })}
                <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 8, marginTop: 2, fontWeight: 800, fontSize: 14, borderTop: "1px solid var(--border)" }}>
                  <span>{lang === "en" ? "Total" : "Total"}</span>
                  <span style={{ textDecoration: nothingReturnable ? "line-through" : "none", color: nothingReturnable ? "var(--text-muted)" : undefined }}>{fmt(total)}</span>
                </div>
                {nothingReturnable && (
                  <div style={{ fontSize: 11.5, color: "#f87171", marginTop: 6, fontWeight: 600 }}>
                    {lang === "en" ? "↩️ All items returned/refunded — nothing live on this sale." : "↩️ Tous les articles retournés/remboursés — rien d'actif sur cette vente."}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Mode selection */}
        {!mode && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 4 }}>
              {lang === "en" ? "What do you want to do?" : "Que souhaitez-vous faire?"}
            </div>
            {/* MP-VOID-OPTION-REGATE: shown ONLY to backend-permitted roles
                (owner|manager|cashier via effectiveRole) so accountant/warehouse
                never see a dead PIN prompt. Within that, disabled with a reason
                when the sale is already voided or already has a return. */}
            {canVoid && (
              <RestrictedAction block>
              <button onClick={voidOptionDisabled ? undefined : () => setMode("void")}
                disabled={voidOptionDisabled}
                style={{ width: "100%", padding: "14px 16px", borderRadius: 12, border: "1px solid rgba(239,68,68,0.4)", background: "rgba(239,68,68,0.08)", color: "#f87171", cursor: voidOptionDisabled ? "not-allowed" : "pointer", textAlign: "left", fontWeight: 600, opacity: voidOptionDisabled ? 0.5 : 1 }}>
                ⚠️ {lang === "en" ? "Void (cancel sale)" : "Annuler la vente"}
                <div style={{ fontSize: 11, fontWeight: 400, color: "var(--text-muted)", marginTop: 3 }}>
                  {voidOptionDisabled
                    ? voidBlockedReason
                    : (lang === "en" ? "Reverses the whole sale — use for mistakes" : "Inverse toute la vente — à utiliser pour les erreurs")}
                </div>
              </button>
              </RestrictedAction>
            )}
            {/* MP-TXN-HISTORY: Return + Exchange are gated by REMAINING-RETURNABLE-QTY
                (sold − already returned), not just "has any return". A fully-refunded
                sale disables both so no one pays a refund out twice; a partial sale stays
                enabled and the item picker below caps each line to what's still returnable. */}
            <RestrictedAction block>
            <button onClick={nothingReturnable ? undefined : () => setMode("refund")}
              disabled={nothingReturnable}
              style={{ width: "100%", padding: "14px 16px", borderRadius: 12, border: "1px solid rgba(251,191,36,0.4)", background: "rgba(251,191,36,0.08)", color: "#fbbf24", cursor: nothingReturnable ? "not-allowed" : "pointer", textAlign: "left", fontWeight: 600, opacity: nothingReturnable ? 0.5 : 1 }}>
              ↩️ {lang === "en" ? "Return + Refund (full or partial)" : "Retour + Remboursement (total ou partiel)"}
              <div style={{ fontSize: 11, fontWeight: 400, color: "var(--text-muted)", marginTop: 3 }}>
                {nothingReturnable
                  ? (lang === "en" ? "Nothing left to return — all items already returned/refunded" : "Rien à retourner — articles déjà retournés/remboursés")
                  : (lang === "en" ? "Customer returns product, gets money back" : "Client retourne produit, reçoit remboursement")}
              </div>
            </button>
            </RestrictedAction>
            <RestrictedAction block>
            <button onClick={nothingReturnable ? undefined : () => setMode("exchange")}
              disabled={nothingReturnable}
              style={{ width: "100%", padding: "14px 16px", borderRadius: 12, border: "1px solid rgba(251,197,3,0.4)", background: "rgba(251,197,3,0.08)", color: "var(--brand-light)", cursor: nothingReturnable ? "not-allowed" : "pointer", textAlign: "left", fontWeight: 600, opacity: nothingReturnable ? 0.5 : 1 }}>
              🔄 {lang === "en" ? "Exchange (swap for another product)" : "Échange (contre un autre produit)"}
              <div style={{ fontSize: 11, fontWeight: 400, color: "var(--text-muted)", marginTop: 3 }}>
                {nothingReturnable
                  ? (lang === "en" ? "Nothing left to exchange — all items already returned/refunded" : "Rien à échanger — articles déjà retournés/remboursés")
                  : (lang === "en" ? "Customer swaps product" : "Client échange un produit")}
              </div>
            </button>
            </RestrictedAction>
            <button onClick={onClose} style={{ padding: "10px", border: "none", background: "transparent", color: "var(--text-muted)", cursor: "pointer", fontSize: 13 }}>
              {lang === "en" ? "Cancel" : "Annuler"}
            </button>
          </div>
        )}

        {/* VOID mode */}
        {mode === "void" && (
          <div>
            <div style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 10, padding: 12, marginBottom: 16 }}>
              <div style={{ fontWeight: 700, color: "#f87171", marginBottom: 4 }}>⚠️ {lang === "en" ? "Full void" : "Annulation totale"}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {lang === "en" ? "This will cancel the entire sale and restore all stock." : "Ceci annule la vente entière et restaure tout le stock."}
              </div>
            </div>
            {items.map((item, i) => {
              const isDebt = item.line_type === "debt_payment" || item.product_id === null;
              return (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontSize: 13, borderBottom: "1px solid var(--border)" }}>
                  {isDebt ? (
                    <>
                      <span>💰 {lang === "en" ? "Debt Repayment" : "Remboursement dette"} · {fmt(item.quantity * item.unit_price)}</span>
                      <span style={{ color: "#fbbf24", fontSize: 11 }}>{lang === "en" ? "debt NOT auto-restored" : "dette NON restaurée auto"}</span>
                    </>
                  ) : (
                    <>
                      <span>{item.pa_products?.name} × {item.quantity}</span>
                      <span style={{ color: "#34d399" }}>+{item.quantity} {lang === "en" ? "restored" : "restauré"}</span>
                    </>
                  )}
                </div>
              );
            })}
            {items.some(i => i.line_type === "debt_payment" || i.product_id === null) && (
              <div style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.3)", borderRadius: 8, padding: "8px 10px", marginTop: 8, fontSize: 11, color: "var(--text-muted)" }}>
                ⚠️ {lang === "en"
                  ? "This sale includes a debt-repayment line. Voiding restores product stock but does NOT add the repaid amount back to the customer's total_debt. If you want to reverse the debt repayment too, edit the customer's debt manually after voiding."
                  : "Cette vente contient une ligne de remboursement de dette. L'annulation restaure le stock produit mais NE rétablit PAS le montant remboursé sur la dette du client. Si vous voulez aussi annuler le remboursement, modifiez la dette du client manuellement après l'annulation."}
              </div>
            )}
            {mode !== "void" && pastWindow && <WindowBanner days={saleAgeDays} value={overrideReason} setValue={setOverrideReason} lang={lang} />}
            <VoidPinAndReason pin={pin} setPin={setPin} reason={reason} setReason={setReason} pinError={pinError} lang={lang} reasonValid={voidReasonValid} noPin />
            {blockBanner}
            {/* MP-VOID-OPTION-RESTORE: destructive-action confirmation step. */}
            {voidConfirm && canProcess && (
              <div style={{ background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.45)", borderRadius: 10, padding: "10px 12px", marginBottom: 10, fontSize: 12.5, fontWeight: 600, color: "#f87171" }}>
                ⚠️ {lang === "en"
                  ? "This cancels the entire sale and reverses payment & stock. This cannot be undone. Continue?"
                  : "Ceci annule toute la vente et inverse le paiement et le stock. Action irréversible. Continuer ?"}
              </div>
            )}
            <ActionButtons mode="void" loading={loading} disabled={!voidReasonValid || !canProcess}
              onBack={() => { setVoidConfirm(false); setMode(null); }}
              onConfirm={handleVoidClick}
              confirmLabelOverride={voidConfirm ? (lang === "en" ? "✓ Yes, cancel the sale" : "✓ Oui, annuler la vente") : undefined}
              lang={lang} />

            {/* MP-UNDO-TO-CART: undo = void + reload items to the POS cart to re-checkout
                (e.g. wrong payment split). Pro/Pro Plus + role/window gated; server re-checks. */}
            {canUndo && (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                <button onClick={handleUndoClick} disabled={loading || !voidReasonValid || !canProcess}
                  style={{ width: "100%", padding: "11px 14px", borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: (loading || !voidReasonValid) ? "not-allowed" : "pointer",
                    border: "1px solid var(--brand)", background: "rgba(251,197,3,0.10)", color: "var(--brand-light)", opacity: (loading || !voidReasonValid) ? 0.6 : 1 }}>
                  ↩ {lang === "en" ? "Undo & edit sale (reload to cart)" : "Annuler & modifier (recharger au panier)"}
                </button>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6, lineHeight: 1.5 }}>
                  {lang === "en"
                    ? "Voids this receipt and reloads its items into the cart so you can re-checkout (a new receipt is issued)."
                    : "Annule ce reçu et recharge ses articles dans le panier pour refaire la vente (un nouveau reçu est émis)."}
                </div>
              </div>
            )}
          </div>
        )}

        {/* REFUND mode */}
        {mode === "refund" && (
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10 }}>
              {lang === "en" ? "Select items to return:" : "Sélectionner les articles à retourner:"}
            </div>
            {selectedItems.map((item, i) => {
              // MP-TXN-HISTORY: cap each line at what's still returnable (sold − already
              // returned). A line with 0 remaining is disabled + tagged so it can't be
              // re-selected and refunded twice; null cap = no history yet → sold qty.
              const cap = returnableQtyFor(item.product_id);
              const exhausted = cap === 0;
              const alreadyReturned = returnableByProduct[item.product_id]?.returned_qty || 0;
              const maxQty = cap == null ? item.quantity : cap;
              return (
              <div key={i} style={{ background: "var(--bg-card)", borderRadius: 10, padding: "10px 12px", marginBottom: 8, border: `1px solid ${item.selected && !exhausted ? "var(--brand)" : "var(--border)"}`, opacity: exhausted ? 0.55 : 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input type="checkbox" checked={item.selected && !exhausted} disabled={exhausted} onChange={() => toggleItem(i)} style={{ width: 16, height: 16 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{item.pa_products?.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      Sold: {item.quantity} × {fmt(item.unit_price)}
                      {alreadyReturned > 0 && (lang === "en" ? ` · ${alreadyReturned} returned` : ` · ${alreadyReturned} retourné`)}
                    </div>
                    {exhausted && (
                      <div style={{ fontSize: 11, color: "#f87171", fontWeight: 600, marginTop: 2 }}>
                        {lang === "en" ? "Already fully returned" : "Déjà entièrement retourné"}
                      </div>
                    )}
                  </div>
                  {item.selected && !exhausted && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{lang === "en" ? "Return qty:" : "Qté retour:"}</span>
                      <QtyInput value={item.returnQty} max={maxQty} onCommit={n => setReturnQty(i, n)}
                        lang={lang} width={60}
                        title={lang === "en" ? `Return qty (max ${maxQty})` : `Qté retour (max ${maxQty})`} />
                      <select value={item.retReason} onChange={e => setItemReason(i, e.target.value)}
                        style={{ padding: "4px 6px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: 12 }}>
                        {RET_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            );})}

            {/* Restock condition */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 14px", background: "var(--bg-card)", borderRadius: 10, marginBottom: 14, border: "1px solid var(--border)" }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Return to stock?" : "Remettre en stock?"}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{lang === "en" ? "Only if product is in good condition" : "Seulement si le produit est en bon état"}</div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer" }}>
                <input type="checkbox" checked={restock} onChange={e => setRestock(e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: restock ? "#34d399" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: restock ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>

            {/* Refund amount */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
              <div className="form-group">
                <label className="label">{lang === "en" ? `Refund amount (${fmt.symbol})` : `Montant remboursé (${fmt.symbol})`}</label>
                <input className="input" type="number" value={refundAmount} onChange={e => setRefundAmount(e.target.value)} placeholder={total} />
                <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 3 }}>Max: {fmt(total)}</div>
              </div>
              <div className="form-group">
                <label className="label">{lang === "en" ? "Refund method" : "Mode remboursement"}</label>
                <select className="input" value={refundMethod} onChange={e => setRefundMethod(e.target.value)}>
                  <option value="cash">{lang === "en" ? "Cash" : "Espèces"}</option>
                  <option value="mobile_money">{momoLabel(fmt.currency, lang === "en")}</option>
                  <option value="bank">{lang === "en" ? "Bank transfer" : "Virement"}</option>
                </select>
              </div>
            </div>

            {mode !== "void" && pastWindow && <WindowBanner days={saleAgeDays} value={overrideReason} setValue={setOverrideReason} lang={lang} />}
            <PinAndReason reason={reason} setReason={setReason} lang={lang} />
            {blockBanner}
            <ActionButtons mode="refund" loading={loading} disabled={!canProcess} onBack={() => setMode(null)} onConfirm={handleSubmit} lang={lang} />
          </div>
        )}

        {/* EXCHANGE mode */}
        {mode === "exchange" && (
          <div>
            {/* Returned items */}
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
              ↩️ {lang === "en" ? "Items being returned:" : "Articles retournés:"}
            </div>
            {selectedItems.map((item, i) => {
              // MP-TXN-HISTORY: same remaining-returnable cap as the refund picker — an
              // already-returned line can't be swapped again.
              const cap = returnableQtyFor(item.product_id);
              const exhausted = cap === 0;
              const alreadyReturned = returnableByProduct[item.product_id]?.returned_qty || 0;
              const maxQty = cap == null ? item.quantity : cap;
              return (
              <div key={i} style={{ background: "var(--bg-card)", borderRadius: 10, padding: "10px 12px", marginBottom: 8, border: `1px solid ${item.selected && !exhausted ? "rgba(239,68,68,0.4)" : "var(--border)"}`, opacity: exhausted ? 0.55 : 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <input type="checkbox" checked={item.selected && !exhausted} disabled={exhausted} onChange={() => toggleItem(i)} style={{ width: 16, height: 16 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{item.pa_products?.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {item.quantity} × {fmt(item.unit_price)}
                      {alreadyReturned > 0 && (lang === "en" ? ` · ${alreadyReturned} returned` : ` · ${alreadyReturned} retourné`)}
                    </div>
                    {exhausted && (
                      <div style={{ fontSize: 11, color: "#f87171", fontWeight: 600, marginTop: 2 }}>
                        {lang === "en" ? "Already fully returned" : "Déjà entièrement retourné"}
                      </div>
                    )}
                  </div>
                  {item.selected && !exhausted && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{lang === "en" ? "Qty:" : "Qté:"}</span>
                      <QtyInput value={item.returnQty} max={maxQty} onCommit={n => setReturnQty(i, n)}
                        lang={lang} width={56}
                        title={lang === "en" ? `Qty (max ${maxQty})` : `Qté (max ${maxQty})`} />
                    </div>
                  )}
                </div>
              </div>
            );})}

            {/* New items picker */}
            <div style={{ fontWeight: 600, fontSize: 13, marginTop: 16, marginBottom: 8 }}>
              🆕 {lang === "en" ? "New items given:" : "Nouveaux articles donnés:"}
            </div>
            <div style={{ position: "relative", marginBottom: 8 }}>
              <input className="input" value={exchSearch} onChange={e => setExchSearch(e.target.value)}
                placeholder={lang === "en" ? "Search product to add…" : "Chercher produit à ajouter…"}
                style={{ fontSize: 13, paddingRight: 34 }} />
              <ClearButton value={exchSearch} onClear={() => setExchSearch("")} right={8} title={lang === "en" ? "Clear" : "Effacer"} />
              {filteredProducts.length > 0 && (
                <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, zIndex: 50, maxHeight: 180, overflowY: "auto", boxShadow: "0 4px 16px rgba(0,0,0,0.3)" }}>
                  {filteredProducts.slice(0, 8).map(p => (
                    <div key={p.id} onClick={() => addNewItem(p)}
                      style={{ padding: "8px 12px", cursor: "pointer", display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--border)", fontSize: 13 }}
                      onMouseEnter={e => e.currentTarget.style.background = "var(--bg-card)"}
                      onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                      <span>{p.name}</span>
                      <span style={{ color: "var(--brand-light)", fontWeight: 600 }}>{fmt(p.sell_price || 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {newItems.length === 0 && (
              <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "8px 12px", background: "var(--bg-card)", borderRadius: 8, marginBottom: 8 }}>
                {lang === "en" ? "No new items added yet" : "Aucun nouvel article ajouté"}
              </div>
            )}
            {newItems.map((item, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg-card)", borderRadius: 10, padding: "8px 12px", marginBottom: 6, border: "1px solid rgba(251,197,3,0.3)" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{item.name}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {lang === "en" ? "Negotiated price (editable)" : "Prix négocié (modifiable)"} · = {fmt((+item.sell_price || 0) * item.quantity)}
                  </div>
                  {item.min_price > 0 && (+item.sell_price || 0) < item.min_price && (
                    <div style={{ fontSize: 10, color: "#fbbf24", marginTop: 2 }}>
                      ⚠ {lang === "en"
                        ? `Below min ${fmt(item.min_price)} — owner PIN required`
                        : `Sous le min ${fmt(item.min_price)} — PIN patron requis`}
                    </div>
                  )}
                </div>
                <input type="number" value={item.sell_price} onChange={e => updateNewItemPrice(i, e.target.value)} min={0}
                  title={lang === "en" ? "Unit price" : "Prix unitaire"}
                  style={{ width: 80, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: 13 }} />
                <QtyInput value={item.quantity} onCommit={n => updateNewItemQty(i, n)}
                  lang={lang} width={50} title={lang === "en" ? "Qty" : "Qté"} />
                <button onClick={() => removeNewItem(i)}
                  style={{ background: "transparent", border: "none", color: "#f87171", cursor: "pointer", fontSize: 16, padding: "0 4px" }}>×</button>
              </div>
            ))}

            {/* Price difference summary */}
            <div style={{ background: "var(--bg-card)", borderRadius: 10, padding: "12px 14px", marginTop: 12, marginBottom: 14, border: "1px solid var(--border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>
                <span>{lang === "en" ? "Returned value:" : "Valeur retournée:"}</span>
                <span style={{ color: "#34d399" }}>{fmt(returnedTotal)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)", marginBottom: 8 }}>
                <span>{lang === "en" ? "New items value:" : "Valeur nouveaux articles:"}</span>
                <span style={{ color: "var(--brand-light)" }}>{fmt(newTotal)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 14, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
                <span>{cashDiff === 0 ? (lang === "en" ? "Even exchange" : "Échange égal") : cashDiff > 0 ? (lang === "en" ? "Customer pays:" : "Client paie:") : (lang === "en" ? "Refund to customer:" : "Remboursement client:")}</span>
                <span style={{ color: cashDiff === 0 ? "var(--text-muted)" : cashDiff > 0 ? "#fbbf24" : "#34d399" }}>
                  {cashDiff === 0 ? "—" : fmt(Math.abs(cashDiff))}
                </span>
              </div>
            </div>

            {mode !== "void" && pastWindow && <WindowBanner days={saleAgeDays} value={overrideReason} setValue={setOverrideReason} lang={lang} />}
            <PinAndReason reason={reason} setReason={setReason} lang={lang} />
            {blockBanner}
            <ActionButtons mode="exchange" loading={loading} disabled={!canProcess} onBack={() => setMode(null)} onConfirm={handleSubmit} lang={lang} />
          </div>
        )}
      </div>
    </div>
  );
}

// MP-RETURN-QTY-EDITABLE (Paul, VNT-20260810-0113 — 5 of 10 units returned):
// the per-line Qty box used to coerce on EVERY keystroke —
// `Math.min(+e.target.value || 1, maxQty)` — so the transient empty string could
// never exist. Backspacing "10" snapped the field to 1, then typing 5 on top of
// that made "15", which clamped straight back to 10. A partial return of ANY
// 2+ digit line was impossible: the field only ever showed 1 or the sold qty.
//
// The field now holds a RAW STRING while the user types (empty allowed;
// non-digits dropped at the keystroke, so nothing non-numeric is ever held) and
// validates ONLY on blur. handleSubmit re-clamps at the wire, and the server
// (returns.js qty_exceeds) + process_return_exchange RPC remain the enforcement.
//
// Blur policy: empty / 0 / garbage RESTORES the last valid quantity rather than
// dropping the line. Unticking the checkbox is the explicit way to exclude an
// item — blurring a field the cashier was mid-way through clearing is not a
// decision to exclude it, and silently un-returning a line at a counter is the
// worse failure. Over-max clamps down with a visible "Max N".
//
// Same raw-string-then-blur shape POSPage's cart qty (onQtyInput/onQtyBlur) and
// TransfersPage's AdjustReceiptModal already use.
function QtyInput({ value, max = Infinity, onCommit, lang, title, width = 60 }) {
  const [draft, setDraft] = useState(String(value ?? ""));
  const [editing, setEditing] = useState(false);
  const [clamped, setClamped] = useState(false);

  // Follow programmatic changes (the returnable-cap clamp that lands when
  // GET /sales/:id history arrives) — but never yank the field out from under
  // a cashier who is mid-edit.
  useEffect(() => { if (!editing) setDraft(String(value ?? "")); }, [value, editing]);

  const commit = () => {
    setEditing(false);
    const raw = draft.trim();
    if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
      setDraft(String(value));
      setClamped(false);
      return;
    }
    const n = Math.min(Number(raw), max);
    setClamped(n !== Number(raw));
    setDraft(String(n));
    if (n !== Number(value)) onCommit(n);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
      <input
        type="text" inputMode="numeric" pattern="[0-9]*" title={title}
        value={draft}
        // Select-on-focus: one tap then type replaces the value outright —
        // this is a one-handed counter app, not a desktop form.
        onFocus={e => { setEditing(true); setClamped(false); e.target.select(); }}
        onChange={e => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
        style={{ width, textAlign: "center", padding: "4px 8px", borderRadius: 6,
          border: `1px solid ${clamped ? "#fbbf24" : "var(--border)"}`,
          background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: 13 }} />
      {clamped && Number.isFinite(max) && (
        <div style={{ fontSize: 10, color: "#fbbf24", fontWeight: 700, whiteSpace: "nowrap" }}>
          {lang === "en" ? `Max ${max}` : `Max ${max}`}
        </div>
      )}
    </div>
  );
}

function WindowBanner({ days, value, setValue, lang }) {
  return (
    <div style={{ background: "rgba(251,191,36,0.1)", border: "1px solid rgba(251,191,36,0.4)", borderRadius: 10, padding: 12, marginBottom: 14 }}>
      <div style={{ fontSize: 12, color: "#fbbf24", fontWeight: 600, marginBottom: 6 }}>
        ⚠ {lang === "en"
          ? `This sale is ${days} days old. Returns past 30 days require a reason.`
          : `Vente vieille de ${days} jours. Un retour > 30 jours nécessite une raison.`}
      </div>
      <input className="input" value={value} onChange={e => setValue(e.target.value)}
        placeholder={lang === "en" ? "Required: reason for override" : "Obligatoire : raison de la dérogation"} />
    </div>
  );
}

// MP-VOID-REASON-REQUIRED-FIELD: void-specific variant of PinAndReason.
// Surfaces a preset-reason dropdown that pre-fills the text field so
// the common cases ring through with one tap; "Other" keeps the field
// editable for free-form context. Validation message renders when the
// reason isn't yet valid so the cashier knows why Confirm is disabled.
// MP-OWNER-PIN-APPROVAL (Wave 2): void's PIN entry moved to the
// OwnerApprovalModal that pops on submit. When `noPin` is true (the
// new void flow), we render reason-only and span the full width.
function VoidPinAndReason({ pin, setPin, reason, setReason, pinError, lang, reasonValid, noPin }) {
  const PRESETS = [
    { value: "Customer changed mind",   fr: "Le client a changé d'avis" },
    { value: "Wrong item rung",         fr: "Mauvais article scanné" },
    { value: "Wrong customer selected", fr: "Mauvais client sélectionné" },
    { value: "Cashier error",           fr: "Erreur de caissier" },
    { value: "__other__",               fr: "Autre — saisir manuellement", en: "Other — type manually" },
  ];
  const onPresetChange = (v) => {
    if (!v) return;
    if (v === "__other__") {
      // Clear so the cashier types something — "Other" is meaningless
      // by itself; the actual reason goes into the text field.
      setReason("");
      return;
    }
    setReason(v);
  };
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: noPin ? "1fr" : "1fr 2fr", gap: 10 }}>
        {!noPin && (
          <div className="form-group">
            <label className="label">🔐 {lang === "en" ? "Manager/Owner PIN *" : "PIN Manager/Patron *"}</label>
            <input className="input" type="password" inputMode="numeric" maxLength={4}
              value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••" style={{ textAlign: "center", letterSpacing: 6 }} />
            {pinError && <div style={{ color: "#f87171", fontSize: 11, marginTop: 4 }}>{pinError}</div>}
          </div>
        )}
        <div className="form-group">
          <label className="label">
            {lang === "en" ? "Reason *" : "Raison *"}
          </label>
          <select className="input" defaultValue=""
            onChange={e => onPresetChange(e.target.value)}
            style={{ marginBottom: 6 }}>
            <option value="" disabled>
              {lang === "en" ? "Pick a common reason…" : "Choisir une raison fréquente…"}
            </option>
            {PRESETS.map(p => (
              <option key={p.value} value={p.value}>
                {p.value === "__other__"
                  ? (lang === "en" ? p.en : p.fr)
                  : (lang === "en" ? p.value : p.fr)}
              </option>
            ))}
          </select>
          <input className="input" value={reason} onChange={e => setReason(e.target.value)}
            placeholder={lang === "en"
              ? "Type the reason (min 3 chars)"
              : "Tapez la raison (min 3 caractères)"} />
          {!reasonValid && (
            <div style={{ color: "#fbbf24", fontSize: 11, marginTop: 4 }}>
              {lang === "en"
                ? "Reason required (helps the owner understand voids)."
                : "Raison obligatoire (aide le patron à comprendre les annulations)."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// MP-OWNER-PIN-APPROVAL (Wave 3): inline PIN input removed — the
// OwnerApprovalModal collects the owner/manager PIN on submit. The
// reason field stays since it carries forward to the audit log row.
function PinAndReason({ reason, setReason, lang }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="form-group">
        <label className="label">{lang === "en" ? "Reason" : "Raison"}</label>
        <input className="input" value={reason} onChange={e => setReason(e.target.value)}
          placeholder={lang === "en" ? "e.g. Wrong product scanned" : "Ex: Mauvais produit scanné"} />
      </div>
    </div>
  );
}

function ActionButtons({ mode, loading, disabled, onBack, onConfirm, lang, confirmLabelOverride }) {
  const labels = {
    void: { en: "✓ Confirm Void", fr: "✓ Confirmer l'annulation" },
    refund: { en: "✓ Confirm Refund", fr: "✓ Confirmer le remboursement" },
    exchange: { en: "✓ Confirm Exchange", fr: "✓ Confirmer l'échange" },
  };
  // MP-VOID-REASON-REQUIRED-FIELD: disabled (vs loading) styles the
  // button as inert + cursor not-allowed so the cashier sees WHY the
  // submit isn't firing without needing to click and read the toast.
  const isDisabled = loading || !!disabled;
  return (
    <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
      <button onClick={onBack}
        style={{ flex: 1, padding: "10px", border: "1px solid var(--border)", borderRadius: 10, background: "transparent", color: "var(--text-secondary)", cursor: "pointer", fontWeight: 600 }}>
        ← {lang === "en" ? "Back" : "Retour"}
      </button>
      <button onClick={onConfirm} disabled={isDisabled}
        style={{ flex: 2, padding: "10px", border: "none", borderRadius: 10, background: mode === "void" ? "#ef4444" : mode === "refund" ? "#fbbf24" : "var(--brand)", color: "#152B52", cursor: isDisabled ? "not-allowed" : "pointer", opacity: isDisabled ? 0.55 : 1, fontWeight: 700, fontSize: 14 }}>
        {loading ? "..." : (confirmLabelOverride || (lang === "en" ? labels[mode].en : labels[mode].fr))}
      </button>
    </div>
  );
}
