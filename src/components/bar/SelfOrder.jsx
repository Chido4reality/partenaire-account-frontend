// SELF-ORDER (JOB 3 PHASE 4a, Peter 2026-11-29; plan be-orange docs/JOB3_PHASE4_PLAN_self_order.md) — the STAFF side.
//   GuestStrip      — on a table card when a guest phone holds the table: "📱 Guest at this table since 20:14" + End visit
//                     (POST /bar/guest-visits/:id/end). Ending a visit stops the PHONE only — the tab stays for staff.
//   SelfOrderSetup  — owner / manager, per branch, OFF by default: on/off · Staff approval / Auto-send · "Are you still
//                     there?" after N min, answer within M min (30 / 5) · New codes (every printed QR stops working, open
//                     visits end) · the QR sheet to print (one QR per table: …/order/<code>?t=<table id>).
// The QR images are made in the browser (the "qrcode" package the receipts already use) — nothing is sent anywhere.
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import api from "../../utils/api";
import { SHOP_TZ } from "../../utils/shopTime";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const btn = { padding: "8px 14px", borderRadius: 10, border: "1.5px solid rgba(148,163,184,.4)", background: "transparent", color: "inherit", cursor: "pointer", fontWeight: 600 };
const errText = (lang, e) => {
  const d = e?.response?.data;
  if (d) return (lang === "en" ? d.message_en : d.message_fr) || d.message || L(lang, "Refused.", "Refusé.");
  return L(lang, "No connection — try again.", "Pas de connexion — réessayez.");
};
const hhmm = (lang, iso) => { try { return new Date(iso).toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ }); } catch { return ""; } };
export const guestOrderUrl = (code, tableId) => `${window.location.origin}/order/${code}${tableId ? `?t=${tableId}` : ""}`;

export function GuestStrip({ lang, guest, onEnded }) {
  const qc = useQueryClient();
  const [err, setErr] = useState(null);
  const end = useMutation({
    mutationFn: () => api.post(`/bar/guest-visits/${guest.visit_id}/end`, {}).then((r) => r.data?.data),
    onSuccess: () => { setErr(null); qc.invalidateQueries({ queryKey: ["bar-floor"] }); if (onEnded) onEnded(); },
    onError: (e) => setErr(errText(lang, e)),
  });
  if (!guest) return null;
  return (
    <div className="bar-guest-strip" data-visit={guest.visit_id} role="status"
      style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 10px", borderRadius: 10, border: "1.5px dashed #2563eb", background: "#eff6ff", color: "#1e3a8a", fontSize: 14 }}>
      <span>📱 {L(lang, "A guest phone holds this table", "Un téléphone client tient cette table")} · {L(lang, "since", "depuis")} {hhmm(lang, guest.since)}{guest.source === "pad" ? " · pad" : ""}</span>
      <button type="button" className="bar-guest-end bar-cbtn" disabled={end.isPending} style={{ marginLeft: "auto", minHeight: 36 }}
        onClick={() => { if (window.confirm(L(lang, "End this guest visit? Their phone stops ordering; the tab stays open for you.", "Terminer la visite du client ? Son téléphone ne peut plus commander ; la note reste ouverte pour vous."))) end.mutate(); }}>
        {end.isPending ? "⏳" : L(lang, "End visit", "Terminer la visite")}</button>
      {err && <span role="alert" style={{ color: "#b91c1c", width: "100%" }}>{err}</span>}
    </div>
  );
}

