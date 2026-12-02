// TABLE PADS — JOB 3 PHASE 4c (Peter 2026-12-01; server: routes/bar.js "TABLE PADS", migration 20261206a).
// A pad = a device fixed at ONE table that shows the guest page (/order/pad). Only an OWNER or MANAGER makes one
// ("Use this device as a pad") or stops one ("Stop pad mode" = revoke on the server). The device keeps the pad key in
// localStorage (PAD_STORAGE_KEY) — kept across a staff logout (utils/authReset.js), so logging out on a pad goes back
// to the guest screen. The key is shown to nobody: it goes from the server answer straight into this device's storage.
//   PadBanner — Bar Mode on a pad device: "This device is the pad for T2" + Back to the pad (logs out) + Stop pad mode
//               (owner / manager only)
//   PadsPanel — Set up tables (owner / manager): the branch's pads (table, made by, last seen, Stop) + make THIS device a pad
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../../utils/api";
import { PAD_STORAGE_KEY } from "../../utils/authReset";
import { signOut } from "../../utils/appLock";
import { SHOP_TZ } from "../../utils/shopTime";   // "last used" in shop time (phase1-display check 7)

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const errText = (lang, e) => { const d = e?.response?.data; return (d && ((lang === "en" ? d.message_en : d.message_fr) || d.message)) || L(lang, "No connection — try again.", "Pas de connexion — réessayez."); };
const btn = { minHeight: 40, padding: "8px 14px", borderRadius: 10, border: "1.5px solid rgba(148,163,184,.4)", background: "transparent", color: "inherit", cursor: "pointer", fontWeight: 700 };

export function readPad() {
  try { const v = JSON.parse(localStorage.getItem(PAD_STORAGE_KEY) || "null"); return v && typeof v.key === "string" && v.key.length >= 30 ? v : null; } catch { return null; }
}
const writePad = (v) => { try { localStorage.setItem(PAD_STORAGE_KEY, JSON.stringify(v)); return true; } catch { return false; } };
const clearPad = () => { try { localStorage.removeItem(PAD_STORAGE_KEY); } catch { /* blocked storage */ } };
const toPad = (qc) => signOut(qc, { reason: "switch" });   // the normal logout; authReset keeps the pad key and opens /order/pad

