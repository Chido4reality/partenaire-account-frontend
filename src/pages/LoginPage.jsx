import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuthStore, useLangStore } from "../store";
import api from "../utils/api";
import { setLanguageLocalPending } from "../utils/setLanguage"; // MP-LANGUAGE-PERSIST
import LearnLink from "../components/common/LearnLink"; // LEARN: public video lessons
import { isPadDevice } from "../utils/authReset"; // JOB 3 PHASE 4c: a table pad

// LOGIN DIAGNOSTICS (2026-10-05). Paul, on Orange: "the button dims for a few seconds, then
// returns — no message, over and over". A failed sign-in must say WHY, on the screen itself
// (a toast is easy to miss and can sit under the status bar), with a short technical code a
// screenshot can carry back to us. Pure, so the render check can drive every branch.
export function loginFailure(err, lang) {
  const fr = lang !== "en";
  const res = err && err.response;
  const d = (res && res.data) || {};
  if (!res || err.code === "ECONNABORTED" || err.code === "ERR_NETWORK") {
    const code = err && err.code === "ECONNABORTED" ? "timeout" : ((err && err.code) || "no_response");
    return { code, message: fr
      ? "Impossible de joindre le serveur — vérifiez vos données mobiles, ou passez en Wi-Fi, puis réessayez."
      : "Can't reach the server — check your mobile data, or switch to Wi-Fi, then try again." };
  }
  const code = `HTTP ${res.status}${d.error || d.code ? " · " + (d.error || d.code) : ""}`;
  if (d.error === "account_disabled") return { code, message: fr ? d.message_fr || d.message : d.message_en || d.message };
  if (res.status === 429) return { code, message: fr
    ? "Trop d'essais depuis ce réseau — patientez 15 minutes, ou passez en Wi-Fi."
    : "Too many attempts from this network — wait 15 minutes, or switch to Wi-Fi." };
  const server = fr ? (d.message_fr || d.message) : (d.message_en || d.message);
  if (res.status === 401) return { code, message: server || (fr ? "Identifiants incorrects." : "Wrong phone number or password.") };
  return { code, message: server || (fr ? "Le serveur a refusé la connexion — réessayez." : "The server refused the sign-in — try again.") };
}

// "/learn", "/learn/<slug>" or "/learn.html?l=<slug>" → that path; anything else (another host,
// "//evil", an app route, junk) → null.
// JOB 3 PHASE 4c: the guest page's "Staff log in" sends ?next=/bar?code=<the branch's QR code> → after login, Bar Mode
// on THAT branch. ONLY this exact shape is followed (an app path, never another site); anything else → the app as before.
export function barReturnPath(raw) {
  if (typeof raw !== "string") return null;
  return /^\/bar(\?code=[A-Za-z0-9]{20,40})?$/.test(raw) ? raw : null;
}
export function learnReturnPath(raw) {
  if (typeof raw !== "string") return null;
  return /^\/learn(\/[a-z0-9-]{1,80})?\/?$/.test(raw) || /^\/learn\.html\?l=[a-z0-9-]{1,80}$/.test(raw) ? raw : null;
}

