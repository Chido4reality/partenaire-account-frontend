// MP-GOODS-BUFFER — pre-register arrived goods (quantity only, NO price). Any staff member
// captures what landed; the boss (or a permitted staffer) later prices it and RELEASES it.
// Until release, buffer lines are a display flag only — never stock, never sellable.
//
// GOODS-BUFFER LOCATION (2026-10-15): on a plan with transfers ("buffer mode", from
// GET /goods-buffer/access), a release puts ALL the goods into the org's system location
// "Goods Buffer" / "Zone tampon" — no split — and normal transfers move them out (the
// "Transfer" button opens a new transfer with From = the buffer). The "In Goods Buffer" tab
// lists what sits there now (value only for those allowed to see cost) and the returns on
// their way back. Without transfers (Lite, expired plans) the release splits across
// locations exactly as before. Non-privileged staff never see a price field; the release
// RPC is the real gate.

import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import api from "../utils/api";
import { useAuthStore, useLangStore, useSettingsStore } from "../store";
import { useSearchParams, useNavigate } from "react-router-dom";
import { locationLabel, locationNameLabel, transferEndLabel, withoutVirtualStores } from "../utils/locations"; // GOODS-BUFFER
import { availabilityOf } from "../utils/transferAvailability"; // TRANSFER RESERVATION
import { useReservedAt, AvailabilityLine } from "../components/common/TransferAvailability";
import BufferDetailModal from "../components/BufferDetailModal"; // MP-STAFF-ACTIVITY-LEDGER Phase 3
import { useCurrency } from "../utils/useCurrency";
import ProductSearchBox from "../components/common/ProductSearchBox";
import { openWhatsApp } from "../utils/whatsapp";
import ExpiryFields, { TrackExpiryToggle, expiryMissing } from "../components/common/ExpiryFields"; // EXPIRY-TRACKING
import useExpiryFeature from "../hooks/useExpiryFeature";
import { priceOrderText } from "../utils/priceRules"; // PRICE ORDER (server = src/lib/priceRules.js)
import { useOfflineCachedQuery } from "../utils/offlineQuery"; // INCOMING RETURNS: org settings, same key + shape as TransfersPage

const genLocalId = () => {
  try { return crypto.randomUUID(); } catch { return `gb-${Date.now()}-${Math.floor(Math.random() * 1e6)}`; }
};
// Client-side candidate codes — unique-enough; the RPC rejects SKU_TAKEN / BARCODE_TAKEN
// on the rare collision so the user just regenerates.
const genSku = () => `SKU-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 46655).toString(36).toUpperCase().padStart(3, "0")}`;
const genBarcode = () => { let s = "2"; for (let i = 0; i < 11; i++) s += Math.floor(Math.random() * 10); return s; }; // 12-digit, internal-use prefix
const toArr = (r) => (Array.isArray(r?.data?.data) ? r.data.data : Array.isArray(r?.data) ? r.data : []);
const num = (x) => Number(x) || 0;

const STATUS_LABEL = {
  pending:  { en: "Pending",   fr: "En attente" },
  partial:  { en: "Partial",   fr: "Partiel" },
  released: { en: "Released",  fr: "Libéré" },
  closed:   { en: "Closed",    fr: "Clôturé" },
};
const STATUS_COLOR = { pending: "#fbbf24", partial: "#60a5fa", released: "#34d399", closed: "#94a3b8" };
const errMsg = (e, en) => (en ? e?.response?.data?.message_en : e?.response?.data?.message_fr)
  || e?.response?.data?.message || (en ? "Something went wrong." : "Une erreur est survenue.");

