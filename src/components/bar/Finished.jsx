// FINISHED TODAY ("86") — JOB 3 PHASE 2 (Peter 2026-11-28). ONE kit per bar screen (BarPage calls useFinishedKit once
// and renders kit.layer once), shared by every place a product is shown: the Quick sell grid (Home and a table), the
// "All items" lists (the POS search at Home, the table's search) and the header list "Finished today (n)".
// GET /bar/:id/finished → manual marks (a bartender said so; reset at the next shift) + no-stock ones (server-computed,
// they come back by themselves when stock arrives) + the products' names + can_order (the oversell permission).
//   • long-press a product, or its ⋯ → mark it (grey at once, a 5 s Undo toast — no dialog)
//   • a grey product tapped → its card: who / when, "Back on the menu" (marked ones), "Order anyway" only for staff
//     allowed to sell a finished product (others: "ask the boss"). A NO-STOCK product's card has no mark button (it is
//     already finished) — only "Order anyway" (permission) and "Close" (Peter 2026-11-28).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../../utils/api";
import { SHOP_TZ } from "../../utils/shopTime";
import { useTapLock, savingText } from "../../utils/tapLock";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const LONG_PRESS_MS = 550;
const UNDO_MS = 5000;
const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ }); } catch { return ""; } };
const nameOf = (lang, p) => (p ? ((lang === "en" && p.name_en) || p.name || "?") : "?");
const errText = (lang, e) => {
  if (e && e.offline) return L(lang, "No connection — nothing was changed. Try again when you are online.", "Pas de connexion — rien n'a changé. Réessayez une fois en ligne.");
  const d = e?.response?.data;
  if (d) return (lang === "en" ? d.message_en : d.message_fr) || d.message || L(lang, "Refused.", "Refusé.");
  return L(lang, "No connection — try again.", "Pas de connexion — réessayez.");
};
export const finishedWord = (lang) => L(lang, "Finished today", "Fini aujourd'hui");

export const FIN_CSS = `
.bar-box-cell{position:relative;display:flex;min-width:0}
.bar-box-cell>.bar-box{flex:1}
.bar-box-pin{font-size:.8em;margin-right:4px}
.bar-box.is-finished,.bar-row-finished{filter:grayscale(1);opacity:.55}
.bar-box-fin{display:inline-block;align-self:flex-start;margin-top:2px;padding:1px 7px;border-radius:999px;background:#111827;color:#f9fafb;font-size:12px;font-weight:800;letter-spacing:.02em}
.bar-box-more{position:absolute;top:4px;right:4px;width:30px;height:30px;border-radius:999px;border:1px solid rgba(255,255,255,.45);background:rgba(15,23,42,.55);color:#fff;font-size:17px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.bar-row-more{flex:none;width:34px;height:34px;margin-left:8px;border-radius:999px;border:1px solid var(--border,rgba(148,163,184,.4));background:transparent;color:inherit;font-size:18px;line-height:1;cursor:pointer;padding:0}
.bar-fin-veil{position:fixed;inset:0;z-index:1300;background:rgba(2,6,23,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.bar-fin-card{width:min(400px,100%)}
.bar-fin-card .bfc-body{padding:14px 16px 4px}
.bar-fin-card h3{margin:0 0 4px;font-size:18px}
.bar-fin-card .bfc-meta{font-size:14px;color:#4b5563}
.bar-fin-card .bfc-foot{display:flex;gap:8px;flex-wrap:wrap;padding:12px 16px 16px}
.bar-fin-card .bfc-foot button{min-height:44px}
.bar-fin-card .bfc-foot .bar-cmain{flex:1 1 160px}
.bar-fin-card button:disabled,#bar-finished-pop button:disabled{opacity:.6;cursor:default}
.bar-undo-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1300;display:flex;align-items:center;gap:14px;max-width:calc(100vw - 32px);
  padding:12px 16px;border-radius:12px;background:#111827;color:#f9fafb;box-shadow:0 10px 30px rgba(0,0,0,.45);font-size:15px}
.bar-undo-toast button{background:none;border:none;color:#fbbf24;font-weight:800;font-size:15px;cursor:pointer;padding:4px 2px}
#bar-finished-pop{position:fixed;top:0;left:-9999px;width:420px;max-width:calc(100vw - 16px);z-index:1200;display:flex;flex-direction:column;
  background:#0f1f3f;color:#f8fafc;border:1px solid var(--bar-line,rgba(148,163,184,.28));border-radius:14px;box-shadow:0 12px 36px rgba(0,0,0,.5);overflow:hidden}
#bar-finished-pop .bfp-head{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,.25);font-weight:800;font-size:15px;flex:none}
#bar-finished-pop .bfp-head button{margin-left:auto;background:none;border:none;color:#94a3b8;font-size:18px;cursor:pointer;padding:2px 6px}
#bar-finished-pop .bfp-body{flex:1;min-height:0;overflow-y:auto;padding:10px;display:grid;gap:8px;align-content:start}
#bar-finished-pop .bfp-group{font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#94a3b8;padding:4px 2px 0}
#bar-finished-pop .bar-finished-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;border:1px solid rgba(148,163,184,.3);background:rgba(255,255,255,.04);font-size:14px;line-height:1.35}
#bar-finished-pop .bfr-text{flex:1;min-width:0}
#bar-finished-pop .bfr-name{font-weight:700}
#bar-finished-pop .bfr-sub{display:block;margin-top:2px;font-size:13px;color:#cbd5e1}
#bar-finished-pop .bfr-back{flex:none;min-height:40px;padding:6px 12px;border-radius:10px;border:none;background:var(--bar-amber,#FBC503);color:#152B52;font-weight:800;cursor:pointer}
`;

