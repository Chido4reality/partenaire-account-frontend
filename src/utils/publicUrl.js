// PUBLIC LINKS (Peter 2026-12-17, prod bug: Dozie's table QR codes printed from the Android tablet held
// "https://localhost/order/…" → guests got "This site can't be reached").
//
// A link that leaves this device — a printed table QR, a link a customer opens on their own phone — must point at
// the PUBLIC web site, never at this page's own address: inside the Android app (Capacitor) the page is
// https://localhost, which on any other phone is nothing.
//
// THE RULE (each line is a red guard in scripts/public-url-check.mjs):
//   • The address is fixed at BUILD time: VITE_PUBLIC_APP_URL (.env.production → https://book.stenamo.com,
//     .env.staging → https://staging.stenamo.com). The web, the Android app and the tablet all print the same link.
//   • Not set, not https, or pointing at localhost / an IP → the prod site https://book.stenamo.com (never the runtime
//     origin).
//   • No trailing slash.
export const DEFAULT_PUBLIC_APP_URL = "https://book.stenamo.com";

export function cleanPublicUrl(v) {
  const s = String(v || "").trim().replace(/\/+$/, "");
  let u;
  try { u = new URL(s); } catch { return DEFAULT_PUBLIC_APP_URL; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || !h.includes(".") || h === "localhost" || h.endsWith(".localhost") || /^[\d.]+$/.test(h) || h.includes(":")) return DEFAULT_PUBLIC_APP_URL;
  if (u.pathname !== "/" || u.search || u.hash || u.username) return DEFAULT_PUBLIC_APP_URL;
  return `https://${u.host}`;
}

// Vite replaces this exact expression at build time; any other runtime (checks) gets the default.
let BUILT = "";
try { BUILT = import.meta.env.VITE_PUBLIC_APP_URL || ""; } catch { /* non-Vite runtime */ }

export const PUBLIC_APP_URL = cleanPublicUrl(BUILT);

// a path on the public site: publicLink("/order/abc?t=1") → "https://book.stenamo.com/order/abc?t=1"
export const publicLink = (path) => `${PUBLIC_APP_URL}${String(path || "").startsWith("/") ? "" : "/"}${path || ""}`;