export default function GoodsBufferPage() {
  const en = useLangStore(s => s.lang) === "en";
  const lang = en ? "en" : "fr";
  const fmt = useCurrency();
  const qc = useQueryClient();
  const user = useAuthStore(s => s.user);
  const org = useAuthStore(s => s.org);
  const selectedLocation = useSettingsStore(s => s.selectedLocation);

  const [locFilter, setLocFilter] = useState(""); // "" = all locations

  // MP-STAFF-ACTIVITY-LEDGER Phase 3: open a buffer's detail from a tapped row OR a
  // ?buf=<id> deep-link (search box routes here). Works for released buffers too — the
  // modal fetches by id and doesn't depend on the pending list.
  const [searchParams, setSearchParams] = useSearchParams();
  const [detailBufferId, setDetailBufferId] = useState(searchParams.get("buf") || null);
  useEffect(() => { const b = searchParams.get("buf"); if (b) setDetailBufferId(b); }, [searchParams]);
  const closeBufferDetail = () => {
    setDetailBufferId(null);
    if (searchParams.get("buf")) { searchParams.delete("buf"); setSearchParams(searchParams, { replace: true }); }
  };

  // ── Queries ──────────────────────────────────────────────────
  const pendingQ = useQuery({
    queryKey: ["goods-buffer-pending", locFilter],
    queryFn: () => api.get(`/goods-buffer/pending${locFilter ? `?location_id=${locFilter}` : ""}`).then(toArr),
    refetchInterval: 30000,
  });
  const accessQ = useQuery({
    queryKey: ["goods-buffer-access"],
    queryFn: () => api.get("/goods-buffer/access").then(r => r.data?.data || { can_release: false }),
    staleTime: 60000,
  });
  const locsQ = useQuery({ queryKey: ["locations"], queryFn: () => api.get("/locations").then(r => r.data) });
  // WAREHOUSE MODE: releases put goods INTO stock — a virtual store is never a release destination.
  const locList = withoutVirtualStores(Array.isArray(locsQ.data?.data) ? locsQ.data.data : []);
  const locName = (id) => locationLabel(locList.find(l => l.id === id), lang);
  const canRelease = !!accessQ.data?.can_release;
  const pending = pendingQ.data || [];
  // GOODS-BUFFER: buffer mode = releases go to the buffer location only.
  const bufferLoc = accessQ.data?.buffer_mode ? (accessQ.data?.buffer_location || null) : null;
  const bufferVisible = !!accessQ.data?.buffer_visible && !!accessQ.data?.buffer_location;
  // The location filter is hidden in buffer mode — never leave one silently applied.
  useEffect(() => { if (bufferLoc && locFilter) setLocFilter(""); }, [bufferLoc, locFilter]);
  const [view, setView] = useState("pending"); // pending | stock

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["goods-buffer-pending"] });
    qc.invalidateQueries({ queryKey: ["goods-buffer-count"] });
    // GOODS-BUFFER: a release changes stock and what the buffer holds.
    qc.invalidateQueries({ queryKey: ["goods-buffer-stock"] });
    qc.invalidateQueries({ queryKey: ["goods-buffer-access"] });
    qc.invalidateQueries({ queryKey: ["stock"] });
    qc.invalidateQueries({ queryKey: ["transfers"] });
  };

  // ── Add-entry form ───────────────────────────────────────────
  const [addNew, setAddNew] = useState(false); // false = pick from catalogue, true = stage a new name
  const [picked, setPicked] = useState(null);   // {id, name} from catalogue
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [qty, setQty] = useState("");
  const [addLoc, setAddLoc] = useState(selectedLocation?.id || "");
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");

  const resetAdd = () => {
    setPicked(null); setNewName(""); setNewUnit(""); setNewBarcode("");
    setQty(""); setSupplier(""); setNote("");
  };

  // F-A: a suspected duplicate capture comes back as a 409 that NAMES the earlier
  // record. It is a question, not an error — toasting errMsg() would reduce
  // "Kosi captured 800 of these 5 minutes ago" to a red banner nobody can act on.
  // Holds the refusal AND the exact body, so confirming re-sends it unchanged.
  const [dupPrompt, setDupPrompt] = useState(null);   // { info, body }

  const createMut = useMutation({
    mutationFn: (body) => api.post("/goods-buffer", body).then(r => r.data),
    onSuccess: (r) => {
      const dup = r?.data?.duplicate;
      toast.success(dup ? (en ? "Already registered" : "Déjà enregistré")
                        : (en ? "Registered ✓" : "Enregistré ✓"));
      setDupPrompt(null); resetAdd(); invalidate();
    },
    onError: (e, body) => {
      const d = e?.response?.data;
      if (e?.response?.status === 409 && d?.code === "duplicate_capture_suspected") {
        // Nothing was written. Ask, keeping the form intact so cancelling loses
        // nothing and confirming re-sends the IDENTICAL body (same local_id — the
        // refused attempt created no row, so it stays the idempotency key).
        setDupPrompt({ info: d, body });
        return;
      }
      toast.error(errMsg(e, en));
    },
  });

  const confirmDuplicate = () => {
    if (!dupPrompt) return;
    createMut.mutate({ ...dupPrompt.body, confirm_duplicate: true });
  };

  const submitAdd = () => {
    const q = num(qty);
    if (q <= 0) return toast.error(en ? "Enter a quantity" : "Entrez une quantité");
    if (addNew) {
      if (!newName.trim()) return toast.error(en ? "Enter the product name" : "Entrez le nom du produit");
    } else if (!picked) {
      return toast.error(en ? "Choose a product" : "Choisissez un produit");
    }
    createMut.mutate({
      qty: q,
      product_id: addNew ? null : picked.id,
      new_product_name: addNew ? newName.trim() : null,
      new_product_unit: addNew ? (newUnit.trim() || null) : null,
      barcode: addNew ? (newBarcode.trim() || null) : null,
      // GOODS-BUFFER: with transfers on the plan, goods only ever land in the Goods Buffer.
      location_id: bufferLoc ? bufferLoc.id : (addLoc || null),
      supplier_name: supplier.trim() || null,
      note: note.trim() || null,
      local_id: genLocalId(),
    });
  };

  // ── Row actions: release / close / edit / delete ─────────────
  const [releaseFor, setReleaseFor] = useState(null);
  const [closeFor, setCloseFor] = useState(null);
  const [editFor, setEditFor] = useState(null);

  const deleteMut = useMutation({
    mutationFn: (id) => api.delete(`/goods-buffer/${id}`, { data: { reason: "removed by staff" } }).then(r => r.data),
    onSuccess: () => { toast.success(en ? "Removed" : "Supprimé"); invalidate(); },
    onError: (e) => toast.error(errMsg(e, en)),
  });

  // ── WhatsApp: compose the pending list and share to the shop's number ──
  const sendWhatsApp = () => {
    const phone = String(org?.whatsapp_number || "").replace(/\D/g, "");
    if (!phone) return toast.error(en ? "No shop WhatsApp number set (Settings)" : "Aucun numéro WhatsApp (Réglages)");
    if (!pending.length) return toast.error(en ? "Nothing pending" : "Rien en attente");
    const lines = pending.map(r =>
      `• ${r.product_label} — ${num(r.qty_remaining)}${r.qty_released > 0 ? `/${num(r.qty_received)}` : ""}` +
      `${r.location_name ? ` @ ${locationNameLabel(r.location_name, lang)}` : ""}${r.created_by_name ? ` (${r.created_by_name})` : ""}`);
    const header = en ? `Goods waiting to be added to stock — ${org?.name || ""}`
                      : `Marchandises en attente d'ajout au stock — ${org?.name || ""}`;
    openWhatsApp(null, phone, `${header}\n${lines.join("\n")}`);
  };

  // ── Render ───────────────────────────────────────────────────
  return (
    <div style={{ maxWidth: 760, margin: "0 auto", padding: "0 4px 40px" }}>
      {detailBufferId && <BufferDetailModal bufferId={detailBufferId} onClose={closeBufferDetail} />}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "10px 0 4px" }}>
        <h2 style={{ margin: 0 }}>{en ? "Goods Buffer" : "Zone tampon"}</h2>
        <button className="btn btn-secondary" onClick={sendWhatsApp} title="WhatsApp">💬 {en ? "Share" : "Partager"}</button>
      </div>
      <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 0 }}>
        {bufferLoc
          ? (en ? "Arrived but not yet in stock. Register what landed (quantity only). The boss prices it and releases it into the Goods Buffer; a transfer then sends it to a shop."
                : "Arrivé mais pas encore en stock. Enregistrez ce qui est arrivé (quantité seulement). Le patron fixe le prix et le libère en zone tampon ; un transfert l'envoie ensuite vers une boutique.")
          : (en ? "Arrived but not yet in stock. Register what landed (quantity only). The boss prices it and adds it to inventory."
                : "Arrivé mais pas encore en stock. Enregistrez ce qui est arrivé (quantité seulement). Le patron fixe le prix et l'ajoute à l'inventaire.")}
      </p>

      {/* GOODS-BUFFER: Pending | In Goods Buffer */}
      {bufferVisible && (
        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {[{ key: "pending", en: "Pending", fr: "En attente" }, { key: "stock", en: "In Goods Buffer", fr: "En zone tampon" }].map(t => (
            <button key={t.key} className={`btn ${view === t.key ? "btn-primary" : "btn-secondary"}`} style={{ flex: 1 }} onClick={() => setView(t.key)}>
              {en ? t.en : t.fr}
            </button>
          ))}
        </div>
      )}

      {bufferVisible && view === "stock" ? (
        <BufferStockTab en={en} lang={lang} fmt={fmt} access={accessQ.data} locList={locList} />
      ) : (<>
      {/* ── B. ADD ENTRY (all staff) ── */}
      <div className="card" style={{ padding: 14, marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          <button className={`btn ${!addNew ? "btn-primary" : "btn-secondary"}`} style={{ flex: 1 }} onClick={() => { setAddNew(false); setPicked(null); }}>
            {en ? "Find product" : "Trouver un produit"}
          </button>
          <button className={`btn ${addNew ? "btn-primary" : "btn-secondary"}`} style={{ flex: 1 }} onClick={() => { setAddNew(true); setPicked(null); }}>
            + {en ? "New product" : "Nouveau produit"}
          </button>
        </div>

        {!addNew ? (
          picked ? (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8, marginBottom: 10 }}>
              <strong>{picked.name}</strong>
              <button className="btn btn-secondary" onClick={() => setPicked(null)}>{en ? "Change" : "Changer"}</button>
            </div>
          ) : (
            <div style={{ marginBottom: 10 }}>
              <ProductSearchBox lang={lang} placeholder={en ? "Search product…" : "Rechercher un produit…"}
                onSelect={(p) => setPicked({ id: p.id, name: p.name })} clearOnSelect />
            </div>
          )
        ) : (
          <div style={{ display: "grid", gap: 8, marginBottom: 10 }}>
            <input className="input" value={newName} onChange={e => setNewName(e.target.value)} placeholder={en ? "New product name *" : "Nom du nouveau produit *"} />
            <input className="input" value={newUnit} onChange={e => setNewUnit(e.target.value)} placeholder={en ? "Unit (pcs, kg, carton…)" : "Unité (pce, kg, carton…)"} />
            <div style={{ display: "flex", gap: 6 }}>
              <input className="input" style={{ flex: 1 }} value={newBarcode} onChange={e => setNewBarcode(e.target.value)} placeholder={en ? "Barcode (optional)" : "Code-barres (facultatif)"} />
              <button type="button" className="btn btn-secondary" onClick={() => setNewBarcode(genBarcode())}>{en ? "Generate" : "Générer"}</button>
            </div>
            <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
              {en ? "No price here — the boss sets the price when adding it to stock."
                  : "Pas de prix ici — le patron fixe le prix au moment de l'ajout au stock."}
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input className="input" style={{ flex: 1 }} type="number" inputMode="numeric" min="0" value={qty}
            onChange={e => setQty(e.target.value)} placeholder={en ? "Quantity *" : "Quantité *"} />
          {!bufferLoc && (   /* GOODS-BUFFER: in buffer mode the only place is the Goods Buffer */
            <select className="input" style={{ flex: 1.4 }} value={addLoc} onChange={e => setAddLoc(e.target.value)}>
              <option value="">{en ? "Where it landed" : "Où c'est arrivé"}</option>
              {locList.map(l => <option key={l.id} value={l.id}>{locationLabel(l, lang)}</option>)}
            </select>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          <input className="input" style={{ flex: 1 }} value={supplier} onChange={e => setSupplier(e.target.value)} placeholder={en ? "Supplier (optional)" : "Fournisseur (facultatif)"} />
          <input className="input" style={{ flex: 1 }} value={note} onChange={e => setNote(e.target.value)} placeholder={en ? "Note (optional)" : "Note (facultatif)"} />
        </div>
        <button className="btn btn-primary" style={{ width: "100%" }} disabled={createMut.isPending} onClick={submitAdd}>
          {createMut.isPending ? "…" : (en ? "Register arrival" : "Enregistrer l'arrivée")}
        </button>
      </div>

      {/* ── A. LIST (all staff) ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <strong>{en ? "Waiting to be added to stock" : "En attente d'ajout au stock"}</strong>
        {!bufferLoc && (   /* GOODS-BUFFER: one place only in buffer mode — nothing to filter */
          <select className="input" style={{ width: 180 }} value={locFilter} onChange={e => setLocFilter(e.target.value)}>
            <option value="">{en ? "All locations" : "Tous les sites"}</option>
            {locList.map(l => <option key={l.id} value={l.id}>{locationLabel(l, lang)}</option>)}
          </select>
        )}
      </div>

      {pendingQ.isLoading ? (
        <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{en ? "Loading…" : "Chargement…"}</div>
      ) : pendingQ.isError ? (
        <div style={{ padding: 20, textAlign: "center", color: "#f87171" }}>{en ? "Could not load." : "Échec du chargement."}</div>
      ) : pending.length === 0 ? (
        <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{en ? "Nothing waiting." : "Rien en attente."}</div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          {pending.map((r, i) => {
            // Own-line gate by created_by ID (shared branch logins mean full_names
            // collide/blank — name-match would offer Edit/Delete on someone else's line).
            // created_by_name stays for DISPLAY only. RPC NOT_YOUR_BUFFER_LINE is the real guard.
            const isMine = !!(r.created_by && user?.id && r.created_by === user.id);
            const editable = isMine && num(r.qty_released) === 0 && r.status === "pending";
            const releasable = canRelease && (r.status === "pending" || r.status === "partial") && num(r.qty_remaining) > 0;
            return (
              <div key={r.buffer_id} style={{ padding: "11px 13px", borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                      {/* MP-STAFF-ACTIVITY-LEDGER Phase 3: tap the product → full receipt detail. */}
                      <button onClick={() => setDetailBufferId(r.buffer_id)}
                        style={{ background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit", fontWeight: 700, color: "var(--brand)", textAlign: "left" }}>
                        {r.product_label}
                      </button>
                      {r.is_new_product ? <span style={{ fontSize: 11, color: "#60a5fa", marginLeft: 6 }}>{en ? "NEW" : "NOUVEAU"}</span> : null}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                      {[locationNameLabel(r.location_name, lang), r.created_by_name,
                        r.created_at ? new Date(r.created_at).toLocaleDateString(en ? "en-GB" : "fr-FR", { day: "numeric", month: "short" }) : null
                      ].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <div style={{ fontWeight: 800, fontSize: 15 }}>{num(r.qty_remaining)}
                      {num(r.qty_released) > 0 ? <span style={{ fontSize: 11, color: "var(--text-muted)" }}> / {num(r.qty_received)}</span> : null}
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, color: STATUS_COLOR[r.status] || "var(--text-muted)" }}>
                      {(STATUS_LABEL[r.status] || {})[en ? "en" : "fr"] || r.status}
                    </span>
                  </div>
                </div>
                {(releasable || editable) && (
                  <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                    {releasable && (
                      <button className="btn btn-primary" style={{ flex: 1, minWidth: 130 }} onClick={() => setReleaseFor(r)}>
                        ➕ {bufferLoc ? (en ? "Price & release" : "Fixer le prix et libérer") : (en ? "Add to inventory" : "Ajouter au stock")}
                      </button>
                    )}
                    {releasable && (
                      <button className="btn btn-secondary" onClick={() => setCloseFor(r)}>{en ? "Close" : "Clôturer"}</button>
                    )}
                    {editable && <button className="btn btn-secondary" onClick={() => setEditFor(r)}>{en ? "Edit" : "Modifier"}</button>}
                    {editable && (
                      <button className="btn" style={{ color: "#f87171", border: "1px solid var(--border)", background: "transparent" }}
                        onClick={() => { if (confirm(en ? "Remove this entry?" : "Supprimer cette entrée ?")) deleteMut.mutate(r.buffer_id); }}>
                        {en ? "Delete" : "Supprimer"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      </>)}

      {/* F-A: DUPLICATE CAPTURE PROMPT — see DuplicateCapturePrompt at module scope. */}
      {dupPrompt && (
        <DuplicateCapturePrompt
          info={dupPrompt.info} en={en} busy={createMut.isPending}
          onCancel={() => setDupPrompt(null)} onConfirm={confirmDuplicate} />
      )}
      {releaseFor && (
        <ReleaseModal row={releaseFor} en={en} lang={lang} fmt={fmt} locList={locList}
          bufferLoc={bufferLoc} canMoveBuffer={!!accessQ.data?.can_move_buffer}
          onReleased={invalidate}
          onClose={() => setReleaseFor(null)} onDone={() => { setReleaseFor(null); invalidate(); }} />
      )}
      {closeFor && (
        <CloseModal row={closeFor} en={en} onClose={() => setCloseFor(null)} onDone={() => { setCloseFor(null); invalidate(); }} />
      )}
      {editFor && (
        <EditModal row={editFor} en={en} locList={locList} bufferMode={!!bufferLoc} onClose={() => setEditFor(null)} onDone={() => { setEditFor(null); invalidate(); }} />
      )}
    </div>
  );
}

// ── Reusable multi-location split editor (parent split + each kit part's split) ──
function SplitRows({ rows, setRows, locList, en }) {
  const setRow = (i, patch) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...patch } : r));
  return (
    <>
      {rows.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <select className="input" style={{ flex: 1.6 }} value={r.location_id} onChange={e => setRow(i, { location_id: e.target.value })}>
            <option value="">{en ? "Location" : "Site"}</option>
            {locList.map(l => <option key={l.id} value={l.id}>{locationLabel(l, en ? "en" : "fr")}</option>)}
          </select>
          <input className="input" style={{ flex: 1 }} type="number" inputMode="numeric" min="0" value={r.quantity}
            onChange={e => setRow(i, { quantity: e.target.value })} placeholder={en ? "Qty" : "Qté"} />
          {rows.length > 1 && <button type="button" className="btn btn-secondary" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>✕</button>}
        </div>
      ))}
      <button type="button" className="btn btn-secondary" style={{ marginBottom: 8, fontSize: 12 }}
        onClick={() => setRows(rs => [...rs, { location_id: "", quantity: "" }])}>
        + {en ? "Another location" : "Autre site"}
      </button>
    </>
  );
}

// ── One kit part: existing product OR new inline part + qty-per-unit + its own split ──
function PartRow({ part, onChange, onRemove, locList, en, lang, bufferKits }) {
  const setSplit = (updater) => onChange({ ...part, assignments: typeof updater === "function" ? updater(part.assignments) : updater });
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, marginBottom: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className={`btn ${part.mode === "existing" ? "btn-primary" : "btn-secondary"}`} style={{ fontSize: 11, padding: "4px 8px" }}
            onClick={() => onChange({ ...part, mode: "existing", new_name: "", new_unit: "" })}>{en ? "Existing" : "Existant"}</button>
          <button type="button" className={`btn ${part.mode === "new" ? "btn-primary" : "btn-secondary"}`} style={{ fontSize: 11, padding: "4px 8px" }}
            onClick={() => onChange({ ...part, mode: "new", product: null })}>{en ? "New part" : "Nouvelle pièce"}</button>
        </div>
        <button type="button" className="btn btn-secondary" style={{ fontSize: 11 }} onClick={onRemove}>✕</button>
      </div>

      {part.mode === "existing" ? (
        part.product ? (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <strong style={{ fontSize: 13 }}>{part.product.name}</strong>
            <button type="button" className="btn btn-secondary" style={{ fontSize: 11 }} onClick={() => onChange({ ...part, product: null })}>{en ? "Change" : "Changer"}</button>
          </div>
        ) : (
          <div style={{ marginBottom: 6 }}>
            <ProductSearchBox lang={lang} placeholder={en ? "Find the part product…" : "Trouver la pièce…"}
              onSelect={(p) => onChange({ ...part, product: { id: p.id, name: p.name } })} clearOnSelect />
          </div>
        )
      ) : (
        <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <input className="input" style={{ flex: 1.6 }} value={part.new_name} onChange={e => onChange({ ...part, new_name: e.target.value })} placeholder={en ? "New part name *" : "Nom de la pièce *"} />
          <input className="input" style={{ flex: 1 }} value={part.new_unit} onChange={e => onChange({ ...part, new_unit: e.target.value })} placeholder={en ? "Unit" : "Unité"} />
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{en ? "Qty per kit" : "Qté par kit"}</span>
        <input className="input" style={{ width: 90 }} type="number" inputMode="numeric" min="0" value={part.qty_per_unit}
          onChange={e => onChange({ ...part, qty_per_unit: e.target.value })} placeholder="1" />
      </div>
      {bufferKits != null ? (
        // GOODS-BUFFER: no split — this part's quantity is kits × qty per kit, all to the buffer.
        <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          {en ? `${num(bufferKits) * num(part.qty_per_unit)} go to the Goods Buffer` : `${num(bufferKits) * num(part.qty_per_unit)} vont en zone tampon`}
        </div>
      ) : (<>
        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 4 }}>{en ? "Quantity arrived — split across locations:" : "Quantité arrivée — répartir sur les sites :"}</div>
        <SplitRows rows={part.assignments} setRows={setSplit} locList={locList} en={en} />
      </>)}
    </div>
  );
}

// ── C. RELEASE PANEL (privileged) ───────────────────────────────
// ── F-A, THE TWO DUPLICATE-CAPTURE SURFACES ──────────────────────────────────
// Both are declared at MODULE SCOPE and take plain props. That is deliberate on
// two counts:
//
//   1. A component declared inside another component is a new TYPE on every
//      parent render, which remounts its subtree. That cost 778px of sheet
//      travel in Layout.jsx and is not being repeated here.
//   2. Testability. Both of these only ever appear off the back of state a parent
//      sets asynchronously — a mutation's onError, and a fetch in useEffect —
//      and NEITHER runs under renderToString. Left inline, the warning would be
//      unreachable from a render check, which is how five unfireable assertions
//      have already shipped green in this codebase. As props-only components
//      they can be rendered directly and their COPY asserted.

// The capture-time question. Deliberately not an error toast: the whole value is
// in naming the earlier record, and a red banner reduces "Kosi captured 800 of
// these 5 minutes ago" to something nobody can act on. The confirm button states
// the claim being made rather than a bare OK, because confirming is what writes
// the override row.
export function DuplicateCapturePrompt({ info, en, busy, onCancel, onConfirm }) {
  if (!info) return null;
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
        <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>
          ⚠️ {en ? "Already captured?" : "Déjà enregistré ?"}
        </div>
        <div style={{ fontSize: 14, lineHeight: 1.55, marginBottom: 8 }}>
          {en ? info.message_en : info.message_fr}
        </div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 16 }}>
          {en
            ? "Nothing has been saved yet. If this is the same delivery being entered twice, cancel."
            : "Rien n'a encore été enregistré. S'il s'agit de la même livraison saisie deux fois, annulez."}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onCancel}>
            {en ? "Cancel" : "Annuler"}
          </button>
          <button className="btn btn-primary" style={{ flex: 1.4 }} disabled={busy} onClick={onConfirm}>
            {busy ? "..." : (en ? "Yes, separate delivery" : "Oui, livraison distincte")}
          </button>
        </div>
      </div>
    </div>
  );
}

// The release-time second look. Another capture of the same product, quantity and
// location sits within hours of this one. Shown at pricing because that is the
// last human checkpoint before the units become stock, and because whoever
// answered the capture-time prompt may not be the person releasing.
// Informational by design: it never blocks the release.
export function DuplicateSiblingWarning({ siblings, en }) {
  if (!siblings || siblings.length === 0) return null;
  return (
    <div style={{ background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.4)",
                  borderRadius: 10, padding: "10px 12px", marginBottom: 12, fontSize: 12.5 }}>
      <div style={{ fontWeight: 700, color: "#f59e0b", marginBottom: 4 }}>
        ⚠️ {en ? "The same goods were captured more than once" : "Les mêmes marchandises ont été enregistrées plusieurs fois"}
      </div>
      {siblings.map((d) => (
        <div key={d.buffer_id} style={{ color: "var(--text-muted)" }}>
          {d.buffer_number ? `${d.buffer_number} — ` : ""}
          {d.qty_received} {en ? "by" : "par"} {d.actor_name || (en ? "someone" : "quelqu'un")}
          {d.minutes_apart != null
            ? (en ? `, ${d.minutes_apart} min apart` : `, à ${d.minutes_apart} min d'intervalle`)
            : ""}
          {d.status ? ` · ${d.status}` : ""}
        </div>
      ))}
      <div style={{ marginTop: 4, color: "var(--text-muted)" }}>
        {en
          ? "Check this is a separate delivery before releasing — releasing both adds both to stock."
          : "Vérifiez qu'il s'agit d'une livraison distincte avant de libérer — libérer les deux ajoute les deux au stock."}
      </div>
    </div>
  );
}

function ReleaseModal({ row, en, lang, fmt, locList, bufferLoc, canMoveBuffer, onReleased, onClose, onDone }) {
  const remaining = num(row.qty_remaining);
  const navigate = useNavigate();
  // GOODS-BUFFER: buffer mode = one quantity (kits for a kit), all of it to the buffer.
  const [bufQty, setBufQty] = useState(String(remaining));
  const [released, setReleased] = useState(null); // the release result, shown before closing
  const isNew = !!row.is_new_product;
  const [sell, setSell] = useState("");
  const [cost, setCost] = useState("");
  const [min, setMin] = useState("");
  const [wholesale, setWholesale] = useState("");
  const [curPrices, setCurPrices] = useState(null); // PRICE ORDER: an existing product's prices as stored
  const [invoiceRef, setInvoiceRef] = useState("");
  const [mergeProduct, setMergeProduct] = useState(null); // {id,name} for a staged NEW product
  const [rows, setRows] = useState([{ location_id: "", quantity: "" }]);
  const [sku, setSku] = useState("");         // NEW product only
  const [barcode, setBarcode] = useState(""); // NEW product only
  const [kit, setKit] = useState(false);
  const [parts, setParts] = useState([]);     // kit parts
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [siblings, setSiblings] = useState([]);   // F-A: other captures of the same goods
  // EXPIRY-TRACKING: release is where buffer goods become stock, so it is where the
  // delivery's expiry date is recorded (Pro). A brand-new product can be switched on here.
  const { canExpiry } = useExpiryFeature();
  const [productTracked, setProductTracked] = useState(false); // existing product's switch
  const [newTracked, setNewTracked] = useState(false);         // switch for a NEW product
  const [expDate, setExpDate] = useState("");
  const [expBatch, setExpBatch] = useState("");
  // GB-SEND-TO: optional destinations — one pending transfer per row is created after the release.
  const [sendRows, setSendRows] = useState([]);
  const [sentTo, setSentTo] = useState(false);   // the release asked for transfers (old-backend check)
  const sendLocs = bufferLoc ? locList.filter(l => l.id !== bufferLoc.id && l.kind !== "goods_buffer" && l.is_active !== false) : [];
  const sendTo = sendRows.filter(r => r.location_id && num(r.quantity) > 0).map(r => ({ location_id: r.location_id, quantity: num(r.quantity) }));
  const sending = sendRows.reduce((s, r) => s + num(r.quantity), 0);
  const staysInBuffer = num(bufQty) - sending;   // kits for a kit, units otherwise
  const sendBody = () => (bufferLoc && sendTo.length ? { send_to: sendTo } : {});

  // Prefill: EXISTING product → its current prices (a blank re-save would overwrite the
  // real price). NEW product → generate an SKU + prefill the barcode staff scanned at add.
  useEffect(() => {
    let alive = true;
    api.get(`/goods-buffer/${row.buffer_id}/release-info`).then(r => r.data?.data || null)
      .then(info => {
        if (!alive) return;
        if (info && !info.is_new_product && info.product) {
          const p = info.product;
          setSell(p.sell_price != null ? String(p.sell_price) : "");
          setCost(p.cost_price != null ? String(p.cost_price) : "");
          setMin(p.min_price != null ? String(p.min_price) : "");
          setWholesale(p.wholesale_price != null ? String(p.wholesale_price) : "");
          setCurPrices({ cost_price: p.cost_price, min_price: p.min_price, wholesale_price: p.wholesale_price, sell_price: p.sell_price });
          setProductTracked(!!p.track_expiry);
        } else if (info && info.is_new_product) {
          setSku(genSku());
          setBarcode(info.buffer_barcode || genBarcode());
        }
        // F-A, second look: Paul prices every buffer, so this is the last moment a
        // human sees the capture before its units become stock. The capture-time
        // prompt can be answered wrongly, or by someone else entirely.
        setSiblings(Array.isArray(info?.possible_duplicates) ? info.possible_duplicates : []);
        setLoadingInfo(false);
      })
      .catch(() => { if (alive) { if (isNew) { setSku(genSku()); setBarcode(genBarcode()); } setLoadingInfo(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const assigned = bufferLoc ? num(bufQty) : rows.reduce((s, r) => s + num(r.quantity), 0);
  const left = remaining - assigned;
  const prices = () => ({
    sell_price: num(sell),
    cost_price: cost !== "" ? num(cost) : null,   // null (not 0) so a blank never overwrites a real price
    min_price: min !== "" ? num(min) : null,
    wholesale_price: wholesale !== "" ? num(wholesale) : null,
  });
  // PRICE ORDER (client copy of the server rule): the product these goods land on, after the release.
  // The server works the target out the same way: kit → the line's product or a new one; otherwise
  // the merge target, else the line's product, else a new one. A new product has no current prices.
  const releaseCurrent = isNew ? (!kit && mergeProduct ? mergeProduct.prices || null : null) : curPrices;
  const priceErr = priceOrderText(Object.fromEntries(Object.entries(prices()).filter(([, v]) => v !== null)),
    { lang: en ? "en" : "fr", fmt, current: releaseCurrent, newCost: true, always: true });
  const newCodes = () => (isNew ? { sku: sku.trim() || null, barcode: barcode.trim() || null } : {});
  // Tracked = the existing product's switch, the merge target's, or the new-product toggle.
  const tracked = canExpiry && !kit && (isNew ? (mergeProduct ? !!mergeProduct.track_expiry : newTracked) : productTracked);
  const expiryBody = () => (canExpiry && !kit && (tracked || expDate)
    ? { expiry_date: expDate || null, batch_no: expBatch.trim() || null,
        ...(isNew && !mergeProduct && newTracked ? { track_expiry: true } : {}) }
    : {});

  const mut = useMutation({
    mutationFn: (body) => api.post(`/goods-buffer/${row.buffer_id}/release`, body).then(r => r.data),
    onSuccess: (r) => {
      if (bufferLoc) {
        // GOODS-BUFFER: say where it went and offer the next step instead of just closing.
        toast.success(en ? "Released to the Goods Buffer ✓" : "Libéré en zone tampon ✓");
        setReleased(r?.data || {}); if (onReleased) onReleased();
        return;
      }
      toast.success(en ? "Added to inventory ✓" : "Ajouté au stock ✓"); onDone();
    },
    onError: (e) => toast.error(errMsg(e, en)),
  });

  const submit = () => {
    if (num(sell) <= 0) return toast.error(en ? "Set a selling price" : "Fixez un prix de vente");
    if (priceErr) return toast.error(priceErr);
    if (bufferLoc && staysInBuffer < 0) return toast.error(en ? "You are sending more than you release" : "Vous envoyez plus que vous ne libérez");
    setSentTo(bufferLoc ? sendTo.length > 0 : false);
    if (kit) {
      // Kit: the parent holds the price + ZERO stock; the arrival lands on the PARTS.
      const kitParts = parts
        .map(p => {
          const idBit = p.mode === "existing" ? (p.product ? { part_product_id: p.product.id } : null)
                                              : (p.new_name.trim() ? { new_part_name: p.new_name.trim(), unit: p.new_unit.trim() || null } : null);
          if (!idBit) return null;
          const asg = bufferLoc
            ? (num(bufQty) * num(p.qty_per_unit) > 0 ? [{ location_id: bufferLoc.id, quantity: num(bufQty) * num(p.qty_per_unit) }] : [])
            : p.assignments.filter(a => a.location_id && num(a.quantity) > 0).map(a => ({ location_id: a.location_id, quantity: num(a.quantity) }));
          if (!asg.length || num(p.qty_per_unit) <= 0) return null;
          return { ...idBit, quantity_per_unit: num(p.qty_per_unit), assignments: asg };
        })
        .filter(Boolean);
      if (bufferLoc && (num(bufQty) <= 0 || num(bufQty) > remaining)) return toast.error(en ? "Enter how many kits to release (up to what's left)" : "Indiquez combien de kits libérer (au plus ce qui reste)");
      if (!kitParts.length) return toast.error(en ? "Add at least one part with qty-per-kit + a location" : "Ajoutez au moins une pièce avec qté/kit + un site");
      mut.mutate({ kit_parts: kitParts, ...prices(), ...newCodes(), ...sendBody(),
        merge_product_id: (isNew && mergeProduct) ? mergeProduct.id : null, invoice_ref: invoiceRef.trim() || null });
      return;
    }
    const assignments = bufferLoc
      ? (num(bufQty) > 0 ? [{ location_id: bufferLoc.id, quantity: num(bufQty) }] : [])
      : rows.filter(r => r.location_id && num(r.quantity) > 0).map(r => ({ location_id: r.location_id, quantity: num(r.quantity) }));
    if (!assignments.length) return toast.error(en ? "Add at least one location + quantity" : "Ajoutez au moins un site + une quantité");
    if (assigned > remaining) return toast.error(en ? "That's more than what's left" : "C'est plus que ce qui reste");
    if (tracked && expiryMissing(true, expDate)) return toast.error(en ? "Enter the expiry date" : "Saisissez la date d'expiration");
    mut.mutate({ assignments, ...prices(), ...newCodes(), ...expiryBody(), ...sendBody(),
      merge_product_id: (isNew && mergeProduct) ? mergeProduct.id : null, invoice_ref: invoiceRef.trim() || null });
  };

  const addPart = () => setParts(ps => [...ps, { mode: "existing", product: null, new_name: "", new_unit: "", qty_per_unit: "1", assignments: [{ location_id: "", quantity: "" }] }]);

  if (released) {
    const bufName = locationLabel(bufferLoc, lang);
    return (
      <div className="modal-overlay" onClick={onDone}>
        <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
          <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 8 }}>✓ {en ? `Now in the ${bufName}` : `Maintenant en ${bufName}`}</div>
          <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 14, lineHeight: 1.5 }}>
            {row.product_label} — {released.kits_released != null ? released.kits_released : released.released_now} {en ? "released" : "libéré(s)"}
            {released.status === "partial" ? (en ? " · the rest stays pending" : " · le reste reste en attente") : ""}.{" "}
            {!sentTo && (en ? "Send it to a shop with a transfer — it can't be sold from the buffer."
                : "Envoyez-le vers une boutique par un transfert — il ne peut pas être vendu depuis la zone tampon.")}
          </div>
          {sentTo && <SendToResult transfers={released.transfers} en={en} kit={released.kits_released != null}
            onOpen={(id) => { onDone(); navigate(`/transfers?tr=${id}`); }} />}
          <ReleaseResultActions en={en} canMoveBuffer={canMoveBuffer} stays={staysAfterRelease(released, sentTo)}
            onLater={onDone} onTransfer={() => { onDone(); navigate("/transfers?from=" + bufferLoc.id); }} />
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 2 }}>{bufferLoc ? (en ? "Price & release" : "Fixer le prix et libérer") : (en ? "Add to inventory" : "Ajouter au stock")}</div>
        <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 10 }}>
          {row.product_label} — {remaining} {en ? "to release" : "à libérer"}
          {loadingInfo ? <span style={{ color: "var(--text-muted)" }}> · {en ? "loading prices…" : "chargement des prix…"}</span> : null}
        </div>

        {/* F-A, SECOND LOOK — see DuplicateSiblingWarning at module scope. */}
        <DuplicateSiblingWarning siblings={siblings} en={en} />
        {/* NEW product: SKU + barcode (generated, editable, optional) + merge option */}
        {isNew && (
          <div style={{ marginBottom: 12, padding: 10, border: "1px dashed var(--border)", borderRadius: 8 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6, marginBottom: 6, alignItems: "center" }}>
              <input className="input" value={sku} onChange={e => setSku(e.target.value)} placeholder="SKU" />
              <button type="button" className="btn btn-secondary" onClick={() => setSku(genSku())}>{en ? "Generate SKU" : "Générer SKU"}</button>
              <input className="input" value={barcode} onChange={e => setBarcode(e.target.value)} placeholder={en ? "Barcode" : "Code-barres"} />
              <button type="button" className="btn btn-secondary" onClick={() => setBarcode(genBarcode())}>{en ? "Generate barcode" : "Générer code-barres"}</button>
            </div>
            {mergeProduct ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>{en ? "Merge into" : "Fusionner dans"}: <strong>{mergeProduct.name}</strong></span>
                <button type="button" className="btn btn-secondary" onClick={() => setMergeProduct(null)}>{en ? "Cancel" : "Annuler"}</button>
              </div>
            ) : (
              <ProductSearchBox lang={lang} placeholder={en ? "…or merge into an existing product (optional)" : "…ou fusionner dans un produit existant (facultatif)"}
                onSelect={(p) => setMergeProduct({ id: p.id, name: p.name, track_expiry: !!p.track_expiry,
                  prices: { cost_price: p.cost_price, min_price: p.min_price, wholesale_price: p.wholesale_price, sell_price: p.sell_price } })} clearOnSelect />
            )}
          </div>
        )}

        {/* Prices — apply to the product, or the KIT PARENT in kit mode */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          <PriceInput label={en ? "Walk-in price *" : "Prix détail *"} value={sell} onChange={setSell} sym={fmt.symbol} />
          <PriceInput label={en ? "Cost price" : "Prix d'achat"} value={cost} onChange={setCost} sym={fmt.symbol} />
          <PriceInput label={en ? "Min price" : "Prix min"} value={min} onChange={setMin} sym={fmt.symbol} />
          <PriceInput label={en ? "Wholesale" : "Gros"} value={wholesale} onChange={setWholesale} sym={fmt.symbol} />
        </div>
        {/* PRICE ORDER: the refusal, live, before release — fix it in the boxes above */}
        {priceErr && (
          <div data-price-order-error style={{ fontSize: 12, fontWeight: 600, color: "#f87171", background: "rgba(248,113,113,0.1)",
            border: "1px solid rgba(248,113,113,0.4)", borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>⚠️ {priceErr}</div>
        )}

        {/* Kit toggle */}
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 13, cursor: "pointer" }}>
          <input type="checkbox" checked={kit} onChange={e => { setKit(e.target.checked); if (e.target.checked && parts.length === 0) addPart(); }} />
          🧩 {en ? "Multi-part product (kit)" : "Produit multi-pièces (kit)"}
        </label>

        {!kit ? (
          <>
            {bufferLoc ? (
              <BufferQtyField en={en} lang={lang} bufferLoc={bufferLoc} value={bufQty} onChange={setBufQty}
                label={en ? "Quantity to release" : "Quantité à libérer"} />
            ) : (<>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>{en ? "Split across locations" : "Répartir sur les sites"}</div>
              <SplitRows rows={rows} setRows={setRows} locList={locList} en={en} />
            </>)}
            {canExpiry && isNew && !mergeProduct && (
              <TrackExpiryToggle en={en} checked={newTracked} onChange={setNewTracked} />
            )}
            {tracked && (
              <div style={{ marginBottom: 10 }}>
                <ExpiryFields en={en} date={expDate} batch={expBatch} onDate={setExpDate} onBatch={setExpBatch} />
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700, marginBottom: 10,
                          color: left < 0 ? "#f87171" : "var(--text-secondary)" }}>
              <span>{bufferLoc ? (en ? "Releasing" : "Libération") : (en ? "Assigned" : "Réparti")}: {assigned} / {remaining}</span>
              <span>{en ? "Left" : "Reste"}: {left}</span>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 8, lineHeight: 1.5 }}>
              {en ? "The kit itself holds the price and NO stock. The quantities below belong to the parts — each part is stocked and split across locations."
                  : "Le kit lui-même porte le prix et AUCUN stock. Les quantités ci-dessous appartiennent aux pièces — chaque pièce est stockée et répartie sur les sites."}
            </div>
            {bufferLoc && (
              <BufferQtyField en={en} lang={lang} bufferLoc={bufferLoc} value={bufQty} onChange={setBufQty}
                label={en ? "Kits to release" : "Kits à libérer"} />
            )}
            {parts.map((p, i) => (
              <PartRow key={i} part={p} locList={locList} en={en} lang={lang} bufferKits={bufferLoc ? bufQty : null}
                onChange={np => setParts(ps => ps.map((x, j) => j === i ? np : x))}
                onRemove={() => setParts(ps => ps.filter((_, j) => j !== i))} />
            ))}
            <button type="button" className="btn btn-secondary" style={{ marginBottom: 10 }} onClick={addPart}>+ {en ? "Add part" : "Ajouter une pièce"}</button>
          </>
        )}

        {/* GB-SEND-TO: optional — one pending transfer per destination, made after the release */}
        {bufferLoc && canMoveBuffer && (
          <div data-send-to style={{ marginBottom: 10, padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 2 }}>🚚 {en ? "Send to (optional)" : "Envoyer vers (facultatif)"}</div>
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 6 }}>
              {kit ? (en ? "In kits — each shop gets the parts of its kits." : "En kits — chaque boutique reçoit les pièces de ses kits.")
                   : (en ? "One transfer per shop, waiting to be dispatched." : "Un transfert par boutique, en attente d'envoi.")}
            </div>
            {sendRows.length === 0 ? (
              <button type="button" className="btn btn-secondary" style={{ fontSize: 12 }}
                onClick={() => setSendRows([{ location_id: "", quantity: "" }])}>+ {en ? "Send to a shop" : "Envoyer vers une boutique"}</button>
            ) : (<>
              <SplitRows rows={sendRows} setRows={setSendRows} locList={sendLocs} en={en} />
              <div data-stays-in-buffer style={{ fontSize: 13, fontWeight: 700, color: staysInBuffer < 0 ? "#f87171" : "var(--text-secondary)" }}>
                {en ? `Stays in ${locationLabel(bufferLoc, lang)}` : `Reste en ${locationLabel(bufferLoc, lang)}`}: {staysInBuffer}{kit ? (en ? " kits" : " kits") : ""}
              </div>
            </>)}
          </div>
        )}

        <input className="input" style={{ marginBottom: 10 }} value={invoiceRef} onChange={e => setInvoiceRef(e.target.value)}
          placeholder={en ? "Invoice ref (optional)" : "Réf. facture (facultatif)"} />

        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>{en ? "Cancel" : "Annuler"}</button>
          <button className="btn btn-primary" style={{ flex: 2 }}
            disabled={mut.isPending || num(sell) <= 0 || (!kit && (left < 0 || assigned === 0)) || (kit && parts.length === 0)
              || (kit && bufferLoc && (num(bufQty) <= 0 || num(bufQty) > remaining)) || (bufferLoc && staysInBuffer < 0)}
            onClick={submit}>
            {mut.isPending ? "…" : bufferLoc ? (en ? "Release to the Goods Buffer" : "Libérer en zone tampon") : (en ? "Add to inventory" : "Ajouter au stock")}
          </button>
        </div>
      </div>
    </div>
  );
}

