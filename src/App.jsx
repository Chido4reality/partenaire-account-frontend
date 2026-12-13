import InventoryPage from "./pages/InventoryPage";
import MyDozieListingsPage from "./pages/MyDozieListingsPage";
import MyDozieOrdersPage from "./pages/MyDozieOrdersPage";
import MyDozieMessagesPage from "./pages/MyDozieMessagesPage";
import MyDozieDisputesPage from "./pages/MyDozieDisputesPage";
import { useEffect, useState, Component } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery, onlineManager } from "@tanstack/react-query";
import { Toaster, toast } from "react-hot-toast";
import { useAuthStore, useOfflineStore, useLangStore } from "./store";
import api from "./utils/api";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import LearnBounce from "./pages/LearnBounce"; // LEARN: stale-shell fallback for /learn
import Layout from "./components/common/Layout";
import EnvBanner from "./components/EnvBanner";
import UpdateGate from "./components/UpdateGate"; import WebUpdateBanner from "./components/WebUpdateBanner"; // APP UPDATE
import LockGate from "./components/LockGate";
import AppLock from "./components/AppLock"; // APP LOCK: outer layer, the app underneath never unmounts
import Dashboard from "./pages/Dashboard";
import POSPage from "./pages/POSPage";
import OnlineCartPage from "./pages/OnlineCartPage";
import ReportsPage from "./pages/ReportsPage";
import ComparePage from "./pages/ComparePage"; // MP-COMPARE
import RefundsPage from "./pages/RefundsPage";
import TransfersPage from "./pages/TransfersPage";
import ExpenditurePage from "./pages/ExpenditurePage";
import RequestActivationPage from "./pages/RequestActivationPage";
import CreditsPage from "./pages/CreditsPage";
import CustomersPage from "./pages/CustomersPage";
import SettingsPage from "./pages/SettingsPage";
import ShiftsPage from "./pages/ShiftsPage";
import StockCountPage from "./pages/StockCountPage";
import BarcodePage from "./pages/BarcodePage";
import OperationsDashboardPage from "./pages/OperationsDashboardPage"; // MP-OWNER-OPERATIONS-DASHBOARD-V1
import StockCheckPage from "./pages/StockCheckPage"; // MP-STOCK-CHECK
import CheckExpiryLowPage from "./pages/CheckExpiryLowPage"; // EXPIRY-TRACKING: Check Expiry/Low (replaces /expiry)
import RestockPage from "./pages/RestockPage"; // MP-RESTOCK
import GoodsBufferPage from "./pages/GoodsBufferPage"; // MP-GOODS-BUFFER
import TicketListPage from "./pages/TicketListPage"; // MP-CASHIER-PHASE-1b
import BarPage from "./pages/BarPage"; // BAR MODE step 2
import MyActivityPage from "./pages/MyActivityPage"; // MP-STAFF-ACTIVITY-LEDGER Phase 4
import PendingSyncPage from "./pages/PendingSyncPage"; // MP-PENDING-SYNC-SCREEN
import AssistantPage from "./pages/AssistantPage"; // Pro Plus Feature 1 — AI Assistant chat UI
import AttendancePage from "./pages/AttendancePage"; // Staff Maintenance Phase 3 — shared-device PIN attendance
import AssetsPage from "./pages/AssetsPage"; // Pro Plus Feature 3 — Asset ledger
import AccountantLogPage from "./pages/AccountantLogPage"; // Accountant Log Phase 1 — owner-only staff oversight
import MyRequestsPage from "./pages/MyRequestsPage"; // staffer-facing approval queue (non-owner)
import TeamApprovalsPage from "./pages/TeamApprovalsPage"; // MP-MANAGER-DELEGATION deputy inbox
import FiltersPage from "./pages/FiltersPage"; // MP-FILTERS — what/who/when clarity screen
import HelpPage from "./pages/HelpPage"; // MP-HELP v1 — bundled offline in-app guide
import MyAccountPage from "./pages/MyAccountPage"; // change my own password — every role
import MessagesPage from "./pages/MessagesPage"; // SUPPORT MESSAGING (Phase A) — owner ↔ Équipe Stenamo
import { pendingPayment, confirmPayment } from "./utils/flwPending"; // FLW-PAY-FIX
import { pendingPaypalOrder, capturePaypalOrder, paypalReturnParams, forgetPaypalOrder } from "./utils/paypalPending"; // PAYPAL
import { PAY_RETURN_PATH, parsePayReturnUrl, finishPayReturn, payReturnMessage } from "./utils/payReturn"; // PAY-RETURN
import PayReturnPage from "./pages/PayReturnPage"; // PAY-RETURN: public browser fallback for app payers
import { isHiddenInWarehouse, effectiveWorkMode } from "./utils/workMode"; // WAREHOUSE MODE
import { getApiBase } from "./utils/apiHost"; // ORANGE FALLBACK

// MP-INVALIDATE-AFTER-SALE: refetch stale data when the user returns to
// the tab/app or reconnects (e.g. after making a sale on another device
// or being away). staleTime keeps it from spamming refetches.
//
// MP-SLICE-3-REACT-QUERY-NETWORK-MODE-OVERRIDE: networkMode:'always' on
// mutations is load-bearing. React Query v4+ defaults to 'online', which
// pauses mutations when navigator.onLine is false — the mutationFn never
// runs, so axios never sees the request, so Slice 3's offlineAwareAdapter
// never gets a chance to enqueue + return an optimistic 202. 'always' on
// mutations cedes write-side offline detection to Slice 3 (utils/network.js
// + utils/api.js), which is what owns it by design.
//
// Queries deliberately stay on the default 'online' mode: Slice 3 has no
// read-through cache for arbitrary GETs (notifications, products,
// shifts/current, etc.), so 'always' would let them fail loudly while
// offline and surface error objects to consumers that expect arrays —
// crashing POSPage's filter calls. 'online' pauses them instead, and the
// page renders whatever React Query last cached.
const qc = new QueryClient({
  defaultOptions: {
    queries:   { retry: 1, staleTime: 30000, refetchOnWindowFocus: true, refetchOnReconnect: true },
    mutations: { networkMode: 'always' },
  }
});

