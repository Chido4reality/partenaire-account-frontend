// PAY-RETURN (2026-12-13): the browser page an APP payer lands on after PayPal / Flutterwave when the phone did not
// hand the link to the app (an app without the App Link, or a link Android has not verified). Public — no login: the
// app's session does not exist in the browser. It confirms the payment on the server (idempotent) and sends the payer
// back to the app — never to the Sign In page. Inside the app (unexpected) it confirms and goes to the plan page.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLangStore } from "../store";
import { parsePayReturn, finishPayReturn, payReturnMessage, appPackageFor } from "../utils/payReturn";

const isNative = () => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch { return false; } };
const isAndroidBrowser = () => /Android/i.test(navigator.userAgent || "") && !isNative();

export default function PayReturnPage() {
  const lang = useLangStore((s) => s.lang);
  const en = lang === "en";
  const navigate = useNavigate();
  const [ret] = useState(() => parsePayReturn(window.location.search));
  const [status, setStatus] = useState(ret ? "checking" : "unknown");

  useEffect(() => {
    // Strip the provider's params so a refresh cannot re-run the check with them in the address bar.
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch { /* noop */ }
    if (!ret) return;
    let alive = true;
    finishPayReturn(ret).then((s) => {
      if (!alive) return;
      setStatus(s);
      if (isNative()) navigate("/request-activation", { replace: true });
    });
    return () => { alive = false; };
  }, [ret, navigate]);

  const host = window.location.host;
  const openApp = `intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=${appPackageFor(host)};end`;
  const tone = status === "approved" ? "#34d399" : status === "cancelled" || status === "not_paid_yet" ? "var(--text-muted)" : "var(--brand-light, #fbc503)";
  const message = status === "checking"
    ? (en ? "⏳ Confirming your payment…" : "⏳ Confirmation de votre paiement…")
    : status === "unknown"
      ? (en ? "No payment to confirm here." : "Aucun paiement à confirmer ici.")
      : payReturnMessage(status, ret && ret.kind, en);

  return (
    <div data-pay-return style={{ minHeight: "100%", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, background: "var(--bg-base)" }}>
      <div style={{ width: "100%", maxWidth: 420, background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 14, padding: "24px 20px", textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 12 }}>Stenamo Book</div>
        <div data-pay-return-status={status} style={{ fontSize: 15, lineHeight: 1.5, color: tone, overflowWrap: "anywhere" }}>{message}</div>
        {status !== "checking" && (
          <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 12, lineHeight: 1.5 }}>
            {en ? "You can go back to the Stenamo app now — your plan updates there automatically."
                : "Vous pouvez retourner dans l'application Stenamo — votre formule s'y met à jour automatiquement."}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20 }}>
          {isAndroidBrowser() && (
            <a data-open-app href={openApp} className="btn btn-primary" style={{ justifyContent: "center", textDecoration: "none" }}>
              {en ? "Open the Stenamo app" : "Ouvrir l'application Stenamo"}
            </a>
          )}
          <a href="/" className="btn btn-secondary" style={{ justifyContent: "center", textDecoration: "none" }}>
            {en ? "Continue on the website" : "Continuer sur le site"}
          </a>
        </div>
      </div>
    </div>
  );
}
