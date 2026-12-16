import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useAuthStore, useLangStore, useSettingsStore } from "../store";
import api from "../utils/api";
import { useMyPermissions } from "../utils/useMyPermissions";
import { useCurrency } from "../utils/useCurrency";
import { refreshStaffLists } from "../utils/staffLists";
import { usePlaceholders } from "../utils/placeholders";
import { marketAvailable } from "../utils/market";
import { setLanguage } from "../utils/setLanguage"; // MP-LANGUAGE-PERSIST
import { formatLastSeen, isRecentlyActive } from "../utils/lastSeen";
import PaywallModal from "../components/common/PaywallModal";
import PushAlertsCard from "../components/common/PushAlertsCard"; // MP-PUSH
import { hasFeature, getCapabilities } from "../utils/planCapabilities";
import { useLiteMode } from "../hooks/useLiteMode";
import { useTrialState } from "../hooks/useTrialState";
import { SHOP_TZ } from "../utils/shopTime";
import { isGoodsBuffer, isVirtualStore, locationLabel, locationTypeLabel, locationInitial } from "../utils/locations"; // GOODS-BUFFER
import { WarehouseModeOrgSwitch, VirtualStoresSection } from "../components/settings/WarehouseModeSettings"; // WAREHOUSE MODE
import { BarModeOrgSwitch } from "../components/settings/BarModeSettings"; // BAR MODE step 1 (owner + Pro Plus only)
import { useIsWarehouseMode } from "../utils/workMode"; // WAREHOUSE MODE
import ChangePasswordCard from "../components/common/ChangePasswordCard"; // change my password
import AppLockSettingsCard from "../components/AppLockSettingsCard"; // APP LOCK: owner setting + my fingerprint/face
import SubscriptionReceiptsCard from "../components/common/SubscriptionReceiptsCard"; // STENAMO-RECEIPTS
import TaxSettingsCard from "../components/settings/TaxSettingsCard"; // VAT PHASE 1

const ROLES = [
  { value: "cashier",    en: "Cashier",    fr: "Caissier",     color: "#94a3b8" },
  { value: "manager",    en: "Manager",    fr: "Gestionnaire", color: "#818cf8" },
  { value: "warehouse",  en: "Warehouse",  fr: "Magasinier",   color: "#34d399" },
  // Accountant Log (Phase 1): a literate helper who runs the app for the boss.
  // Same broad operational access as a manager, but never staff management,
  // billing, or the Accountant Log itself.
  { value: "accountant", en: "Accountant", fr: "Comptable",    color: "#22d3ee" },
  { value: "owner",      en: "Owner",      fr: "Propriétaire", color: "#fbbf24" },
];

const roleStyle = (role) => {
  const r = ROLES.find(x => x.value === role);
  return { color: r?.color || "#94a3b8", bg: (r?.color || "#94a3b8") + "20" };
};

// MP-PROPLUS-CASHIER-LOCATION: only send assigned_location_id when the org has
// the Pro Plus capability. Otherwise omit it entirely so a non-Pro-Plus owner
// editing a staff member (or a downgraded org) never trips the server's
// upgrade-required gate, and a previously-set assignment is left untouched.
/* MP-COMPARE — the ONE manager grant a Pro owner can reach. The full
   permission editor (Accountant Log → Permissions) is Pro Plus only, so on Pro
   nothing else could ever let a manager open Compare. Reads and writes a single
   column through its own route (GET/PUT /staff/:id/compare-access); shown only
   where that editor does not exist, so each plan has exactly one place to grant
   it. Saves on click and shows what the SERVER stored, not what was clicked. */
function CompareAccessToggle({ userId, lang }) {
  const en = lang === "en";
  const [granted, setGranted] = useState(null);   // null = not read yet / unreadable
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api.get(`/staff/${userId}/compare-access`)
      .then((r) => { if (live) setGranted(r.data?.data?.granted === true); })
      .catch(() => { if (live) setGranted(null); });
    return () => { live = false; };
  }, [userId]);
  const set = async (next) => {
    setBusy(true);
    try {
      const r = await api.put(`/staff/${userId}/compare-access`, { granted: next });
      setGranted(r.data?.data?.can_view_compare === true);
      toast.success(next ? (en ? "Compare opened to this manager." : "Comparaison ouverte à ce gérant.")
                         : (en ? "Compare closed for this manager." : "Comparaison fermée pour ce gérant."));
    } catch (e) {
      toast.error(e?.response?.data?.message_en && en ? e.response.data.message_en
        : e?.response?.data?.message_fr || (en ? "That did not save." : "Non enregistré."));
    } finally { setBusy(false); }
  };
  return (
    <div data-compare-access style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16 }}>
      <label style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600, cursor: granted === null ? "default" : "pointer" }}>
        <input type="checkbox" checked={granted === true} disabled={granted === null || busy}
               onChange={(e) => set(e.target.checked)} />
        {en ? "Can open Compare" : "Peut ouvrir Comparer"}
      </label>
      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
        {granted === null
          ? (en ? "Could not read this setting." : "Réglage illisible pour le moment.")
          : (en ? "Month-to-month and shop-to-shop figures, including capital. Off unless you turn it on."
                : "Chiffres mois contre mois et boutique contre boutique, capital compris. Désactivé sauf si vous l'activez.")}
      </div>
    </div>
  );
}

function buildStaffPayload(form, effectivePlan) {
  const p = { full_name: form.full_name, phone: form.phone, role: form.role };
  // MP-STAFF-PIN-CLOBBER: only send the PIN when the owner ACTUALLY typed a new one, and
  // flag it as a DELIBERATE change. A blank field means "keep the existing PIN" — it must
  // never reach the backend, or a stray/autofilled value could re-hash over a staff member's
  // real PIN on an unrelated Save (the "my staff's password stopped working" bug). change_password
  // is the backend's intent gate; the empty-by-default + autofill-blocked field keeps it honest.
  const pw = (form.password || "").trim();
  if (pw) { p.password = pw; p.change_password = true; }
  if (hasFeature(effectivePlan, "staff_location_binding")) {
    p.assigned_location_id = form.assigned_location_id || null;
  }
  return p;
}

// Staff Maintenance Phase 1 — blank form incl HR-lite fields. Basic fields
// (name/phone/password/role) work on every plan; the HR-lite fields are only
// shown/saved for a Pro Plus owner.
const BLANK_STAFF = {
  full_name: "", phone: "", password: "", role: "cashier", assigned_location_id: "",
  // HR-lite
  job_title: "", hire_date: "", employment_type: "", salary_amount: "",
  salary_period: "per_month", salary_currency: "XAF",
  emergency_contact_name: "", emergency_contact_phone: "", national_id: "", notes: "",
  // photo state: existing url, a pending new data-URL, and a remove flag
  photo_url: "", _photoData: "", _photoRemove: false,
};

// A shop logo is a 320 px PNG (tens of KB); anything near this is not a logo we made.
const LOGO_MAX_CHARS = 1_000_000;

const EMP_TYPES = [
  { value: "full_time", en: "Full-time", fr: "Temps plein" },
  { value: "part_time", en: "Part-time", fr: "Temps partiel" },
  { value: "contract",  en: "Contract",  fr: "Contrat" },
  { value: "casual",    en: "Casual",    fr: "Occasionnel" },
];

// Client-side downscale + JPEG compress so low-connectivity shops upload small
// photos (≈ max 512px, quality 0.7). Returns a data URL.
function compressImageFile(file, maxDim = 512, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode failed"));
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxDim) { height = Math.round(height * maxDim / width); width = maxDim; }
        else if (height > maxDim) { width = Math.round(width * maxDim / height); height = maxDim; }
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// MP-DEBUG-REVEAL (3 Jun): 5 quick taps on the version footer toggle
// 'mp-debug' in localStorage, which un-hides the offline diagnostic banner
// (api.js mpDiag). Classic Android dev-menu reveal — invisible to normal
// users, a permanent support lever for field debugging.
let _debugTaps = { count: 0, t: 0 };

// The footer used to read a hardcoded "v1.0.0" — the same string in every build ever
// shipped, so it could not answer the one question a field tester actually has: WHICH
// binary am I looking at? Read the real package version from the native layer instead.
// Falls back to the hardcoded web label off-device, where there is no APK to identify.
function useAppVersion() {
  const [v, setV] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!window.Capacitor?.isNativePlatform?.()) return;
      try {
        const { App } = await import("@capacitor/app");
        const info = await App.getInfo();
        if (alive && info) setV(`v${info.version} (build ${info.build})`);
      } catch { /* non-native or plugin missing — keep the fallback */ }
    })();
    return () => { alive = false; };
  }, []);
  return v;
}