class ErrorBoundary extends Component {
  state = { crashed: false, error: null };
  static getDerivedStateFromError(error) { return { crashed: true, error }; }
  componentDidCatch(error, info) { console.error("[ErrorBoundary]", error, info); }
  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100vh", padding: 40, textAlign: "center", background: "#0f0e1a", color: "#f4f3ff" }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
        <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 8 }}>Something went wrong</div>
        <div style={{ color: "#9ca3af", fontSize: 13, marginBottom: 24, maxWidth: 360 }}>{this.state.error?.message || "An unexpected error occurred."}</div>
        <button onClick={() => { this.setState({ crashed: false, error: null }); window.location.href = "/"; }}
          style={{ padding: "10px 24px", borderRadius: 10, background: "var(--brand)", border: "none", color: "#152B52", fontWeight: 600, cursor: "pointer", fontSize: 14 }}>
          Reload app
        </button>
      </div>
    );
  }
}

// Route access rules per role.
//
// MP-CASHIER-ROLE-GATING: cashier role is restricted from org-level
// views. Dashboard, Reports, Settings, Credits (debt-aging analytics)
// stay owner+manager only. /customers and /expenditures now allow
// cashier (the former for debt-collection flows, the latter for
// drawer-accounted expenses cashier records during a shift — own-data
// filter applied at backend layer for /expenditures).
const ROUTE_ACCESS = {
  "/":             ["owner", "manager", "warehouse"],
  "/pos":          ["owner", "manager", "cashier"],
  "/online-cart":  ["owner", "manager", "cashier"],
  "/inventory":    ["owner", "manager", "warehouse"],
  "/dozie-listings": ["owner", "manager"],   // MP-DOZIE-SELLER-MIGRATION Phase 1
  "/dozie-orders": ["owner", "manager"],     // MP-DOZIE-SELLER-MIGRATION Phase 2
  "/dozie-messages": ["owner", "manager"],   // MP-DOZIE-SELLER-MIGRATION Phase 3
  "/dozie-disputes": ["owner", "manager"],   // MP-DOZIE-SELLER-MIGRATION Phase 5
  "/customers":    ["owner", "manager", "cashier"],
  "/credits":      ["owner", "manager"],
  "/transfers":    ["owner", "manager", "warehouse", "cashier"],
  "/expenditures": ["owner", "manager", "cashier"],
  "/reports":      ["owner", "manager"],
  // MP-COMPARE: owner always; a manager only with can_view_compare (the page and
  // the server both check it). Never an accountant — see RoleGuard.
  "/compare":      ["owner", "manager"],
  // MP-OWNER-OPERATIONS-DASHBOARD-V1: owner statement view (multi-day
  // signals, anomalies, debt aging). Owner + manager only.
  "/operations":   ["owner", "manager"],
  "/stock-check":  ["owner", "manager", "warehouse"],
  "/check-expiry-low": ["owner", "manager", "warehouse"], // EXPIRY-TRACKING
  // MP-RESTOCK: was missing here, so it fell back to owner-only while the menu showed it to
  // managers (and accountants, who inherit manager routes in RoleGuard) → "Access Restricted".
  "/restock":      ["owner", "manager"],
  // MP-GOODS-BUFFER: every staff role can pre-register arrived goods (pricing/release
  // is gated inside the RPCs by pa_staff_permissions.buffer_access, not by route).
  "/goods-buffer": ["owner", "manager", "cashier", "warehouse", "accountant"],
  // MP-CASHIER-PHASE-1b: the ROUTE gate is coarse on purpose — it only says which
  // roles could plausibly hold the job. The real gate is sales_mode + the
  // permission flag, enforced by the server on every ticket endpoint and mirrored
  // in Layout's nav filter. Someone who types /cashier at a direct-mode till
  // reaches the page and is told, in words, that this till doesn't use the
  // cashier workflow — which is the honest answer, not a 404.
  "/cashier":      ["owner", "manager", "cashier"],
  "/pickup":       ["owner", "manager", "cashier", "warehouse"],
  // BAR MODE step 2: the server refuses every /bar action outside a bar location; the menu entry
  // shows only when GET /bar/mine lists a bar for this person.
  "/bar":          ["owner", "manager", "cashier"],
  // MP-STAFF-ACTIVITY-LEDGER Phase 4: a staff member's OWN activity. Any role may reach the
  // route; the page 403-guards when the org setting is off, and the nav entry only shows when on.
  "/my-activity":  ["owner", "manager", "cashier", "warehouse", "accountant"],
  // MP-REFUNDS-STAFF-ACCESS: refunds/exchanges are operational —
  // every role that can sell must also be able to process a return.
  // Backend mirror in returns.js: /return + /exchange open to
  // cashier, /void stays owner/manager.
  "/refunds":      ["owner", "manager", "cashier"],
  "/settings":     ["owner", "manager"],
  "/shifts":       ["owner", "manager", "cashier"],
  "/stock-count":  ["owner", "manager", "warehouse"],
  "/barcodes":     ["owner", "manager", "warehouse"],
  // MP-PENDING-SYNC-SCREEN: everyone who creates offline writes must be able
  // to see their unsynced queue (cashier sales/refunds; warehouse stock).
  "/pending-sync": ["owner", "manager", "cashier", "warehouse"],
  // Pro Plus Feature 1 — AI Assistant. OWNER ONLY. The Pro Plus entitlement
  // check happens in-page (AssistantPage shows the upsell if not entitled) and
  // the nav entry deep-links non-entitled owners to /request-activation.
  "/assistant":    ["owner"],
  // Staff Maintenance Phase 3 — shared-device clock-in/out. ANY role can clock
  // themselves (the person is verified by PIN in-page); Pro Plus handled in-page.
  "/attendance":   ["owner", "manager", "cashier", "warehouse"],
  // Pro Plus Feature 3 — Asset ledger. OWNER ONLY (Pro Plus handled in-page +
  // nav locked deep-link).
  "/assets":       ["owner"],
  // Accountant Log Phase 1 — OWNER ONLY oversight surface (Pro Plus handled
  // in-page + nav locked deep-link; server enforces owner + pro_plus 403).
  "/accountant-log": ["owner"],
  // My Requests — staffer's own approval queue. Any NON-OWNER staffer.
  "/my-requests": ["manager", "cashier", "warehouse", "accountant"],
  // MP-MANAGER-DELEGATION — a delegated manager's deputy inbox (approve/reject team
  // requests the owner delegated). Route open to owner+manager; the server scopes the
  // list to the manager's grant and re-checks every decide. Owner normally uses the
  // Accountant Log inbox; nav link shows for managers only (see Layout).
  "/team-approvals": ["owner", "manager"],
  // MP-FILTERS — every role gets it; a cashier/warehouse's own view is
  // restricted to their own data SERVER-SIDE (backend/src/lib/filterScope.js),
  // not by hiding this route.
  "/filters": ["owner", "manager", "accountant", "warehouse", "cashier"],
  "/help": ["owner", "manager", "accountant", "cashier", "warehouse"], // MP-HELP — everyone
  "/my-account": ["owner", "manager", "accountant", "cashier", "warehouse"], // change my own password — everyone (Settings is owner/manager)
  "/messages": ["owner"], // SUPPORT MESSAGING — owner only (server 403s every other role too)
};