// GOODS-BUFFER: buffer mode's single quantity, with where it goes said plainly.
function BufferQtyField({ en, lang, bufferLoc, value, onChange, label }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginBottom: 6 }}>
        📦 {en ? "Goes to:" : "Va vers :"} <strong>{locationLabel(bufferLoc, lang)}</strong>
      </div>
      <label className="label" style={{ fontSize: 11.5 }}>{label}</label>
      <input className="input" type="number" inputMode="numeric" min="0" value={value} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

// GB-SEND-TO: how much of THIS release is still in the Goods Buffer (kits for a kit). Created and
// awaiting-approval transfers are spoken for; failed ones and an old backend (no `transfers`) are not.
export function staysAfterRelease(released, sentTo) {
  const total = Number((released.kits_released != null ? released.kits_released : released.released_now) || 0);
  if (!sentTo || !released.transfers) return total;
  const t = released.transfers;
  const out = [...(t.created || []), ...(t.awaiting_approval || [])].reduce((s, x) => s + Number(x.quantity || 0), 0);
  return total - out;
}

// "Transfer now" only when something of this release stays in the buffer — after Send to took
// everything it would only invite a second, duplicate transfer. Module scope for the render check.
export function ReleaseResultActions({ en, canMoveBuffer, stays, onLater, onTransfer }) {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onLater}>{en ? "Later" : "Plus tard"}</button>
      {canMoveBuffer && stays > 0 && (
        <button className="btn btn-primary" style={{ flex: 1.6 }} data-transfer-now onClick={onTransfer}>
          {en ? "Transfer now" : "Transférer maintenant"}
        </button>
      )}
    </div>
  );
}

