// QUICK SELL PINS (Peter 2026-12-02; server routes/bar.js "QUICK SELL PINS", migration 20261207a).
// An OWNER or MANAGER pins up to 12 products per bar branch, in order. Pinned products come FIRST on the Quick sell grid;
// the automatic ranking (today → 30 days → stock) fills the rest, unless the branch's "Only my list" is on. A cashier
// sees the pinned order (📌) and has no pin control.
//   useQuickItems  — the grid's order: GET /bar/:id/quick-items → { ids, pinned, pins_only, basis } (ONE shape, ONE key)
//   quickSubtitle  — the grid's subtitle from the server's basis word: "Today's" only when the top automatic box sold today
//   useQuickPins   — the owner / manager list: GET + PUT /bar/:id/quick-pins (the WHOLE ordered list each save)
//   QuickPinsSetup — Set up: the list (↑ ↓ ✕), "+ Add" (search), the "Only my list" switch
//   PinButton      — the ⋯ card's "📌 Pin to Quick sell" / "Unpin"
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../../utils/api";
import { useTapLock, savingText } from "../../utils/tapLock";
import { SHOP_TZ } from "../../utils/shopTime";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const errText = (lang, e) => {
  if (e && e.offline) return L(lang, "No connection — the list is saved online only.", "Pas de connexion — la liste s'enregistre en ligne seulement.");
  const d = e?.response?.data;
  return (d && ((lang === "en" ? d.message_en : d.message_fr) || d.message)) || L(lang, "No connection — try again.", "Pas de connexion — réessayez.");
};
const nameOf = (lang, p) => (lang === "en" && p && p.name_en) || (p && p.name) || "?";
const btn = { minHeight: 40, minWidth: 40, padding: "6px 10px", borderRadius: 10, border: "1.5px solid rgba(148,163,184,.4)", background: "transparent", color: "inherit", cursor: "pointer", fontWeight: 700 };
export const PINS_MAX = 12;

// an older server answers { ids } only: basis undefined → the neutral subtitle, no pins
export const normQuick = (d) => ({
  ids: Array.isArray(d && d.ids) ? d.ids : [],
  pinned: Array.isArray(d && d.pinned) ? d.pinned : [],
  pins_only: !!(d && d.pins_only === true),
  basis: d && "basis" in d ? d.basis : undefined,
  photos: !!(d && d.photos === true),   // PRODUCT PHOTOS: the branch's « Afficher les photos » switch (absent = OFF)
});
export function useQuickItems(barId) {
  return useQuery({
    queryKey: ["bar-quick-items", barId], enabled: !!barId, staleTime: 60000,
    queryFn: () => api.get(`/bar/${barId}/quick-items`).then((r) => normQuick(r.data?.data)),
  });
}

export function quickSubtitle(lang, q) {
  const b = q ? q.basis : undefined;
  if (q && q.pins_only && q.pinned.length) return L(lang, "Your drinks list", "Votre carte");
  if (q && q.pinned.length) {
    if (b === "today") return L(lang, "Your list, then today's best sellers", "Votre carte, puis les meilleures ventes du jour");
    if (b === "sales") return L(lang, "Your list, then best sellers (30 days)", "Votre carte, puis les meilleures ventes (30 jours)");
    if (b === "stock") return L(lang, "Your list, then what's in stock", "Votre carte, puis le stock");
    return L(lang, "Your list", "Votre carte");
  }
  if (b === "today") return L(lang, "Today's best sellers", "Meilleures ventes du jour");
  if (b === "sales") return L(lang, "Best sellers (30 days)", "Meilleures ventes (30 jours)");
  if (b === "stock") return L(lang, "In stock here", "En stock ici");
  if (b === null) return L(lang, "Products", "Articles");   // nothing sold, nothing in stock: the product list's own order
  return L(lang, "Best sellers", "Meilleures ventes");      // an older server
}