function Guard({ children }) {
  return useAuthStore(s => s.isAuthenticated) ? children : <Navigate to="/login" replace />;
}

function RoleGuard({ path, children }) {
  const user = useAuthStore(s => s.user);
  const allowed = ROUTE_ACCESS[path] || ["owner"];
  // Accountant Log Phase 1: the 'accountant' role inherits the MANAGER's broad
  // operational access — but never the owner-only surfaces: Settings (staff
  // management + billing) and the Accountant Log itself. Mirrors Layout's NAV
  // filter; the server enforces the authoritative per-route gate.
  const accountantInherits = user?.role === "accountant" && allowed.includes("manager")
    && path !== "/settings" && path !== "/accountant-log" && path !== "/compare";
  if (!user || (!allowed.includes(user.role) && !accountantInherits)) {
    // MP-CASHIER-ROLE-GATING: cashier hitting a gated route is
    // redirected to /pos (their primary workspace) rather than
    // shown the Access Restricted message — they were never
    // supposed to navigate there in the first place (nav items
    // are filtered too). Other roles (warehouse) keep the
    // explanatory page since they have multiple legitimate
    // workspaces and a redirect target isn't obvious.
    if (user?.role === "cashier" && path !== "/pos") {
      return <Navigate to="/pos" replace />;
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: 40, textAlign: "center" }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
        <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 8 }}>Access Restricted</div>
        <div style={{ color: "var(--text-muted)", fontSize: 14, maxWidth: 300 }}>
          Your role ({user?.role}) does not have permission to access this page. Contact your manager or owner.
        </div>
      </div>
    );
  }
  // WAREHOUSE MODE: a POS screen typed by hand (or a bookmark) goes back to the dashboard. A
  // cashier is never in Warehouse Mode (effectiveWorkMode needs warehouse_mode_available).
  if (effectiveWorkMode(user) === "warehouse" && isHiddenInWarehouse(path)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

// MP-REFUNDS-STAFF-ACCESS: /refunds is on the Silver allowlist so
// Silver-tier shops (which don't have the Reports section) can
// still process customer returns. Operational, not analytical.
const SILVER_ALLOWED = ["/", "/pos", "/inventory", "/shifts", "/refunds", "/pending-sync"];

function PlanGuard({ path, children }) {
  const isAuth = useAuthStore(s => s.isAuthenticated);
  const { data: planData } = useQuery({
    queryKey: ["my-plan"],
    queryFn: () => api.get("/subscriptions/my-plan").then(r => r.data),
    enabled: isAuth,
    staleTime: 60000,
    retry: false,
    // MP-PROPLUS-NAV-RQ-ONLINE-FIX: entitlement must never depend on RQ's
    // online-detection (paused 'online' queries → restricted fallback in the
    // native WebView). Matches the offlineQuery helper used by 14 data modules.
    networkMode: 'always'
  });
  const myPlan = planData?.data;
  const isSilverRestricted = myPlan?.plan_id === "silver" && !myPlan?.trial_active;
  if (isSilverRestricted && !SILVER_ALLOWED.includes(path)) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: 40, textAlign: "center" }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
        <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 8 }}>Upgrade Required</div>
        <div style={{ color: "var(--text-muted)", fontSize: 14, maxWidth: 320, marginBottom: 20 }}>
          This feature is not available on the Silver plan. Upgrade to Gold or Premium to unlock it.
        </div>
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
          Use the <strong>⬆️ Upgrade plan</strong> button in the sidebar to request an upgrade.
        </div>
      </div>
    );
  }
  return children;
}

