// SELF-ORDER (JOB 3 PHASE 4a, Peter 2026-11-29; plan be-orange docs/JOB3_PHASE4_PLAN_self_order.md) — the STAFF side.
//   GuestStrip      — on a table card when a guest phone holds the table: "📱 Guest at this table since 20:14" + "Stop phone
//                     orders" (was "End visit", Peter 2026-11-30; POST /bar/guest-visits/:id/end). Stops the PHONE only —
//                     the tab stays for staff ("The tab stays open — take payment as usual." under the button).
//   PauseToggle     — in the Orders popover (owner / manager / cashier of the branch): "Pause QR orders" / "Resume QR
//                     orders" (POST /bar/:loc/self-order/pause). Paused: guests keep the menu + their tab, cannot send.
//   SelfOrderSetup  — owner / manager, per branch, OFF by default: on/off · Staff approval / Auto-send · "Are you still
//                     there?" after N min, answer within M min (30 / 5) · New codes (every printed QR stops working, open
//                     visits end) · the QR sheet to print (one QR per table: …/order/<code>?t=<table id>).
// The QR images are made in the browser (the "qrcode" package the receipts already use) — nothing is sent anywhere.
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import api from "../../utils/api";
import { SHOP_TZ } from "../../utils/shopTime";
import { publicLink } from "../../utils/publicUrl";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const btn = { padding: "8px 14px", borderRadius: 10, border: "1.5px solid rgba(148,163,184,.4)", background: "transparent", color: "inherit", cursor: "pointer", fontWeight: 600 };
const errText = (lang, e) => {
  const d = e?.response?.data;
  if (d) return (lang === "en" ? d.message_en : d.message_fr) || d.message || L(lang, "Refused.", "Refusé.");
  return L(lang, "No connection — try again.", "Pas de connexion — réessayez.");
};
const hhmm = (lang, iso) => { try { return new Date(iso).toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ }); } catch { return ""; } };
// The PUBLIC site, fixed at build time — never this page's own address (https://localhost inside the Android app:
// QR codes printed from the tablet pointed there, Peter 2026-12-17). See utils/publicUrl.js.
export const guestOrderUrl = (code, tableId) => publicLink(`/order/${encodeURIComponent(code)}${tableId ? `?t=${encodeURIComponent(tableId)}` : ""}`);

const STOP_Q = (lang) => L(lang, "Stop phone orders for this table? The guest's phone can no longer order. The tab stays open — take payment as usual.",
  "Arrêter les commandes par téléphone pour cette table ? Le téléphone du client ne peut plus commander. La note reste ouverte — encaissez comme d'habitude.");
// "Also cancel 2 waiting orders?" — FIX LIST #1 (Peter 2026-11-30): default YES; unticked = they stay in Orders to accept
export const alsoCancelText = (lang, n) => (lang === "en" ? `Also cancel ${n} waiting order${n === 1 ? "" : "s"}?`
  : `Annuler aussi ${n} commande${n === 1 ? "" : "s"} en attente ?`);