export function useQuickPins({ lang, barId, canSetup, isOnline }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["bar-quick-pins", barId], enabled: !!barId && !!canSetup, staleTime: 30000, retry: 0,
    queryFn: () => api.get(`/bar/${barId}/quick-pins`).then((r) => r.data?.data || null),
  });
  const V = q.data || null;
  const [note, setNote] = useState(null);
  const save = useMutation({
    mutationFn: async ({ ids, only }) => {
      if (!isOnline) { const e = new Error("offline"); e.offline = true; throw e; }
      const body = { product_ids: ids, ...(typeof only === "boolean" ? { pins_only: only } : {}) };
      return api.put(`/bar/${barId}/quick-pins`, body).then((r) => r.data?.data);
    },
    onMutate: () => setNote(null),
    onSuccess: (d) => { if (d) qc.setQueryData(["bar-quick-pins", barId], d); qc.invalidateQueries({ queryKey: ["bar-quick-items", barId] }); },
    onError: (e) => { setNote(errText(lang, e)); qc.invalidateQueries({ queryKey: ["bar-quick-pins", barId] }); },
  });
  const lock = useTapLock(save);
  const ids = (V && V.product_ids) || [];
  const fire = (vars, opts) => lock.fire(vars, opts);
  return {
    loaded: !!V, ready: !!(V && V.ready), loadError: q.isError ? errText(lang, q.error) : null, view: V, ids,
    pinsOnly: !!(V && V.pins_only), full: ids.length >= PINS_MAX, note, busy: lock.busy, savingFor: lock.savingFor,
    isPinned: (id) => ids.includes(id),
    pin: (p, opts) => fire({ ids: [...ids, p.id], act: "pin", id: p.id }, opts),
    unpin: (p, opts) => fire({ ids: ids.filter((x) => x !== p.id), act: "unpin", id: p.id }, opts),
    move: (i, d) => { const n = [...ids]; const j = i + d; if (j < 0 || j >= n.length) return false; [n[i], n[j]] = [n[j], n[i]]; return fire({ ids: n, act: "move", id: ids[i] }); },
    setOnly: (only, opts) => fire({ ids, only, act: "only" }, opts),
  };
}

// the ⋯ card (owner / manager): Pin / Unpin — the card closes once the server has the list
export function PinButton({ lang, pins, p, close }) {
  if (!pins || !pins.loaded || !pins.ready) return null;
  const on = pins.isPinned(p.id);
  const saving = pins.savingFor((v) => v.id === p.id && (v.act === "pin" || v.act === "unpin"));
  return (
    <>
      <button type="button" className="bar-cbtn bar-pin-btn" data-pin={on ? "off" : "on"} disabled={pins.busy || (!on && pins.full)}
        onClick={() => (on ? pins.unpin(p, { onSuccess: close }) : pins.pin(p, { onSuccess: close }))}>
        {saving ? `⏳ ${savingText(lang)}` : on ? `📌 ${L(lang, "Unpin from Quick sell", "Retirer de la vente rapide")}`
          : pins.full ? `📌 ${L(lang, "Quick sell list full (12)", "Liste vente rapide pleine (12)")}` : `📌 ${L(lang, "Pin to Quick sell", "Épingler en vente rapide")}`}
      </button>
      {pins.note && <div role="alert" className="bar-pin-note" style={{ flex: "1 1 100%", fontSize: 13, color: "#991b1b" }}>{pins.note}</div>}
    </>
  );
}

// shop time (WAT), like every clock time in the app — never the device's zone
const hhmm = (iso) => { try { return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ }); } catch { return ""; } };