// Detect ?impersonate=<jwt> (Phase B) set by the admin portal's
// "View as owner" flow. The admin backend mints a short-lived token signed
// with ADMIN_IMPERSONATE_SECRET (NOT a session token); we exchange it via
// GET /api/auth/impersonate-exchange for a real 1h MP user session token,
// then store it with the impersonating flag so the banner renders.
//
// Also handles the older ?impersonate_token=<jwt> path (Item 4 single-token
// flow) for backward compatibility with any in-flight tabs.
// MP-IMPERSONATION-COLD-START: the impersonation tab fires the exchange the
// instant it opens. The API can be spun down (Render idle), so that FIRST
// request hits a 502 / timeout during cold start — and with no retry the
// frontend dropped straight to the login screen (the "View as owner kicks me
// to sign-in" symptom). Retry transient failures (network error, 5xx / gateway)
// with backoff; a 4xx (genuinely expired/invalid token) fails fast so a real
// auth error is never papered over. ~10s budget covers a typical cold start.
let _impColdToastShown = false;
async function impFetch(url, opts) {
  const delays = [800, 1500, 3000, 5000];
  let lastErr;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (res.status < 500) return res; // success or a real 4xx — do not retry
      lastErr = new Error("HTTP " + res.status);
    } catch (e) { lastErr = e; } // network / abort — likely cold start
    if (attempt < delays.length) {
      if (!_impColdToastShown) {
        _impColdToastShown = true;
        toast.loading("Connecting to the server… (it may be waking up)", { id: "imp-cold", duration: 15000 });
      }
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  throw lastErr || new Error("request failed");
}

async function consumeImpersonateToken() {
  const params = new URLSearchParams(window.location.search);
  const exchangeToken = params.get("impersonate");
  const legacyToken   = params.get("impersonate_token");
  if (!exchangeToken && !legacyToken) return false;

  const apiBase = getApiBase(); // ORANGE FALLBACK: the current address

  // Strip ASAP so a refresh doesn't re-trigger and the URL bar doesn't
  // display the token; also avoids accidental copy-paste leakage.
  const stripUrl = () => {
    const clean = window.location.pathname + window.location.hash;
    window.history.replaceState({}, document.title, clean);
  };

  try {
    if (exchangeToken) {
      // New flow: exchange the impersonation token for a real session. Retries
      // through a cold-start; a 4xx still fails fast below.
      const res = await impFetch(apiBase + "/auth/impersonate-exchange?token=" + encodeURIComponent(exchangeToken));
      const data = await res.json().catch(() => ({}));
      // The exchange now returns the FULL owner session in ONE response
      // (session_token + user-with-org). Require BOTH so we never establish a
      // half-session — and never fall back to a cached/other-org session.
      if (!res.ok || !data?.success || !data?.session_token || !data?.user) {
        toast.dismiss("imp-cold");
        toast.error(data?.message || "Impersonation token expired or invalid. Close this tab and try again from the admin portal.", { duration: 8000 });
        stripUrl();
        return false;
      }
      toast.dismiss("imp-cold");
      // Establish a COMPLETE owner session directly from the exchange response —
      // no second /auth/me call, no dependency on any cached/prior login. This is
      // the root fix for "drops to sign-in for every shop but the cached one".
      const user = data.user;
      const org = user?.pa_organisations || null;
      useAuthStore.getState().loginImpersonated(user, org, data.session_token, {
        admin_email:      data.admin_email,
        target_org_name:  data.target_org_name,
        target_org_mp_id: data.target_org_mp_id,
        target_user_name: data.target_user_name,
        target_user_role: data.target_user_role
      });
      toast(`🕵️ Admin impersonation — viewing as ${data.target_org_name || "the org"}`,
        { duration: 4000, style: { background: "#451a03", color: "#fbbf24", border: "1px solid #92400e" } });
      stripUrl();
      return true;
    }

    // Legacy single-token flow (Item 4): the URL token is already a real
    // session token signed with JWT_SECRET. Call /auth/me directly.
    const res = await impFetch(apiBase + "/auth/me", { headers: { Authorization: "Bearer " + legacyToken } });
    toast.dismiss("imp-cold");
    if (!res.ok) {
      toast.error("Impersonation token rejected: " + res.status, { duration: 6000 });
      stripUrl();
      return false;
    }
    const data = await res.json();
    const user = data?.user;
    if (!user) { stripUrl(); return false; }
    const org = user.pa_organisations || null;
    useAuthStore.getState().loginImpersonated(user, org, legacyToken, {
      target_org_name: org?.name,
      target_org_mp_id: org?.user_id_number,
      target_user_name: user.full_name,
      target_user_role: user.role
    });
    toast(`🕵️ Admin impersonation — viewing as ${user.full_name || "owner"}`,
      { duration: 4000, style: { background: "#451a03", color: "#fbbf24", border: "1px solid #92400e" } });
    stripUrl();
    return true;
  } catch (e) {
    toast.dismiss("imp-cold");
    toast.error("Could not reach the server to start impersonation. The backend may be waking up — close this tab and try again from the admin portal.", { duration: 8000 });
    stripUrl();
    return false;
  }
}