export function useFinished(barId) {
  return useQuery({
    queryKey: ["bar-finished", barId], enabled: !!barId, staleTime: 10000, refetchInterval: 15000, refetchIntervalInBackground: false, retry: 0,
    queryFn: () => api.get(`/bar/${barId}/finished`).then((r) => r.data?.data || { ready: false, can_order: false, manual: [], stock: [], products: [] }),
  });
}

// the kit — state + handlers + ONE layer (card + toast) for the whole bar screen
// cardExtra (QUICK SELL PINS, 2026-12-02): (product, close) => extra buttons for the ⋯ card — the owner / manager's 📌 Pin
export function useFinishedKit({ lang, barId, isOnline, cardExtra = null }) {
  const qc = useQueryClient();
  const fin = useFinished(barId);
  const F = (fin.data && !Array.isArray(fin.data) && fin.data) || { manual: [], stock: [], products: [], can_order: false };
  const manual = new Map((F.manual || []).map((m) => [m.product_id, m]));
  const stockOut = new Set(F.stock || []);
  const [optimistic, setOptimistic] = useState({});   // product_id → true (marked) | false (restored), until the list answers
  const isManual = (id) => (id in optimistic ? optimistic[id] : manual.has(id));
  const isStock = (id) => stockOut.has(id);
  const isFinished = (id) => isManual(id) || isStock(id);
  const [card, setCard] = useState(null);             // { p, onOrder }
  const [toast, setToast] = useState(null);           // { p, text, undo }
  const [note, setNote] = useState(null);
  const toastTimer = useRef(null);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const showToast = (t) => { clearTimeout(toastTimer.current); setToast(t); toastTimer.current = setTimeout(() => setToast(null), UNDO_MS); };

  const mark = useMutation({
    mutationFn: async ({ p, on }) => {
      if (!isOnline) { const e = new Error("offline"); e.offline = true; throw e; }
      return on ? api.post(`/bar/${barId}/finished`, { product_id: p.id }) : api.post(`/bar/${barId}/finished/${p.id}/restore`, {});
    },
    onMutate: ({ p, on }) => { setNote(null); setOptimistic((o) => ({ ...o, [p.id]: on })); },
    onSuccess: (_r, { p, on, fromUndo }) => {
      const name = nameOf(lang, p);
      if (on) showToast({ p, text: L(lang, `${name} — finished today`, `${name} — fini aujourd'hui`), undo: true });
      else if (!fromUndo) showToast({ p, text: L(lang, `${name} — back on the menu`, `${name} — de retour au menu`), undo: false });
      else setToast(null);
    },
    onError: (e, { p }) => {
      setOptimistic((o) => { const n = { ...o }; delete n[p.id]; return n; });
      const t = errText(lang, e); setNote(t); showToast({ p, text: t, undo: false, error: true });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["bar-finished", barId] }).then(() => setOptimistic({})),
  });
  const markL = useTapLock(mark);
  const saving = (id, on) => markL.savingFor((v) => v.p.id === id && v.on === on);
  const openCard = (p, onOrder) => { setNote(null); setCard({ p, onOrder: onOrder || null }); };

  // long-press → mark (or the card when already finished). The click that follows a press is swallowed by tap().
  const pressRef = useRef({ t: null, fired: false });
  const end = () => clearTimeout(pressRef.current.t);
  const press = (p, onOrder) => ({
    onPointerDown: () => {
      clearTimeout(pressRef.current.t); pressRef.current.fired = false;
      pressRef.current.t = setTimeout(() => { pressRef.current.fired = true; if (!isFinished(p.id)) markL.fire({ p, on: true }); else openCard(p, onOrder); }, LONG_PRESS_MS);
    },
    onPointerUp: end, onPointerLeave: end, onPointerCancel: end,
    onContextMenu: (e) => e.preventDefault(),
  });
  // a tap: true = handled here (a swallowed press, or a finished product's card); false = the caller adds it as usual
  const tap = (p, onOrder) => {
    if (pressRef.current.fired) { pressRef.current.fired = false; return true; }
    if (isFinished(p.id)) { openCard(p, onOrder); return true; }
    return false;
  };
  const more = (p, onOrder, className = "bar-box-more") => (
    <button type="button" className={className} aria-label={L(lang, `More for ${nameOf(lang, p)}`, `Plus pour ${nameOf(lang, p)}`)} title={L(lang, "More", "Plus")}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openCard(p, onOrder); }}>⋯</button>
  );

  useEffect(() => {   // Esc closes the card
    if (!card) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setCard(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [card]);

  const cp = card && card.p;
  const cManual = cp ? isManual(cp.id) : false;
  const cStock = cp ? isStock(cp.id) : false;
  const cMark = cp ? (manual.get(cp.id) || null) : null;
  const layer = (
    <>
      <style>{FIN_CSS}</style>
      {cp && (
        <div className="bar-fin-veil" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setCard(null); }}>
          <section className="bar-card bar-fin-card" role="dialog" aria-label={nameOf(lang, cp)} data-kind={cManual ? "manual" : cStock ? "stock" : "none"}>
            <div className="bfc-body">
              <h3>{nameOf(lang, cp)}</h3>
              {cManual && <div className="bfc-meta">{finishedWord(lang)}{cMark && cMark.set_by_name ? ` · ${L(lang, "marked by", "signalé par")} ${cMark.set_by_name}` : ""}{cMark && cMark.set_at ? ` · ${hhmm(cMark.set_at)}` : ""}
                <br />{L(lang, "Comes back on the menu at the next shift.", "Revient au menu à la prochaine caisse ouverte.")}</div>}
              {!cManual && cStock && <div className="bfc-meta">{L(lang, "No stock left at this bar — it comes back by itself when stock arrives.", "Plus de stock dans ce bar — il revient tout seul quand le stock arrive.")}</div>}
              {!cManual && !cStock && <div className="bfc-meta">{L(lang, "Ran out? Mark it finished: it turns grey for everyone at this bar until the next shift.", "Épuisé ? Signalez-le fini : il passe en gris pour tout le bar jusqu'à la prochaine caisse.")}</div>}
              {(cManual || cStock) && !F.can_order && <div className="bfc-meta" style={{ color: "#991b1b", marginTop: 6 }}>{L(lang, "Only staff allowed to sell finished products can order it — ask the boss.", "Seul un employé autorisé à vendre un produit fini peut le commander — demandez au patron.")}</div>}
              {note && <div role="alert" className="bfc-meta" style={{ color: "#991b1b", marginTop: 6 }}>{note}</div>}
            </div>
            <div className="bfc-foot">
              {!cManual && !cStock && <button type="button" className="bar-cmain" disabled={markL.busy}
                onClick={() => { if (markL.fire({ p: cp, on: true })) setCard(null); }}>
                {saving(cp.id, true) ? `⏳ ${savingText(lang)}` : `⛔ ${finishedWord(lang)}`}</button>}
              {cManual && <button type="button" className="bar-cmain" disabled={markL.busy}
                onClick={() => { if (markL.fire({ p: cp, on: false })) setCard(null); }}>
                {saving(cp.id, false) ? `⏳ ${savingText(lang)}` : `↩ ${L(lang, "Back on the menu", "Remettre au menu")}`}</button>}
              {(cManual || cStock) && F.can_order && card.onOrder && <button type="button" className="bar-cbtn" onClick={() => { const go = card.onOrder; setCard(null); go(cp); }}>
                {L(lang, "Order anyway", "Commander quand même")}</button>}
              {cardExtra && cardExtra(cp, () => setCard(null))}
              <button type="button" className="bar-cbtn" onClick={() => setCard(null)}>{L(lang, "Close", "Fermer")}</button>
            </div>
          </section>
        </div>
      )}
      {toast && (
        <div className="bar-undo-toast" role="status" style={toast.error ? { background: "#7f1d1d" } : undefined}>
          <span>{toast.text}</span>
          {toast.undo && <button type="button" disabled={markL.busy} onClick={() => { clearTimeout(toastTimer.current); markL.fire({ p: toast.p, on: false, fromUndo: true }); }}>
            {L(lang, "Undo", "Annuler")}</button>}
        </div>
      )}
    </>
  );

  const names = new Map((F.products || []).map((p) => [p.id, p]));
  const list = {
    manual: (F.manual || []).filter((m) => isManual(m.product_id) && names.has(m.product_id)).map((m) => ({ ...m, p: names.get(m.product_id) })),
    stock: (F.stock || []).filter((id) => !isManual(id) && names.has(id)).map((id) => ({ product_id: id, p: names.get(id) })),
  };
  return { ready: !!F.ready, canOrder: !!F.can_order, isManual, isStock, isFinished, press, tap, more, openCard, layer, list,
    count: list.manual.length + list.stock.length, restore: (p) => markL.fire({ p, on: false }), busy: markL.busy, saving };
}