export default function LoginPage() {
  const { t, lang }             = useLangStore();

  // MP-AUTH-STATE-HYGIENE: surface the user-change tripwire reason.
  // MP-DEACTIVATION-ENFORCEMENT (Amendment 4b): if the auth middleware bounced an
  // already-logged-in user because their account was disabled, api.js dropped a
  // one-shot flash — explain WHY here instead of a silent redirect.
  useEffect(() => {
    const flash = new URLSearchParams(window.location.search).get("flash");
    if (flash === "session_changed") {
      toast("Session changed — please log in again.", { icon: "🔒" });
    }
    // LOGIN DIAGNOSTICS: the server refused a stored session — say so instead of a silent bounce.
    if (flash === "session_expired") {
      setFailure({ code: "session_expired", message: lang === "en" ? "Your session expired — please sign in again." : "Votre session a expiré — reconnectez-vous." });
    }
    if (flash === "app_lock") setFailure({ code: "app_lock", message: lang === "en" ? "You were signed out after 5 wrong passwords." : "Vous avez été déconnecté après 5 mots de passe incorrects." }); // APP LOCK
    // Fix A: the disabled reason arrives reload-proof in the URL (?flash=account_disabled)
    // for a forced logout; the sessionStorage flag is the fallback (e.g. no-reload paths).
    // Either source → the bilingual message. Clear the fallback so it can't double-fire.
    let disabled = flash === "account_disabled";
    try {
      if (sessionStorage.getItem("mp-flash-disabled")) {
        sessionStorage.removeItem("mp-flash-disabled");
        disabled = true;
      }
    } catch { /* private mode */ }
    if (disabled) toast.error(t("auth.accountDisabled"), { icon: "🚫", duration: 6000 });
  }, [t]);

  const [phone, setPhone]       = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading]   = useState(false);
  const [failure, setFailure]   = useState(null);   // { message, code } — shown under the button
  const [attempt, setAttempt]   = useState(null);   // { attempt, of } while api.js retries

  useEffect(() => {
    const onRetry = (e) => setAttempt(e.detail || null);
    window.addEventListener("mp-auth-retry", onRetry);
    return () => window.removeEventListener("mp-auth-retry", onRetry);
  }, []);
  const { login }               = useAuthStore();
  const navigate                = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setFailure(null);
    setAttempt(null);
    try {
      const res = await api.post("/auth/login", { phone, password });
      login(res.data.user, res.data.org, res.data.token);
      // LEARN: a members-only lesson's "Log in" button sends ?next=/learn/<slug>. Only a /learn page is
      // followed (never another site or app path), with a full page load — /learn is a static page
      // outside the app. Anything else goes to the app as before.
      const rawNext = new URLSearchParams(window.location.search).get("next");
      const next = learnReturnPath(rawNext);
      if (next) { window.location.assign(next); return; }
      const bar = barReturnPath(rawNext);
      if (bar) { navigate(bar); return; }
      navigate("/");
    } catch (err) {
      // No response / axios timeout (ECONNABORTED) / transport error
      // (ERR_NETWORK) = connectivity problem, not bad credentials. Say so
      // clearly and fast (6s timeout) instead of a generic error after a hang.
      const f = loginFailure(err, lang);
      console.warn("[login] failed:", f.code);   // the code for support / logs (hidden on screen)
      setFailure(f);
      toast.error(f.message);
    } finally { setLoading(false); setAttempt(null); }
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-base)", padding: 16 }}>
      <div style={{ position: "absolute", width: 500, height: 500, borderRadius: "50%", background: "radial-gradient(circle, rgba(251,197,3,0.12) 0%, transparent 70%)", top: "50%", left: "50%", transform: "translate(-50%,-50%)", pointerEvents: "none" }} />
      <div style={{ width: "100%", maxWidth: 400, position: "relative" }}>
        <div style={{ textAlign: "center", marginBottom: 36 }}>
          <div style={{ width: 60, height: 60, borderRadius: 16, margin: "0 auto 14px", background: "linear-gradient(135deg, #152B52, #FBC503)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26 }}>🤝</div>
          <h1 style={{ fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 800, color: "var(--text-primary)" }}>Stenamo Book</h1>
          <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 6 }}>{lang === "en" ? "Manage your shop, grow your business" : "Gerez votre boutique, developpez votre business"}</p>
        </div>
        <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 20, padding: 28 }}>
          <h2 style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 700, marginBottom: 20 }}>{t("auth.login")}</h2>
          {isPadDevice() && <a id="back-to-pad" href="/order/pad" style={{ display: "block", marginBottom: 14, fontSize: 14, color: "var(--brand-light)" }}>
            ← {lang === "en" ? "Back to the table pad" : "Retour à la tablette de table"}</a>}
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="label">{t("auth.phone")}</label>
              <input className="input" type="tel" value={phone} onChange={e => setPhone(e.target.value)} required placeholder="6XXXXXXXX" />
            </div>
            <div className="form-group">
              <label className="label">{t("auth.password")}</label>
              <input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} required placeholder="" />
            </div>
            <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading} style={{ marginTop: 8 }}>
              {loading
                ? `${t("auth.logging")}${attempt ? ` (${lang === "en" ? "attempt" : "essai"} ${attempt.attempt}/${attempt.of})` : ""}`
                : t("auth.loginBtn")}
            </button>
            <LoginFailure failure={failure} />
          </form>
          <div style={{ textAlign: "center", marginTop: 18, fontSize: 13, color: "var(--text-secondary)" }}>
            {lang === "en" ? "No account yet? " : "Pas encore de compte? "}
            <Link to="/register" style={{ color: "var(--brand-light)", fontWeight: 500, textDecoration: "none" }}>{t("auth.register")}</Link>
          </div>
          <div style={{ textAlign: "center", marginTop: 10, fontSize: 13 }}>
            <LearnLink style={{ color: "var(--brand-light)", textDecoration: "none" }}>
              {lang === "en" ? "New here? Watch how it works (videos)" : "Nouveau ? Voir comment ça marche (vidéos)"}
            </LearnLink>
          </div>
        </div>
        <div style={{ textAlign: "center", marginTop: 16 }}>
          {/* MP-LANGUAGE-PERSIST: no session yet, so this can't PATCH — it records the
              choice as pending and syncLanguageOnLogin flushes it the moment the user
              signs in. "I picked English on the login screen" now survives into the
              account instead of being a display-only change. */}
          <button onClick={() => setLanguageLocalPending(lang === "en" ? "fr" : "en")} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 12 }}>
            🌐 {lang === "en" ? "Francais" : "English"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Module scope + props-only, so the render check can mount it (useEffect never runs there).
// LAUNCH-BATCH-2b (Peter, 2026-10-13): shop users see the message only — no "HTTP 401".
// The code stays on the element (data-login-code), in the console, and on screen in a dev
// build or when the device has localStorage "mp-debug" = "1" (support can switch it on).
export function loginCodeVisible() {
  try { if (import.meta.env && import.meta.env.DEV) return true; } catch { /* not a Vite build */ }
  try { return localStorage.getItem("mp-debug") === "1"; } catch { return false; }
}
export function LoginFailure({ failure, showCode = loginCodeVisible() }) {
  if (!failure) return null;
  return (
    <div data-login-error data-login-code={failure.code || undefined} role="alert" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 10, fontSize: 13, lineHeight: 1.5,
      color: "#fca5a5", background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.35)" }}>
      {failure.message}
      {showCode && failure.code && <div style={{ fontSize: 11, opacity: 0.75, marginTop: 4, fontFamily: "monospace" }}>{failure.code}</div>}
    </div>
  );
}