export default function App() {
  const { setOnline } = useOfflineStore();
  // MP-IMPERSONATION (Bug #3): when an ?impersonate token is present, hold the
  // router until the async token-exchange resolves — otherwise the auth Guard
  // renders first, sees no session, and redirects to /login before the
  // impersonated login completes, stranding the admin on the login screen.
  const [bootstrapping, setBootstrapping] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.has("impersonate") || p.has("impersonate_token");
    } catch { return false; }
  });
  // MP-RECEIPT-LIVE-CASHIER-NAME: refresh the cached profile once on load so a
  // rename (e.g. owner changed to "Paul Le Soldeur") reflects on receipts / the
  // "served by" line WITHOUT a manual re-login. pa_users.full_name is the only
  // source of truth (no snapshot column); the session just caches it. Skips
  // impersonation sessions (that user is deliberately the impersonated target).
  useEffect(() => {
    const { isAuthenticated, impersonating, patchUser } = useAuthStore.getState();
    if (!isAuthenticated || impersonating) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get("/auth/me");
        const fresh = res?.data?.user;
        if (!cancelled && fresh?.full_name) {
          // MP-ONBOARDING-DB-FLAG: refresh the authoritative onboarding flag too,
          // so a cached session (or one whose login predated the flag) gets it.
          // MP-LANGUAGE-PERSIST: carry pa_users.language into the cached session too.
          // /auth/me selects the whole row, so it has always been available here — the
          // client just never looked, which is why a saved language could never reach the
          // UI. Layout's sync effect watches user.language and reconciles from this.
          // Doing it here (rather than only in the login response) means the fix works
          // against the CURRENTLY DEPLOYED backend, with no deploy required.
          patchUser({ full_name: fresh.full_name, name: fresh.full_name, role: fresh.role, has_seen_onboarding: !!fresh.has_seen_onboarding, language: fresh.language || null,
            // WAREHOUSE MODE: the EFFECTIVE mode + whether the button shows (server-computed:
            // Pro Plus + org switched on + role). Absent (older backend) → POS, today's app.
            work_mode: fresh.work_mode === "warehouse" ? "warehouse" : "pos",
            warehouse_mode_available: fresh.warehouse_mode_available === true });
          if (fresh.pa_organisations) useAuthStore.getState().patchOrg({ warehouse_mode_enabled: fresh.pa_organisations.warehouse_mode_enabled === true });
        }
      } catch (_) { /* offline / transient — keep the cached name */ }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    // MP-MOBILE-UI-PHASE-1: belt-and-suspenders runtime StatusBar config.
    // capacitor.config.ts already declares Style.Dark + bg #1a1f2e on
    // launch, but a runtime call also lets us re-apply if any plugin
    // ever flips it (e.g. a hypothetical camera plugin that lightens
    // the bar). No-op on web (Capacitor.isNativePlatform false).
    (async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;
        const { StatusBar, Style } = await import("@capacitor/status-bar");
        await StatusBar.setStyle({ style: Style.Dark });
        await StatusBar.setBackgroundColor({ color: "#1a1f2e" });
      } catch (_) { /* native plugin not bundled in web; ignore */ }
    })();

    // MP-PROPLUS-NAV-RQ-ONLINE-FIX: React Query's default online-detection uses
    // navigator.onLine, which is unreliable in the Capacitor Android WebView and
    // can read offline on cold start — pausing every 'online' query (incl.
    // /subscriptions/my-plan, the entitlement source that drives the Pro Plus
    // owner nav) so Assistant/Staff/Assets silently fall back to the restricted
    // floor. Wire RQ's onlineManager to @capacitor/network's TRUE connectivity.
    // Native only — the web/PWA keeps RQ's default navigator.onLine behavior.
    let _netHandle;
    (async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;
        const { Network } = await import("@capacitor/network");
        const s = await Network.getStatus();
        onlineManager.setOnline(s.connected);
        _netHandle = await Network.addListener("networkStatusChange",
          (st) => onlineManager.setOnline(st.connected));
      } catch (_) { /* @capacitor/network not bundled on web; ignore */ }
    })();

    // MP-DOZIE-MOBILE-NOTIF-FIX: sidebar badges (Dozie new-order/message/dispute
    // counts, approvals, stock check, damaged pile, …) rely on React Query's
    // refetchOnWindowFocus — which listens for the browser's `visibilitychange`/
    // `focus` DOM events. Those fire reliably in a real browser tab (why "the
    // web" always looked live), but are UNRELIABLE inside a Capacitor Android
    // WebView: backgrounding/foregrounding the whole app is an OS-level lifecycle
    // event, not a page-visibility one, so the DOM events this app was relying on
    // often never fire — a phone reopened after a new order arrived kept showing
    // the stale pre-order badge until the next scheduled poll (60-90s later, or
    // never if Android had throttled the backgrounded WebView's timers). Native
    // only — the web/PWA already gets this via refetchOnWindowFocus.
    let _appStateHandle, _appUrlHandle;
    (async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;
        const { App: CapApp } = await import("@capacitor/app");
        _appStateHandle = await CapApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) qc.invalidateQueries();
          // FLW-PAY-FIX: back from the system browser after paying → confirm it here.
          const p = isActive ? pendingPayment() : null;
          if (p) confirmPayment(p.tx_ref).then((s) => {
            if (s === "approved") {
              toast.success("✅ Payment confirmed — plan upgraded / Paiement confirmé — plan mis à niveau", { duration: 6000 });
              qc.invalidateQueries({ queryKey: ["my-plan"] });   // v5 named key (the array form refetches everything)
            }
          });
          // PAYPAL: the same for a PayPal order left in the system browser (the server captures + checks it).
          const pp = isActive ? pendingPaypalOrder() : null;
          if (pp) capturePaypalOrder(pp.order_id).then((s) => {
            if (s === "approved") {
              toast.success("✅ PayPal payment confirmed — plan upgraded / Paiement PayPal confirmé — plan mis à niveau", { duration: 6000 });
              qc.invalidateQueries({ queryKey: ["my-plan"] });
            }
          });
        });
        // PAY-RETURN (2026-12-13): the Android App Link — PayPal / Flutterwave send the app's payer to
        // https://<site>/pay-return?…; Android opens THIS app with that URL (appUrlOpen while running, the launch
        // URL after a cold start). Confirm it here on the server (idempotent) and tell the payer, in their language.
        const onPayReturnUrl = (url) => {
          const ret = parsePayReturnUrl(url);
          if (!ret) return;
          const en = useLangStore.getState().lang === "en";
          toast.loading(en ? "⏳ Confirming your payment…" : "⏳ Confirmation de votre paiement…", { id: "mp-pay-return" });
          finishPayReturn(ret).then((s) => {
            const msg = payReturnMessage(s, ret.kind, en);
            if (s === "approved") toast.success(msg, { id: "mp-pay-return", duration: 7000 });
            else toast(msg, { id: "mp-pay-return", duration: 8000 });
            let n = 0;
            const iv = setInterval(() => { qc.invalidateQueries({ queryKey: ["my-plan"] }); if (++n >= 6) clearInterval(iv); }, 4000);
          });
        };
        _appUrlHandle = await CapApp.addListener("appUrlOpen", ({ url }) => onPayReturnUrl(url));
        try { const launch = await CapApp.getLaunchUrl(); if (launch && launch.url) onPayReturnUrl(launch.url); } catch (_) { /* no launch URL */ }
      } catch (_) { /* @capacitor/app not bundled on web; ignore */ }
    })();

    // Fire the impersonation consumer eagerly. It only does anything when
    // ?impersonate_token= is present in the URL, otherwise it's a quick
    // URLSearchParams check.
    (async () => {
      try { await consumeImpersonateToken(); }
      finally { setBootstrapping(false); }
    })();

    // MP-FLW-SUB-CONFIRM-FIX: returning from the Flutterwave hosted checkout
    // (?flw_tx=<ref>&transaction_id=<id>&status=…). The redirect now ACTIVELY
    // confirms server-side (POST /subscriptions/flw/verify-return) instead of
    // only waiting on the webhook — the webhook may be unconfigured/blocked, so
    // this client-driven verify is the reliable path. Idempotent server-side, so
    // it's safe even if the webhook also fires. Strip the params so a refresh
    // can't re-trigger.
    (() => {
      if (window.location.pathname === PAY_RETURN_PATH) return;   // PAY-RETURN: PayReturnPage owns that page
      const params = new URLSearchParams(window.location.search);
      // FLW-PAY-FIX: no ?flw_tx (e.g. the app re-opened after paying in the system browser) →
      // fall back to the payment this device left for, if any.
      const pending = params.get("flw_tx") ? null : pendingPayment();
      const txRef = params.get("flw_tx") || (pending && pending.tx_ref);
      if (!txRef) return;
      const transactionId = params.get("transaction_id") || params.get("tx_id") || null;
      if (!pending) window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
      toast("⏳ Verifying payment… / Vérification du paiement…", { duration: 6000 });
      (async () => {
        try {
          // FLW-PAY-FIX: the PUBLIC confirm — works without a login (the Android payer lands here in
          // the system browser, where the app's session does not exist), 30 s timeout.
          const s = await confirmPayment(txRef, transactionId);
          if (s === "approved") {
            toast.success("✅ Payment confirmed — plan upgraded / Paiement confirmé — plan mis à niveau", { duration: 6000 });
          } else if (s === "not_paid_yet" && !pending) {
            toast("⏳ No payment received yet — if you paid, your plan will update within minutes / Aucun paiement reçu pour l'instant — si vous avez payé, votre plan sera mis à jour dans quelques minutes", { duration: 8000 });
          } else if (s !== "unknown" && !pending) {
            // Not settled yet — the webhook / 15-min reconcile sweep will finish it.
            toast("⏳ Payment is still being confirmed — your plan will update shortly / Paiement en cours de confirmation…", { duration: 7000 });
          }
        } catch (_) {
          toast("⏳ Verifying payment… your plan will update shortly / Vérification…", { duration: 7000 });
        } finally {
          // Refresh my-plan a few times to catch the activation either way.
          let n = 0;
          const iv = setInterval(() => { qc.invalidateQueries(["my-plan"]); if (++n >= 6) clearInterval(iv); }, 4000);
        }
      })();
    })();

    // PAYPAL (2026-12-11): back from PayPal (?pp_return=1&token=<order id>) → the SERVER captures and checks the order;
    // ?pp_cancel=1 → nothing was charged. No params → retry an order this device left for (app re-opened). Strip the
    // params so a refresh cannot re-trigger. Idempotent server-side (the webhook may also finish it).
    (() => {
      if (window.location.pathname === PAY_RETURN_PATH) return;   // PAY-RETURN: PayReturnPage owns that page
      const ret = paypalReturnParams(window.location.search);
      if (ret) window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
      if (ret && ret.cancelled) {
        forgetPaypalOrder();
        toast("PayPal payment cancelled — nothing was charged / Paiement PayPal annulé — rien n'a été débité", { duration: 6000 });
        return;
      }
      const pending = ret ? null : pendingPaypalOrder();
      const orderId = (ret && ret.orderId) || (pending && pending.order_id);
      if (!orderId) return;
      if (ret) toast("⏳ Confirming your PayPal payment… / Confirmation du paiement PayPal…", { duration: 6000 });
      (async () => {
        try {
          const s = await capturePaypalOrder(orderId);
          if (s === "approved") {
            toast.success("✅ PayPal payment confirmed — plan upgraded / Paiement PayPal confirmé — plan mis à niveau", { duration: 6000 });
          } else if (ret && s === "not_paid_yet") {
            toast("PayPal has not confirmed this payment — nothing was charged yet / PayPal n'a pas confirmé ce paiement — rien n'a encore été débité", { duration: 8000 });
          } else if (ret && s !== "unknown") {
            toast("⏳ PayPal payment is still being confirmed — your plan will update shortly / Paiement PayPal en cours de confirmation…", { duration: 7000 });
          }
        } finally {
          let n = 0;
          const iv = setInterval(() => { qc.invalidateQueries({ queryKey: ["my-plan"] }); if (++n >= 6) clearInterval(iv); }, 4000);
        }
      })();
    })();

    // MP-RENDER-COLDSTART-WARMUP: fire-and-forget HEAD ping at app launch
    // to prime Render's container. Free-tier cold-start is 30-60s when
    // the container has been idle (~15min); Paul (Cameroon, 1 Jun) hit
    // "Exhausted 5 attempts: signal aborted without reason" because his
    // first POST landed on a cold container and every aborted retry
    // killed the in-flight TCP socket before boot completed. The user
    // typically takes 10-60s of UI navigation after launch before their
    // first write (pick location, customer, scan product), so a warm-up
    // ping kicked off here usually completes long before the first
    // user-issued write fires. .catch swallowed because we genuinely
    // don't care about the response — only the side effect of waking
    // Render. Belt-and-suspenders with the 45s timeout bumps in
    // api.js and pendingSync.js for the cases where the user IS faster
    // than the warm-up or the container goes cold mid-session.
    try {
      const apiBase = getApiBase(); // ORANGE FALLBACK: the current address
      fetch(apiBase + "/health", { method: "HEAD", cache: "no-store" })
        .catch(() => { /* fire-and-forget */ });
    } catch (_) { /* SSR / no fetch — ignore */ }

    // MP-SLICE-3-RETIRE-LEGACY-SERVICE-WORKER: drop reg.sync.register +
    // "sw-sync-complete" listener. Both belonged to the retired legacy SW;
    // Slice 3's pendingSync worker now owns reconnect-triggered draining via
    // onNetworkChange (utils/network.js → utils/pendingSync.js startWorker).
    const handleOnline  = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online",  handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online",  handleOnline);
      window.removeEventListener("offline", handleOffline);
      try { _netHandle?.remove?.(); } catch (_) { /* ignore */ }
      try { _appStateHandle?.remove?.(); } catch (_) { /* ignore */ }
      try { _appUrlHandle?.remove?.(); } catch (_) { /* ignore */ }
    };
  }, []);

  if (bootstrapping) {
    return (
      <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-base)", color: "var(--text-muted)", fontSize: 14 }}>
        Signing in…
      </div>
    );
  }
  return (
    <ErrorBoundary>
    <EnvBanner /><UpdateGate /><WebUpdateBanner />
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/login"    element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          {/* PAY-RETURN (2026-12-13): an app payer back from PayPal / Flutterwave in the browser — public, no login. */}
          <Route path={PAY_RETURN_PATH} element={<PayReturnPage />} />
          {/* LEARN: /learn is static (public/learn.html); this only catches a stale shell. */}
          <Route path="/learn/*"  element={<LearnBounce />} />
          <Route path="/learn.html" element={<LearnBounce />} />
          <Route path="/" element={<Guard><AppLock><LockGate><Layout /></LockGate></AppLock></Guard>}>
            <Route index               element={<RoleGuard path="/"><Dashboard /></RoleGuard>} />
            <Route path="pos"          element={<RoleGuard path="/pos"><POSPage /></RoleGuard>} />
            <Route path="online-cart"  element={<RoleGuard path="/online-cart"><PlanGuard path="/online-cart"><OnlineCartPage /></PlanGuard></RoleGuard>} />
            <Route path="inventory"    element={<RoleGuard path="/inventory"><InventoryPage /></RoleGuard>} />
            <Route path="dozie-listings" element={<RoleGuard path="/dozie-listings"><MyDozieListingsPage /></RoleGuard>} />
            <Route path="dozie-orders" element={<RoleGuard path="/dozie-orders"><MyDozieOrdersPage /></RoleGuard>} />
            <Route path="dozie-messages" element={<RoleGuard path="/dozie-messages"><MyDozieMessagesPage /></RoleGuard>} />
            <Route path="dozie-disputes" element={<RoleGuard path="/dozie-disputes"><MyDozieDisputesPage /></RoleGuard>} />
            <Route path="customers"    element={<RoleGuard path="/customers"><PlanGuard path="/customers"><CustomersPage /></PlanGuard></RoleGuard>} />
            <Route path="credits"      element={<RoleGuard path="/credits"><PlanGuard path="/credits"><CreditsPage /></PlanGuard></RoleGuard>} />
            <Route path="transfers"    element={<RoleGuard path="/transfers"><PlanGuard path="/transfers"><TransfersPage /></PlanGuard></RoleGuard>} />
            <Route path="expenditures" element={<RoleGuard path="/expenditures"><PlanGuard path="/expenditures"><ExpenditurePage /></PlanGuard></RoleGuard>} />
            <Route path="reports"      element={<RoleGuard path="/reports"><PlanGuard path="/reports"><ReportsPage /></PlanGuard></RoleGuard>} />
            <Route path="compare"      element={<RoleGuard path="/compare"><ComparePage /></RoleGuard>} />
            {/* MP-OWNER-OPERATIONS-DASHBOARD-V1: owner/manager deep-view.
                RoleGuard path matches Layout.NAV; PlanGuard reuses the
                reports section gate since the data class is the same. */}
            <Route path="operations"   element={<RoleGuard path="/operations"><PlanGuard path="/reports"><OperationsDashboardPage /></PlanGuard></RoleGuard>} />
            <Route path="stock-check"  element={<RoleGuard path="/stock-check"><StockCheckPage /></RoleGuard>} />
            <Route path="check-expiry-low" element={<RoleGuard path="/check-expiry-low"><CheckExpiryLowPage /></RoleGuard>} />
            {/* The old Expiring stock route (bookmarks, earlier builds' notification taps) lands on the new screen. */}
            <Route path="expiry"       element={<Navigate to="/check-expiry-low" replace />} />
            <Route path="restock"      element={<RoleGuard path="/restock"><RestockPage /></RoleGuard>} />
            <Route path="goods-buffer" element={<RoleGuard path="/goods-buffer"><GoodsBufferPage /></RoleGuard>} />
            {/* MP-CASHIER-PHASE-1b: one component, two variants — the queue and
                the pickup list are the same list with a different status, action
                and permission. Two files would drift. No PlanGuard: the cashier
                workflow is operational and the server gates it by sales_mode. */}
            <Route path="cashier" element={<RoleGuard path="/cashier"><TicketListPage variant="queue" /></RoleGuard>} />
            <Route path="pickup"  element={<RoleGuard path="/pickup"><TicketListPage variant="pickup" /></RoleGuard>} />
            <Route path="bar"     element={<RoleGuard path="/bar"><BarPage /></RoleGuard>} />
            <Route path="my-activity" element={<RoleGuard path="/my-activity"><MyActivityPage /></RoleGuard>} />
            {/* MP-REFUNDS-STAFF-ACCESS: no PlanGuard — refunds are
                operational and must work on every plan tier. */}
            <Route path="refunds"      element={<RoleGuard path="/refunds"><RefundsPage /></RoleGuard>} />
            {/* MP-PENDING-SYNC-SCREEN: offline queue viewer. No PlanGuard —
                offline writes happen on every tier, so the queue must be
                visible on every tier (mirrors /refunds on SILVER_ALLOWED). */}
            <Route path="pending-sync" element={<RoleGuard path="/pending-sync"><PendingSyncPage /></RoleGuard>} />
            {/* Pro Plus AI Assistant — owner-only (RoleGuard); Pro Plus gating + upsell handled in-page. */}
            <Route path="assistant"    element={<RoleGuard path="/assistant"><AssistantPage /></RoleGuard>} />
            {/* Staff attendance clock-in/out — any role; Pro Plus gating in-page. */}
            <Route path="attendance"   element={<RoleGuard path="/attendance"><AttendancePage /></RoleGuard>} />
            {/* Asset ledger — owner-only (RoleGuard); Pro Plus gating + upsell in-page. */}
            <Route path="assets"       element={<RoleGuard path="/assets"><AssetsPage /></RoleGuard>} />
            <Route path="accountant-log" element={<RoleGuard path="/accountant-log"><AccountantLogPage /></RoleGuard>} />
            <Route path="my-requests" element={<RoleGuard path="/my-requests"><MyRequestsPage /></RoleGuard>} />
            <Route path="team-approvals" element={<RoleGuard path="/team-approvals"><TeamApprovalsPage /></RoleGuard>} />
            <Route path="filters"     element={<RoleGuard path="/filters"><PlanGuard path="/filters"><FiltersPage /></PlanGuard></RoleGuard>} />
            <Route path="settings"     element={<RoleGuard path="/settings"><PlanGuard path="/settings"><SettingsPage /></PlanGuard></RoleGuard>} />
            <Route path="help"         element={<RoleGuard path="/help"><HelpPage /></RoleGuard>} />
            <Route path="my-account"   element={<RoleGuard path="/my-account"><MyAccountPage /></RoleGuard>} />
            <Route path="messages"     element={<RoleGuard path="/messages"><MessagesPage /></RoleGuard>} />
            {/* MP-RESTRICTED-MODE (B2): reachable even when restricted — no PlanGuard. */}
            <Route path="request-activation" element={<RequestActivationPage />} />
            <Route path="shifts"       element={<RoleGuard path="/shifts"><ShiftsPage /></RoleGuard>} />
            <Route path="stock-count"  element={<RoleGuard path="/stock-count"><PlanGuard path="/stock-count"><StockCountPage /></PlanGuard></RoleGuard>} />
            <Route path="barcodes"     element={<RoleGuard path="/barcodes"><PlanGuard path="/barcodes"><BarcodePage /></PlanGuard></RoleGuard>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="top-center" toastOptions={{
        style: { background: "#1e1d2e", color: "#f4f3ff", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", fontSize: "13px" }
      }} />
    </QueryClientProvider>
    </ErrorBoundary>
  );
}