export function GuestStrip({ lang, guest, onEnded }) {
  const qc = useQueryClient();
  const [err, setErr] = useState(null);
  const [asking, setAsking] = useState(false);     // the inline confirm (only when requests are waiting)
  const [cancelWaiting, setCancelWaiting] = useState(true);
  const end = useMutation({
    mutationFn: (body) => api.post(`/bar/guest-visits/${guest.visit_id}/end`, body).then((r) => r.data?.data),
    onSuccess: () => { setErr(null); setAsking(false); qc.invalidateQueries({ queryKey: ["bar-floor"] }); qc.invalidateQueries({ queryKey: ["bar-orders"] });
      qc.invalidateQueries({ queryKey: ["bar-orders-summary"] }); if (onEnded) onEnded(); },
    onError: (e) => setErr(errText(lang, e)),
  });
  if (!guest) return null;
  const waiting = Number(guest.waiting) || 0;
  const onStop = () => {
    if (waiting > 0) { setCancelWaiting(true); setAsking(true); return; }
    if (window.confirm(STOP_Q(lang))) end.mutate({});
  };
  return (
    <div className="bar-guest-strip" data-visit={guest.visit_id} role="status"
      style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 10px", borderRadius: 10, border: "1.5px dashed #2563eb", background: "#eff6ff", color: "#1e3a8a", fontSize: 14 }}>
      <span>📱 {L(lang, "A guest phone holds this table", "Un téléphone client tient cette table")} · {L(lang, "since", "depuis")} {hhmm(lang, guest.since)}{guest.source === "pad" ? " · pad" : ""}</span>
      <span style={{ marginLeft: "auto", display: "grid", justifyItems: "end", gap: 2 }}>
        <button type="button" className="bar-guest-end bar-cbtn" disabled={end.isPending} style={{ minHeight: 36 }}
          onClick={onStop}>
          {end.isPending ? "⏳" : L(lang, "Stop phone orders", "Arrêter les commandes par téléphone")}</button>
        <small className="bar-guest-end-note" style={{ fontSize: 12, opacity: 0.85 }}>{L(lang, "The tab stays open — take payment as usual.", "La note reste ouverte — encaissez comme d'habitude.")}</small>
      </span>
      {asking && (
        <div className="bar-guest-confirm" role="dialog" aria-label={L(lang, "Stop phone orders", "Arrêter les commandes par téléphone")}
          style={{ width: "100%", display: "grid", gap: 8, padding: 10, borderRadius: 10, background: "#fff", border: "1.5px solid #2563eb", color: "#13203a" }}>
          <div>{STOP_Q(lang)}</div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 700 }}>
            <input type="checkbox" className="bar-guest-cancel-waiting" checked={cancelWaiting} onChange={(e) => setCancelWaiting(e.target.checked)} style={{ width: 20, height: 20 }} />
            {alsoCancelText(lang, waiting)}</label>
          {!cancelWaiting && <div style={{ fontSize: 12, opacity: 0.8 }}>{L(lang, "They stay in Orders — you can still accept or decline them.", "Elles restent dans Commandes — vous pouvez encore les accepter ou les refuser.")}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="bar-guest-confirm-yes bar-cmain" disabled={end.isPending} style={{ minHeight: 40, whiteSpace: "normal" }}
              onClick={() => end.mutate({ cancel_waiting: cancelWaiting })}>{end.isPending ? "⏳" : L(lang, "Stop phone orders", "Arrêter les commandes par téléphone")}</button>
            <button type="button" className="bar-guest-confirm-back bar-cbtn" disabled={end.isPending} style={{ minHeight: 40 }} onClick={() => setAsking(false)}>{L(lang, "Back", "Retour")}</button>
          </div>
        </div>
      )}
      {err && <span role="alert" style={{ color: "#b91c1c", width: "100%" }}>{err}</span>}
    </div>
  );
}

// FIX LIST 2026-12-03 #1 — on a table card whose OPEN tab a phone was on but no phone holds now (floor `phones`):
//   stopped (staff / idle) → "📵 Phone orders stopped" + « Autoriser les téléphones » / "Allow phones again" (owner / manager /
//   cashier of the branch; POST /bar/tables/:id/allow-phones, audited): the NEXT phone that scans this table joins the tab,
//   once. Idle → the same phone can also continue by itself (said under the button).
//   allowed → "📱 Phones allowed — waiting for a phone" (nothing to tap; "Stop phone orders" on the next phone takes it back).
export const allowPhonesWord = (lang) => L(lang, "Allow phones again", "Autoriser les téléphones");
export function PhonesStrip({ lang, tableId, phones, onDone }) {
  const qc = useQueryClient();
  const [err, setErr] = useState(null);
  const allow = useMutation({
    mutationFn: () => api.post(`/bar/tables/${tableId}/allow-phones`, {}).then((r) => r.data?.data),
    onSuccess: () => { setErr(null); qc.invalidateQueries({ queryKey: ["bar-floor"] }); if (onDone) onDone(); },
    onError: (e) => setErr(errText(lang, e)),
  });
  if (!phones || (phones.state !== "stopped" && phones.state !== "allowed")) return null;
  const box = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 10px", borderRadius: 10, fontSize: 14 };
  if (phones.state === "allowed")
    return <div className="bar-phones-strip is-allowed" role="status" style={{ ...box, border: "1.5px dashed #16a34a", background: "#f0fdf4", color: "#14532d" }}>
      📱 {L(lang, "Phones allowed — the next phone that scans this table joins the tab.", "Téléphones autorisés — le prochain téléphone qui scanne cette table rejoint la note.")}</div>;
  return (
    <div className="bar-phones-strip" data-reason={phones.reason || ""} style={{ ...box, border: "1.5px dashed #64748b", background: "#f8fafc", color: "#1e293b" }}>
      <span>📵 {phones.reason === "idle" ? L(lang, "The guest phone went idle", "Le téléphone client est resté inactif")
        : L(lang, "Phone orders stopped for this table", "Commandes par téléphone arrêtées pour cette table")}</span>
      <span style={{ marginLeft: "auto", display: "grid", justifyItems: "end", gap: 2 }}>
        <button type="button" className="bar-allow-phones bar-cbtn" disabled={allow.isPending} style={{ minHeight: 36, whiteSpace: "normal" }} onClick={() => allow.mutate()}>
          {allow.isPending ? "⏳" : allowPhonesWord(lang)}</button>
        <small style={{ fontSize: 12, opacity: 0.85 }}>{phones.reason === "idle"
          ? L(lang, "The same phone can also continue by itself.", "Le même téléphone peut aussi reprendre tout seul.")
          : L(lang, "The next phone that scans this table joins its tab.", "Le prochain téléphone qui scanne cette table rejoint sa note.")}</small>
      </span>
      {err && <span role="alert" style={{ color: "#b91c1c", width: "100%" }}>{err}</span>}
    </div>
  );
}

