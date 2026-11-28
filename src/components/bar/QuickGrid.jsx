// BAR LAYOUT (Peter 2026-11-18) — the left side of /bar: "Quick sell · Today's best sellers", an
// "All items" button, and a grid of large coloured product boxes (mockup docs/bar-mockup.png.png).
// Order: GET /bar/:id/quick-items (ids only), held still while the current cart / draft has items
// (utils/barLayout.js stableOrder). Product details (name, price, photo, category) come from the
// caller's product list. Each tap = 1 unit, through the caller's onTap (POS addToCart at Home, the
// table's draft on a table). No money logic here.
//
// FINISHED TODAY (JOB 3 PHASE 2, Peter 2026-11-28): GET /bar/:id/finished says which products are finished at
// this branch — marked by a bartender (reset at the next shift) or with no stock left (computed by the server).
//   • long-press a box, or its ⋯ button → "Finished today": the box turns grey at once, and a 5 s toast offers Undo
//   • a grey box tapped → a small card: who marked it and when, "Back on the menu" (marked ones), and "Order anyway"
//     ONLY for staff allowed to sell a finished product (the server refuses the round for anyone else)
//   • the customer menu (phase 4) never shows them
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../../utils/api";
import { useNetworkStatus } from "../../utils/useNetworkStatus";
import { SHOP_TZ } from "../../utils/shopTime";
import { useTapLock, savingText } from "../../utils/tapLock";
import { stableOrder, gridProducts, productColor, productPhoto, productIconKind, categoryIcon } from "../../utils/barLayout";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const LONG_PRESS_MS = 550;
const UNDO_MS = 5000;
const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ }); } catch { return ""; } };
const errText = (lang, e) => {
  if (e && e.offline) return L(lang, "No connection — nothing was changed. Try again when you are online.", "Pas de connexion — rien n'a changé. Réessayez une fois en ligne.");
  const d = e?.response?.data;
  if (d) return (lang === "en" ? d.message_en : d.message_fr) || d.message || L(lang, "Refused.", "Refusé.");
  return L(lang, "No connection — try again.", "Pas de connexion — réessayez.");
};

const FIN_CSS = `
.bar-box-cell{position:relative;display:flex;min-width:0}
.bar-box-cell>.bar-box{flex:1}
.bar-box.is-finished{filter:grayscale(1);opacity:.55}
.bar-box-fin{display:inline-block;align-self:flex-start;margin-top:2px;padding:1px 7px;border-radius:999px;background:#111827;color:#f9fafb;font-size:12px;font-weight:800;letter-spacing:.02em}
.bar-box-more{position:absolute;top:4px;right:4px;width:30px;height:30px;border-radius:999px;border:1px solid rgba(255,255,255,.45);background:rgba(15,23,42,.55);color:#fff;font-size:17px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.bar-fin-veil{position:fixed;inset:0;z-index:1300;background:rgba(2,6,23,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.bar-fin-card{width:min(400px,100%)}
.bar-fin-card .bfc-body{padding:14px 16px 4px}
.bar-fin-card h3{margin:0 0 4px;font-size:18px}
.bar-fin-card .bfc-meta{font-size:14px;color:#4b5563}
.bar-fin-card .bfc-foot{display:flex;gap:8px;flex-wrap:wrap;padding:12px 16px 16px}
.bar-fin-card .bfc-foot button{min-height:44px}
.bar-fin-card .bfc-foot .bar-cmain{flex:1 1 160px}
.bar-fin-card button:disabled{opacity:.6;cursor:default}
.bar-undo-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1300;display:flex;align-items:center;gap:14px;max-width:calc(100vw - 32px);
  padding:12px 16px;border-radius:12px;background:#111827;color:#f9fafb;box-shadow:0 10px 30px rgba(0,0,0,.45);font-size:15px}
.bar-undo-toast button{background:none;border:none;color:#fbbf24;font-weight:800;font-size:15px;cursor:pointer;padding:4px 2px}
`;

// neutral line icons drawn here — never a brand picture
const ICONS = {
  bottle: <path d="M10 2h4v4l2 3v12a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3V2zm0 9h4" />,
  glass: <path d="M6 3h12l-1.5 16a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2L6 3zm.8 6h10.4" />,
  plate: <path d="M3 13h18a9 9 0 0 1-18 0zm9-5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM2 13h20" />,
};
function ProductPicture({ p }) {
  const [broken, setBroken] = useState(false);
  const src = productPhoto(p);
  if (src && !broken) return <img className="bar-box-pic" src={src} alt="" decoding="async" onError={() => setBroken(true)} />;
  const emoji = categoryIcon(p);
  if (emoji) return <span className="bar-box-pic bar-box-emoji" aria-hidden="true">{emoji}</span>;
  return (
    <svg className="bar-box-pic bar-box-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[productIconKind(p)]}
    </svg>
  );
}