export default function SettingsPage() {
  const appVersion = useAppVersion();
  const { user, org } = useAuthStore();
  const PH = usePlaceholders();   // LAUNCH-BATCH-2: placeholders in the UI language + the org's country
  const { lang } = useLangStore();
  const { selectedLocation, setLocation } = useSettingsStore();
  const qc = useQueryClient();
  const fmt = useCurrency();
  const orgCur = fmt.currency;   // LAUNCH-BATCH-2: staff salary defaults to the org's currency (was "XAF")
  const isOwner = user?.role === "owner";
  const wh = useIsWarehouseMode(); // WAREHOUSE MODE: virtual stores section on the locations tab
  // MP-MANAGER-DELEGATION Phase 3: a manager only sees the staff add/deactivate controls
  // when the owner delegated can_manage_staff (the server enforces it regardless — this
  // just hides buttons that would 403). Owner always can.
  // MP-MY-PERMISSIONS-ONE-SHAPE: shared hook, one unwrap (see useMyPermissions.js).
  const { perms: myPerms } = useMyPermissions({ enabled: user?.role === "manager", staleTime: 300000 });
  const canManageStaff = isOwner || (user?.role === "manager" && !!myPerms?.can_manage_staff);
  const handleVersionTap = () => {
    const now = Date.now();
    if (now - _debugTaps.t > 2000) _debugTaps.count = 0;
    _debugTaps.t = now;
    _debugTaps.count += 1;
    if (_debugTaps.count >= 5) {
      _debugTaps.count = 0;
      let on = false;
      try { on = localStorage.getItem("mp-debug") === "1"; } catch { /* ignore */ }
      try {
        if (on) { localStorage.removeItem("mp-debug"); document.getElementById("mp-diag-banner")?.remove(); }
        else { localStorage.setItem("mp-debug", "1"); }
      } catch { /* ignore */ }
      toast(on ? (lang === "fr" ? "Mode debug désactivé" : "Debug mode OFF")
               : (lang === "fr" ? "Mode debug activé" : "Debug mode ON"));
    }
  };
  // MP-LITE-MODE-PHASE-1: source of truth for the toggle's current value.
  // The Mode tab below renders only for owner; the toggle POSTs to
  // /auth/lite-mode and updates authStore.org.lite_mode inline so the
  // whole app re-renders without a /auth/me round-trip.
  const lite = useLiteMode();
  const trial = useTrialState();
  const [showModeConfirm, setShowModeConfirm] = useState(false);
  const [modeSaving, setModeSaving] = useState(false);
  const flipMode = async () => {
    setModeSaving(true);
    const targetEnabled = !lite ? true : false; // Full(lite=false) → Simple(true); Simple(lite=true) → Full(false)
    try {
      await api.post("/auth/lite-mode", { enabled: targetEnabled });
      // MP-MODE-TRIAL-REWORK: App Mode is a pure view toggle — no trial is
      // stamped. Just reflect the new view in authStore.org.
      const curr = useAuthStore.getState().org || {};
      useAuthStore.setState({ org: { ...curr, lite_mode: targetEnabled } });
      toast.success(targetEnabled
        ? (lang === "en" ? "✓ Switched to Simple view" : "✓ Vue simple activée")
        : (lang === "en" ? "✓ Switched to Full view" : "✓ Vue complète activée"));
      setShowModeConfirm(false);
    } catch (e) {
      // MP-MODE-TRIAL-REWORK: trial expired & unpaid → 402 NEEDS_SUBSCRIPTION.
      // Open the subscription/payment form instead of erroring.
      const code = e?.response?.data?.code;
      if (code === "NEEDS_SUBSCRIPTION" || e?.response?.status === 402) {
        setShowModeConfirm(false);
        window.dispatchEvent(new CustomEvent("mp-open-upgrade"));
      } else {
        toast.error(e?.response?.data?.message || "Error");
      }
    } finally { setModeSaving(false); }
  };

  const [tab, setTab] = useState("locations");

  // Location state
  const [showAddLoc, setShowAddLoc] = useState(false);
  const [editLoc, setEditLoc]       = useState(null);
  const [locForm, setLocForm]       = useState({ name: "", type: "shop", address: "", phone: "" });

  // Staff state
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [editStaff, setEditStaff]       = useState(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(null); // the staff row awaiting "Deactivate this person?"
  const [staffForm, setStaffForm]       = useState({ ...BLANK_STAFF, salary_currency: orgCur });
  // Phase 2 — per-staff Activity view (read-only, owner + Pro Plus).
  const [activityPeriod, setActivityPeriod] = useState("this_month");
  // Team attendance (consolidated roster) — owner + Pro Plus. Period values match
  // the GET /staff/attendance/team query params (today|week|month|all).
  const [teamPeriod, setTeamPeriod] = useState("month");
  const [teamSort, setTeamSort] = useState("hours"); // 'hours' (desc) | 'name'

  // Shop settings state
  const [shopForm, setShopForm] = useState({
    name: "", slogan: "", email: "", phone: "", address: "", city: "", country: "Cameroun",
    whatsapp_number: "", receipt_footer: "", receipt_advert_enabled: true, receipt_code_style: "auto", daily_summary_time: "17:30",
    daily_summary_enabled: true, low_stock_alerts_enabled: true,
    drawer_mode: "shared",
    whatsapp_alerts_addon: false,
    transfer_receipt_confirmation_enabled: false,
    transfer_require_second_person: true,
    transfer_owner_cancel_lock: false,
    cashier_undo_requires_approval: true,
    promo_footer_enabled: true,
    max_offline_hours: 24,
    staff_can_view_own_activity: false,
    hide_drawer_amount: true   // MP-DRAWER-REVEAL — default ON
  });
  // MP-WHATSAPP-ALERTS: per-month add-on fee (read-only, from mp_pricing_config
  // via GET /settings) + the org currency, for the billing toggle label.
  const [waAlertsFee, setWaAlertsFee] = useState(0);
  const [waAlertsCur, setWaAlertsCur] = useState("XAF");
  const [shopLoaded, setShopLoaded] = useState(false);
  // MP-SETTINGS-DIRTY-TRACKING: the Save must send ONLY fields the owner actually changed,
  // never the whole form. A full-object PATCH let a stale device silently revert an untouched
  // flag (the transfer receive-confirmation "turns off by itself" bug — same disease as the
  // staff-PIN clobber). savedSnapshotRef = the last server-persisted values to diff against;
  // nextSnapshotRef = shopForm captured at mutate-time, promoted to saved on success.
  const savedSnapshotRef = useRef(null);
  const nextSnapshotRef  = useRef(null);

  // Dozie state
  const [dozieForm, setDozieForm] = useState({ dozie_pin: "", city: "Douala", shop_description: "" });
  // MP-DOZIE-ACTIVATE-UI: dedicated PIN-only form used by both
  // State B (linked-but-no-PIN) and State C "Change PIN" affordance.
  // Separate from dozieForm so we don't carry stale city/description
  // through the PIN-only path.
  const [doziePinForm, setDoziePinForm] = useState({ new_pin: "", confirm_pin: "" });
  const [showChangeDoziePin, setShowChangeDoziePin] = useState(false);
  const [doziePinError, setDoziePinError] = useState("");
  // MP-DOZIE-PIN-VISIBLE: reveal toggle for the seller's current Dozie
  // login PIN (returned by /dozie/status for the owner). Hidden by default.
  const [revealDoziePin, setRevealDoziePin] = useState(false);

  // Sprint A: enable unconditionally — we use my-plan for the branding
  // gate and Dozie city restrictions, so it must be available on every
  // tab, not just the Dozie tab.
  const { data: planData } = useQuery({
    queryKey: ["my-plan"],
    queryFn: () => api.get("/subscriptions/my-plan").then(r => r.data)
  });
  const myPlan = planData?.data;
  const trialActive = myPlan?.trial_active;
  const planId = myPlan?.plan_id;
  const effectivePlan = myPlan?.effective_plan || "silver";
  const canBrand = hasFeature(effectivePlan, "receipt_branding");
  const [brandingPaywall, setBrandingPaywall] = useState(false);
  const isSilverBlocked = planId === "silver" && !trialActive;
  const isGoldTier = planId === "gold" || (planId === "silver" && trialActive);

  // ── QUERIES ────────────────────────────────────────────────────────────────
  const { data: locData } = useQuery({
    queryKey: ["locations"],
    queryFn: () => api.get("/locations").then(r => r.data)
  });

  const { data: staffData, isLoading: staffLoading } = useQuery({
    queryKey: ["staff"],
    queryFn: () => api.get("/auth/staff").then(r => r.data),
    enabled: tab === "staff"
  });

  // Phase 2 — read-only Activity for the staffer being edited (owner + Pro Plus).
  const { data: activityData, isLoading: activityLoading } = useQuery({
    queryKey: ["staff-activity", editStaff?.id, activityPeriod],
    queryFn: () => api.get(`/staff/${editStaff.id}/activity?period=${activityPeriod}`).then(r => r.data),
    enabled: !!editStaff && isOwner && hasFeature(effectivePlan, "staff_maintenance"),
  });

  // Phase 3 — read-only Attendance records (same period control as Activity).
  const { data: attendanceData, isLoading: attendanceLoading } = useQuery({
    queryKey: ["staff-attendance", editStaff?.id, activityPeriod],
    queryFn: () => api.get(`/staff/${editStaff.id}/attendance?period=${activityPeriod}`).then(r => r.data),
    enabled: !!editStaff && isOwner && hasFeature(effectivePlan, "staff_maintenance"),
  });

  // Team attendance — consolidated roster for the period (owner + Pro Plus).
  // 30s poll so the "clocked in now" indicator stays fresh while the tab is open.
  const { data: teamAttData, isLoading: teamAttLoading } = useQuery({
    queryKey: ["staff-attendance-team", teamPeriod],
    queryFn: () => api.get(`/staff/attendance/team?period=${teamPeriod}`).then(r => r.data),
    enabled: tab === "staff" && isOwner && hasFeature(effectivePlan, "staff_maintenance"),
    refetchInterval: 30000,
  });

  // MP-SETTINGS-WIPE-BUG: React Query v5 removed the `onSuccess`
  // callback from useQuery. The previous code relied on it to
  // populate shopForm from the server response — so the callback
  // never fired, the form stayed at its empty defaults from
  // useState, and Save would PATCH "" for every text field,
  // wiping the DB. The v5-correct pattern is a useEffect watching
  // the query data. shopLoaded guard preserves the original
  // "populate once, then don't clobber user edits" semantics.
  const { data: shopResp } = useQuery({
    queryKey: ["org-settings"],
    queryFn: () => api.get("/settings").then(r => r.data),
    // MP-CITY-UNIFY: also needed in the Dozie tab to show the (single) shop city.
    enabled: tab === "shop" || tab === "dozie",
  });

  const { data: cityResp } = useQuery({
    queryKey: ["cities", shopForm.country],
    queryFn: () => api.get(`/cities?country=${encodeURIComponent(shopForm.country || "Cameroun")}`).then(r => r.data),
    enabled: tab === "shop",
  });
  const cityOptions = cityResp?.data || [];
  // MP-CITY-UNIFY: the shop's city is the single source of truth — the Dozie
  // seller city follows it (mirrored server-side). The separate Dozie city
  // picker + /cities/dozie query were removed; the city below is read-only.
  const dozieShopCity = shopResp?.data?.city || "";
  useEffect(() => {
    const d = shopResp?.data;
    if (!d || shopLoaded) return;
    // Build the normalized form once, then seed BOTH the live form and the saved-snapshot
    // (dirty-tracking baseline) from the same object so an untouched field compares equal.
    const normalized = {
      name:                     d.name || "",
      slogan:                   d.slogan || "",
      email:                    d.email || "",
      phone:                    d.phone || "",
      address:                  d.address || "",
      city:                     d.city || "",
      country:                  d.country || "Cameroun",
      whatsapp_number:          d.whatsapp_number || "",
      receipt_footer:           d.receipt_footer || "",
      receipt_advert_enabled:   d.receipt_advert_enabled ?? true,
      receipt_code_style:       d.receipt_code_style || "auto",
      daily_summary_time:       d.daily_summary_time || "17:30",
      daily_summary_enabled:    d.daily_summary_enabled ?? true,
      low_stock_alerts_enabled: d.low_stock_alerts_enabled ?? true,
      drawer_mode:              d.drawer_mode || "shared",
      whatsapp_alerts_addon:    d.whatsapp_alerts_addon === true,
      transfer_receipt_confirmation_enabled: d.transfer_receipt_confirmation_enabled === true,
      transfer_require_second_person: d.transfer_require_second_person !== false,
      transfer_owner_cancel_lock: d.transfer_owner_cancel_lock === true,
      cashier_undo_requires_approval: d.cashier_undo_requires_approval !== false,
      promo_footer_enabled: d.promo_footer_enabled !== false,
      max_offline_hours: Math.max(4, Math.min(72, Number(d.max_offline_hours) || 24)),
      staff_can_view_own_activity: d.staff_can_view_own_activity === true,
      // MP-DRAWER-REVEAL: absent ⇒ ON. Reading a missing column as "off" would silently
      // unmask every till figure for any org whose settings row predates the migration.
      hide_drawer_amount: d.hide_drawer_amount !== false,
    };
    setShopForm(normalized);
    savedSnapshotRef.current = { ...normalized };
    setWaAlertsFee(Number(d.whatsapp_alerts_fee) || 0);
    setWaAlertsCur(d.currency || "XAF");
    setShopLoaded(true);
  }, [shopResp, shopLoaded]);

  // MP-DRAWER-MODE-TOGGLE: open shifts in the org gate the
  // drawer_mode flip. Enabled only on the shop tab (the only place
  // the radio lives). Backend 409 is the authoritative check; this
  // is the UX guard so the user doesn't try-and-fail.
  const { data: openShiftsResp } = useQuery({
    queryKey: ["shifts-open-in-org"],
    queryFn: () => api.get("/shifts/open-in-org").then(r => r.data),
    enabled: tab === "shop" && isOwner,
    refetchInterval: 15000,
  });
  const openShifts = openShiftsResp?.data?.shifts || [];
  const savedDrawerMode = shopResp?.data?.drawer_mode || "shared";
  const drawerModeChanged = shopForm.drawer_mode !== savedDrawerMode;
  const drawerModeBlocked = drawerModeChanged && openShifts.length > 0;

  // ── LOCATION MUTATIONS ─────────────────────────────────────────────────────
  const addLocMutation = useMutation({
    mutationFn: () => api.post("/locations", locForm),
    onSuccess: () => {
      toast.success(lang === "en" ? "Location added!" : "Emplacement ajouté!");
      setShowAddLoc(false);
      setLocForm({ name: "", type: "shop", address: "", phone: "" });
      qc.invalidateQueries(["locations"]);
    },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  const updateLocMutation = useMutation({
    mutationFn: () => api.patch("/locations/" + editLoc.id, locForm),
    onSuccess: () => {
      toast.success(lang === "en" ? "Updated!" : "Mis à jour!");
      setEditLoc(null);
      setLocForm({ name: "", type: "shop", address: "", phone: "" });
      qc.invalidateQueries(["locations"]);
    },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  // ── MP-CASHIER-PHASE-1b: SALES WORKFLOW ────────────────────────────────────
  // Flipping a shop to cashier mode is the moment the feature meets real people,
  // so the refusal path matters more than the happy one. The server 409s with
  // tickets_outstanding + pending_count when switching BACK to direct would
  // strand tickets; we hold that in state and re-send with confirm:true only
  // after the owner has read a sentence naming the count. Never an auto-retry.
  const [modeConfirm, setModeConfirm] = useState(null); // { loc, pending, message }

  // The two ORG-level workflow settings are saved by TARGETED patch, not through
  // the shopForm dirty-tracking Save. That Save exists because a full-object write
  // could silently revert a control flag someone else changed; a one-field PATCH
  // has nothing to revert, and routing these through the other tab's Save button
  // would mean the Sales Workflow tab had a control whose effect appeared
  // somewhere else.
  const orgWorkflow = shopResp?.data || {};
  const [uncollectedHours, setUncollectedHours] = useState("");
  useEffect(() => {
    if (shopResp?.data?.uncollected_alert_hours != null) setUncollectedHours(String(shopResp.data.uncollected_alert_hours));
  }, [shopResp?.data?.uncollected_alert_hours]);

  const orgWorkflowMutation = useMutation({
    mutationFn: (delta) => api.patch("/settings", delta),
    onSuccess: () => { toast.success(lang === "en" ? "✓ Saved" : "✓ Enregistré"); qc.invalidateQueries(["org-settings"]); },
    onError: (err) => toast.error(err.response?.data?.message || "Error"),
  });
  const saveOrgWorkflow = (delta) => orgWorkflowMutation.mutate(delta);

  const locWorkflowMutation = useMutation({
    mutationFn: ({ loc, delta }) => api.patch(`/locations/${loc.id}/ticket-settings`, delta),
    onSuccess: () => { toast.success(lang === "en" ? "✓ Saved" : "✓ Enregistré"); qc.invalidateQueries(["locations"]); },
    onError: (err) => {
      const d = err.response?.data || {};
      toast.error((lang === "en" ? d.message_en : d.message_fr) || d.message || "Error");
    },
  });
  const saveLocWorkflow = (loc, delta) => locWorkflowMutation.mutate({ loc, delta });
  // PRODUCT PHOTOS (BE migration 20261208a): the per-shop switch; a server without the migration answers 409 photos_not_ready
  const photosMutation = useMutation({
    mutationFn: ({ loc, on }) => api.patch(`/locations/${loc.id}/product-photos`, { show_product_photos: on }),
    onSuccess: () => { toast.success(lang === "en" ? "✓ Saved" : "✓ Enregistré"); qc.invalidateQueries(["locations"]); qc.invalidateQueries({ queryKey: ["bar-quick-items"] }); },
    onError: (err) => {
      const d = err.response?.data || {};
      toast.error((lang === "en" ? d.message_en : d.message_fr) || d.message || "Error");
    },
  });
  const salesModeMutation = useMutation({
    mutationFn: ({ loc, mode, confirm }) =>
      api.patch(`/locations/${loc.id}/sales-mode`, { sales_mode: mode, ...(confirm ? { confirm: true } : {}) }),
    onSuccess: (_r, vars) => {
      setModeConfirm(null);
      toast.success(vars.mode === "cashier"
        ? (lang === "en" ? `${locationLabel(vars.loc, lang)}: cashier workflow ON` : `${locationLabel(vars.loc, lang)} : circuit caissier ACTIVÉ`)
        : (lang === "en" ? `${locationLabel(vars.loc, lang)}: direct selling` : `${locationLabel(vars.loc, lang)} : vente directe`));
      qc.invalidateQueries(["locations"]);
      // The nav gate and both badges read this key; without it the sidebar keeps
      // the old mode until the 60s poll comes round.
      qc.invalidateQueries({ queryKey: ["ticket-summary"] });
    },
    onError: (err, vars) => {
      const b = err?.response?.data || {};
      if (b.code === "tickets_outstanding") {
        setModeConfirm({ loc: vars.loc, pending: b.pending_count || 0,
          message: (lang === "en" ? b.message_en : b.message_fr) || b.message });
        return; // state, not a toast — this needs a decision, not a notification
      }
      toast.error((lang === "en" ? b.message_en : b.message_fr) || b.message || "Error");
    },
  });

  // ── STAFF MUTATIONS ────────────────────────────────────────────────────────
  // Whether the HR-lite enrichment applies (Pro Plus + owner). Basic
  // create/edit always runs via /auth/users for every plan/role.
  const canHrLite = isOwner && hasFeature(effectivePlan, "staff_maintenance");

  // Persist the HR-lite profile + photo for a known user id. No-op unless
  // entitled. Runs AFTER the basic /auth/users write so the user row exists.
  async function persistHrLite(userId) {
    if (!canHrLite || !userId) return;
    await api.put("/staff/" + userId + "/profile", {
      job_title: staffForm.job_title || null,
      hire_date: staffForm.hire_date || null,
      employment_type: staffForm.employment_type || null,
      salary_amount: staffForm.salary_amount === "" ? null : staffForm.salary_amount,
      salary_period: staffForm.salary_period || null,
      salary_currency: staffForm.salary_currency || null,
      emergency_contact_name: staffForm.emergency_contact_name || null,
      emergency_contact_phone: staffForm.emergency_contact_phone || null,
      national_id: staffForm.national_id || null,
      notes: staffForm.notes || null,
    });
    if (staffForm._photoData) {
      await api.post("/staff/" + userId + "/photo", { image: staffForm._photoData });
    } else if (staffForm._photoRemove && staffForm.photo_url) {
      await api.delete("/staff/" + userId + "/photo");
    }
  }

  const addStaffMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/auth/users", buildStaffPayload(staffForm, effectivePlan));
      const newId = res?.data?.data?.id;
      await persistHrLite(newId);
      return res;
    },
    onSuccess: () => {
      toast.success(lang === "en" ? "Staff member added!" : "Personnel ajouté!");
      setShowAddStaff(false);
      setStaffForm({ ...BLANK_STAFF, salary_currency: orgCur });
      qc.invalidateQueries(["staff"]);
    },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  const updateStaffMutation = useMutation({
    mutationFn: async () => {
      await api.patch("/auth/users/" + editStaff.id, buildStaffPayload(staffForm, effectivePlan));
      await persistHrLite(editStaff.id);
    },
    onSuccess: () => {
      toast.success(lang === "en" ? "Staff updated!" : "Personnel mis à jour!");
      setEditStaff(null);
      setStaffForm({ ...BLANK_STAFF, salary_currency: orgCur });
      qc.invalidateQueries(["staff"]);
    },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  // MP-MANAGER-DELEGATION Phase 2: deactivate via the PATCH is_active:false path — the
  // same properly-gated endpoint (owner, or a can_manage_staff manager on a cashier),
  // closing the old "PATCH loophole" where that path was ungated. Bilingual error surfaced
  // so a refused non-delegated manager / non-cashier target sees exactly why.
  const deactivateStaffMutation = useMutation({
    mutationFn: (id) => api.patch("/auth/users/" + id, { is_active: false }),
    onSuccess: () => { toast.success(lang === "en" ? "Staff deactivated!" : "Personnel désactivé!"); setConfirmDeactivate(null); refreshStaffLists(qc); },
    onError: (err) => {
      const d = err.response?.data || {};
      toast.error((lang === "en" ? (d.message_en || d.message) : (d.message_fr || d.message)) || "Error");
    }
  });

  const reactivateStaffMutation = useMutation({
    mutationFn: (id) => api.patch("/auth/users/" + id, { is_active: true }),
    onSuccess: () => { toast.success(lang === "en" ? "Staff reactivated!" : "Personnel réactivé!"); refreshStaffLists(qc); },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  // ── SHOP SETTINGS MUTATIONS ────────────────────────────────────────────────
  // MP-SETTINGS-CONTROL-FLAGS: money-control toggles whose SILENT revert has real
  // consequences. The Save stamps settings_control_intent:true whenever one of these is in
  // the delta, so the backend can tell a deliberate change from a stale full-object write.
  // MP-DRAWER-REVEAL: hide_drawer_amount joins these. It defaults ON, so a stale
  // full-object PATCH flipping it OFF would unmask every till figure on every phone in
  // the org — the exact failure the gate exists to prevent. Intent-gated like the rest.
  const CONTROL_FLAGS = ["transfer_receipt_confirmation_enabled", "transfer_require_second_person", "transfer_owner_cancel_lock", "cashier_undo_requires_approval", "hide_drawer_amount"];
  const saveShopMutation = useMutation({
    // MP-SETTINGS-DIRTY-TRACKING: diff the live form against the last-saved snapshot and PATCH
    // ONLY changed fields. The test is "differs from snapshot", NOT "is falsy" — a field the
    // owner genuinely set to false still differs and is sent; an untouched field is omitted so
    // it can never be reverted by this Save.
    mutationFn: () => {
      const snap = savedSnapshotRef.current || {};
      const delta = {};
      for (const k of Object.keys(shopForm)) {
        if (shopForm[k] !== snap[k]) delta[k] = shopForm[k];
      }
      nextSnapshotRef.current = { ...shopForm };  // promoted to saved on success
      if (Object.keys(delta).length === 0) {
        return Promise.resolve({ data: { success: true, data: null, message: "no-change" } });
      }
      if (CONTROL_FLAGS.some(f => Object.prototype.hasOwnProperty.call(delta, f))) {
        delta.settings_control_intent = true;
      }
      return api.patch("/settings", delta);
    },
    onSuccess: () => {
      // The values we just sent are now the persisted baseline for the next diff.
      if (nextSnapshotRef.current) savedSnapshotRef.current = nextSnapshotRef.current;
      toast.success(lang === "en" ? "✓ Settings saved!" : "✓ Paramètres sauvegardés!", { duration: 3000 });
      qc.invalidateQueries(["org-settings"]);
      // Mode flip changes shift-resolution semantics across the
      // app; invalidate current-shift + open-in-org so the
      // indicator and warning panel reflect the new mode.
      qc.invalidateQueries({ queryKey: ["current-shift"] });
      qc.invalidateQueries({ queryKey: ["shifts-open-in-org"] });
    },
    onError: (err) => {
      const d = err.response?.data;
      if (err.response?.status === 409 && d?.code === "SHIFTS_STILL_OPEN") {
        qc.invalidateQueries({ queryKey: ["shifts-open-in-org"] });
      }
      toast.error(d?.message || "Error");
    }
  });


  // ── DOZIE QUERIES & MUTATIONS ─────────────────────────────────────────────
  const { data: dozieStatusData, isLoading: dozieLoading } = useQuery({
    queryKey: ["dozie-status"],
    queryFn: () => api.get("/dozie/status").then(r => r.data),
    enabled: tab === "dozie" && isOwner
  });
  const dozieStatus = dozieStatusData?.data;
  // FU.5 — pause/reopen entire Dozie shop. Same backend logic as the
  // seller HTML's toggle, but resolved through the MP-authenticated
  // /api/dozie/shop-pause endpoint (linked_mp_org_id → seller id).
  const shopPaused = dozieStatus?.identity?.status === "paused";
  const pauseShopMutation = useMutation({
    mutationFn: () => api.post("/dozie/shop-pause"),
    onSuccess: () => {
      toast.success(lang === "en" ? "⏸ Stenamo Market shop paused" : "⏸ Boutique Stenamo Market en pause");
      qc.invalidateQueries(["dozie-status"]);
    },
    onError: (err) => {
      const d = err.response?.data || {};
      if (err.response?.status === 409 && d.pending_count) {
        toast.error(lang === "en"
          ? `${d.pending_count} pending order(s) — settle before pausing`
          : `${d.pending_count} commande(s) en cours — réglez-les d'abord`);
      } else {
        toast.error(d.message || "Error");
      }
    }
  });
  const reopenShopMutation = useMutation({
    mutationFn: () => api.post("/dozie/shop-reopen"),
    onSuccess: () => {
      toast.success(lang === "en" ? "✓ Stenamo Market shop reopened" : "✓ Boutique Stenamo Market rouverte");
      qc.invalidateQueries(["dozie-status"]);
    },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  const activateDozieMutation = useMutation({
    mutationFn: () => api.post("/dozie/activate", dozieForm),
    onSuccess: (res) => {
      toast.success(lang === "en" ? "✓ Linked to Stenamo Market!" : "✓ Lié à Stenamo Market!");
      qc.invalidateQueries(["dozie-status"]);
    },
    onError: (err) => toast.error(err.response?.data?.message || "Error")
  });

  // MP-DOZIE-ACTIVATE-UI: PIN-only mutation. Used by State B
  // (initial PIN set on auto-linked org) and State C Change PIN.
  // Backend /dozie/activate handles both via its SAME-ORG branch —
  // sends back mode: "initial_pin_set" | "pin_changed" so we can
  // localize the toast.
  const setDoziePinMutation = useMutation({
    mutationFn: () => api.post("/dozie/activate", { dozie_pin: doziePinForm.new_pin }),
    onSuccess: (res) => {
      const mode = res?.data?.data?.mode;
      const msg = mode === "pin_changed"
        ? (lang === "en" ? "✓ Stenamo Market PIN updated" : "✓ PIN Stenamo Market mis à jour")
        : (lang === "en" ? "✓ Stenamo Market PIN set — you can now sell on Stenamo Market" : "✓ PIN Stenamo Market défini — vous pouvez vendre sur Stenamo Market");
      toast.success(msg);
      setDoziePinForm({ new_pin: "", confirm_pin: "" });
      setShowChangeDoziePin(false);
      setDoziePinError("");
      qc.invalidateQueries(["dozie-status"]);
    },
    onError: (err) => setDoziePinError(err.response?.data?.message || "Error")
  });

  const handleDoziePinSave = () => {
    if (doziePinForm.new_pin.length !== 4 || !/^\d{4}$/.test(doziePinForm.new_pin)) {
      setDoziePinError(lang === "en" ? "PIN must be exactly 4 digits" : "PIN doit être exactement 4 chiffres");
      return;
    }
    if (doziePinForm.new_pin !== doziePinForm.confirm_pin) {
      setDoziePinError(lang === "en" ? "PINs don't match" : "Les PIN ne correspondent pas");
      return;
    }
    setDoziePinError("");
    setDoziePinMutation.mutate();
  };

  const locations = locData?.data || [];
  const staff = staffData?.data || [];
  const activeStaff = staff.filter(s => s.is_active);
  const inactiveStaff = staff.filter(s => !s.is_active);

  const openEdit = (loc) => { setEditLoc(loc); setLocForm({ name: loc.name, type: loc.type, address: loc.address || "", phone: loc.phone || "" }); };
  const openEditStaff = async (s) => {
    setEditStaff(s);
    // Seed basics immediately (so the modal renders without waiting).
    setStaffForm({
      ...BLANK_STAFF,
      full_name: s.full_name, phone: s.phone, password: "", role: s.role,
      assigned_location_id: s.assigned_location_id || "",
      photo_url: s.photo_url || "",
    });
    // Owner + Pro Plus: fetch the full HR-lite profile (incl owner-only
    // national_id / salary) and merge it in. Managers / non-Pro-Plus skip this
    // (the endpoint is owner+Pro-Plus gated) and only see the basic fields.
    if (isOwner && hasFeature(effectivePlan, "staff_maintenance")) {
      try {
        const r = await api.get("/staff/" + s.id + "/profile");
        const p = r.data?.data;
        if (p) setStaffForm(f => ({
          ...f,
          job_title: p.job_title || "",
          hire_date: p.hire_date || "",
          employment_type: p.employment_type || "",
          salary_amount: p.salary_amount ?? "",
          salary_period: p.salary_period || "per_month",
          salary_currency: p.salary_currency || orgCur,
          emergency_contact_name: p.emergency_contact_name || "",
          emergency_contact_phone: p.emergency_contact_phone || "",
          national_id: p.national_id || "",
          notes: p.notes || "",
          photo_url: p.photo_url || s.photo_url || "",
        }));
      } catch (e) { /* non-fatal: keep basics */ }
    }
  };
  const setLF = (k, v) => setLocForm(f => ({ ...f, [k]: v }));
  const setSF = (k, v) => setStaffForm(f => ({ ...f, [k]: v }));
  const setFF = (k, v) => setShopForm(f => ({ ...f, [k]: v }));

  // FACTURE letterhead logo. Branding is Premium-gated (logo_url), so a
  // non-Premium org gets the paywall. The picked image is downscaled to a small
  // PNG data URL (max 320px) so it stays light enough to live in the org row +
  // ride along in every /settings response, and renders directly in the
  // printed letterhead <img>. No separate upload endpoint needed.
  const handleLogoFile = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (!canBrand) { setBrandingPaywall(true); return; }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const max = 320;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        // ORANGE FALLBACK: never the picked file as-is (any size) — through the Vercel
        // proxy a body over ~4.5 MB is refused. A 320 px PNG is tens of KB.
        let url = null;
        try { url = canvas.toDataURL("image/png"); } catch { url = null; }
        if (url && url.length <= LOGO_MAX_CHARS) setFF("logo_url", url);
        else toast.error(lang === "en" ? "This logo could not be prepared — try another image." : "Ce logo n'a pas pu être préparé — essayez une autre image.");
      };
      img.onerror = () => toast.error(lang === "en" ? "This image could not be opened" : "Impossible d'ouvrir cette image");
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  const TABS = [
    { key: "locations", en: "Warehouses & Shops", fr: "Magasins & Boutiques" },
    { key: "staff",     en: "Staff",              fr: "Personnel" },
    // MP-CASHIER-PHASE-1b: owner-only. The switch that changes how money is taken
    // in a shop, so it sits beside Staff — the two are used together and the block
    // says so at the point of flipping.
    { key: "workflow",  en: "Sales Workflow",     fr: "Circuit de vente",    ownerOnly: true },
    { key: "shop",      en: "Shop Settings",      fr: "Paramètres boutique", ownerOnly: true },
    { key: "account",   en: "Account",            fr: "Compte" },
    // MP-LITE-MODE-PHASE-1: owner-only Mode tab. In Lite, Partenaire
    // Dozie tab is hidden too (would expose Marketplace controls the
    // toggle was supposed to suppress); the Mode tab itself stays so
    // the owner can opt back into Pro.
    { key: "mode",      en: "Mode",               fr: "Mode",                ownerOnly: true },
    { key: "dozie",     en: "Stenamo Market",   fr: "Stenamo Market",    ownerOnly: true, hideInLite: true },
  ];

  return (
    <div style={{ padding: 24, maxWidth: 900, margin: "0 auto" }}>
      <div className="page-header">
        <h1 className="page-title">{lang === "en" ? "Settings" : "Paramètres"}</h1>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: 4, marginBottom: 24, borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
        {TABS.filter(tb => (!tb.ownerOnly || isOwner) && !(lite && tb.hideInLite) && !(tb.key === "dozie" && !marketAvailable(org))).map(tb => (
          <button key={tb.key} onClick={() => setTab(tb.key)}
            style={{ padding: "10px 20px", background: "none", border: "none", borderBottom: tab === tb.key ? "2px solid var(--brand)" : "2px solid transparent", color: tab === tb.key ? "var(--text-primary)" : "var(--text-muted)", cursor: "pointer", fontSize: 13, fontWeight: tab === tb.key ? 600 : 400, marginBottom: -1 }}>
            {lang === "en" ? tb.en : tb.fr}
          </button>
        ))}
      </div>

      {/* ══ LOCATIONS TAB ══════════════════════════════════════════════════════ */}
      {tab === "locations" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{lang === "en" ? "Your Warehouses & Shops" : "Vos Magasins & Boutiques"}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{lang === "en" ? "Manage your selling locations and warehouses" : "Gérez vos emplacements de vente et entrepôts"}</div>
            </div>
            {isOwner && (
              <button className="btn btn-primary" onClick={() => setShowAddLoc(true)}>+ {lang === "en" ? "Add location" : "Ajouter emplacement"}</button>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* WAREHOUSE MODE: virtual stores get their own section below (they are not places to work in) */}
            {locations.filter(l => !isVirtualStore(l)).map(loc => {
              const isActive = selectedLocation?.id === loc.id;
              // GOODS-BUFFER: the system location — shown, but never active, edited or removed.
              const isBuffer = isGoodsBuffer(loc);
              return (
                // SETTINGS-FIT (2026-12-13): on a phone the actions (Set active + Show product photos + Edit) wrap under the
                // name instead of pushing the card — and the whole page — wider than the screen (vc126 bug, ~390 px).
                <div key={loc.id} data-loc-card={loc.id} style={{ background: "var(--bg-card)", border: `1px solid ${isActive ? "var(--brand)" : "var(--border)"}`, borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, background: loc.type === "warehouse" ? "rgba(251,197,3,0.15)" : "rgba(16,185,129,0.15)", color: loc.type === "warehouse" ? "var(--brand-light)" : "#34d399", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 16, flexShrink: 0 }}>
                    {locationInitial(loc, lang)}
                  </div>
                  <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                    <div data-loc-name style={{ fontWeight: 600, fontSize: 14, overflowWrap: "anywhere" }}>{locationLabel(loc, lang)}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", gap: 10, marginTop: 2, flexWrap: "wrap" }}>
                      <span style={{ background: loc.type === "warehouse" ? "rgba(251,197,3,0.12)" : "rgba(16,185,129,0.12)", color: loc.type === "warehouse" ? "var(--brand-light)" : "#34d399", padding: "1px 8px", borderRadius: 8, fontSize: 11, fontWeight: 600 }}>{locationTypeLabel(loc, lang)}</span>
                      {isBuffer && <span>{lang === "en" ? "Goods land here on release · not a selling location" : "La marchandise arrive ici à la libération · pas un lieu de vente"}</span>}
                      {loc.address && <span>{loc.address}</span>}
                      {loc.phone && <span>{loc.phone}</span>}
                    </div>
                  </div>
                  <div data-loc-actions style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginLeft: "auto" }}>
                    {isBuffer ? null : isActive ? (
                      <span style={{ fontSize: 11, background: "rgba(16,185,129,0.15)", color: "#34d399", padding: "4px 12px", borderRadius: 20, fontWeight: 600 }}>✓ {lang === "en" ? "Active" : "Actif"}</span>
                    ) : (
                      <button className="btn btn-secondary btn-sm" onClick={() => setLocation(loc)}>
                        {lang === "en" ? "Set active" : "Activer"}
                      </button>
                    )}
                    {(isOwner || user?.role === "manager") && !isBuffer && loc.type !== "warehouse" && (
                      // PRODUCT PHOTOS (Peter 2026-12-02): per shop, default OFF; ON → thumbnails on the guest menu + Bar Mode
                      <label data-photos-switch={loc.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" }}>
                        <input type="checkbox" checked={loc.show_product_photos === true} disabled={photosMutation.isPending}
                          onChange={e => photosMutation.mutate({ loc, on: e.target.checked })} />
                        {lang === "en" ? "Show product photos" : "Afficher les photos"}
                      </label>
                    )}
                    {isOwner && !isBuffer && (
                      <button className="btn btn-secondary btn-sm" onClick={() => openEdit(loc)}>
                        {lang === "en" ? "Edit" : "Modifier"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {wh && <VirtualStoresSection lang={lang} locations={locations} />}
        </div>
      )}

      {/* ══ SALES WORKFLOW TAB (MP-CASHIER-PHASE-1b) ═══════════════════════════ */}
      {tab === "workflow" && (
        <div>
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>{lang === "en" ? "Sales Workflow" : "Circuit de vente"}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              {lang === "en"
                ? "How each shop completes a sale. Direct: the salesperson takes the money. Cashier: the salesperson sends the order to a cashier, who takes payment, then a storekeeper hands the goods over."
                : "Comment chaque boutique finalise une vente. Directe : le vendeur encaisse. Caissier : le vendeur envoie la commande au caissier, qui encaisse, puis le magasinier remet la marchandise."}
            </div>
          </div>

          {/* THE LOCKOUT WARNING, at the point of flipping and not in a help page.
              can_receive_payment and can_release_goods default FALSE, so the instant
              a shop flips, nobody there can take payment or release goods except the
              owner and managers. Saying this after the fact is saying it too late. */}
          <div style={{ border: "1px solid #d9a441", background: "rgba(217,164,65,0.10)", borderRadius: 10, padding: "12px 14px", marginBottom: 16, lineHeight: 1.5, fontSize: 13 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              {lang === "en" ? "Before you switch a shop to Cashier" : "Avant de passer une boutique en mode Caissier"}
            </div>
            {lang === "en"
              ? "Staff need permission to take payment or release goods. Nobody except you and your managers can do either until you grant it. Set this in Staff → Permissions first."
              : "Le personnel a besoin d'une autorisation pour encaisser ou remettre la marchandise. Personne, sauf vous et vos gérants, ne pourra le faire tant que vous ne l'accordez pas. Réglez cela dans Personnel → Autorisations d'abord."}
          </div>

          {modeConfirm && (
            <div style={{ border: "1px solid #c94f4f", background: "rgba(201,79,79,0.10)", borderRadius: 10, padding: "14px 16px", marginBottom: 16, lineHeight: 1.5 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>
                {lang === "en" ? "Tickets are still waiting" : "Des tickets attendent encore"}
              </div>
              <div style={{ fontSize: 13 }}>{modeConfirm.message}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button className="btn btn-secondary btn-sm" onClick={() => setModeConfirm(null)}>
                  {lang === "en" ? "Leave it on Cashier" : "Laisser en mode Caissier"}
                </button>
                <button className="btn btn-sm" style={{ background: "#c94f4f", color: "#fff", border: "none" }}
                  disabled={salesModeMutation.isPending}
                  onClick={() => salesModeMutation.mutate({ loc: modeConfirm.loc, mode: "direct", confirm: true })}>
                  {lang === "en"
                    ? `Switch anyway — strand ${modeConfirm.pending}`
                    : `Basculer quand même — abandonner ${modeConfirm.pending}`}
                </button>
              </div>
            </div>
          )}

          {/* Shops only. Nothing is sold at a warehouse, so a selling workflow there
              is meaningless — the server rejects it too, since a filtered list is a
              convenience and not a gate. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {locations.filter(l => l.type !== "warehouse").map(loc => {
              const isCashier = loc.sales_mode === "cashier";
              const busy = salesModeMutation.isPending && salesModeMutation.variables?.loc?.id === loc.id;
              return (
                <div key={loc.id} style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "16px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, background: "rgba(16,185,129,0.15)", color: "#34d399", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 16, flexShrink: 0 }}>
                    {locationInitial(loc, lang)}
                  </div>
                  <div style={{ flex: 1, minWidth: 160 }}>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{locationLabel(loc, lang)}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                      {isCashier
                        ? (lang === "en" ? "Salesperson sends to a cashier" : "Le vendeur envoie au caissier")
                        : (lang === "en" ? "Salesperson completes the sale" : "Le vendeur finalise la vente")}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {["direct", "cashier"].map(m => (
                      <button key={m} disabled={busy}
                        onClick={() => { if (loc.sales_mode !== m) salesModeMutation.mutate({ loc, mode: m }); }}
                        style={{
                          padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700,
                          cursor: busy ? "wait" : (loc.sales_mode === m ? "default" : "pointer"),
                          border: loc.sales_mode === m ? "1.5px solid #34d399" : "1px solid var(--border)",
                          background: loc.sales_mode === m ? "rgba(16,185,129,0.15)" : "transparent",
                          color: loc.sales_mode === m ? "#34d399" : "var(--text-muted)",
                        }}>
                        {m === "direct" ? (lang === "en" ? "Direct" : "Directe") : (lang === "en" ? "Cashier" : "Caissier")}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* ── THE FOUR SETTINGS ────────────────────────────────────────────
              Every default is today's behaviour, so switching a shop to cashier
              mode requires touching NONE of these. That is the property that
              matters; the controls are just how you depart from it. */}
          <div style={{ marginTop: 28 }}>
            <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.4, marginBottom: 10 }}>
              {lang === "en" ? "WORKFLOW OPTIONS" : "OPTIONS DU CIRCUIT"}
            </div>

            {/* Org-wide: how long before uncollected goods alert the owner. */}
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                {lang === "en" ? "Alert me about uncollected goods after" : "M'alerter pour la marchandise non retirée après"}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2, marginBottom: 8 }}>
                {lang === "en"
                  ? "Paid goods that have not been handed over are still on your shelf while the system counts them as sold. This is the only notification the cashier workflow sends."
                  : "La marchandise payée mais non remise est encore en rayon alors que le système la compte comme vendue. C'est la seule notification envoyée par le circuit caissier."}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input className="input" type="number" min={1} max={168} style={{ width: 110 }}
                  value={uncollectedHours}
                  onChange={e => setUncollectedHours(e.target.value)} />
                <span style={{ fontSize: 13 }}>{lang === "en" ? "hours" : "heures"}</span>
                <button className="btn btn-secondary btn-sm"
                  onClick={() => saveOrgWorkflow({ uncollected_alert_hours: Number(uncollectedHours) || 24 })}>
                  {lang === "en" ? "Save" : "Enregistrer"}
                </button>
              </div>
            </div>

            {/* Org-wide: what a newly added shop starts as. */}
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                {lang === "en" ? "New shops start as" : "Les nouvelles boutiques démarrent en"}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2, marginBottom: 8 }}>
                {lang === "en"
                  ? "Only affects shops you add from now on. Existing shops keep whatever they are set to above."
                  : "N'affecte que les boutiques ajoutées à partir de maintenant. Les boutiques existantes gardent leur réglage ci-dessus."}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {["direct", "cashier"].map(m => (
                  <button key={m} onClick={() => saveOrgWorkflow({ default_sales_mode: m })}
                    style={{ padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer",
                      border: (orgWorkflow.default_sales_mode || "direct") === m ? "1.5px solid #34d399" : "1px solid var(--border)",
                      background: (orgWorkflow.default_sales_mode || "direct") === m ? "rgba(16,185,129,0.15)" : "transparent",
                      color: (orgWorkflow.default_sales_mode || "direct") === m ? "#34d399" : "var(--text-muted)" }}>
                    {m === "direct" ? (lang === "en" ? "Direct" : "Directe") : (lang === "en" ? "Cashier" : "Caissier")}
                  </button>
                ))}
              </div>
            </div>

            {/* Per-shop: slip vs called, and offline ticketing. Only meaningful
                where the workflow is actually on, so the list is cashier shops. */}
            {locations.filter(l => l.type !== "warehouse" && l.sales_mode === "cashier").map(loc => (
              <div key={loc.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", marginBottom: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{locationLabel(loc, lang)}</div>

                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {lang === "en" ? "How the customer reaches the cashier" : "Comment le client rejoint le caissier"}
                </div>
                <div style={{ display: "flex", gap: 6, margin: "6px 0 4px" }}>
                  {[
                    { v: "slip",   en: "Printed slip", fr: "Bon imprimé" },
                    { v: "called", en: "Called by number", fr: "Appelé par numéro" },
                  ].map(o => (
                    <button key={o.v} onClick={() => saveLocWorkflow(loc, { ticket_handoff: o.v })}
                      style={{ padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer",
                        border: (loc.ticket_handoff || "slip") === o.v ? "1.5px solid #34d399" : "1px solid var(--border)",
                        background: (loc.ticket_handoff || "slip") === o.v ? "rgba(16,185,129,0.15)" : "transparent",
                        color: (loc.ticket_handoff || "slip") === o.v ? "#34d399" : "var(--text-muted)" }}>
                      {lang === "en" ? o.en : o.fr}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 10 }}>
                  {lang === "en"
                    ? "A slip prints automatically when the salesperson sends the order. If the printer fails they can reprint it, and the cashier can still find the order by the customer's name."
                    : "Un bon s'imprime automatiquement quand le vendeur envoie la commande. Si l'imprimante échoue, il peut le réimprimer, et le caissier peut retrouver la commande par le nom du client."}
                </div>

                <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
                  <input type="checkbox" style={{ marginTop: 3 }}
                    checked={!!loc.ticket_offline_enabled}
                    onChange={e => saveLocWorkflow(loc, { ticket_offline_enabled: e.target.checked })} />
                  <span>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>
                      {lang === "en" ? "Allow raising orders offline" : "Autoriser les commandes hors ligne"}
                    </span>
                    <span style={{ display: "block", fontSize: 12, color: "var(--text-muted)" }}>
                      {lang === "en"
                        ? "Not available yet. Taking payment and handing over already need a connection; raising offline would print a number the till has not accepted."
                        : "Pas encore disponible. Encaisser et remettre nécessitent déjà une connexion ; créer hors ligne imprimerait un numéro que la caisse n'a pas accepté."}
                    </span>
                  </span>
                </label>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ══ STAFF TAB ══════════════════════════════════════════════════════════ */}
      {tab === "staff" && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>{lang === "en" ? "Staff Members" : "Membres du personnel"}</div>
            {canManageStaff && (
              <button className="btn btn-primary" onClick={() => setShowAddStaff(true)}>+ {lang === "en" ? "Add staff" : "Ajouter"}</button>
            )}
          </div>

          {/* Team attendance — consolidated roster (owner + Pro Plus). The
              per-worker detail (Settings → edit staff → Attendance) is unchanged;
              tapping a row here deep-links into it. */}
          {isOwner && hasFeature(effectivePlan, "staff_maintenance") && (
            <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginBottom: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>🕒 {lang === "en" ? "Team attendance" : "Présence de l'équipe"}</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: (teamAttData?.data?.currently_clocked_in_count || 0) > 0 ? "#34d399" : "var(--text-muted)" }}>
                  <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: (teamAttData?.data?.currently_clocked_in_count || 0) > 0 ? "#34d399" : "var(--text-muted)", marginRight: 6 }} />
                  {(teamAttData?.data?.currently_clocked_in_count || 0)} {lang === "en" ? "clocked in now" : "pointés maintenant"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                {[["today", "Today", "Aujourd'hui"], ["week", "This week", "Cette semaine"], ["month", "This month", "Ce mois"], ["all", "All", "Tout"]].map(([v, en, fr]) => (
                  <button key={v} className={teamPeriod === v ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"} onClick={() => setTeamPeriod(v)}>{lang === "en" ? en : fr}</button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 6, marginBottom: 10, fontSize: 12, color: "var(--text-muted)", alignItems: "center" }}>
                <span>{lang === "en" ? "Sort:" : "Tri :"}</span>
                <button className={teamSort === "hours" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"} onClick={() => setTeamSort("hours")}>{lang === "en" ? "Hours" : "Heures"}</button>
                <button className={teamSort === "name" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"} onClick={() => setTeamSort("name")}>{lang === "en" ? "Name" : "Nom"}</button>
              </div>
              {teamAttLoading ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{lang === "en" ? "Loading…" : "Chargement…"}</div>
              ) : (() => {
                const list = [...(teamAttData?.data?.staff || [])].sort((a, b) =>
                  teamSort === "name"
                    ? (a.name || "").localeCompare(b.name || "")
                    : ((b.total_hours || 0) - (a.total_hours || 0)) || (a.name || "").localeCompare(b.name || ""));
                if (!list.length) return <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{lang === "en" ? "No staff." : "Aucun personnel."}</div>;
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {list.map(r => {
                      const rs = roleStyle(r.role);
                      const full = activeStaff.find(x => x.id === r.user_id);
                      return (
                        <div key={r.user_id} onClick={() => full && openEditStaff(full)}
                          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 12px", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, cursor: full ? "pointer" : "default" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                            {r.currently_clocked_in && <span title={lang === "en" ? "clocked in now" : "pointé maintenant"} style={{ width: 8, height: 8, borderRadius: "50%", background: "#34d399", flexShrink: 0 }} />}
                            <span style={{ fontWeight: 600, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
                            <span style={{ fontSize: 10, padding: "1px 8px", borderRadius: 10, background: rs.bg, color: rs.color, fontWeight: 600, flexShrink: 0 }}>
                              {ROLES.find(x => x.value === r.role)?.[lang === "en" ? "en" : "fr"] || r.role}</span>
                            {r.currently_clocked_in && <span style={{ fontSize: 10, fontWeight: 800, color: "#34d399" }}>ON</span>}
                          </div>
                          <div style={{ minWidth: 64, textAlign: "right" }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>{r.total_hours ?? 0} h</div>
                            {r.currently_clocked_in && (r.open_session_hours || 0) > 0 && (
                              <div style={{ fontSize: 10, color: "#34d399", fontWeight: 600 }}>
                                {lang === "en" ? `incl. ${r.open_session_hours}h live` : `dont ${r.open_session_hours}h en cours`}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {staffLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {activeStaff.map(s => {
                const rs = roleStyle(s.role);
                return (
                  // MP-MOBILE-UI: deterministic stack. The previous
                  // flex-wrap fallback (57d4b0a) depended on intrinsic
                  // widths and let rows collapse to ~100px name/phone
                  // when the actions block barely fit inline. Now the
                  // avatar+name+phone group has w-full on mobile so
                  // it occupies the whole row, FORCING the actions
                  // block to wrap to a new line. md+ restores the
                  // inline layout via md:w-auto + md:flex-1.
                  <div key={s.id} className="flex flex-wrap items-center" style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 18px", gap: 14 }}>
                    <div className="flex items-center gap-3.5 w-full md:w-auto md:flex-1 min-w-0">
                      <div style={{ width: 38, height: 38, borderRadius: 10, overflow: "hidden", background: rs.bg, color: rs.color, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 14, flexShrink: 0 }}>
                        {s.photo_url
                          ? <img src={s.photo_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                          : (s.full_name?.charAt(0)?.toUpperCase())}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.full_name}</div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.phone}</div>
                        {/* MP-PROPLUS-CASHIER-LOCATION: show the pinned home location (Pro Plus). */}
                        {s.assigned_location_name && (
                          <div style={{ fontSize: 11, color: "var(--brand-light)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            📍 {s.assigned_location_name}
                          </div>
                        )}
                        {/* MP-LAST-SEEN: presence — only present when the API returned it
                            (owner/manager callers only). Green dot = active in the last
                            ~10 min (heartbeat throttled to 5 min: presence, not live). */}
                        {s.online !== undefined && (
                          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, display: "flex", alignItems: "center", gap: 5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, background: (s.online != null ? s.online : isRecentlyActive(s.last_seen_at)) ? "#34d399" : "#94a3b8" }} />
                            {s.last_seen_at
                              ? `${lang === "en" ? "Active" : "Actif"} ${formatLastSeen(s.last_seen_at, lang === "en")}`
                              : (lang === "en" ? "Never active" : "Jamais actif")}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap" style={{ flexShrink: 0 }}>
                      <span style={{ fontSize: 11, padding: "2px 10px", borderRadius: 12, background: rs.bg, color: rs.color, fontWeight: 600 }}>
                        {ROLES.find(r => r.value === s.role)?.[lang === "en" ? "en" : "fr"] || s.role}
                      </span>
                      {canManageStaff && s.id !== user?.id && (
                        <>
                          <button className="btn btn-secondary btn-sm" onClick={() => openEditStaff(s)}>
                            {lang === "en" ? "Edit" : "Modifier"}
                          </button>
                          <button onClick={() => setConfirmDeactivate(s)}
                            style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}>
                            {lang === "en" ? "Deactivate" : "Désactiver"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {inactiveStaff.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                    {lang === "en" ? "Inactive" : "Inactifs"}
                  </div>
                  {inactiveStaff.map(s => {
                    const rs = roleStyle(s.role);
                    return (
                      // MP-MOBILE-UI: same deterministic stack as the
                      // active row above (avatar+name group takes w-full
                      // on mobile, forcing the Reactivate button to wrap
                      // to a new line).
                      <div key={s.id} className="flex flex-wrap items-center" style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 12, padding: "14px 18px", gap: 14, opacity: 0.6, marginBottom: 8 }}>
                        <div className="flex items-center gap-3.5 w-full md:w-auto md:flex-1 min-w-0">
                          <div style={{ width: 38, height: 38, borderRadius: 10, background: rs.bg, color: rs.color, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 14, flexShrink: 0 }}>
                            {s.full_name?.charAt(0)?.toUpperCase()}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.full_name}</div>
                            <div style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.phone}</div>
                          </div>
                        </div>
                        {isOwner && (
                          <button onClick={() => reactivateStaffMutation.mutate(s.id)}
                            style={{ background: "rgba(16,185,129,0.1)", color: "#34d399", border: "1px solid rgba(16,185,129,0.3)", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 12, flexShrink: 0 }}>
                            ✅ {lang === "en" ? "Reactivate" : "Réactiver"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {staff.length === 0 && (
                <div className="empty-state">
                  <div style={{ fontWeight: 600 }}>{lang === "en" ? "No staff members yet" : "Aucun personnel"}</div>
                </div>
              )}
            </div>
          )}

          {/* Role info box */}
          <div style={{ marginTop: 20, padding: 16, background: "rgba(251,197,3,0.08)", border: "1px solid rgba(251,197,3,0.2)", borderRadius: 12, fontSize: 13, color: "var(--text-secondary)" }}>
            <strong style={{ color: "var(--text-primary)" }}>{lang === "en" ? "Staff roles:" : "Rôles du personnel:"}</strong>
            <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
              {ROLES.filter(r => r.value !== "owner").map(r => (
                <div key={r.value} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 8, background: r.color + "20", color: r.color, fontWeight: 600, minWidth: 80, textAlign: "center" }}>{lang === "en" ? r.en : r.fr}</span>
                  <span style={{ fontSize: 12 }}>
                    {r.value === "cashier" && (lang === "en" ? "POS sales only, no inventory access" : "Ventes POS uniquement, pas d'accès inventaire")}
                    {r.value === "manager" && (lang === "en" ? "Sales + inventory + staff management" : "Ventes + inventaire + gestion personnel")}
                    {r.value === "warehouse" && (lang === "en" ? "Stock management only, no prices visible" : "Gestion du stock uniquement, prix masqués")}
                    {r.value === "accountant" && (lang === "en" ? "Runs the app like a manager, but no staff or billing access" : "Gère l'app comme un gestionnaire, sans accès personnel ni facturation")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ══ SHOP SETTINGS TAB (owner only) ════════════════════════════════════ */}
      {tab === "shop" && isOwner && (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

          {/* Shop Info */}
          <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 20 }}>🏪 {lang === "en" ? "Shop Information" : "Informations boutique"}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <label className="label">{lang === "en" ? "Shop name" : "Nom de la boutique"} *</label>
                <input className="input" value={shopForm.name} onChange={e => setFF("name", e.target.value)} placeholder={PH.storeName} />
              </div>
              {/* FACTURE letterhead: slogan shows under the business name. */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <label className="label">{lang === "en" ? "Slogan" : "Slogan"}</label>
                <input className="input" value={shopForm.slogan} onChange={e => setFF("slogan", e.target.value)} placeholder={lang === "en" ? "Your shop tagline (shown on invoices)" : "Slogan de la boutique (affiché sur les factures)"} />
              </div>
              <div className="form-group">
                <label className="label">{lang === "en" ? "Phone" : "Téléphone"}</label>
                <input className="input" value={shopForm.phone} onChange={e => setFF("phone", e.target.value)} placeholder={PH.phone} />
              </div>
              <div className="form-group">
                <label className="label">{lang === "en" ? "E-mail" : "E-mail"}</label>
                <input className="input" type="email" value={shopForm.email} onChange={e => setFF("email", e.target.value)} placeholder={PH.email} />
              </div>
              <div className="form-group">
                <label className="label">{lang === "en" ? "Owner WhatsApp number" : "WhatsApp du propriétaire"}</label>
                <input className="input" value={shopForm.whatsapp_number} onChange={e => setFF("whatsapp_number", e.target.value)} placeholder={PH.whatsapp} />
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  {lang === "en"
                    ? "Receives the daily report when shifts are closed. Include country code (237 for Cameroon)."
                    : "Reçoit le rapport quotidien à la fermeture du poste. Inclure l'indicatif (237 pour Cameroun)."}
                </div>
              </div>
              <div className="form-group">
                <label className="label">{lang === "en" ? "Address" : "Adresse"}</label>
                <input className="input" value={shopForm.address} onChange={e => setFF("address", e.target.value)} placeholder={PH.shopAddress} />
              </div>
              <div className="form-group">
                <label className="label">{lang === "en" ? "City" : "Ville"}</label>
                <select className="input" value={shopForm.city} onChange={e => setFF("city", e.target.value)}>
                  <option value="">{lang === "en" ? "Select city…" : "Choisir la ville…"}</option>
                  {shopForm.city && !cityOptions.includes(shopForm.city) && (
                    <option value={shopForm.city}>{shopForm.city} {lang === "en" ? "(current)" : "(actuel)"}</option>
                  )}
                  {cityOptions.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              {/* FACTURE letterhead logo (Premium-gated, like receipt branding). */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <label className="label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {lang === "en" ? "Logo (invoice letterhead)" : "Logo (en-tête de facture)"}
                  {!canBrand && (
                    <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 10, background: "rgba(251,191,36,0.15)", color: "#fbbf24", fontWeight: 700 }}>🔒 Premium</span>
                  )}
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  {shopForm.logo_url
                    ? <img src={shopForm.logo_url} alt="logo" style={{ width: 56, height: 56, objectFit: "contain", borderRadius: 8, border: "1px solid var(--border)", background: "#fff" }} />
                    : <div style={{ width: 56, height: 56, borderRadius: 8, border: "1px dashed var(--border)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: "var(--text-muted)" }}>🏪</div>}
                  <label style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-elevated)", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                    {lang === "en" ? "Upload logo" : "Choisir un logo"}
                    <input type="file" accept="image/*" onChange={handleLogoFile} style={{ display: "none" }} />
                  </label>
                  {shopForm.logo_url && (
                    <button type="button" onClick={() => setFF("logo_url", "")}
                      style={{ padding: "8px 12px", borderRadius: 10, border: "1px solid rgba(248,113,113,0.4)", background: "transparent", color: "#f87171", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                      {lang === "en" ? "Remove" : "Retirer"}
                    </button>
                  )}
                </div>
              </div>
              {/* MP-DRAWER-MODE-TOGGLE: drawer mode radio. Spans full
                  width. Save is disabled (with a warning) when the
                  selection differs from saved value AND shifts are
                  still open in the org — flipping mid-shift would
                  produce a mismatched shift-resolution scope. */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <label className="label">
                  {lang === "en" ? "Cash drawer mode" : "Mode de caisse"}
                </label>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}>
                  {[
                    { value: "shared",       en: "Shared drawer",       fr: "Caisse partagée",
                      enHint: "Recommended — one physical till, multiple cashiers share it (one daily count)",
                      frHint: "Recommandé — une seule caisse physique partagée par plusieurs caissiers (un seul comptage par jour)" },
                    { value: "per_cashier",  en: "Per-cashier drawer",  fr: "Caisse par caissier",
                      enHint: "Each cashier has their own till at this location (multiple drawers in parallel)",
                      frHint: "Chaque caissier dispose de sa propre caisse (plusieurs tiroirs en parallèle)" },
                  ].map(opt => {
                    const checked = shopForm.drawer_mode === opt.value;
                    return (
                      <label key={opt.value}
                        style={{
                          display: "flex", alignItems: "flex-start", gap: 10,
                          padding: "10px 14px", borderRadius: 10, cursor: "pointer",
                          background: checked ? "rgba(251,197,3,0.10)" : "var(--bg-elevated)",
                          border: `1px solid ${checked ? "rgba(251,197,3,0.40)" : "var(--border)"}`,
                          transition: "background 0.15s, border-color 0.15s",
                        }}>
                        <input type="radio" name="drawer_mode"
                          checked={checked}
                          onChange={() => setFF("drawer_mode", opt.value)}
                          style={{ marginTop: 3 }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>
                            {lang === "en" ? opt.en : opt.fr}
                            {opt.value === savedDrawerMode && (
                              <span style={{ marginLeft: 8, fontSize: 10, padding: "1px 8px", borderRadius: 8, background: "rgba(16,185,129,0.15)", color: "#34d399", fontWeight: 700 }}>
                                {lang === "en" ? "Current" : "Actuel"}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 3, lineHeight: 1.4 }}>
                            {lang === "en" ? opt.enHint : opt.frHint}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                {drawerModeBlocked && (
                  <div style={{
                    marginTop: 10,
                    background: "rgba(251,191,36,0.10)", border: "1px solid rgba(251,191,36,0.35)",
                    borderRadius: 10, padding: "10px 14px", fontSize: 12, color: "#fbbf24",
                  }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      ⚠ {lang === "en"
                        ? "Close all open shifts before changing this setting."
                        : "Fermez tous les postes ouverts avant de changer ce paramètre."}
                    </div>
                    <div style={{ color: "var(--text-secondary)", lineHeight: 1.5 }}>
                      {lang === "en" ? "Open shifts: " : "Postes ouverts : "}
                      <strong>
                        {openShifts.map(s => s.cashier_name || "?").join(", ")}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              {/* MP-DRAWER-REVEAL: hide the live till figure on PHONES until the viewer
                  re-enters their own PIN. ON by default — a lost/stolen/glanced-at handset
                  shouldn't broadcast how much cash is in the drawer. Desktop is ungated
                  (back office, different threat). The off-switch is for the single-owner
                  shop whose phone never leaves their hand, where the tap is pure friction.
                  Presentational gate: defends a glance, not devtools.

                  PLACED HERE, directly under Cash drawer mode, ON PURPOSE. It first
                  shipped ~15 controls further down this form, next to unrelated staff
                  toggles, and was simply not findable — an off-switch nobody can locate
                  is not an off-switch. Someone thinking about the drawer looks at the
                  drawer settings. */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
                  <div style={{ maxWidth: 320 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>
                      🔒 {lang === "en" ? "Hide the cash amount until password" : "Masquer le montant de la caisse jusqu'au mot de passe"}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, lineHeight: 1.45 }}>
                      {lang === "en"
                        ? "On every device — phone, tablet and computer — the cash amounts (expected drawer, float, counted cash, variance) show as ••••• until you enter your password. They hide again after 90 seconds, or when you leave the screen. Protects you if a phone or computer is lost, stolen or glanced at."
                        : "Sur tous les appareils — téléphone, tablette et ordinateur — les montants de caisse (caisse attendue, fond, espèces comptées, écart) s'affichent ••••• jusqu'à la saisie de votre mot de passe. Ils se masquent après 90 secondes ou dès que vous quittez l'écran. Vous protège si un téléphone ou un ordinateur est perdu, volé ou regardé."}
                    </div>
                  </div>
                  <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                    <input type="checkbox" checked={shopForm.hide_drawer_amount} onChange={e => setFF("hide_drawer_amount", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                    <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.hide_drawer_amount ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                      <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.hide_drawer_amount ? 23 : 3, transition: "0.2s" }} />
                    </span>
                  </label>
                </div>
              </div>

              {/* Sprint A: receipt_footer is part of receipt_branding —
                  Premium only. Non-Premium plans see the input disabled
                  with a lock badge; click opens the paywall modal. */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <label className="label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {lang === "en" ? "Receipt footer" : "Message bas de reçu"}
                  {!canBrand && (
                    <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 10, background: "rgba(251,191,36,0.15)", color: "#fbbf24", fontWeight: 700 }}>
                      🔒 {lang === "en" ? "Premium" : "Premium"}
                    </span>
                  )}
                </label>
                <input className="input"
                  value={shopForm.receipt_footer}
                  onChange={e => canBrand ? setFF("receipt_footer", e.target.value) : null}
                  onClick={() => { if (!canBrand) setBrandingPaywall(true); }}
                  readOnly={!canBrand}
                  style={!canBrand ? { opacity: 0.6, cursor: "pointer" } : {}}
                  placeholder={lang === "en" ? "Thank you for your business!" : "Merci pour votre confiance!"} />
                {!canBrand && (
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                    {lang === "en" ? "Custom receipt branding is a Premium feature." : "La personnalisation du reçu est réservée au plan Premium."}
                  </div>
                )}
              </div>

              {/* MP-RECEIPT-ADVERT: per-org toggle for the "Powered by Mon
                  Partenaire" advert at the bottom of receipts. Default ON. */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10, gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Show Stenamo Book advert on receipts" : "Afficher la pub Stenamo Book sur les reçus"}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{lang === "en"
                      ? "A small \"Powered by Stenamo Book\" line at the very bottom of each receipt."
                      : "Une petite ligne « Propulsé par Stenamo Book » tout en bas de chaque reçu."}</div>
                  </div>
                  <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                    <input type="checkbox" checked={shopForm.receipt_advert_enabled} onChange={e => setFF("receipt_advert_enabled", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                    <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.receipt_advert_enabled ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                      <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.receipt_advert_enabled ? 23 : 3, transition: "0.2s" }} />
                    </span>
                  </label>
                </div>
              </div>

              {/* MP-RECEIPT-CODE-STYLE (Fix 1): which scannable return-lookup code
                  prints on receipts. Automatic = by currency (Cameroon→QR,
                  Nigeria→barcode). */}
              <div className="form-group" style={{ gridColumn: "1 / -1" }}>
                <div style={{ padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{lang === "en" ? "Receipt scan code" : "Code à scanner sur le reçu"}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 10 }}>{lang === "en"
                    ? "The code printed for scanning a receipt back for a return. Barcode suits 1D laser scanners (common in Nigeria); QR scans best on phone cameras."
                    : "Le code imprimé pour scanner un reçu lors d'un retour. Le code-barres convient aux scanners laser 1D (courants au Nigeria) ; le QR se scanne mieux à la caméra."}</div>
                  <select className="input" value={shopForm.receipt_code_style || "auto"} onChange={e => setFF("receipt_code_style", e.target.value)}>
                    <option value="auto">{lang === "en" ? "Automatic (by country)" : "Automatique (selon le pays)"}</option>
                    <option value="barcode">{lang === "en" ? "Barcode (CODE128)" : "Code-barres (CODE128)"}</option>
                    <option value="qr">{lang === "en" ? "QR code" : "Code QR"}</option>
                    <option value="both">{lang === "en" ? "Both (barcode + QR)" : "Les deux (code-barres + QR)"}</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* WhatsApp Alerts */}
          <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 20 }}>📱 {lang === "en" ? "WhatsApp Alerts" : "Alertes WhatsApp"}</div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10, marginBottom: 12 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Auto-send daily report" : "Envoi auto rapport du jour"}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{lang === "en"
                  ? "Prompts WhatsApp send to owner when a shift is closed"
                  : "Propose l'envoi WhatsApp au propriétaire à la fermeture d'un poste"}</div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer" }}>
                <input type="checkbox" checked={shopForm.daily_summary_enabled} onChange={e => setFF("daily_summary_enabled", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.daily_summary_enabled ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.daily_summary_enabled ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>
            {/* MP-REPORT-SIMPLIFY-AND-AUTOSEND: the previous "Send time"
                input drove the 17:30 cron that has been disabled.
                Trigger is now shift-close, not a scheduled time, so
                the input is hidden. daily_summary_time stays in the
                schema for safety in case rollback is needed. */}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Low stock alerts" : "Alertes stock bas"}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{lang === "en" ? "Toggle per product in Inventory" : "Activez par produit dans Inventaire"}</div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer" }}>
                <input type="checkbox" checked={shopForm.low_stock_alerts_enabled} onChange={e => setFF("low_stock_alerts_enabled", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.low_stock_alerts_enabled ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.low_stock_alerts_enabled ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>

            {/* MP-RESTOCK-PROMO-FOOTER: append one Stenamo Book branding line to the
                supplier-order WhatsApp message (Restock only — never receipts/waybill).
                Default ON. */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
              <div style={{ maxWidth: 300 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Add a Stenamo Book promo line to supplier orders" : "Ajouter une ligne promo Stenamo Book aux commandes fournisseurs"}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {lang === "en"
                    ? "One short line at the bottom of the WhatsApp order you send suppliers. Restock only."
                    : "Une courte ligne au bas de la commande WhatsApp envoyée aux fournisseurs. Réapprovisionnement uniquement."}
                </div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                <input type="checkbox" checked={shopForm.promo_footer_enabled} onChange={e => setFF("promo_footer_enabled", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.promo_footer_enabled ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.promo_footer_enabled ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>

            {/* MP-TRANSFER-RECEIVE-CONFIRM (Phase 1): Pro/Pro Plus opt-in. ON → a
                transfer must be Dispatched by the sender then Confirmed at the
                destination before stock lands (stops warehouse-vs-shop disputes).
                OFF → today's instant one-tap complete. Only shown on Pro/Pro Plus. */}
            {["pro", "pro_plus"].includes(effectivePlan) && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
                <div style={{ maxWidth: 300 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Transfer receive-confirmation" : "Confirmation de réception des transferts"}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {lang === "en"
                      ? "The destination must confirm what arrived before stock is added. Sender dispatches, receiver confirms."
                      : "La destination doit confirmer ce qui est arrivé avant l'ajout du stock. L'expéditeur envoie, le récepteur confirme."}
                  </div>
                </div>
                <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                  <input type="checkbox" checked={shopForm.transfer_receipt_confirmation_enabled} onChange={e => setFF("transfer_receipt_confirmation_enabled", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                  <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.transfer_receipt_confirmation_enabled ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                    <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.transfer_receipt_confirmation_enabled ? 23 : 3, transition: "0.2s" }} />
                  </span>
                </label>
              </div>
            )}

            {/* MP-TRANSFER-RECEIVE-CONFIRM (Phase 2, Part 3): require a DIFFERENT person
                to confirm. Only relevant when confirmation is on; one-person shops turn
                it off to sign both ends themselves. Nested under the confirmation toggle. */}
            {["pro", "pro_plus"].includes(effectivePlan) && shopForm.transfer_receipt_confirmation_enabled && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10, marginLeft: 16, borderLeft: "2px solid var(--border)" }}>
                <div style={{ maxWidth: 300 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Require a different person to confirm" : "Exiger une autre personne pour confirmer"}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {lang === "en"
                      ? "Turn off for one-person shops (sign both ends yourself)."
                      : "Désactivez pour les boutiques à une personne (signez les deux étapes vous-même)."}
                  </div>
                </div>
                <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                  <input type="checkbox" checked={shopForm.transfer_require_second_person} onChange={e => setFF("transfer_require_second_person", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                  <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.transfer_require_second_person ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                    <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.transfer_require_second_person ? 23 : 3, transition: "0.2s" }} />
                  </span>
                </label>
              </div>
            )}

            {/* MP-TRANSFER-GOVERNANCE Part 4: per-org owner-cancel lock. When ON, a manager you
                granted cancel rights can cancel STAFF transfers but not YOUR (the owner's). */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
              <div style={{ maxWidth: 320 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Only the owner can cancel an owner's transfer" : "Seul le propriétaire peut annuler un transfert du propriétaire"}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {lang === "en"
                    ? "On: a manager with cancel rights can cancel staff transfers but not yours. Off: a granted manager can cancel any transfer, including yours."
                    : "Activé : un responsable autorisé peut annuler les transferts du personnel mais pas les vôtres. Désactivé : un responsable autorisé peut annuler n'importe quel transfert, y compris les vôtres."}
                </div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                <input type="checkbox" checked={shopForm.transfer_owner_cancel_lock} onChange={e => setFF("transfer_owner_cancel_lock", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.transfer_owner_cancel_lock ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.transfer_owner_cancel_lock ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>

            {/* MP-STALE-TRUST-LOCKOUT: how long a staff phone may keep working OFFLINE before
                it must reconnect. Plain language for a shop owner; available on every plan.
                The owner is never locked out; this only affects other staff. */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
              <div style={{ maxWidth: 320 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {lang === "en" ? "How long staff can work offline" : "Durée de travail hors ligne du personnel"}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {lang === "en"
                    ? "If a staff phone has no internet for longer than this, the app locks until it reconnects. You (the owner) are never locked out."
                    : "Si le téléphone d'un employé n'a pas internet plus longtemps que ça, l'application se bloque jusqu'à la reconnexion. Vous (le propriétaire) n'êtes jamais bloqué."}
                </div>
              </div>
              <select
                value={shopForm.max_offline_hours}
                onChange={e => setFF("max_offline_hours", Number(e.target.value))}
                style={{ flexShrink: 0, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-primary)", fontSize: 13 }}
              >
                <option value={4}>{lang === "en" ? "4 hours" : "4 heures"}</option>
                <option value={8}>{lang === "en" ? "8 hours" : "8 heures"}</option>
                <option value={12}>{lang === "en" ? "12 hours" : "12 heures"}</option>
                <option value={24}>{lang === "en" ? "1 day (24h)" : "1 jour (24h)"}</option>
                <option value={48}>{lang === "en" ? "2 days (48h)" : "2 jours (48h)"}</option>
                <option value={72}>{lang === "en" ? "3 days (72h)" : "3 jours (72h)"}</option>
              </select>
            </div>

            {/* MP-STAFF-ACTIVITY-LEDGER Phase 4: let each staff member see their OWN activity
                record (never anyone else's). Off by default — the boss opts in. */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
              <div style={{ maxWidth: 320 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {lang === "en" ? "Let staff see their own activity" : "Laisser le personnel voir sa propre activité"}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {lang === "en"
                    ? "Each staff member can open a list of only their OWN actions (sales, transfers, goods). They never see other staff. Off = only you see the log."
                    : "Chaque employé peut voir la liste de ses PROPRES actions uniquement (ventes, transferts, marchandises). Il ne voit jamais les autres. Désactivé = vous seul voyez le journal."}
                </div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                <input type="checkbox" checked={shopForm.staff_can_view_own_activity} onChange={e => setFF("staff_can_view_own_activity", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.staff_can_view_own_activity ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.staff_can_view_own_activity ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>

            {/* MP-UNDO-TO-CART: let cashiers undo their OWN recent sale (30-min/same-shift
                window) WITHOUT owner/manager approval. OFF by default (approval required).
                Toggle is the INVERSE of the stored cashier_undo_requires_approval flag.
                Owner-only tab; Pro/Pro Plus (undo is a Pro feature). */}
            {["pro", "pro_plus"].includes(effectivePlan) && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10 }}>
                <div style={{ maxWidth: 300 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{lang === "en" ? "Let cashiers undo their own recent sale without approval" : "Laisser les caissiers annuler leur vente récente sans approbation"}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {lang === "en"
                      ? "Only their own sale, within 30 min, same shift. Still fully recorded. Off = owner/manager approval required."
                      : "Uniquement leur propre vente, sous 30 min, même poste. Toujours enregistré. Désactivé = approbation requise."}
                  </div>
                </div>
                <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                  <input type="checkbox" checked={!shopForm.cashier_undo_requires_approval} onChange={e => setFF("cashier_undo_requires_approval", !e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                  <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: !shopForm.cashier_undo_requires_approval ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                    <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: !shopForm.cashier_undo_requires_approval ? 23 : 3, transition: "0.2s" }} />
                  </span>
                </label>
              </div>
            )}

            {/* MP-WHATSAPP-ALERTS: paid add-on (owner billing toggle). Turning it
                on adds the monthly fee to the NEXT subscription bill (plan
                discounts never apply to it). The alerts themselves stay inert
                until the global WHATSAPP_ALERTS_ENABLED flag is on server-side —
                so this only governs entitlement + billing, never live sends. */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", background: "var(--bg-elevated)", borderRadius: 10, marginTop: 12 }}>
              <div style={{ paddingRight: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {lang === "en" ? "WhatsApp instant alerts" : "Alertes WhatsApp instantanées"}
                  {waAlertsFee > 0 && (
                    <span style={{ color: "var(--brand)", fontWeight: 700 }}>
                      {" "}+{Math.round(waAlertsFee).toLocaleString("en-US").replace(/,/g, " ")} {waAlertsCur}/{lang === "en" ? "mo" : "mois"}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{lang === "en"
                  ? "Shift close + staff oversight, up to 5/day. Billed on your next subscription."
                  : "Fermeture de caisse + surveillance du personnel, jusqu'à 5/jour. Facturé sur votre prochain abonnement."}</div>
              </div>
              <label style={{ position: "relative", width: 44, height: 24, cursor: "pointer", flexShrink: 0 }}>
                <input type="checkbox" checked={shopForm.whatsapp_alerts_addon} onChange={e => setFF("whatsapp_alerts_addon", e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{ position: "absolute", inset: 0, borderRadius: 12, background: shopForm.whatsapp_alerts_addon ? "var(--brand)" : "var(--border)", transition: "0.2s" }}>
                  <span style={{ position: "absolute", width: 18, height: 18, borderRadius: "50%", background: "#fff", top: 3, left: shopForm.whatsapp_alerts_addon ? 23 : 3, transition: "0.2s" }} />
                </span>
              </label>
            </div>
            {shopForm.whatsapp_alerts_addon && (
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8, padding: "0 4px" }}>
                {lang === "en"
                  ? "✓ The add-on fee will be added to your next subscription charge."
                  : "✓ Les frais de l'option seront ajoutés à votre prochain paiement d'abonnement."}
              </div>
            )}
          </div>

          {/* VAT PHASE 1: Tax / VAT — its own card and its own Save (PUT /settings/tax), off by default */}
          <TaxSettingsCard lang={lang} org={shopResp?.data || null} />

          {/* OWNER-PIN RETIRED (2026-10-16): the "Owner PIN" card wrote its digits into the
              owner's LOGIN password (pa_users.pin_hash). Nothing reads a separate PIN any more —
              every approval asks for the login password — so the card is gone. */}
          {/* Save button */}
          <button onClick={() => saveShopMutation.mutate()}
            disabled={saveShopMutation.isPending || drawerModeBlocked}
            className="btn btn-primary" style={{ height: 48, fontSize: 15, fontWeight: 700 }}>
            {saveShopMutation.isPending
              ? "..."
              : drawerModeBlocked
                ? (lang === "en" ? "🔒 Close shifts to save" : "🔒 Fermez les postes pour sauvegarder")
                : (lang === "en" ? "✓ Save Settings" : "✓ Sauvegarder")}
          </button>
        </div>
      )}

      {/* ══ ACCOUNT TAB ════════════════════════════════════════════════════════ */}
      {tab === "account" && (
        <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
          <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 20 }}>{lang === "en" ? "Account Information" : "Informations du compte"}</div>
          <div style={{ display: "grid", gap: 12 }}>
            {[
              { label: lang === "en" ? "Business name" : "Nom de la boutique", value: org?.name },
              { label: lang === "en" ? "Your name" : "Votre nom", value: user?.full_name },
              { label: lang === "en" ? "Phone" : "Téléphone", value: user?.phone },
              { label: "Role", value: ROLES.find(r => r.value === user?.role)?.[lang === "en" ? "en" : "fr"] || user?.role },
            ].map(item => (
              <div key={item.label} style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: "1px solid var(--border)" }}>
                <span style={{ color: "var(--text-secondary)", fontSize: 13 }}>{item.label}</span>
                <span style={{ fontWeight: 500, fontSize: 13 }}>{item.value}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 8, flexWrap: "wrap" }}>
            {/* MP-LANGUAGE-PERSIST: was a bare setLang() — it changed the display and
                never saved the choice, so notifications kept arriving in the old
                language. setLanguage() writes pa_users.language too. */}
            <button className="btn btn-secondary" onClick={() => setLanguage(lang === "en" ? "fr" : "en")}>
              🌐 {lang === "en" ? "Switch to Français" : "Switch to English"}
            </button>
            {/* MP-RESTRICTED-MODE (B2): subscription entry point — always reachable. */}
            <Link to="/request-activation" className="btn btn-primary" style={{ textDecoration: "none" }}>
              💳 {lang === "en" ? "Manage subscription" : "Gérer l'abonnement"}
            </Link>
          </div>

          {/* STENAMO-RECEIPTS: owner (or allowed manager) — the card hides itself on 403 */}
          {(user?.role === "owner" || user?.role === "manager") && <SubscriptionReceiptsCard lang={lang} />}

          {/* CHANGE PASSWORD (2026-10-16): replaces the retired Owner PIN card — the login password. */}
          <div style={{ marginTop: 20 }}><ChangePasswordCard en={lang === "en"} /></div>

          {/* MP-PUSH: per-user alert status. On the Account tab (not Shop) because it is
              a PER-DEVICE, PER-USER setting — a cashier needs it as much as the owner.
              Hidden entirely on the web build, where push doesn't exist. */}
          <PushAlertsCard lang={lang} />
          <AppLockSettingsCard lang={lang} />
        </div>
      )}

      {/* ══ MODE TAB (Lite / Pro) ═════════════════════════════════════════════
          MP-LITE-MODE-PHASE-1: owner-only switch between simplified
          (Lite) and full-feature (Pro) UI. Confirms before flipping
          so a misclick doesn't silently demote a Pro user. */}
      {tab === "mode" && isOwner && (
        <div>
          <WarehouseModeOrgSwitch lang={lang} effectivePlan={effectivePlan} />
          <BarModeOrgSwitch lang={lang} effectivePlan={effectivePlan} isOwner={isOwner} locations={locations} />
          <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 16, padding: 24, marginBottom: 20 }}>
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 8 }}>
              {lang === "en" ? "App Mode" : "Mode de l'application"}
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 20, lineHeight: 1.55 }}>
              {lang === "en"
                ? "Simple view hides advanced surfaces (Notifications, Marketplace, Operations dashboard, by-location reports, bulk Transfers) so the app stays simple for day-to-day till work. Full view reveals everything. You can switch back at any time."
                : "La Vue simple masque les surfaces avancées (Notifications, Marché, Tableau opérations, rapports par site, transferts en lot) pour garder l'application simple pour le travail quotidien à la caisse. La Vue complète révèle tout. Vous pouvez basculer à tout moment."}
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{
                flex: "1 1 240px",
                background: lite ? "rgba(16,185,129,0.10)" : "var(--bg-elevated)",
                border: `1px solid ${lite ? "rgba(16,185,129,0.45)" : "var(--border)"}`,
                borderRadius: 12, padding: "14px 16px",
              }}>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                  {lite ? "✓ " : ""}{lang === "en" ? "Simple view" : "Vue simple"}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {lang === "en" ? "Currently active" : "Actuellement actif"}{lite ? "" : (lang === "en" ? " when toggled on" : " si activé")}
                </div>
              </div>
              <div style={{
                flex: "1 1 240px",
                background: !lite ? "rgba(251,197,3,0.12)" : "var(--bg-elevated)",
                border: `1px solid ${!lite ? "rgba(251,197,3,0.45)" : "var(--border)"}`,
                borderRadius: 12, padding: "14px 16px",
              }}>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                  {!lite ? "✓ " : ""}{lang === "en" ? "Full view" : "Vue complète"}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  {!lite ? (lang === "en" ? "Currently active" : "Actuellement actif") : (lang === "en" ? "Full feature set" : "Toutes les fonctionnalités")}
                </div>
              </div>
            </div>
            {/* MP-MODE-TRIAL-REWORK: context note under the two cards. */}
            {lite && trial.trial_active && (
              <div style={{ marginTop: 16, padding: "10px 14px", background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.35)", borderRadius: 10, fontSize: 12, color: "#fbbf24" }}>
                ⏳ {lang === "en"
                  ? `Free trial active — ${trial.trial_days_remaining} day${trial.trial_days_remaining === 1 ? '' : 's'} left. You have full access; switching views is free. Subscribe before it ends to keep Full view.`
                  : `Essai gratuit actif — ${trial.trial_days_remaining} jour${trial.trial_days_remaining === 1 ? '' : 's'} restant${trial.trial_days_remaining === 1 ? '' : 's'}. Accès complet ; changer de vue est gratuit. Abonnez-vous avant la fin pour garder la Vue complète.`}
              </div>
            )}
            {lite && !trial.can_use_full_view && (
              <div style={{ marginTop: 16, padding: "10px 14px", background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.35)", borderRadius: 10, fontSize: 12, color: "#f87171" }}>
                🔒 {lang === "en"
                  ? "Your free trial has ended. Full view requires a subscription (Lite, Pro or Pro Plus)."
                  : "Votre essai gratuit est terminé. La Vue complète nécessite un abonnement (Lite, Pro ou Pro Plus)."}
              </div>
            )}
            {/* CTA — context-aware. Simple→Full: free switch if entitled (trial or
                paid), else opens the payment/subscription form. Full→Simple: always free. */}
            <button
              onClick={() => {
                if (!lite) { setShowModeConfirm(true); return; }            // Full → Simple
                if (trial.can_use_full_view) { setShowModeConfirm(true); }  // Simple → Full (entitled)
                else { window.dispatchEvent(new CustomEvent("mp-open-upgrade")); } // → payment
              }}
              disabled={modeSaving}
              className="btn btn-primary"
              style={{ marginTop: 20, fontWeight: 700 }}>
              {lite
                ? (lang === "en" ? "Switch to Full view" : "Passer à la Vue complète")
                : (lang === "en" ? "Switch to Simple view" : "Passer à la Vue simple")}
            </button>
          </div>
        </div>
      )}

      {/* Confirm modal for Mode switch. Inline rather than a shared
          shell so the copy can be specific. */}
      {showModeConfirm && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 3500, padding: 16 }}>
          <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 14, width: "100%", maxWidth: 420, padding: 24 }}>
            <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 10 }}>
              {lite
                ? (lang === "en" ? "Switch to Full view?" : "Passer à la Vue complète ?")
                : (lang === "en" ? "Switch to Simple view?" : "Passer à la Vue simple ?")}
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.55, marginBottom: 18 }}>
              {lite
                ? (lang === "en"
                    ? "Full view reveals Notifications, Marketplace, Operations dashboard, by-location reports, and bulk Transfers. You can return to Simple at any time."
                    : "La Vue complète révèle Notifications, Marché, Tableau opérations, rapports par site et transferts en lot. Vous pouvez revenir à la Vue simple à tout moment.")
                : (lang === "en"
                    ? "Simple view hides advanced surfaces so the app stays simple. Day-to-day till work is unaffected. You can return to Full at any time."
                    : "La Vue simple masque les surfaces avancées pour garder l'application simple. Le travail quotidien à la caisse n'est pas affecté. Vous pouvez revenir à la Vue complète à tout moment.")}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} disabled={modeSaving} onClick={() => setShowModeConfirm(false)}>
                {lang === "en" ? "Cancel" : "Annuler"}
              </button>
              <button className="btn btn-primary" style={{ flex: 1, fontWeight: 700 }} disabled={modeSaving} onClick={flipMode}>
                {modeSaving ? "..." : (lang === "en" ? "Confirm" : "Confirmer")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ PARTENAIRE DOZIE TAB ══════════════════════════════════════════════ */}
      {tab === "dozie" && (
        <div>
          <div style={{ background: "linear-gradient(135deg, rgba(201,168,76,0.12), rgba(26,43,74,0.3))", border: "1px solid rgba(201,168,76,0.3)", borderRadius: 16, padding: 24, marginBottom: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
              <div style={{ fontSize: 32 }}>✦</div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 17 }}>Stenamo Market</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {lang === "en" ? "Wholesale & B2B marketplace" : "Marché de gros & B2B"}
                </div>
              </div>
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
              {lang === "en"
                ? "Connect your Stenamo Book account to Stenamo Market. Your products will be listed for wholesale buyers, and you can log in to Stenamo Market using your phone number."
                : "Connectez votre compte Stenamo Book à Stenamo Market. Vos produits seront listés pour les acheteurs en gros, et vous pourrez vous connecter à Stenamo Market avec votre numéro de téléphone."}
            </div>
          </div>

          {dozieLoading ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading...</div>
          ) : isSilverBlocked ? (
            <div style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 16, padding: 24, textAlign: "center" }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>🔒</div>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                {lang === "en" ? "Gold or Premium required" : "Gold ou Premium requis"}
              </div>
              <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16, lineHeight: 1.6 }}>
                {lang === "en"
                  ? "Stenamo Market is available on Gold (3 cities) and Premium (all cities) plans."
                  : "Stenamo Market est disponible sur les plans Gold (3 villes) et Premium (toutes les villes)."}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "center", fontSize: 12, marginBottom: 16 }}>
                <div style={{ background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", borderRadius: 8, padding: "8px 14px", color: "#f59e0b" }}>
                  🥇 Gold — Douala, Yaoundé, Bafoussam
                </div>
                <div style={{ background: "rgba(251,191,36,0.1)", border: "1px solid rgba(251,191,36,0.3)", borderRadius: 8, padding: "8px 14px", color: "#fbbf24" }}>
                  💎 Premium — {lang === "en" ? "All cities" : "Toutes les villes"}
                </div>
              </div>
            </div>
          ) : dozieStatus?.activated && !dozieStatus?.has_pin ? (
            /* ── State B: auto-linked, owner needs to set a PIN ── */
            <div style={{ background: "var(--bg-card)", border: "1px solid rgba(251,197,3,0.35)", borderRadius: 16, padding: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                <div style={{ fontSize: 28 }}>🔑</div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>
                    {lang === "en"
                      ? "Set your Stenamo Market PIN"
                      : "Définissez votre PIN Stenamo Market"}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2, lineHeight: 1.5 }}>
                    {lang === "en"
                      ? "Your shop is already connected to Stenamo Market. Set a 4-digit PIN to start selling."
                      : "Votre boutique est déjà connectée à Stenamo Market. Définissez un PIN à 4 chiffres pour commencer à vendre."}
                  </div>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 16 }}>
                <div className="form-group">
                  <label className="label">{lang === "en" ? "New PIN (4 digits)" : "Nouveau PIN (4 chiffres)"}</label>
                  <input className="input" type="password" inputMode="numeric" maxLength={4}
                    value={doziePinForm.new_pin}
                    onChange={e => setDoziePinForm(f => ({ ...f, new_pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                    placeholder="••••" style={{ textAlign: "center", letterSpacing: 6 }} autoFocus />
                </div>
                <div className="form-group">
                  <label className="label">{lang === "en" ? "Confirm PIN" : "Confirmer le PIN"}</label>
                  <input className="input" type="password" inputMode="numeric" maxLength={4}
                    value={doziePinForm.confirm_pin}
                    onChange={e => setDoziePinForm(f => ({ ...f, confirm_pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                    onKeyDown={e => { if (e.key === "Enter") handleDoziePinSave(); }}
                    placeholder="••••" style={{ textAlign: "center", letterSpacing: 6 }} />
                </div>
              </div>

              {doziePinError && (
                <div style={{ color: "#f87171", fontSize: 12, marginBottom: 12 }}>{doziePinError}</div>
              )}

              <button className="btn btn-primary"
                style={{ width: "100%", height: 46, marginTop: 8 }}
                disabled={doziePinForm.new_pin.length !== 4 || setDoziePinMutation.isPending}
                onClick={handleDoziePinSave}>
                {setDoziePinMutation.isPending
                  ? "..."
                  : (lang === "en" ? "✦ Set PIN and start selling" : "✦ Définir le PIN et commencer à vendre")}
              </button>

              <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "rgba(251,197,3,0.08)", border: "1px solid rgba(251,197,3,0.2)", fontSize: 12, color: "var(--brand-light)", lineHeight: 1.5 }}>
                💡 {lang === "en"
                  ? "After setting your PIN, log into Stenamo Market with your registered phone number and this PIN. Your active MP products will be listed automatically."
                  : "Après avoir défini votre PIN, connectez-vous à Stenamo Market avec votre numéro de téléphone et ce PIN. Vos produits MP actifs seront listés automatiquement."}
              </div>
            </div>
          ) : dozieStatus?.activated ? (
            <div style={{ background: "var(--bg-card)", border: "1px solid rgba(16,185,129,0.3)", borderRadius: 16, padding: 24 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                <div style={{ fontSize: 28 }}>✅</div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{lang === "en" ? "Connected to Stenamo Market" : "Connecté à Stenamo Market"}</div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                    {lang === "en" ? "Your shop is live on the marketplace" : "Votre boutique est en ligne sur le marché"}
                  </div>
                </div>
              </div>
              <div style={{ display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                  <span style={{ color: "var(--text-secondary)", fontSize: 13 }}>{lang === "en" ? "Stenamo Market Seller ID" : "ID Vendeur Stenamo Market"}</span>
                  <span style={{ fontWeight: 600, fontSize: 13, fontFamily: "monospace" }}>{dozieStatus.identity?.ptn_user_id}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                  <span style={{ color: "var(--text-secondary)", fontSize: 13 }}>{lang === "en" ? "Linked at" : "Lié le"}</span>
                  <span style={{ fontSize: 13 }}>{dozieStatus.identity?.linked_at ? new Date(dozieStatus.identity.linked_at).toLocaleDateString() : "—"}</span>
                </div>
              </div>
              <div style={{ marginTop: 16, background: "rgba(251,197,3,0.08)", border: "1px solid rgba(251,197,3,0.2)", borderRadius: 10, padding: 12, fontSize: 12, color: "var(--brand-light)" }}>
                💡 {lang === "en"
                  ? "Log in to Stenamo Market using your registered phone number and the Stenamo Market PIN you set during activation."
                  : "Connectez-vous à Stenamo Market avec votre numéro de téléphone et le code PIN Stenamo Market défini lors de l'activation."}
              </div>

              {/* MP-DOZIE-ACTIVATE-UI: Change Stenamo Market PIN affordance.
                  Collapsed by default; expands the same 2-input PIN
                  form used in State B. Backend /dozie/activate's
                  SAME-ORG branch handles both initial-set and
                  change-PIN cases via the same endpoint. */}
              <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: showChangeDoziePin ? 14 : 0 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      🔑 {lang === "en" ? "Stenamo Market login PIN" : "PIN de connexion Stenamo Market"}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 3 }}>
                      {lang === "en"
                        ? "Change the 4-digit PIN you use to log into Stenamo Market."
                        : "Modifier le PIN à 4 chiffres utilisé pour se connecter à Stenamo Market."}
                    </div>
                  </div>
                  <button onClick={() => {
                      const next = !showChangeDoziePin;
                      setShowChangeDoziePin(next);
                      if (!next) { setDoziePinForm({ new_pin: "", confirm_pin: "" }); setDoziePinError(""); }
                    }}
                    style={{ padding: "6px 14px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", fontWeight: 600, fontSize: 12 }}>
                    {showChangeDoziePin
                      ? (lang === "en" ? "Cancel" : "Annuler")
                      : (lang === "en" ? "Change PIN" : "Changer PIN")}
                  </button>
                </div>

                {/* MP-DOZIE-PIN-VISIBLE: show the seller their CURRENT
                    4-digit login PIN. Critical when the PIN was generated
                    by the MP→Stenamo Market link (signup auto-link / activate) and
                    the seller never picked it — without this they can't
                    know what to type at the Stenamo Market login. Owner-only
                    (backend only returns dozie_pin to the owner). Masked
                    until revealed. */}
                {!showChangeDoziePin && (
                  dozieStatus?.dozie_pin ? (
                    <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {lang === "en" ? "Your current PIN" : "Votre PIN actuel"}
                        <span style={{ marginLeft: 10, fontFamily: "monospace", fontSize: 18, fontWeight: 800, letterSpacing: revealDoziePin ? 4 : 2, color: "var(--brand-light)" }}>
                          {revealDoziePin ? dozieStatus.dozie_pin : "••••"}
                        </span>
                      </div>
                      <button onClick={() => setRevealDoziePin(v => !v)}
                        style={{ padding: "5px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-secondary)", cursor: "pointer", fontWeight: 600, fontSize: 12 }}>
                        {revealDoziePin
                          ? (lang === "en" ? "🙈 Hide" : "🙈 Masquer")
                          : (lang === "en" ? "👁 Show" : "👁 Afficher")}
                      </button>
                    </div>
                  ) : (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)", fontSize: 12, color: "var(--text-muted)" }}>
                      {lang === "en"
                        ? "Set a PIN below to enable your Stenamo Market login."
                        : "Définissez un PIN ci-dessous pour activer votre connexion Stenamo Market."}
                    </div>
                  )
                )}

                {showChangeDoziePin && (
                  <div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                      <div className="form-group">
                        <label className="label">{lang === "en" ? "New PIN (4 digits)" : "Nouveau PIN (4 chiffres)"}</label>
                        <input className="input" type="password" inputMode="numeric" maxLength={4}
                          value={doziePinForm.new_pin}
                          onChange={e => setDoziePinForm(f => ({ ...f, new_pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                          placeholder="••••" style={{ textAlign: "center", letterSpacing: 6 }} autoFocus />
                      </div>
                      <div className="form-group">
                        <label className="label">{lang === "en" ? "Confirm PIN" : "Confirmer le PIN"}</label>
                        <input className="input" type="password" inputMode="numeric" maxLength={4}
                          value={doziePinForm.confirm_pin}
                          onChange={e => setDoziePinForm(f => ({ ...f, confirm_pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                          onKeyDown={e => { if (e.key === "Enter") handleDoziePinSave(); }}
                          placeholder="••••" style={{ textAlign: "center", letterSpacing: 6 }} />
                      </div>
                    </div>
                    {doziePinError && (
                      <div style={{ color: "#f87171", fontSize: 12, marginBottom: 12 }}>{doziePinError}</div>
                    )}
                    <button className="btn btn-primary"
                      style={{ minWidth: 180 }}
                      disabled={doziePinForm.new_pin.length !== 4 || setDoziePinMutation.isPending}
                      onClick={handleDoziePinSave}>
                      {setDoziePinMutation.isPending
                        ? "..."
                        : (lang === "en" ? "Save new PIN" : "Sauvegarder le nouveau PIN")}
                    </button>
                  </div>
                )}
              </div>

              {/* FU.5 — Pause / Reopen entire Stenamo Market shop. */}
              <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: shopPaused ? "rgba(239,68,68,0.08)" : "var(--bg-elevated)", border: `1px solid ${shopPaused ? "rgba(239,68,68,0.35)" : "var(--border)"}` }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: shopPaused ? "#fca5a5" : "var(--text-primary)", marginBottom: 4 }}>
                  {shopPaused
                    ? (lang === "en" ? "⏸ Your Stenamo Market shop is paused" : "⏸ Votre boutique Stenamo Market est en pause")
                    : (lang === "en" ? "Stenamo Market status" : "État sur le marketplace Stenamo Market")}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 10, lineHeight: 1.5 }}>
                  {shopPaused
                    ? (lang === "en" ? "Your listings are hidden from buyers. Your products, history, and account stay intact." : "Vos annonces sont cachées des acheteurs. Vos produits, historique et compte restent intacts.")
                    : (lang === "en" ? "Hide your shop from the Stenamo Market without losing products or history. Reopen anytime." : "Cachez votre boutique du marketplace Stenamo Market sans perdre vos produits ou historique. Rouvrez à tout moment.")}
                </div>
                {shopPaused ? (
                  <button onClick={() => reopenShopMutation.mutate()}
                    disabled={reopenShopMutation.isPending}
                    style={{ background: "#2E7D32", color: "#fff", border: 0, padding: "8px 16px", borderRadius: 8, fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                    {reopenShopMutation.isPending ? "..." : (lang === "en" ? "↻ Reopen my shop" : "↻ Rouvrir ma boutique")}
                  </button>
                ) : (
                  <button onClick={() => {
                      if (!window.confirm(lang === "en" ? "Pause your Stenamo Market shop? Your listings will hide from buyers until you reopen." : "Mettre votre boutique Stenamo Market en pause ? Vos annonces seront cachées jusqu'à réouverture.")) return;
                      pauseShopMutation.mutate();
                    }}
                    disabled={pauseShopMutation.isPending}
                    style={{ background: "rgba(239,68,68,0.12)", color: "#fca5a5", border: "1px solid rgba(239,68,68,0.35)", padding: "8px 16px", borderRadius: 8, fontWeight: 700, cursor: "pointer", fontSize: 12 }}>
                    {pauseShopMutation.isPending ? "..." : (lang === "en" ? "⏸ Pause my Stenamo Market shop" : "⏸ Mettre en pause")}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 16, padding: 24 }}>
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>{lang === "en" ? "Activate Stenamo Market" : "Activer Stenamo Market"}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 20 }}>
                {lang === "en" ? "This will create your seller profile and list your products on the wholesale marketplace." : "Cela créera votre profil vendeur et listera vos produits sur le marché de gros."}
              </div>

              {/* MP-CITY-UNIFY: city = the shop city (single source of truth),
                  shown read-only. Change it in Shop Settings; the Stenamo Market seller
                  city follows automatically. */}
              <div className="form-group">
                <label className="label">{lang === "en" ? "City" : "Ville"}</label>
                <div className="input" style={{ display: "flex", alignItems: "center", color: dozieShopCity ? "var(--text-primary)" : "var(--text-muted)", background: "var(--bg-card)" }}>
                  {dozieShopCity || (lang === "en" ? "No city set" : "Aucune ville")}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  {lang === "en"
                    ? "Your Stenamo Market city is your shop city — change it in Shop Settings."
                    : "Votre ville Stenamo Market est celle de votre boutique — modifiez-la dans Paramètres boutique."}
                </div>
              </div>

              <div className="form-group">
                <label className="label">{lang === "en" ? "Shop description (optional)" : "Description boutique (optionnel)"}</label>
                <textarea className="input" rows={3} value={dozieForm.shop_description}
                  onChange={e => setDozieForm(f => ({ ...f, shop_description: e.target.value }))}
                  placeholder={lang === "en" ? "Tell buyers what you sell..." : "Dites aux acheteurs ce que vous vendez..."} />
              </div>

              <div className="form-group">
                <label className="label">{lang === "en" ? "Choose a Stenamo Market PIN (4 digits)" : "Choisir un code PIN Stenamo Market (4 chiffres)"}</label>
                <input className="input" type="password" inputMode="numeric" maxLength={4}
                  value={dozieForm.dozie_pin} onChange={e => setDozieForm(f => ({ ...f, dozie_pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
                  placeholder="e.g. 1234" />
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  {lang === "en" ? "You will use this PIN to log in to Stenamo Market" : "Vous utiliserez ce PIN pour vous connecter à Stenamo Market"}
                </div>
              </div>

              <button className="btn btn-primary" style={{ width: "100%", height: 46, marginTop: 8 }}
                disabled={dozieForm.dozie_pin.length !== 4 || activateDozieMutation.isPending}
                onClick={() => activateDozieMutation.mutate()}>
                {activateDozieMutation.isPending ? "..." : (lang === "en" ? "✦ Activate Stenamo Market" : "✦ Activer Stenamo Market")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ══ LOCATION MODAL ═════════════════════════════════════════════════════ */}
      {(showAddLoc || editLoc) && (
        <div className="modal-overlay" onClick={() => { setShowAddLoc(false); setEditLoc(null); }}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 20 }}>
              {editLoc ? (lang === "en" ? "Edit Location" : "Modifier l'emplacement") : (lang === "en" ? "Add New Location" : "Ajouter un emplacement")}
            </div>
            <div className="form-group"><label className="label">{lang === "en" ? "Name" : "Nom"} *</label>
              <input className="input" value={locForm.name} onChange={e => setLF("name", e.target.value)} placeholder={PH.shopName} />
            </div>
            <div className="form-group"><label className="label">Type</label>
              <select className="input" value={locForm.type} onChange={e => setLF("type", e.target.value)}>
                <option value="warehouse">{lang === "en" ? "Warehouse (stock storage)" : "Magasin (stockage)"}</option>
                <option value="shop">{lang === "en" ? "Shop (selling point)" : "Boutique (point de vente)"}</option>
              </select>
            </div>
            <div className="form-group"><label className="label">{lang === "en" ? "Address" : "Adresse"}</label>
              <input className="input" value={locForm.address} onChange={e => setLF("address", e.target.value)} placeholder={PH.address} />
            </div>
            <div className="form-group"><label className="label">{lang === "en" ? "Phone" : "Téléphone"}</label>
              <input className="input" value={locForm.phone} onChange={e => setLF("phone", e.target.value)} placeholder={PH.phone} />
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => { setShowAddLoc(false); setEditLoc(null); }}>{lang === "en" ? "Cancel" : "Annuler"}</button>
              <button className="btn btn-primary" style={{ flex: 2 }} disabled={!locForm.name || addLocMutation.isPending || updateLocMutation.isPending}
                onClick={() => editLoc ? updateLocMutation.mutate() : addLocMutation.mutate()}>
                {(addLocMutation.isPending || updateLocMutation.isPending) ? "..." : (lang === "en" ? "Save" : "Enregistrer")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ DEACTIVATE CONFIRM (same dialog as Accountant Log's kill switch) ═══ */}
      {confirmDeactivate && (
        <div className="modal-overlay" onClick={() => setConfirmDeactivate(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>
              {lang === "en" ? "Deactivate this person?" : "Désactiver cette personne ?"}
            </div>
            <div style={{ fontSize: 14, color: "var(--text-secondary)", marginBottom: 18 }}>
              {lang === "en" ? `${confirmDeactivate.full_name} will be logged out and blocked from the app until you reactivate them.` : `${confirmDeactivate.full_name} sera déconnecté et bloqué jusqu'à réactivation.`}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setConfirmDeactivate(null)}>{lang === "en" ? "Cancel" : "Annuler"}</button>
              <button className="btn btn-primary" style={{ flex: 2 }} disabled={deactivateStaffMutation.isPending}
                onClick={() => deactivateStaffMutation.mutate(confirmDeactivate.id)}>
                {deactivateStaffMutation.isPending ? "..." : (lang === "en" ? "Deactivate" : "Désactiver")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ STAFF MODAL ════════════════════════════════════════════════════════ */}
      {(showAddStaff || editStaff) && (
        <div className="modal-overlay" onClick={() => { setShowAddStaff(false); setEditStaff(null); }}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 6 }}>
              {editStaff ? (lang === "en" ? "Edit Staff Member" : "Modifier le personnel") : (lang === "en" ? "Add Staff Member" : "Ajouter un membre")}
            </div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 20 }}>
              {lang === "en" ? "Staff log in with their phone number and password" : "Le personnel se connecte avec son téléphone et mot de passe"}
            </div>
            <div className="form-group"><label className="label">{lang === "en" ? "Full name" : "Nom complet"} *</label>
              <input className="input" value={staffForm.full_name} onChange={e => setSF("full_name", e.target.value)} placeholder={PH.personName} />
            </div>
            <div className="form-group"><label className="label">{lang === "en" ? "Phone number" : "Téléphone"} *</label>
              <input className="input" value={staffForm.phone} onChange={e => setSF("phone", e.target.value)} placeholder={PH.phone} />
            </div>
            <div className="form-group">
              <label className="label">{editStaff ? (lang === "en" ? "New password (blank = keep)" : "Nouveau mot de passe (vide = garder)") : (lang === "en" ? "Password *" : "Mot de passe *")}</label>
              {/* MP-STAFF-PIN-CLOBBER: autoComplete="new-password" + a decoupled (non-"password")
                  field name stop the browser/password-manager from AUTOFILLING the owner's own saved
                  login into this box — which, on Save, used to silently re-hash over a staff PIN.
                  The field is empty-by-default (openEditStaff seeds password:"") so a blank Save keeps
                  the existing PIN. Paired with the backend change_password intent gate. */}
              <input className="input" type="password" name="mp-new-staff-pin" autoComplete="new-password"
                value={staffForm.password} onChange={e => setSF("password", e.target.value)}
                placeholder={editStaff ? (lang === "en" ? "Leave blank to keep current PIN" : "Laisser vide pour garder le PIN actuel") : (lang === "en" ? "Min 6 characters" : "Min 6 caractères")} />
            </div>
            <div className="form-group"><label className="label">Role</label>
              <select className="input" value={staffForm.role} onChange={e => setSF("role", e.target.value)}>
                {ROLES.filter(r => r.value !== "owner").map(r => (
                  <option key={r.value} value={r.value}>{lang === "en" ? r.en : r.fr}</option>
                ))}
              </select>
            </div>

            {/* MP-PROPLUS-CASHIER-LOCATION: owner pins a staff member to a home
                location that follows them onto any device. Pro Plus only —
                hidden for every other plan (server also gates the write).
                MP-STAFF-LOCATION-ACCT-MGR: shown for cashier, accountant AND
                manager. OPTIONAL for all three (blank = org-wide / all
                branches). Owner is always org-wide (no field, role filtered out
                of the picker above). */}
            {["cashier", "accountant", "manager", "warehouse"].includes(staffForm.role) && hasFeature(effectivePlan, "staff_location_binding") && (
              <div className="form-group">
                <label className="label">
                  {lang === "en" ? "Assigned location (Pro Plus)" : "Emplacement assigné (Pro Plus)"}
                </label>
                {/* WAREHOUSE MODE: the real shops are not in this list. A staff member assigned to one keeps
                    it (shown as the first option, never silently "None"); the owner may move him to a
                    WAREHOUSE here. Any other change (another shop, none) is made in POS Mode. */}
                {wh && staffForm.assigned_location_id && locations.length > 0 && !locations.some(l => l.id === staffForm.assigned_location_id) ? (
                  <>
                    <select className="input" data-testid="wh-assign-from-shop" value={staffForm.assigned_location_id}
                      onChange={e => setSF("assigned_location_id", e.target.value)}>
                      <option value={staffForm.assigned_location_id}>
                        {(editStaff?.assigned_location_name || (lang === "en" ? "A shop" : "Une boutique"))
                          + (lang === "en" ? " — shop (keep)" : " — boutique (garder)")}
                      </option>
                      {locations.filter(l => l.type === "warehouse" && !isGoodsBuffer(l) && !isVirtualStore(l)).map(l =>
                        <option key={l.id} value={l.id}>{locationLabel(l, lang)} ({locationTypeLabel(l, lang)})</option>)}
                    </select>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                      {lang === "en" ? "You can move them to a warehouse here. To choose another shop or none, use POS Mode."
                        : "Vous pouvez l'affecter à un entrepôt ici. Pour une autre boutique ou aucune, passez en Mode Caisse."}
                    </div>
                  </>
                ) : (
                <select className="input" value={staffForm.assigned_location_id || ""}
                  onChange={e => setSF("assigned_location_id", e.target.value)}>
                  <option value="">{lang === "en" ? "— None (org-wide / all branches) —" : "— Aucun (toute l'organisation / toutes les branches) —"}</option>
                  {locations.filter(l => !isGoodsBuffer(l) && !isVirtualStore(l)).map(l => <option key={l.id} value={l.id}>{locationLabel(l, lang)} ({l.type})</option>)}
                </select>
                )}
                {/* MP-TRANSFER-GOVERNANCE Part 2: for a WAREHOUSE keeper this field is not
                    optional — the transfer scope gate fails CLOSED without it, so an
                    unpinned keeper cannot move stock anywhere. Say so plainly rather than
                    leaving the boss to discover it as a 403. */}
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  {staffForm.role === "warehouse"
                    ? (lang === "en"
                        ? "Required for a warehouse keeper — he can only move stock at the location assigned here. Without one he cannot transfer at all. To let him move stock at every location, set Branch reach to “All branches” in Accountant Log → Permissions."
                        : "Obligatoire pour un magasinier — il ne peut déplacer du stock qu'à la boutique assignée ici. Sans boutique, il ne peut faire aucun transfert. Pour qu'il agisse partout, mettez la Portée sur « Toutes les succursales » dans Journal → Permissions.")
                    : (lang === "en"
                        ? "Optional. Pins this staff member to one branch, on any device. Leave as None for org-wide access to all branches."
                        : "Optionnel. Rattache ce membre à une seule branche, sur tout appareil. Laissez Aucun pour un accès à toutes les branches.")}
                </div>
              </div>
            )}
            <div style={{ background: "var(--bg-elevated)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 12, color: "var(--text-muted)" }}>
              {staffForm.role === "cashier" && (lang === "en" ? "✓ Can: make sales, view own sales" : "✓ Peut: faire des ventes, voir ses propres ventes")}
              {staffForm.role === "manager" && (lang === "en" ? "✓ Can: all sales + inventory. Staff management & approvals only if you delegate them (Accountant Log → Permissions)" : "✓ Peut: ventes + inventaire. Gestion du personnel & approbations seulement si vous les déléguez (Journal → Permissions)")}
              {staffForm.role === "warehouse" && (lang === "en" ? "✓ Can: receive goods, adjust stock" : "✓ Peut: réceptionner, ajuster le stock")}
              {staffForm.role === "accountant" && (lang === "en" ? "✓ Can: sales + inventory + reports. ✗ No staff, billing, or Accountant Log" : "✓ Peut: ventes + inventaire + rapports. ✗ Pas de personnel, facturation, ni Journal du comptable")}
            </div>
            {/* MP-COMPARE: Pro owners grant Compare here; Pro Plus grants it in the
                Accountant Log editor. Only for a SAVED manager (the grant is per user). */}
            {isOwner && editStaff && editStaff.role === "manager" && staffForm.role === "manager"
              && hasFeature(effectivePlan, "compare") && !hasFeature(effectivePlan, "accountant_log") && (
              <CompareAccessToggle userId={editStaff.id} lang={lang} />
            )}

            {/* ── HR-LITE ENRICHMENT (Staff Maintenance) — Pro Plus + OWNER only.
                Hidden for managers and non-Pro-Plus orgs; basic fields above keep
                working for everyone. national_id + salary are owner-only (this
                whole block is owner-gated). Salary is RECORD-ONLY. ── */}
            {canHrLite && (() => {
              const photoPreview = staffForm._photoData
                || (!staffForm._photoRemove && staffForm.photo_url ? staffForm.photo_url : null);
              return (
              <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, color: "var(--brand-light)" }}>
                  ✨ {lang === "en" ? "Staff record (Pro Plus)" : "Dossier employé (Pro Plus)"}
                </div>

                {/* Photo */}
                <div className="form-group">
                  <label className="label">{lang === "en" ? "Photo" : "Photo"}</label>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    {photoPreview ? (
                      <img src={photoPreview} alt="" style={{ width: 64, height: 64, borderRadius: 12, objectFit: "cover", border: "1px solid var(--border)" }} />
                    ) : (
                      <div style={{ width: 64, height: 64, borderRadius: 12, background: "var(--bg-elevated)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 22, color: "var(--text-muted)" }}>
                        {(staffForm.full_name || "?").charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                        {photoPreview ? (lang === "en" ? "Replace" : "Remplacer") : (lang === "en" ? "Upload" : "Téléverser")}
                        <input type="file" accept="image/*" style={{ display: "none" }}
                          onChange={async (e) => {
                            const file = e.target.files?.[0]; if (!file) return;
                            try {
                              const dataUrl = await compressImageFile(file);
                              setStaffForm(f => ({ ...f, _photoData: dataUrl, _photoRemove: false }));
                            } catch { toast.error(lang === "en" ? "Could not read image" : "Image illisible"); }
                            e.target.value = "";
                          }} />
                      </label>
                      {photoPreview && (
                        <button type="button" className="btn btn-sm"
                          style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }}
                          onClick={() => setStaffForm(f => ({ ...f, _photoData: "", _photoRemove: true }))}>
                          {lang === "en" ? "Remove" : "Retirer"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="form-group"><label className="label">{lang === "en" ? "Job / duty title" : "Poste / fonction"}</label>
                  <input className="input" value={staffForm.job_title} onChange={e => setSF("job_title", e.target.value)} placeholder={lang === "en" ? "e.g. Head cashier" : "ex. Caissier principal"} />
                </div>

                <div className="form-group"><label className="label">{lang === "en" ? "Hire date" : "Date d'embauche"} *</label>
                  <input className="input" type="date" value={staffForm.hire_date || ""} onChange={e => setSF("hire_date", e.target.value)} />
                </div>

                <div className="form-group"><label className="label">{lang === "en" ? "Employment type" : "Type d'emploi"}</label>
                  <select className="input" value={staffForm.employment_type} onChange={e => setSF("employment_type", e.target.value)}>
                    <option value="">{lang === "en" ? "— Select —" : "— Choisir —"}</option>
                    {EMP_TYPES.map(t => <option key={t.value} value={t.value}>{lang === "en" ? t.en : t.fr}</option>)}
                  </select>
                </div>

                <div className="form-group">
                  <label className="label">{lang === "en" ? "Agreed salary (record only)" : "Salaire convenu (pour mémoire)"}</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input className="input" type="number" min="0" style={{ flex: 2 }} value={staffForm.salary_amount}
                      onChange={e => setSF("salary_amount", e.target.value)} placeholder={lang === "en" ? "Amount" : "Montant"} />
                    <select className="input" style={{ flex: 1 }} value={staffForm.salary_period} onChange={e => setSF("salary_period", e.target.value)}>
                      <option value="per_month">{lang === "en" ? "/month" : "/mois"}</option>
                      <option value="per_hour">{lang === "en" ? "/hour" : "/heure"}</option>
                    </select>
                    <input className="input" style={{ flex: 1 }} value={staffForm.salary_currency}
                      onChange={e => setSF("salary_currency", e.target.value)} placeholder={orgCur} />
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                    {lang === "en" ? "Stored for your records only — no payroll calculations." : "Conservé pour vos dossiers uniquement — aucun calcul de paie."}
                  </div>
                </div>

                <div className="form-group"><label className="label">{lang === "en" ? "Emergency contact" : "Contact d'urgence"}</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input className="input" style={{ flex: 1 }} value={staffForm.emergency_contact_name}
                      onChange={e => setSF("emergency_contact_name", e.target.value)} placeholder={lang === "en" ? "Name" : "Nom"} />
                    <input className="input" style={{ flex: 1 }} value={staffForm.emergency_contact_phone}
                      onChange={e => setSF("emergency_contact_phone", e.target.value)} placeholder={lang === "en" ? "Phone" : "Téléphone"} />
                  </div>
                </div>

                <div className="form-group"><label className="label">🔒 {lang === "en" ? "National ID (owner-only)" : "Pièce d'identité (propriétaire uniquement)"}</label>
                  <input className="input" value={staffForm.national_id} onChange={e => setSF("national_id", e.target.value)}
                    placeholder={lang === "en" ? "ID / CNI number" : "Numéro CNI"} />
                </div>

                <div className="form-group"><label className="label">{lang === "en" ? "Notes" : "Notes"}</label>
                  <textarea className="input" rows={3} value={staffForm.notes} onChange={e => setSF("notes", e.target.value)}
                    placeholder={lang === "en" ? "Anything else…" : "Autres informations…"} />
                </div>
              </div>
              );
            })()}

            {/* ── ACTIVITY (Phase 2) — read-only, owner + Pro Plus, edit only.
                Counts/totals + a short recent list for THIS staffer; period
                filter recomputes server-side. ── */}
            {editStaff && canHrLite && (
              <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14, marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, color: "var(--brand-light)" }}>
                  📊 {lang === "en" ? "Activity" : "Activité"}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                  {[["today", "Today", "Aujourd'hui"], ["this_week", "This week", "Cette semaine"], ["this_month", "This month", "Ce mois"], ["all", "All-time", "Tout"]].map(([v, en, fr]) => (
                    <button key={v} onClick={() => setActivityPeriod(v)}
                      className={activityPeriod === v ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"}
                      style={{ borderRadius: 16 }}>{lang === "en" ? en : fr}</button>
                  ))}
                </div>
                {activityLoading ? (
                  <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{lang === "en" ? "Loading…" : "Chargement…"}</div>
                ) : (() => {
                  const a = activityData?.data; const s = a?.summary;
                  const tile = (label, count, total) => (
                    <div style={{ flex: 1, background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", minWidth: 88 }}>
                      <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
                      <div style={{ fontWeight: 800, fontSize: 18 }}>{count}</div>
                      {total != null && <div style={{ fontSize: 12, color: "var(--brand-light)" }}>{fmt(total)}</div>}
                    </div>
                  );
                  return (
                    <>
                      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                        {tile(lang === "en" ? "Sales" : "Ventes", s?.sales?.count || 0, s?.sales?.total || 0)}
                        {tile(lang === "en" ? "Refunds" : "Remb.", s?.refunds?.count || 0, s?.refunds?.total || 0)}
                        {tile(lang === "en" ? "Voids" : "Annul.", s?.voids?.count || 0, null)}
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", marginBottom: 6 }}>{lang === "en" ? "Recent" : "Récent"}</div>
                      {(a?.recent || []).length === 0 ? (
                        <div style={{ color: "var(--text-muted)", fontSize: 13, padding: "8px 0" }}>{lang === "en" ? "No activity in this period." : "Aucune activité sur cette période."}</div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {a.recent.map((r, i) => {
                            const color = r.type === "sale" ? "#34d399" : r.type === "refund" ? "#fbbf24" : "#f87171";
                            const label = r.type === "sale" ? (lang === "en" ? "Sale" : "Vente") : r.type === "refund" ? (lang === "en" ? "Refund" : "Remb.") : (lang === "en" ? "Void" : "Annul.");
                            return (
                              <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12, padding: "6px 10px", background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 8 }}>
                                <span style={{ color, fontWeight: 700, minWidth: 52 }}>{label}</span>
                                <span style={{ flex: 1, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.ref || ""}</span>
                                <span style={{ fontWeight: 600 }}>{fmt(r.amount)}</span>
                                <span style={{ color: "var(--text-muted)", minWidth: 72, textAlign: "right" }}>{r.date ? new Date(r.date).toLocaleDateString() : ""}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* ── ATTENDANCE (Phase 3) — read-only records, owner + Pro Plus,
                edit only. Reuses the Activity period buttons above. ── */}
            {editStaff && canHrLite && (
              <div style={{ borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 14, marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, color: "var(--brand-light)" }}>
                  🕒 {lang === "en" ? "Attendance" : "Pointage"}
                </div>
                {attendanceLoading ? (
                  <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{lang === "en" ? "Loading…" : "Chargement…"}</div>
                ) : (() => {
                  const at = attendanceData?.data;
                  const entries = at?.entries || [];
                  const sales = at?.activity?.sales_count || 0;
                  const fmtT = (x) => x ? new Date(x).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: SHOP_TZ }) : null;
                  const fmtD = (x) => x ? new Date(x).toLocaleDateString() : "";
                  return (
                    <>
                      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                        <div style={{ flex: 1, background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px" }}>
                          <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 0.4 }}>{lang === "en" ? "Total hours" : "Heures totales"}</div>
                          <div style={{ fontWeight: 800, fontSize: 18 }}>{at?.total_hours ?? 0} h</div>
                        </div>
                        <div style={{ flex: 1, background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px" }}>
                          <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: 0.4 }}>{lang === "en" ? "Sales (cross-check)" : "Ventes (vérif.)"}</div>
                          <div style={{ fontWeight: 800, fontSize: 18 }}>{sales}</div>
                          <div style={{ fontSize: 11, color: sales > 0 ? "#34d399" : "var(--text-muted)" }}>
                            {sales > 0 ? (lang === "en" ? "✓ active" : "✓ actif") : (lang === "en" ? "no sales" : "aucune vente")}
                          </div>
                        </div>
                      </div>
                      {entries.length === 0 ? (
                        <div style={{ color: "var(--text-muted)", fontSize: 13, padding: "8px 0" }}>{lang === "en" ? "No attendance in this period." : "Aucun pointage sur cette période."}</div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {entries.map(e => (
                            <div key={e.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12, padding: "6px 10px", background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 8 }}>
                              <span style={{ minWidth: 78, color: "var(--text-muted)" }}>{fmtD(e.clock_in_at)}</span>
                              <span style={{ flex: 1, textAlign: "center" }}>
                                {fmtT(e.clock_in_at)} → {e.open
                                  ? <em style={{ color: "#34d399" }}>{lang === "en" ? `open · ${e.running_hours ?? 0}h so far` : `en cours · ${e.running_hours ?? 0}h`}</em>
                                  : fmtT(e.clock_out_at)}
                              </span>
                              <span style={{ fontWeight: 700, minWidth: 48, textAlign: "right", color: e.open ? "#34d399" : undefined }}>{e.open ? `${e.running_hours ?? 0} h` : (e.hours != null ? `${e.hours} h` : "—")}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => { setShowAddStaff(false); setEditStaff(null); }}>{lang === "en" ? "Cancel" : "Annuler"}</button>
              <button className="btn btn-primary" style={{ flex: 2 }}
                disabled={!staffForm.full_name || !staffForm.phone || (!editStaff && !staffForm.password) || (canHrLite && !staffForm.hire_date) || addStaffMutation.isPending || updateStaffMutation.isPending}
                onClick={() => editStaff ? updateStaffMutation.mutate() : addStaffMutation.mutate()}>
                {(addStaffMutation.isPending || updateStaffMutation.isPending) ? "..." : (editStaff ? (lang === "en" ? "Save changes" : "Enregistrer") : (lang === "en" ? "Add staff member" : "Ajouter"))}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sprint A: receipt branding paywall */}
      {brandingPaywall && (
        <PaywallModal feature="receipt_branding"
          currentPlan={effectivePlan}
          mpId={myPlan?.user_id_number}
          onClose={() => setBrandingPaywall(false)} />
      )}

      {/* MP-DEBUG-REVEAL: tappable version footer — 5 taps toggles debug mode. */}
      <div onClick={handleVersionTap}
        style={{ textAlign: "center", padding: "20px 0 8px", color: "var(--text-muted)", fontSize: 11, userSelect: "none" }}>
        Stenamo Book · {appVersion || "v1.0.0"}
      </div>
    </div>
  );
}
