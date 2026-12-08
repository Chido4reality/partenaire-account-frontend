// BAR MODE — the ONLY edits later steps may make to the menu / route / nav files, as exact strings.
// bar-mode-step1-check.mjs and bar-mode-step2-check.mjs undo exactly these on the CURRENT file and
// require the result to be byte-identical to the base (the tree before Bar Mode). Any other change
// to a menu file — a removed line, a moved entry, a changed gate — fails both checks.
//
// Each edit: [file, insertedText, afterAnchor]  (insert)  or  [file, newText, null, oldText] (replace).
// A 5th element LATER marks an edit by OTHER work that landed after the Bar Mode base on staging (24ec23c goods
// buffer). Where the base ALREADY carries that text (release/bar-mode-v1 is cut from main, which has its twin
// 5ae27e9) it is not a Bar Mode edit and is left as is; everywhere else it is undone like the rest.
export const LATER = "later";
export const MENU_EDITS = [
  ["src/App.jsx", `import BarPage from "./pages/BarPage"; // BAR MODE step 2\n`, null],
  ["src/App.jsx", `  // BAR MODE step 2: the server refuses every /bar action outside a bar location; the menu entry
  // shows only when GET /bar/mine lists a bar for this person.
  "/bar":          ["owner", "manager", "cashier"],\n`, null],
  ["src/App.jsx", `            <Route path="bar"     element={<RoleGuard path="/bar"><BarPage /></RoleGuard>} />\n`, null],
  // (BAR MODE BUTTON 2026-11-18: the plain "Bar" NAV entry, its barOnly filter and NavDrawer's "/bar" were
  // REMOVED — the Bar Mode button below replaces them; the query stays, the button reads its answer.)
  ["src/components/common/Layout.jsx", `  // BAR MODE step 2: which bars may this person work at? Asked ONLY on Pro Plus, only for the three
  // roles that work a bar, and not when the org is already known to have Bar Mode off — every other
  // business makes no extra call. A failed read hides the Bar Mode button (fail closed); the button
  // (BarModeButton) reads this answer from the shared cache and never fetches itself.
  useQuery({
    queryKey: ["bar-mine"],
    queryFn: () => api.get("/bar/mine").then(r => r.data?.data || { bars: [] }),
    enabled: effectivePlan === "pro_plus" && ["owner", "manager", "cashier"].includes(role) && org?.bar_mode_enabled !== false,
    staleTime: 60000, retry: false,
  });\n`, null],
  // BAR LAYOUT (Peter 2026-11-18): /bar is full width — the desktop sidebar hides ONLY on /bar until the
  // bar's menu button opens it. These three edits are the whole Layout change; every other page is identical.
  ["src/components/common/Layout.jsx", `import { useBarChrome } from "../../store/barChrome";                                   // BAR LAYOUT: /bar hides the sidebar\n`, null],
  ["src/components/common/Layout.jsx", `  // BAR LAYOUT: on /bar the desktop sidebar is hidden unless the bar's menu button opened it; leaving /bar closes it.
  const barMenuOpen = useBarChrome((s) => s.menuOpen);
  const barFullWidth = location.pathname === "/bar" && !barMenuOpen;
  useEffect(() => { if (location.pathname !== "/bar") useBarChrome.getState().setMenuOpen(false); }, [location.pathname]);\n`, null],
  ["src/components/common/Layout.jsx", `, ...(barFullWidth ? { display: "none" } : {}) }}>`, null, ` }}>`],
  // BAR FIT (Peter 2026-11-18): on /bar only, the desktop shell gets a class so the bar's own CSS can use
  // 100dvh (the VISIBLE height on a tablet with the address bar showing); every other page keeps 100vh.
  ["src/components/common/Layout.jsx", `<div className={location.pathname === "/bar" ? "bar-shell" : undefined} style={{ display: "flex", flexDirection: "column", height: "100vh", overflow: "hidden" }}>`, null,
    `<div style={{ display: "flex", flexDirection: "column", height: "100vh", overflow: "hidden" }}>`],
  // BAR MODE BUTTON (Peter 2026-11-18): a Bar Mode button ABOVE the Warehouse Mode button (sidebar + phone
  // drawer). BarModeButton renders NOTHING unless /bar/mine lists a bar, so for every other business
  // the menu is what it was; with these four insertions undone every menu file is the base again.
  ["src/components/common/Layout.jsx", `import BarModeButton from "./BarModeButton";                                             // BAR MODE BUTTON (above Warehouse Mode)\n`, null],
  ["src/components/common/Layout.jsx", `        {/* BAR MODE BUTTON: above Warehouse Mode; renders NOTHING unless /bar/mine lists a bar. */}
        <BarModeButton compact={collapsed} wrapStyle={{ padding: collapsed ? "8px 6px 0" : "8px 12px 0" }} />\n`, null],
  // PHONE FIX LIST #5 (Peter 2026-12-02, iPhone): the phone shell's height moves to the class .mp-shell-h (index.css:
  // 100dvh, and 100svh on iOS only, so Safari's bottom bar no longer covers the app's bottom menu). The height is the
  // only thing that moves: with these three edits undone, Layout is the base again.
  ["src/components/common/Layout.jsx", `      <div className="mp-shell-h" style={{ position: "relative", overflow: "hidden" }}>`, null,
    `      <div style={{ position: "relative", height: "100dvh", overflow: "hidden" }}>`],
  ["src/components/common/Layout.jsx", `          className="mp-shell-h"\n`, null],
  ["src/components/common/Layout.jsx", `            // height: .mp-shell-h (index.css) — 100dvh, 100svh on iOS (Safari's bottom bar)`, null, `            height: "100dvh",`],
  ["src/components/layout/NavDrawer.jsx", `import BarModeButton from "../common/BarModeButton"; // BAR MODE BUTTON (above Warehouse Mode)\n`, null],
  ["src/components/layout/NavDrawer.jsx", `              {/* BAR MODE BUTTON: above Warehouse Mode; renders NOTHING unless /bar/mine lists a bar. */}
              <BarModeButton onNavigate={onClose} wrapStyle={{ marginTop: 12 }} />\n`, null],
  // ── LATER, NOT BAR MODE (listed 2026-12-07 so the frozen check keeps guarding everything else) ──
  // 24ec23c GOODS BUFFER INCOMING RETURNS: the menu badge also counts returns waiting for me (sidebar + phone drawer); no entry added/moved/re-gated.
  ["src/components/common/Layout.jsx", `  // INCOMING RETURNS (Peter 2026-12-04): returns waiting to be received into the Goods Buffer by
  // ME (the server answers 0 to anyone who may not receive there). Added to the same menu badge:
  // "something is waiting at the Goods Buffer". The page invalidates this key after a receipt/cancel.
  const { data: bufferReturns } = useQuery({
    queryKey: ["goods-buffer-returns-count"],
    queryFn: () => api.get("/transfers/incoming-returns").then(r => Number(r.data?.data?.count) || 0),
    refetchInterval: 60000,
    retry: 1,
    onError: () => {}
  });
  const goodsBufferPending = (bufferCount || 0) + (bufferReturns || 0);`, null, `  const goodsBufferPending = bufferCount || 0;`, LATER],
  ["src/components/common/Layout.jsx", `          goodsBufferPending={goodsBufferPending}\n`, null, undefined, LATER],
  ["src/components/layout/NavDrawer.jsx", `  goodsBufferPending, // Goods Buffer — lines waiting + returns waiting for me (same as the sidebar)\n`, null, undefined, LATER],
  ["src/components/layout/NavDrawer.jsx", `                          : item.badge === "goodsBuffer" && goodsBufferPending > 0
                          ? goodsBufferPending\n`, null, undefined, LATER],
  // FIX LIST 2026-12-05 #1: class names on the phone top bar / search / bottom nav so the bar's tab card can go full screen (CSS only, /bar only).
  ["src/components/common/Layout.jsx", `className="mp-m-top" `, null],
  ["src/components/common/Layout.jsx", `className="mp-m-search" `, null],
  ["src/components/common/Layout.jsx", `className="mp-m-nav" `, null],
];