function QrSheet({ lang, code, tables, onClose }) {
  const [imgs, setImgs] = useState({});
  useEffect(() => {
    let live = true;
    Promise.all(tables.map((t) => QRCode.toDataURL(guestOrderUrl(code, t.id), { margin: 1, width: 220 }).then((u) => [t.id, u])))
      .then((pairs) => { if (live) setImgs(Object.fromEntries(pairs)); }).catch(() => {});
    return () => { live = false; };
  }, [code, tables]);
  return (
    <div className="bar-qr-sheet" style={{ position: "fixed", inset: 0, zIndex: 1300, background: "#fff", color: "#111", overflowY: "auto", padding: 16 }}>
      <style>{`@media print{.bar-qr-noprint{display:none!important}} .bar-qr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px}
        .bar-qr-card{border:1px dashed #999;border-radius:10px;padding:10px;text-align:center;break-inside:avoid}`}</style>
      <div className="bar-qr-noprint" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button type="button" style={{ ...btn, color: "#111" }} onClick={() => window.print()}>🖨 {L(lang, "Print", "Imprimer")}</button>
        <button type="button" style={{ ...btn, color: "#111" }} onClick={onClose}>{L(lang, "Close", "Fermer")}</button>
      </div>
      <div className="bar-qr-grid">
        {tables.map((t) => (
          <div key={t.id} className="bar-qr-card" data-qr-table={t.label}>
            <div style={{ fontWeight: 800, fontSize: 20 }}>{t.is_vip ? "👑 " : ""}{t.label}</div>
            {imgs[t.id] ? <img src={imgs[t.id]} alt={`QR ${t.label}`} width={180} height={180} /> : <div style={{ height: 180 }} />}
            <div style={{ fontSize: 13 }}>Scannez pour commander · Scan to order</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SelfOrderSetup({ lang, barId, tables = [] }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(null);
  const [sheet, setSheet] = useState(false);
  const q = useQuery({ queryKey: ["bar-self-order", barId], enabled: !!barId, retry: 0,
    queryFn: () => api.get(`/bar/${barId}/self-order`).then((r) => r.data?.data) });
  const [idle, setIdle] = useState(""), [conf, setConf] = useState("");
  useEffect(() => { if (q.data) { setIdle(String(q.data.idle_min)); setConf(String(q.data.confirm_min)); } }, [q.data]);
  const save = useMutation({
    mutationFn: ({ path, body, method }) => (method === "post" ? api.post(path, body) : api.patch(path, body)).then((r) => r.data?.data),
    onSuccess: (d, v) => { qc.setQueryData(["bar-self-order", barId], d); qc.invalidateQueries({ queryKey: ["bar-floor"] }); setNote({ ok: true, text: v.okText }); },
    onError: (e) => setNote({ ok: false, text: errText(lang, e) }),
  });
  if (q.isLoading) return null;
  if (q.isError) {
    const c = q.error?.response?.data?.code;
    return <div className="bar-self-order" data-ready="0" style={{ fontSize: 13, opacity: 0.75 }}>{c === "self_order_not_ready"
      ? L(lang, "Self-order (QR) is not switched on on this server yet.", "La commande par QR n'est pas encore activée sur ce serveur.")
      : errText(lang, q.error)}</div>;
  }
  const s = q.data;
  const P = `/bar/${barId}/self-order`;
  const busy = save.isPending;
  return (
    <div className="bar-self-order" data-ready="1" data-enabled={s.enabled ? "1" : "0"} data-mode={s.mode}
      style={{ display: "grid", gap: 8, paddingTop: 8, borderTop: "1px solid rgba(148,163,184,.25)" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <b>📱 {L(lang, "Guests order by QR", "Commande des clients par QR")}</b>
        <button type="button" id="so-enabled" aria-pressed={s.enabled} disabled={busy} style={{ ...btn, ...(s.enabled ? { borderColor: "#22c55e", color: "#86efac" } : {}) }}
          onClick={() => save.mutate({ path: P, body: { enabled: !s.enabled }, okText: s.enabled ? L(lang, "Self-order is OFF. Open guest visits ended.", "Commande par QR désactivée. Les visites en cours sont terminées.") : L(lang, "Self-order is ON.", "Commande par QR activée.") })}>
          {s.enabled ? L(lang, "ON — switch off", "ACTIVÉE — désactiver") : L(lang, "OFF — switch on", "DÉSACTIVÉE — activer")}</button>
      </div>
      <div role="radiogroup" aria-label={L(lang, "Guest orders", "Commandes des clients")} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 14 }}>
        {[["approve", L(lang, "Staff approve each order", "Le personnel accepte chaque commande")], ["auto", L(lang, "Send straight to the bar", "Envoyer directement au bar")]].map(([m, t]) => (
          <button key={m} type="button" role="radio" aria-checked={s.mode === m} data-mode={m} disabled={busy}
            style={{ ...btn, fontSize: 13, padding: "6px 10px", ...(s.mode === m ? { borderColor: "#60a5fa", color: "#bfdbfe", background: "rgba(37,99,235,.18)" } : {}) }}
            onClick={() => s.mode !== m && save.mutate({ path: P, body: { mode: m }, okText: L(lang, "Saved.", "Enregistré.") })}>{t}</button>))}
      </div>
      <form style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 14 }}
        onSubmit={(e) => { e.preventDefault(); save.mutate({ path: P, body: { idle_min: Number(idle), confirm_min: Number(conf) }, okText: L(lang, "Saved.", "Enregistré.") }); }}>
        <label>{L(lang, "Ask “Are you still there?” after", "Demander « Êtes-vous toujours là ? » après")}{" "}
          <input id="so-idle" type="number" min={5} max={240} step={1} required value={idle} onChange={(e) => setIdle(e.target.value)} style={{ width: 64, padding: 6, borderRadius: 8 }} /> min</label>
        <label>{L(lang, "end the visit if no answer within", "terminer la visite sans réponse en")}{" "}
          <input id="so-confirm" type="number" min={1} max={30} step={1} required value={conf} onChange={(e) => setConf(e.target.value)} style={{ width: 56, padding: 6, borderRadius: 8 }} /> min</label>
        <button type="submit" style={{ ...btn, fontSize: 13, padding: "6px 10px" }} disabled={busy || (String(s.idle_min) === idle && String(s.confirm_min) === conf)}>{L(lang, "Save", "Enregistrer")}</button>
      </form>
      <div style={{ fontSize: 12, opacity: 0.7 }}>{L(lang, "A visit ends: when the bill is paid, when staff tap “End visit”, or with no answer. The tab stays open for you.",
        "Une visite se termine : quand l'addition est payée, quand le personnel touche « Terminer la visite », ou sans réponse. La note reste ouverte pour vous.")}</div>
      {s.code && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" id="so-qr-sheet" style={btn} disabled={!tables.length} onClick={() => setSheet(true)}>🖨 {L(lang, "Print the table QR codes", "Imprimer les QR des tables")}</button>
          <button type="button" id="so-new-code" style={btn} disabled={busy}
            onClick={() => { if (window.confirm(L(lang, "Make new codes? Every printed QR stops working and open guest visits end.", "Créer de nouveaux codes ? Tous les QR imprimés cessent de marcher et les visites en cours se terminent.")))
              save.mutate({ path: `${P}/new-code`, method: "post", body: {}, okText: L(lang, "New codes made — print the QR codes again.", "Nouveaux codes créés — réimprimez les QR.") }); }}>
            ♻ {L(lang, "New codes", "Nouveaux codes")}</button>
        </div>
      )}
      {note && <div role="status" style={{ fontSize: 13, color: note.ok ? "#86efac" : "#fca5a5" }}>{note.text}</div>}
      {sheet && s.code && <QrSheet lang={lang} code={s.code} tables={tables} onClose={() => setSheet(false)} />}
    </div>
  );
}