export function QuickPinsSetup({ lang, barId, pins }) {
  const [term, setTerm] = useState("");
  const [onlyNow, setOnlyNow] = useState(null);   // the switch shows the tap at once; back to the server's value once it answers
  const t = term.trim();
  const found = useQuery({
    queryKey: ["bar-products", barId, t], enabled: !!barId && t.length >= 2 && pins.ready, staleTime: 30000,
    queryFn: () => api.get(`/products?search=${encodeURIComponent(t)}&location_id=${barId}`).then((r) => r.data?.data || r.data || []),
  });
  if (pins.loadError) return <div className="bar-pins-setup" role="alert" style={{ fontSize: 13, color: "#fca5a5" }}>{pins.loadError}</div>;
  if (!pins.loaded) return null;
  const V = pins.view;
  const hits = (Array.isArray(found.data) ? found.data : []).filter((p) => p && p.is_multipart !== true && p.is_component !== true && p.is_active !== false).slice(0, 8);
  const saving = (act, id) => pins.savingFor((v) => v.act === act && (id === undefined || v.id === id));
  return (
    <section className="bar-pins-setup" aria-label={L(lang, "Quick sell list", "Liste vente rapide")} style={{ display: "grid", gap: 8, paddingTop: 6, borderTop: "1px solid rgba(148,163,184,.25)" }}>
      <div>
        <div style={{ fontWeight: 800 }}>📌 {L(lang, "Quick sell list", "Liste vente rapide")} <span style={{ fontWeight: 400, opacity: 0.7 }}>· {pins.ids.length}/{PINS_MAX}</span></div>
        <div style={{ fontSize: 13, opacity: 0.75 }}>{L(lang, "Pinned products come first on Quick sell at this bar, in this order.", "Les produits épinglés passent en premier dans la vente rapide de ce bar, dans cet ordre.")}</div>
      </div>
      {!pins.ready && <div style={{ fontSize: 13, opacity: 0.8 }}>{L(lang, "Not switched on on this server yet.", "Pas encore activé sur ce serveur.")}</div>}
      {pins.ready && (
        <>
          {pins.ids.length === 0 && <div style={{ fontSize: 13, opacity: 0.7 }}>{L(lang, "Nothing pinned — Quick sell shows the best sellers.", "Rien d'épinglé — la vente rapide montre les meilleures ventes.")}</div>}
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {(V.products || []).map((p, i) => (
              <li key={p.id} className="bar-pin-row" data-pin-id={p.id} style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                <span style={{ width: 22, textAlign: "right", opacity: 0.6, flex: "none" }}>{i + 1}.</span>
                <span className="bar-pin-name" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{nameOf(lang, p)}</span>
                <button type="button" style={btn} disabled={pins.busy || i === 0} aria-label={L(lang, `Move ${nameOf(lang, p)} up`, `Monter ${nameOf(lang, p)}`)} onClick={() => pins.move(i, -1)}>↑</button>
                <button type="button" style={btn} disabled={pins.busy || i === pins.ids.length - 1} aria-label={L(lang, `Move ${nameOf(lang, p)} down`, `Descendre ${nameOf(lang, p)}`)} onClick={() => pins.move(i, 1)}>↓</button>
                <button type="button" style={btn} disabled={pins.busy} aria-label={L(lang, `Unpin ${nameOf(lang, p)}`, `Retirer ${nameOf(lang, p)}`)} onClick={() => pins.unpin(p)}>
                  {saving("unpin", p.id) ? "⏳" : "✕"}</button>
              </li>
            ))}
          </ol>
          {!pins.full && (
            <div style={{ display: "grid", gap: 6 }}>
              <input className="bar-pin-search" value={term} onChange={(e) => setTerm(e.target.value)} maxLength={60}
                placeholder={L(lang, "+ Add a product (type 2 letters)", "+ Ajouter un produit (tapez 2 lettres)")} style={{ padding: 8, borderRadius: 8, minHeight: 40, width: "100%" }} />
              {t.length >= 2 && hits.length === 0 && !found.isFetching && <div style={{ fontSize: 13, opacity: 0.7 }}>{L(lang, "No product found.", "Aucun produit trouvé.")}</div>}
              {hits.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {hits.map((p) => {
                    const on = pins.isPinned(p.id);
                    return <button key={p.id} type="button" className="bar-pin-add" style={{ ...btn, fontWeight: 600 }} disabled={pins.busy || on}
                      onClick={() => pins.pin(p, { onSuccess: () => setTerm("") })}>
                      {saving("pin", p.id) ? `⏳ ${savingText(lang)}` : `${on ? "📌" : "+"} ${nameOf(lang, p)}`}</button>;
                  })}
                </div>
              )}
            </div>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 40, opacity: pins.ids.length ? 1 : 0.5 }}>
            <input type="checkbox" className="bar-pins-only" checked={onlyNow === null ? pins.pinsOnly : onlyNow} disabled={pins.busy || !pins.ids.length}
              onChange={(e) => { const v = e.target.checked; if (pins.setOnly(v, { onSettled: () => setOnlyNow(null) })) setOnlyNow(v); }} style={{ width: 22, height: 22 }} />
            <span>{L(lang, "Only my list — no best sellers after it", "Seulement ma carte — sans les meilleures ventes après")}{saving("only") ? ` ⏳` : ""}</span>
          </label>
          {V.updated_by_name && V.updated_at && <div style={{ fontSize: 12, opacity: 0.6 }}>{L(lang, "Last change", "Dernière modification")} : {V.updated_by_name} · {hhmm(V.updated_at)}</div>}
        </>
      )}
      {pins.note && <div role="alert" style={{ fontSize: 13, color: "#fca5a5" }}>{pins.note}</div>}
    </section>
  );
}