// SettingsPage lines added AFTER Bar Mode step 1 by other work. bar-mode-step1-check removes each ONCE (a second copy, or any
// other new line, still fails "exactly two lines added").
// 303788e PRODUCT PHOTOS: the per-shop « Afficher les photos » switch on each shop row (owner / manager), not a menu or route.
export const SETTINGS_LATER_LINES = [
  "  // PRODUCT PHOTOS (BE migration 20261208a): the per-shop switch; a server without the migration answers 409 photos_not_ready",
  "  const photosMutation = useMutation({",
  "    mutationFn: ({ loc, on }) => api.patch(`/locations/${loc.id}/product-photos`, { show_product_photos: on }),",
  "    onSuccess: () => { toast.success(lang === \"en\" ? \"✓ Saved\" : \"✓ Enregistré\"); qc.invalidateQueries([\"locations\"]); qc.invalidateQueries({ queryKey: [\"bar-quick-items\"] }); },",
  "    onError: (err) => {",
  "      const d = err.response?.data || {};",
  "      toast.error((lang === \"en\" ? d.message_en : d.message_fr) || d.message || \"Error\");",
  "    },",
  "  });",
  "                    {(isOwner || user?.role === \"manager\") && !isBuffer && loc.type !== \"warehouse\" && (",
  "                      // PRODUCT PHOTOS (Peter 2026-12-02): per shop, default OFF; ON → thumbnails on the guest menu + Bar Mode",
  "                      <label data-photos-switch={loc.id} style={{ display: \"flex\", gap: 6, alignItems: \"center\", fontSize: 12, cursor: \"pointer\", whiteSpace: \"nowrap\" }}>",
  "                        <input type=\"checkbox\" checked={loc.show_product_photos === true} disabled={photosMutation.isPending}",
  "                          onChange={e => photosMutation.mutate({ loc, on: e.target.checked })} />",
  "                        {lang === \"en\" ? \"Show product photos\" : \"Afficher les photos\"}",
  "                      </label>",
  "                    )}",
];
/** The diff's added lines minus each SETTINGS_LATER_LINES entry, removed at most once. */
export function withoutLaterSettingsLines(added) {
  const left = [...added];
  for (const s of SETTINGS_LATER_LINES) { const i = left.findIndex((l) => l.slice(1) === s); if (i >= 0) left.splice(i, 1); }
  return left;
}

/** The current text of `file` with every listed Bar Mode edit undone. Returns { text, missing }. */
export function undoMenuEdits(file, text, baseText = null) {
  const missing = [];
  for (const [f, now, , before, kind] of MENU_EDITS) {
    if (f !== file) continue;
    if (kind === LATER && baseText !== null && baseText.includes(now)) continue;   // the base already has it → not a Bar Mode edit
    const n = text.split(now).length - 1;
    if (n !== 1) { missing.push(`${f}: expected exactly one copy of ${JSON.stringify(now.slice(0, 50))}…, found ${n}`); continue; }
    text = text.replace(now, before ?? "");
  }
  return { text, missing };
}