export function PadBanner({ lang, canSetup }) {
  const qc = useQueryClient();
  const [pad, setPad] = useState(() => readPad());
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!pad) return note ? <div className="bar-msg" role="status" style={{ borderColor: "#22c55e", color: "#86efac" }}>{note}</div> : null;
  const stop = async () => {
    setBusy(true); setNote(null);
    try {
      await api.post(`/bar/pads/${pad.id}/revoke`, {});
      clearPad(); setPad(null); setNote(L(lang, "Pad mode stopped — this device is a normal device again.", "Mode tablette arrêté — cet appareil est de nouveau un appareil normal."));
    } catch (e) {
      if (e?.response?.status === 404) { clearPad(); setPad(null); setNote(L(lang, "This pad was already stopped.", "Cette tablette était déjà arrêtée.")); }
      else setNote(errText(lang, e));
    } finally { setBusy(false); }
  };
  return (
    <div className="bar-msg bar-pad-banner" role="status" data-pad={pad.id} style={{ borderColor: "#C9A24B", color: "#f5e6c4", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <span style={{ flex: "1 1 200px" }}>📟 {L(lang, `This device is the table pad for ${pad.table || "a table"}. Logging out goes back to the pad.`,
        `Cet appareil est la tablette de la table ${pad.table || "?"}. La déconnexion revient à la tablette.`)}</span>
      <button type="button" id="pad-back" style={btn} disabled={busy} onClick={() => toPad(qc)}>{L(lang, "Back to the pad", "Retour à la tablette")}</button>
      {canSetup && <button type="button" id="pad-stop" style={{ ...btn, borderColor: "#ef4444" }} disabled={busy}
        onClick={() => { if (window.confirm(L(lang, "Stop pad mode on this device? Guests can no longer order from it.", "Arrêter le mode tablette sur cet appareil ? Les clients ne pourront plus commander dessus."))) stop(); }}>
        {L(lang, "Stop pad mode", "Arrêter le mode tablette")}</button>}
      {note && <span style={{ flexBasis: "100%", color: "#fca5a5" }}>{note}</span>}
    </div>
  );
}

export function PadsPanel({ lang, barId, tables }) {
  const qc = useQueryClient();
  const [tableId, setTableId] = useState("");
  const [made, setMade] = useState(null);   // { table } — this device just became a pad
  const [note, setNote] = useState(null);   // { ok, text }
  const [busy, setBusy] = useState(false);
  const here = readPad();
  const padsQ = useQuery({ queryKey: ["bar-pads", barId], enabled: !!barId, retry: false,
    queryFn: () => api.get(`/bar/${barId}/pads`).then((r) => r.data?.data?.pads || []) });
  const notReady = padsQ.isError && ["pads_not_ready", "self_order_not_ready"].includes(padsQ.error?.response?.data?.code);
  const reload = () => qc.invalidateQueries({ queryKey: ["bar-pads", barId] });
  const make = async () => {
    if (!tableId) return;
    setBusy(true); setNote(null);
    try {
      const d = (await api.post(`/bar/${barId}/pads`, { table_id: tableId })).data?.data;
      if (!d?.key || !writePad({ key: d.key, id: d.id, table: d.table?.label || null, branch_id: barId })) {
        // the key could not be kept on this device → stop the pad again at once (no orphan pad on the server)
        if (d?.id) await api.post(`/bar/pads/${d.id}/revoke`, {}).catch(() => {});
        setNote({ ok: false, text: L(lang, "This device cannot keep the pad (storage blocked). Nothing was set up.", "Cet appareil ne peut pas garder la tablette (stockage bloqué). Rien n'a été configuré.") });
      } else setMade({ table: d.table?.label || "" });
      reload();
    } catch (e) { setNote({ ok: false, text: errText(lang, e) }); }
    finally { setBusy(false); }
  };
  const revoke = async (p) => {
    if (!window.confirm(L(lang, `Stop the pad at ${p.table?.label || "this table"}? Guests can no longer order from it.`, `Arrêter la tablette de ${p.table?.label || "cette table"} ? Les clients ne pourront plus commander dessus.`))) return;
    setBusy(true); setNote(null);
    try {
      await api.post(`/bar/pads/${p.id}/revoke`, {});
      if (here && here.id === p.id) clearPad();
      setNote({ ok: true, text: L(lang, "Pad stopped.", "Tablette arrêtée.") }); reload();
    } catch (e) { setNote({ ok: false, text: errText(lang, e) }); }
    finally { setBusy(false); }
  };
  const pads = padsQ.data || [];
  const free = (tables || []).filter((t) => t.is_active !== false);
  return (
    <div className="bar-pads" data-ready={notReady ? "0" : "1"} style={{ display: "grid", gap: 8, marginTop: 14, paddingTop: 12, borderTop: "1px solid rgba(148,163,184,.25)" }}>
      <strong>📟 {L(lang, "Table pads", "Tablettes de table")}</strong>
      <span style={{ fontSize: 13, opacity: 0.75 }}>{L(lang, "A pad is a device left at one table: guests order on it like on their phone. Only an owner or a manager can make or stop a pad.",
        "Une tablette est un appareil laissé à une table : les clients y commandent comme sur leur téléphone. Seul un propriétaire ou un gérant peut en créer ou en arrêter une.")}</span>
      {notReady && <span style={{ fontSize: 14 }}>{L(lang, "Table pads are not switched on on this server yet.", "Les tablettes de table ne sont pas encore activées sur ce serveur.")}</span>}
      {!notReady && pads.map((p) => (
        <div key={p.id} className="bar-pad-row" data-pad={p.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span style={{ flex: "1 1 180px" }}><b>{p.table?.label || "?"}</b>{here && here.id === p.id ? ` · ${L(lang, "this device", "cet appareil")}` : ""}
            <span style={{ fontSize: 12, opacity: 0.7 }}> · {L(lang, "made by", "créée par")} {p.created_by_name || "?"}{p.last_seen_at ? ` · ${L(lang, "last used", "utilisée")} ${new Date(p.last_seen_at).toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ })}` : ""}</span></span>
          <button type="button" className="bar-pad-stop" style={btn} disabled={busy} onClick={() => revoke(p)}>{L(lang, "Stop", "Arrêter")}</button>
        </div>
      ))}
      {!notReady && !pads.length && !padsQ.isLoading && <span style={{ fontSize: 14, opacity: 0.7 }}>{L(lang, "No pad yet.", "Pas encore de tablette.")}</span>}
      {!notReady && !here && !made && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <select id="pad-table" value={tableId} onChange={(e) => setTableId(e.target.value)} aria-label={L(lang, "Table", "Table")}
            style={{ minHeight: 40, padding: 8, borderRadius: 10, background: "#0f1f3f", color: "#f8fafc", border: "1px solid rgba(148,163,184,.4)" }}>
            <option value="">{L(lang, "Choose a table…", "Choisir une table…")}</option>
            {free.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <button type="button" id="pad-make" style={btn} disabled={busy || !tableId} onClick={make}>{L(lang, "Use this device as a pad", "Utiliser cet appareil comme tablette")}</button>
        </div>
      )}
      {made && (
        <div className="bar-pad-made" role="status" style={{ display: "grid", gap: 8, padding: 10, borderRadius: 12, border: "1px solid #C9A24B" }}>
          <span>✓ {L(lang, `This device is now the pad for ${made.table}. Start it to hand it to the guests (you will be logged out).`,
            `Cet appareil est maintenant la tablette de ${made.table}. Démarrez-la pour la laisser aux clients (vous serez déconnecté).`)}</span>
          <button type="button" id="pad-start" className="bar-cmain" style={{ ...btn, background: "#C9A24B", color: "#17120a", border: "none" }} onClick={() => toPad(qc)}>
            {L(lang, "Start the pad", "Démarrer la tablette")}</button>
        </div>
      )}
      {note && <span role="status" style={{ fontSize: 14, color: note.ok ? "#86efac" : "#fca5a5" }}>{note.text}</span>}
    </div>
  );
}