// ── header: "⛔ Finished today (n)" + its dropdown (like Orders) ──────────────────────────────────────────────────────
export function FinishedButton({ lang, kit, open, onToggle }) {
  const n = kit.count;
  const label = `${finishedWord(lang)}${n ? ` (${n})` : ""}`;
  return (
    <button type="button" id="bar-finished-btn" className="bar-outline-btn bar-finished-btn" aria-pressed={open} aria-haspopup="dialog" aria-expanded={open}
      aria-label={label} onClick={onToggle} data-count={n}>
      <span aria-hidden="true">⛔</span>
      <span className="bar-lbl-long"> {finishedWord(lang)}</span>
      <span className="bar-lbl-short bar-word">{L(lang, "Finished", "Fini")}</span>{/* 2026-12-02 #6 */}
      {n > 0 && <span className="bar-finished-badge" style={{ marginLeft: 6, minWidth: 20, padding: "1px 7px", borderRadius: 999, fontSize: 13, fontWeight: 800, background: "#475569", color: "#fff" }}>{n}</span>}
    </button>
  );
}

export function FinishedPanel({ lang, kit, onClose }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current, trigger = document.getElementById("bar-finished-btn");
    if (!el || !trigger) return;
    const r = trigger.getBoundingClientRect(), GAP = 6, MARGIN = 8;
    const w = Math.min(420, window.innerWidth - 2 * MARGIN);
    el.style.width = w + "px";
    el.style.left = Math.max(MARGIN, Math.min(r.right - w, window.innerWidth - w - MARGIN)) + "px";
    el.style.top = (r.bottom + GAP) + "px";
    el.style.maxHeight = Math.max(200, window.innerHeight - r.bottom - GAP - MARGIN) + "px";
  });
  useEffect(() => {
    const inside = (t) => t && t.closest && (t.closest("#bar-finished-pop") || t.closest("#bar-finished-btn") || t.closest(".bar-undo-toast"));
    const onDown = (e) => { if (!inside(e.target)) onClose(); };
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => { document.removeEventListener("pointerdown", onDown, true); document.removeEventListener("keydown", onKey); window.removeEventListener("resize", onClose); };
  }, [onClose]);
  const { manual, stock } = kit.list;
  return (
    <div id="bar-finished-pop" ref={ref} role="dialog" aria-label={finishedWord(lang)}>
      <div className="bfp-head">
        <span>⛔ {finishedWord(lang)}{kit.count ? ` (${kit.count})` : ""}</span>
        <button type="button" aria-label={L(lang, "Close", "Fermer")} onClick={onClose}>✕</button>
      </div>
      <div className="bfp-body">
        {!manual.length && !stock.length && <div role="status" style={{ opacity: 0.75, padding: "6px 2px" }}>{L(lang, "Nothing is finished at this bar.", "Rien n'est fini dans ce bar.")}</div>}
        {manual.length > 0 && <div className="bfp-group">{L(lang, "Marked by staff", "Signalés par l'équipe")}</div>}
        {manual.map((m) => (
          <div key={m.product_id} className="bar-finished-row" data-product={m.product_id} data-kind="manual">
            <span className="bfr-text"><span className="bfr-name">{nameOf(lang, m.p)}</span>
              <span className="bfr-sub">{L(lang, "marked by", "signalé par")} {m.set_by_name || "?"}{m.set_at ? ` · ${hhmm(m.set_at)}` : ""}</span></span>
            <button type="button" className="bfr-back" disabled={kit.busy} onClick={() => kit.restore(m.p)}>
              {kit.saving(m.product_id, false) ? `⏳ ${savingText(lang)}` : `↩ ${L(lang, "Back on the menu", "Remettre au menu")}`}</button>
          </div>
        ))}
        {stock.length > 0 && <div className="bfp-group">{L(lang, "No stock", "Sans stock")}</div>}
        {stock.map((s) => (
          <div key={s.product_id} className="bar-finished-row" data-product={s.product_id} data-kind="stock">
            <span className="bfr-text"><span className="bfr-name">{nameOf(lang, s.p)}</span>
              <span className="bfr-sub">{L(lang, "No stock — comes back when stock arrives", "Sans stock — revient quand le stock arrive")}</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}