// GB-SEND-TO: what the release did with "Send to". Module scope + plain props (see the F-A note
// above): it only appears after a mutation, so a render check must be able to reach it directly.
// `transfers` missing = the server is older than this screen and created nothing.
export function SendToResult({ transfers, en, kit, onOpen }) {
  const box = { borderRadius: 8, padding: "8px 10px", marginBottom: 8, fontSize: 12.5, lineHeight: 1.45 };
  if (!transfers) {
    return (
      <div data-send-to-result="not-created" style={{ ...box, background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.4)" }}>
        ⚠️ {en ? "The transfers were NOT created — the goods are all in the Goods Buffer. Create them from Transfers."
               : "Les transferts n'ont PAS été créés — toute la marchandise est en zone tampon. Créez-les depuis Transferts."}
      </div>
    );
  }
  const unit = kit ? (en ? " kits" : " kits") : "";
  const created = transfers.created || [], waiting = transfers.awaiting_approval || [], failed = transfers.failed || [];
  return (
    <div data-send-to-result style={{ marginBottom: 6 }}>
      {created.map((t) => (
        <button key={t.location_id} type="button" data-send-created onClick={() => onOpen && onOpen(t.transfer_id)}
          style={{ ...box, display: "flex", width: "100%", justifyContent: "space-between", gap: 8, border: "1px solid var(--border)",
                   background: "transparent", color: "inherit", cursor: "pointer", textAlign: "left", font: "inherit" }}>
          <span><strong>{t.transfer_number}</strong> → {t.location_name} · {t.quantity}{unit}</span>
          <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{en ? "Awaiting dispatch ›" : "En attente d'envoi ›"}</span>
        </button>
      ))}
      {waiting.map((t) => (
        <div key={t.location_id} data-send-awaiting style={{ ...box, border: "1px solid rgba(245,158,11,0.4)", background: "rgba(245,158,11,0.08)" }}>
          ⏳ {t.location_name} · {t.quantity}{unit} — {en ? "waiting for the boss's approval; the transfer is made once approved."
                                                    : "en attente de l'accord du patron ; le transfert sera créé après accord."}
        </div>
      ))}
      {failed.map((t) => (
        <div key={t.location_id} data-send-failed style={{ ...box, border: "1px solid rgba(248,113,113,0.4)", background: "rgba(248,113,113,0.1)", color: "#f87171" }}>
          ✕ {t.location_name} · {t.quantity}{unit} — {en ? t.message_en : t.message_fr}
        </div>
      ))}
    </div>
  );
}

// GOODS-BUFFER: what sits in the buffer now + the returns on their way back to it.
function BufferStockTab({ en, lang, fmt, access, locList }) {
  const navigate = useNavigate();
  const buf = access?.buffer_location;
  const stockQ = useQuery({
    queryKey: ["goods-buffer-stock"],
    queryFn: () => api.get("/goods-buffer/stock").then(r => r.data?.data || null),
    refetchInterval: 30000,
  });
  const incomingQ = useQuery({
    queryKey: ["transfers", "to-buffer", buf?.id],
    queryFn: () => api.get(`/transfers?to_location=${buf.id}&status=pending,in_transit`).then(toArr),
    enabled: !!buf?.id,
  });
  // TRANSFER RESERVATION: units already on a pending transfer out of the buffer (a Send to, say)
  // are not free to transfer again — each line says "In stock X · assigned Y · available Z".
  const reserved = useReservedAt(buf?.id);
  const d = stockQ.data || {};
  const items = (d.items || []).filter(it => num(it.quantity) > 0);

  // INCOMING RETURNS (Peter 2026-12-04). Who may receive into the buffer = the owner and
  // buffer_access holders (the server's rule; can_release is that same hasBufferAccess). The
  // server's own incoming list says WHICH returns this person may count right now (in transit, or
  // held lines sent back for a recount) — the button follows it, never a guess made here.
  const user = useAuthStore(s => s.user);
  const qc = useQueryClient();
  const isOwner = user?.role === "owner";
  const canReceive = !!access?.can_release;
  const receivableQ = useQuery({
    queryKey: ["goods-buffer-receivable", buf?.id],
    queryFn: () => api.get("/transfers/incoming").then(toArr),
    enabled: !!buf?.id && canReceive,
    refetchInterval: 30000,
  });
  const receivable = (receivableQ.data || []).filter(t => t.to_location === buf?.id);
  const receivableIds = new Set(receivable.map(t => t.id));
  // Second-person rule, mirrored from confirm-receipt: a non-owner who SENT the return may not
  // receive it while the org requires a second person (the owner is always exempt).
  const { data: settingsData } = useOfflineCachedQuery({
    queryKey: ["org-settings"], queryFn: () => api.get("/settings").then(r => r.data), staleTime: 60000,
  });
  const requireSecond = settingsData?.data?.transfer_require_second_person !== false;
  const sentByMe = (t) => !isOwner && requireSecond && !!t.dispatched_by && t.dispatched_by === user?.id;
  // Held lines sent back for a RECOUNT are "completed" transfers — not in the pending/in-transit
  // list above, so they are added from the receivable list.
  const listed = incomingQ.data || [];
  const recounts = receivable.filter(t => t.recount && !listed.some(x => x.id === t.id));
  const incoming = [...listed, ...recounts];
  const [cancelFor, setCancelFor] = useState(null);
  const afterReturnChange = () => {
    qc.invalidateQueries({ queryKey: ["transfers", "to-buffer"] });
    qc.invalidateQueries({ queryKey: ["goods-buffer-receivable"] });
    qc.invalidateQueries({ queryKey: ["goods-buffer-returns-count"] });
    qc.invalidateQueries({ queryKey: ["transfers-incoming"] });
  };
  const nearest = (it) => (it.expiry || []).filter(e => e.expiry_date).sort((a, b) => String(a.expiry_date).localeCompare(String(b.expiry_date)))[0] || null;
  const fromName = (tr) => transferEndLabel(tr, "from", locList, lang) || (en ? "External" : "Externe"); // WAREHOUSE MODE: names a hidden shop too
  const STATUS = { pending: en ? "Waiting to be sent" : "En attente d'envoi", in_transit: en ? "On its way" : "En route" };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <strong>{en ? `In the ${locationLabel(buf, lang)} now` : `En ${locationLabel(buf, lang)} maintenant`}</strong>
        {access?.can_move_buffer && items.length > 0 && (
          <button className="btn btn-primary" onClick={() => navigate("/transfers?from=" + buf.id)}>🚚 {en ? "Transfer" : "Transférer"}</button>
        )}
      </div>
      {stockQ.isLoading ? (
        <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{en ? "Loading…" : "Chargement…"}</div>
      ) : stockQ.isError ? (
        <div style={{ padding: 20, textAlign: "center", color: "#f87171" }}>{en ? "Could not load." : "Échec du chargement."}</div>
      ) : items.length === 0 ? (
        <div style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{en ? "Nothing in the Goods Buffer." : "Rien en zone tampon."}</div>
      ) : (
        <div className="card" style={{ padding: 0, marginBottom: 14 }}>
          {items.map((it, i) => {
            const e = nearest(it);
            return (
              <div key={it.product_id} style={{ padding: "10px 13px", borderTop: i === 0 ? "none" : "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{(en && it.name_en) || it.name}</div>
                  <AvailabilityLine a={availabilityOf(it.quantity, reserved, it.product_id)} en={en} />
                  {e && <div style={{ fontSize: 11.5, color: e.bucket === "expired" || e.bucket === "d30" ? "#f87171" : "var(--text-muted)" }}>
                    {en ? "Expires" : "Expire le"} {new Date(e.expiry_date).toLocaleDateString(en ? "en-GB" : "fr-FR", { day: "numeric", month: "short", year: "numeric" })}
                  </div>}
                </div>
                <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <div style={{ fontWeight: 800 }}>{num(it.quantity)} {it.unit || ""}</div>
                  {d.can_see_value && it.value != null && <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{fmt(it.value)}</div>}
                </div>
              </div>
            );
          })}
          {d.can_see_value && d.total_value != null && (
            <div style={{ padding: "10px 13px", borderTop: "2px solid var(--border)", display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
              <span>{en ? "Value at cost" : "Valeur au coût"}</span><span>{fmt(d.total_value)}</span>
            </div>
          )}
        </div>
      )}

      <strong style={{ display: "block", margin: "6px 0 8px" }}>{en ? "Incoming returns" : "Retours en route"}</strong>
      {incoming.length === 0 ? (
        <div style={{ padding: 14, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>{en ? "No returns on the way." : "Aucun retour en route."}</div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          {incoming.map((t, i) => {
            const mine = sentByMe(t);
            const canCount = !mine && receivableIds.has(t.id);
            const canCancel = isOwner && t.status === "in_transit" && !!t.return_of_transfer_id;
            return (
              <div key={t.id} data-return-row={t.transfer_number}
                style={{ padding: "10px 13px", borderTop: i === 0 ? "none" : "1px solid var(--border)" }}>
                <button onClick={() => navigate(`/transfers?tr=${t.id}`)}
                  style={{ display: "flex", width: "100%", justifyContent: "space-between", gap: 8, padding: 0, border: "none", background: "transparent", color: "inherit", cursor: "pointer", textAlign: "left", font: "inherit" }}>
                  <span><strong>{t.transfer_number}</strong> · {en ? "from" : "de"} {fromName(t)}</span>
                  <span style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                    {t.recount ? (en ? "To recount" : "À recompter") : (STATUS[t.status] || t.status)}
                  </span>
                </button>
                {mine && (
                  <div data-return-sent-by-me style={{ fontSize: 12.5, color: "#fbbf24", marginTop: 6 }}>
                    {en ? `Sent by ${t.dispatched_by_name || user?.full_name || "you"} — another manager must receive it`
                        : `Envoyé par ${t.dispatched_by_name || user?.full_name || "vous"} — un autre responsable doit réceptionner`}
                  </div>
                )}
                {(canCount || canCancel) && (
                  <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    {canCount && (
                      <button data-return-count className="btn btn-primary btn-sm" style={{ flex: "1 1 160px" }}
                        onClick={() => navigate(`/transfers?count=${t.id}`)}>
                        📦 {t.recount ? (en ? "Recount" : "Recompter") : (en ? "Count & receive" : "Compter & réceptionner")}
                      </button>
                    )}
                    {canCancel && (
                      <button data-return-cancel className="btn btn-secondary btn-sm" style={{ flex: "1 1 140px", color: "#f87171" }}
                        onClick={() => setCancelFor(t)}>
                        {en ? "Cancel return" : "Annuler le retour"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {cancelFor && (
        <CancelReturnModal t={cancelFor} en={en} fromLabel={fromName(cancelFor)}
          onClose={() => setCancelFor(null)}
          onDone={() => { setCancelFor(null); afterReturnChange(); }} />
      )}
    </div>
  );
}

// ── INCOMING RETURNS: owner cancels a return stuck in transit ───
// Reason (≥ 5 characters, the server's rule) → a confirm step that says what happens: the
// status changes, NO stock moves (the source was never debited), so the goods are counted
// nowhere until a stock adjustment puts them where they really are. Logged by the server.
const CANCEL_MIN = 5;
export function CancelReturnModal({ t, en, fromLabel, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [step, setStep] = useState(1); // 1 = reason, 2 = confirm
  const r = reason.trim();
  const mut = useMutation({
    mutationFn: () => api.patch(`/transfers/${t.id}/cancel`, { reason: r }).then(x => x.data),
    onSuccess: () => { toast.success(en ? "Return cancelled" : "Retour annulé"); onDone(); },
    onError: (e) => { toast.error(errMsg(e, en)); setStep(1); },
  });
  return (
    <div className="modal-overlay" onClick={mut.isPending ? undefined : onClose}>
      <div className="modal" data-cancel-return-modal onClick={e => e.stopPropagation()}>
        <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>
          {en ? `Cancel return ${t.transfer_number}` : `Annuler le retour ${t.transfer_number}`}
        </div>
        {step === 1 ? (<>
          <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 12 }}>
            {en ? `This return from ${fromLabel} is still on its way. Say why you are cancelling it.`
                : `Ce retour de ${fromLabel} est toujours en route. Indiquez pourquoi vous l'annulez.`}
          </div>
          <div className="form-group">
            <label className="label">{en ? "Reason (required)" : "Raison (obligatoire)"}</label>
            <input className="input" data-cancel-reason value={reason} onChange={e => setReason(e.target.value)} autoFocus
              placeholder={en ? "e.g. the goods never left the shop" : "ex. la marchandise n'a jamais quitté la boutique"} />
            <div style={{ fontSize: 11.5, marginTop: 4, color: r.length >= CANCEL_MIN ? "var(--text-muted)" : "#fbbf24" }}>
              {en ? `At least ${CANCEL_MIN} characters (${r.length}/${CANCEL_MIN})` : `Au moins ${CANCEL_MIN} caractères (${r.length}/${CANCEL_MIN})`}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>{en ? "Back" : "Retour"}</button>
            <button className="btn btn-primary" data-cancel-next style={{ flex: 2 }} disabled={r.length < CANCEL_MIN} onClick={() => setStep(2)}>
              {en ? "Continue" : "Continuer"}
            </button>
          </div>
        </>) : (<>
          <div data-cancel-confirm style={{ fontSize: 13, color: "var(--text-secondary)", margin: "6px 0 12px", lineHeight: 1.45 }}>
            {en ? <>Cancel this return? <strong>No stock will move.</strong> The goods were never taken out of {fromLabel}, so after this they are counted nowhere. If they really are somewhere, correct it with a stock adjustment there.</>
                : <>Annuler ce retour ? <strong>Aucun stock ne bougera.</strong> La marchandise n'a jamais été retirée de {fromLabel} ; après ceci, elle n'est comptée nulle part. Si elle est réellement quelque part, corrigez avec un ajustement de stock à cet endroit.</>}
            <div style={{ marginTop: 8, fontSize: 12.5 }}>{en ? "Reason:" : "Raison :"} « {r} »</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-secondary" style={{ flex: 1 }} disabled={mut.isPending} onClick={() => setStep(1)}>{en ? "Back" : "Retour"}</button>
            <button className="btn btn-primary" data-cancel-yes style={{ flex: 2, background: "#dc2626", borderColor: "#dc2626" }} disabled={mut.isPending} onClick={() => mut.mutate()}>
              {mut.isPending ? "…" : (en ? "Yes, cancel the return" : "Oui, annuler le retour")}
            </button>
          </div>
        </>)}
      </div>
    </div>
  );
}

function PriceInput({ label, value, onChange, sym }) {
  return (
    <div className="form-group" style={{ margin: 0 }}>
      <label className="label" style={{ fontSize: 11.5 }}>{label}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <input className="input" type="number" inputMode="decimal" min="0" value={value} onChange={e => onChange(e.target.value)} placeholder="0" />
        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{sym}</span>
      </div>
    </div>
  );
}

// ── D. CLOSE REMAINDER (privileged), reason required ────────────
function CloseModal({ row, en, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const mut = useMutation({
    mutationFn: () => api.post(`/goods-buffer/${row.buffer_id}/close`, { reason: reason.trim() }).then(r => r.data),
    onSuccess: () => { toast.success(en ? "Closed" : "Clôturé"); onDone(); },
    onError: (e) => toast.error(errMsg(e, en)),
  });
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 4 }}>{en ? "Close remainder" : "Clôturer le reste"}</div>
        <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 12 }}>
          {row.product_label} — {num(row.qty_remaining)} {en ? "will be dropped (not added to stock)." : "seront abandonnés (non ajoutés au stock)."}
        </div>
        <div className="form-group">
          <label className="label">{en ? "Reason (required)" : "Raison (obligatoire)"}</label>
          <input className="input" value={reason} onChange={e => setReason(e.target.value)}
            placeholder={en ? "e.g. never delivered, wrong entry" : "ex. jamais livré, erreur de saisie"} autoFocus />
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>{en ? "Cancel" : "Annuler"}</button>
          <button className="btn btn-primary" style={{ flex: 2 }} disabled={mut.isPending || !reason.trim()} onClick={() => mut.mutate()}>
            {mut.isPending ? "…" : (en ? "Close" : "Clôturer")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Edit own pending line (adjust) ──────────────────────────────
export function EditModal({ row, en, locList, bufferMode, onClose, onDone }) {   // exported for scripts/goods-buffer-landing-check.mjs
  const [qty, setQty] = useState(String(num(row.qty_received)));
  const [note, setNote] = useState("");
  const [supplier, setSupplier] = useState("");
  const [loc, setLoc] = useState(row.landed_location_id || "");
  const [name, setName] = useState(row.is_new_product ? row.product_label : "");
  const [reason, setReason] = useState("");
  const mut = useMutation({
    mutationFn: () => api.post(`/goods-buffer/${row.buffer_id}/adjust`, {
      new_qty: num(qty), reason: reason.trim() || "edit",
      new_note: note.trim() || null, new_supplier_name: supplier.trim() || null,
      new_location_id: bufferMode ? null : (loc || null), new_product_name: (row.is_new_product && name.trim()) ? name.trim() : null,
    }).then(r => r.data),
    onSuccess: () => { toast.success(en ? "Saved" : "Enregistré"); onDone(); },
    onError: (e) => toast.error(errMsg(e, en)),
  });
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 10 }}>{en ? "Edit entry" : "Modifier l'entrée"}</div>
        {row.is_new_product && (
          <div className="form-group"><label className="label">{en ? "Product name" : "Nom du produit"}</label>
            <input className="input" value={name} onChange={e => setName(e.target.value)} /></div>
        )}
        <div className="form-group"><label className="label">{en ? "Quantity" : "Quantité"}</label>
          <input className="input" type="number" inputMode="numeric" min="0" value={qty} onChange={e => setQty(e.target.value)} /></div>
        {!bufferMode && (   /* GOODS-BUFFER: in buffer mode the landing place never changes */
          <div className="form-group"><label className="label">{en ? "Location" : "Site"}</label>
            <select className="input" value={loc} onChange={e => setLoc(e.target.value)}>
              <option value="">{en ? "—" : "—"}</option>
              {locList.map(l => <option key={l.id} value={l.id}>{locationLabel(l, en ? "en" : "fr")}</option>)}
            </select></div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <input className="input" style={{ flex: 1 }} value={supplier} onChange={e => setSupplier(e.target.value)} placeholder={en ? "Supplier" : "Fournisseur"} />
          <input className="input" style={{ flex: 1 }} value={note} onChange={e => setNote(e.target.value)} placeholder={en ? "Note" : "Note"} />
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>{en ? "Cancel" : "Annuler"}</button>
          <button className="btn btn-primary" style={{ flex: 2 }} disabled={mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? "…" : (en ? "Save" : "Enregistrer")}
          </button>
        </div>
      </div>
    </div>
  );
}