function QrSheet({ lang, code, tables, business, branch, onClose }) {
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
            {(business || branch) && <div className="bar-qr-shop" style={{ fontWeight: 700, fontSize: 14, lineHeight: 1.25, overflowWrap: "anywhere" }}>{business}{business && branch ? " · " : ""}{branch}</div>}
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
    onSuccess: (d, v) => { qc.setQueryData(["bar-self-order", barId], (old) => ({ ...(old || {}), ...(d || {}) })); qc.invalidateQueries({ queryKey: ["bar-floor"] }); setNote({ ok: true, text: v.okText }); },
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
      <div style={{ fontSize: 12, opacity: 0.7 }}>{L(lang, "Phone orders stop: when the bill is paid, when staff tap “Stop phone orders”, or with no answer. The tab stays open for you.",
        "Les commandes par téléphone s'arrêtent : quand l'addition est payée, quand le personnel touche « Arrêter les commandes par téléphone », ou sans réponse. La note reste ouverte pour vous.")}</div>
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
      {sheet && s.code && <QrSheet lang={lang} code={s.code} tables={tables} business={s.business} branch={s.branch} onClose={() => setSheet(false)} />}
    </div>
  );
}

// "Pause QR orders" / "Resume QR orders" — shown in the Orders popover only while QR orders are ON at the branch (the
// server sends `self_order` then). The server enforces the pause (guests get 409 self_order_paused) and logs who + when.
export function PauseToggle({ lang, barId, so, isOnline }) {
  const qc = useQueryClient();
  const [err, setErr] = useState(null);
  const flip = useMutation({
    mutationFn: (paused) => {
      if (!isOnline) { const e = new Error("offline"); e.offline = true; throw e; }
      return api.post(`/bar/${barId}/self-order/pause`, { paused }).then((r) => r.data?.data);
    },
    onSuccess: () => { setErr(null); qc.invalidateQueries({ queryKey: ["bar-orders", barId] }); qc.invalidateQueries({ queryKey: ["bar-self-order", barId] }); },
    onError: (e) => { setErr(e.offline ? L(lang, "No connection — nothing was changed.", "Pas de connexion — rien n'a été changé.") : errText(lang, e));
      qc.invalidateQueries({ queryKey: ["bar-orders", barId] }); },
  });
  if (!so) return null;
  const p = so.paused === true;
  return (
    <div className="bar-so-pause" data-paused={p ? "1" : "0"} role="group" aria-label={L(lang, "QR orders", "Commandes QR")}
      style={{ display: "grid", gap: 4, padding: "8px 10px", marginBottom: 8, borderRadius: 10, border: `1.5px solid ${p ? "#f59e0b" : "rgba(148,163,184,.35)"}`,
        background: p ? "rgba(245,158,11,.12)" : "transparent" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 700 }}>📱 {p ? L(lang, "QR orders paused", "Commandes QR en pause") : L(lang, "QR orders on", "Commandes QR actives")}</span>
        <button type="button" id="bar-so-pause-btn" className="bar-cbtn" aria-pressed={p} disabled={flip.isPending}
          style={{ flex: "1 1 100%", width: "100%", minWidth: 0, minHeight: 40, padding: "6px 12px", borderRadius: 10, fontWeight: 700, cursor: "pointer", font: "inherit",
            border: `1px solid ${p ? "#f59e0b" : "rgba(148,163,184,.4)"}`, background: "rgba(255,255,255,.06)", color: "inherit",
            whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "center", lineHeight: 1.25, boxSizing: "border-box" }}
          onClick={() => flip.mutate(!p)}>
          {flip.isPending ? "⏳" : p ? `▶ ${L(lang, "Resume QR orders", "Reprendre les commandes QR")}` : `⏸ ${L(lang, "Pause QR orders", "Mettre en pause les commandes QR")}`}</button>
      </div>
      {p && <div className="bar-so-pause-note" style={{ fontSize: 12, opacity: 0.9 }}>
        {so.paused_by_name ? `${L(lang, "Paused by", "Mise en pause par")} ${so.paused_by_name}` : L(lang, "Paused", "En pause")}{so.paused_at ? ` · ${hhmm(lang, so.paused_at)}` : ""}
        {" — "}{L(lang, "guests see “We're busy — please order with a waiter”. Orders already waiting stay here.",
          "les clients voient « Nous sommes très occupés — merci de commander auprès d'un serveur ». Les commandes déjà en attente restent ici.")}</div>}
      {err && <div role="alert" style={{ fontSize: 12, color: "#fca5a5" }}>{err}</div>}
    </div>
  );
}