// the branch's finished products — shared by both grids (Home and a table) through the same key and shape
export function useFinished(barId) {
  return useQuery({
    queryKey: ["bar-finished", barId], enabled: !!barId, staleTime: 10000, refetchInterval: 15000, refetchIntervalInBackground: false, retry: 0,
    queryFn: () => api.get(`/bar/${barId}/finished`).then((r) => r.data?.data || { ready: false, can_order: false, manual: [], stock: [] }),
  });
}

export default function QuickGrid({ lang, barId, products, busy, onTap, priceText, allOpen, onAll, max = 12 }) {
  const qc = useQueryClient();
  const { isOnline } = useNetworkStatus();
  const q = useQuery({
    queryKey: ["bar-quick-items", barId], enabled: !!barId, staleTime: 60000,
    queryFn: () => api.get(`/bar/${barId}/quick-items`).then((r) => r.data?.data?.ids || []),
  });
  const orderRef = useRef(null);
  // before the ranking answers, the product list's own order; then the ranking, held still while busy
  const fresh = q.data && q.data.length ? q.data : (products || []).map((p) => p.id);
  const order = stableOrder(orderRef.current, fresh, busy);
  orderRef.current = order;
  const items = gridProducts(order, products, max);

  // ── finished today ──
  const fin = useFinished(barId);
  const F = fin.data || { manual: [], stock: [], can_order: false };
  const manual = new Map((F.manual || []).map((m) => [m.product_id, m]));
  const stockOut = new Set(F.stock || []);
  const [optimistic, setOptimistic] = useState({});   // product_id → true (marked) | false (restored), until the list answers
  const isManual = (id) => (id in optimistic ? optimistic[id] : manual.has(id));
  const isFinished = (id) => isManual(id) || stockOut.has(id);
  const [sheet, setSheet] = useState(null);            // the product whose card is open
  const [toast, setToast] = useState(null);            // { p, text, undo }
  const [note, setNote] = useState(null);
  const toastTimer = useRef(null);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const showToast = (t) => { clearTimeout(toastTimer.current); setToast(t); toastTimer.current = setTimeout(() => setToast(null), UNDO_MS); };

  const mark = useMutation({
    mutationFn: async ({ p, on }) => {
      if (!isOnline) { const e = new Error("offline"); e.offline = true; throw e; }
      return on ? api.post(`/bar/${barId}/finished`, { product_id: p.id }) : api.post(`/bar/${barId}/finished/${p.id}/restore`, {});
    },
    onMutate: ({ p, on }) => setOptimistic((o) => ({ ...o, [p.id]: on })),
    onSuccess: (_r, { p, on, fromUndo }) => {
      const name = (lang === "en" && p.name_en) || p.name;
      if (on) showToast({ p, text: L(lang, `${name} — finished today`, `${name} — fini aujourd'hui`), undo: true });
      else if (!fromUndo) showToast({ p, text: L(lang, `${name} — back on the menu`, `${name} — de retour au menu`), undo: false });
      else setToast(null);
    },
    onError: (e, { p }) => { setOptimistic((o) => { const n = { ...o }; delete n[p.id]; return n; }); setNote(errText(lang, e)); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["bar-finished", barId] }).then(() => setOptimistic({})),
  });
  const markL = useTapLock(mark);
  const saving = (id, on) => markL.savingFor((v) => v.p.id === id && v.on === on);

  // long-press → mark finished (no dialog — Undo instead). The click that follows the press is swallowed.
  const press = useRef({ t: null, fired: false });
  const startPress = (p) => () => {
    clearTimeout(press.current.t); press.current.fired = false;
    press.current.t = setTimeout(() => { press.current.fired = true; if (!isManual(p.id)) markL.fire({ p, on: true }); else setSheet(p); }, LONG_PRESS_MS);
  };
  const endPress = () => clearTimeout(press.current.t);
  const tapBox = (p) => {
    if (press.current.fired) { press.current.fired = false; return; }
    if (isFinished(p.id)) { setNote(null); setSheet(p); return; }
    onTap(p);
  };

  const sp = sheet;
  useEffect(() => {   // Esc closes the card
    if (!sheet) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setSheet(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheet]);
  const spName = sp ? ((lang === "en" && sp.name_en) || sp.name) : "";
  const spManual = sp ? (manual.get(sp.id) || null) : null;
  const spIsManual = sp ? isManual(sp.id) : false;
  const spStock = sp ? stockOut.has(sp.id) : false;

  return (
    <section className="bar-quick" aria-label={L(lang, "Quick sell", "Vente rapide")}>
      <style>{FIN_CSS}</style>
      <div className="bar-quick-head">
        <div>
          <h2 className="bar-quick-title">{L(lang, "Quick sell", "Vente rapide")}</h2>
          <div className="bar-quick-sub">{L(lang, "Today's best sellers", "Meilleures ventes du jour")}</div>
        </div>
        <button type="button" className="bar-outline-btn" onClick={onAll} aria-pressed={!!allOpen}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" />
            <rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" />
          </svg>
          {allOpen ? L(lang, "Quick sell", "Vente rapide") : L(lang, "All items", "Tous les articles")}
        </button>
      </div>
      {note && <div role="alert" className="bar-msg" style={{ margin: "0 0 8px", borderColor: "#ef4444", color: "#fca5a5" }}>{note}</div>}
      {!allOpen && (
        <div className="bar-grid">
          {items.map((p) => {
            const name = (lang === "en" && p.name_en) || p.name;
            const done = isFinished(p.id);
            const finWord = L(lang, "Finished today", "Fini aujourd'hui");
            return (
              <div className="bar-box-cell" key={p.id}>
                <button type="button" className={`bar-box${done ? " is-finished" : ""}`} style={{ "--box": productColor(p) }} onClick={() => tapBox(p)}
                  data-product={p.id} data-finished={done ? (isManual(p.id) ? "manual" : "stock") : undefined}
                  onPointerDown={startPress(p)} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-label={`${name} · ${priceText(p)}${done ? ` · ${finWord}` : ""}`}>
                  <ProductPicture p={p} />
                  <span className="bar-box-text">
                    <span className={`bar-box-name${String(name).length > 22 ? " is-long" : ""}`}>{name}</span>{/* BAR FIT: a long name gets a smaller font */}
                    {done ? <span className="bar-box-fin">{finWord}</span> : <span className="bar-box-price">{priceText(p)}</span>}
                  </span>
                </button>
                <button type="button" className="bar-box-more" aria-label={L(lang, `More for ${name}`, `Plus pour ${name}`)} title={L(lang, "More", "Plus")}
                  onClick={() => { setNote(null); setSheet(p); }}>⋯</button>
              </div>
            );
          })}
          {!items.length && <div className="bar-empty">{L(lang, "No product to show yet — use “All items”.", "Aucun produit à afficher — utilisez « Tous les articles ».")}</div>}
        </div>
      )}

      {sp && (
        <div className="bar-fin-veil" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setSheet(null); }}>
          <section className="bar-card bar-fin-card" role="dialog" aria-label={spName}>
            <div className="bfc-body">
              <h3>{spName}</h3>
              {spIsManual && <div className="bfc-meta">{L(lang, "Finished today", "Fini aujourd'hui")}{spManual && spManual.set_by_name ? ` · ${L(lang, "marked by", "signalé par")} ${spManual.set_by_name}` : ""}{spManual && spManual.set_at ? ` · ${hhmm(spManual.set_at)}` : ""}
                <br />{L(lang, "Comes back on the menu at the next shift.", "Revient au menu à la prochaine caisse ouverte.")}</div>}
              {!spIsManual && spStock && <div className="bfc-meta">{L(lang, "Finished today — no stock left at this bar. It comes back by itself when stock arrives.", "Fini aujourd'hui — plus de stock dans ce bar. Il revient tout seul quand le stock arrive.")}</div>}
              {!spIsManual && !spStock && <div className="bfc-meta">{L(lang, "Ran out? Mark it finished: it turns grey for everyone at this bar until the next shift.", "Épuisé ? Signalez-le fini : il passe en gris pour tout le bar jusqu'à la prochaine caisse.")}</div>}
              {(spIsManual || spStock) && !F.can_order && <div className="bfc-meta" style={{ color: "#991b1b", marginTop: 6 }}>{L(lang, "Only staff allowed to sell finished products can order it — ask the boss.", "Seul un employé autorisé à vendre un produit fini peut le commander — demandez au patron.")}</div>}
            </div>
            <div className="bfc-foot">
              {!spIsManual && <button type="button" className="bar-cmain" disabled={markL.busy}
                onClick={() => { if (markL.fire({ p: sp, on: true })) setSheet(null); }}>
                {saving(sp.id, true) ? `⏳ ${savingText(lang)}` : `⛔ ${L(lang, "Finished today", "Fini aujourd'hui")}`}</button>}
              {spIsManual && <button type="button" className="bar-cmain" disabled={markL.busy}
                onClick={() => { if (markL.fire({ p: sp, on: false })) setSheet(null); }}>
                {saving(sp.id, false) ? `⏳ ${savingText(lang)}` : `↩ ${L(lang, "Back on the menu", "Remettre au menu")}`}</button>}
              {(spIsManual || spStock) && F.can_order && <button type="button" className="bar-cbtn" onClick={() => { setSheet(null); onTap(sp); }}>
                {L(lang, "Order anyway", "Commander quand même")}</button>}
              <button type="button" className="bar-cbtn" onClick={() => setSheet(null)}>{L(lang, "Close", "Fermer")}</button>
            </div>
          </section>
        </div>
      )}
      {toast && (
        <div className="bar-undo-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" disabled={markL.busy} onClick={() => { clearTimeout(toastTimer.current); markL.fire({ p: toast.p, on: false, fromUndo: true }); }}>
            {L(lang, "Undo", "Annuler")}</button>}
        </div>
      )}
    </section>
  );
}
