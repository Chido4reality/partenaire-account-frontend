// ── RELEASE CHECKS — run them ALL, then report ──────────────────────────────
//   npm test
//
// ⚠️ NO `&&` CHAINING, DELIBERATELY. The backend's `npm test` was
// `check-pagination && test-derivePayment`, and check-pagination has been red on
// a pre-existing finding for weeks — so test-derivePayment had not run in all
// that time. Nobody removed it; the shell simply stopped reaching it. A red gate
// that also HIDES the checks behind it is worse than a red gate, because the
// hidden ones look like they are passing.
//
// So: every check runs, every result is printed, and the exit code is the OR of
// the failures. One red check can never conceal another.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

const CHECKS = [
  ["app-lock",      "scripts/app-lock-check.mjs", "APP LOCK: lock rules, 5-wrong sign-out, PBKDF2 record bound to user+org, outer-layer wiring"],
  ["transfer-availability", "scripts/transfer-availability-check.mjs", "TRANSFER RESERVATION: picker + Goods Buffer stock show in stock · assigned · available; limits use available; refusals in the reader's language"],
  ["boot-selfheal", "scripts/boot-selfheal-check.mjs", "BOOT SELF-HEAL: a chunk failing after mount reloads at most once per tab per minute (was every ~1.5 s, forever)"],
  ["app-lock-settings", "scripts/app-lock-settings-check.mjs", "APP LOCK settings: save only from the server (failure restores), status line, saved policy reaches the lock, fingerprint audit retried"],
  ["update-gate-wording", "scripts/update-gate-wording-check.mjs", "every update screen says 'send pending sales before updating' (an old app's queued sale is held for the owner after it)"],
  ["sync-after-logout", "scripts/sync-after-logout-check.mjs", "a logout never strands or mis-attributes a queued sale: no send without a session, 401 retry-later, author token, stranded-row recovery"],
  ["mount-check",   "scripts/mount-check.mjs",           "15 render scenarios — does it MOUNT, not just parse"],
  ["damaged-check", "scripts/receipt-damaged-check.mjs", "regression #10 — the damaged marker on all 3 receipt surfaces"],
  ["price-order",   "scripts/price-order-check.mjs", "cost ≤ min ≤ wholesale ≤ sell on every price form, the same words as the server; Receive Goods is one request; import lists bad rows"],
  ["whole-franc",   "scripts/whole-franc-money-check.mjs", "VNT-20261021-0022: the POS prices lines in whole units like the server — a fully-paid rounded sale is never a 0.008 credit"],
  ["currency",      "scripts/currency-check.mjs",       "LAUNCH-BATCH-2: receipts, money and WhatsApp numbers follow the org (₦ / 234 for Nigeria; Cameroon unchanged)"],
  ["i18n-keys",     "scripts/i18n-keys-check.mjs",       "LAUNCH-BATCH-2: every t(\"a.b\") key exists in en AND fr (a missing one renders the raw key)"],
  ["refund-receipt-method", "scripts/refund-receipt-method-check.mjs", "LAUNCH-BATCH-2b: a refund wholly against the debt prints 'account', not a cash method"],
  ["plan-features", "scripts/plan-features-check.mjs", "LAUNCH-BATCH-2b: plan cards say Stenamo Market and never offer it to a non-XAF shop"],
  ["plan-caps-parity", "scripts/plan-caps-parity-check.mjs", "LAUNCH-BATCH-2b: the app's plan limits = the server's (Lite 1/100/2, trial 30 days)"],
  ["warehouse-mode-ui", "scripts/warehouse-mode-ui-check.mjs", "WAREHOUSE MODE: no virtual store in any stock picker; + New virtual store in the destination dropdown; source = where you may send from; hidden-shop message; staff to a warehouse; approve dialog (30 s, one tap, already done, virtual wording)"],
  ["goods-buffer-fixes", "scripts/goods-buffer-fixes-check.mjs", "GOODS-BUFFER staging fixes: approval boxes take the login password, the buffer's name follows the app language, 'Started' = created_at in shop time"],
  ["phase1-display", "scripts/phase1-display-check.mjs", "PHASE-1 staging test: Accountant Log names the new rows, capped = yellow warning, translated status, one 'Collected', no FCFA FCFA, shop time"],
  ["debt-pay-key", "scripts/debt-payment-key-check.mjs", "PHASE-1: every invoice debt payment carries a local_id (a second cashier's payment was swallowed)"],
  // ORANGE: through the Vercel middleware a request body over ~4.5 MB is refused.
  // ORANGE PROXY: /api goes through middleware.js, which carries the caller's edge address in x-stenamo-client-ip.
  ["proxy-middleware", "scripts/proxy-middleware-check.mjs", "book./pos. → prod API, staging/previews → staging; caller address headers dropped, edge address in x-stenamo-client-ip; secret from env; vercel.json in rewrites form"],
  // BAR MODE step 1: the switches, all OFF — menus unchanged, the Settings card only for owner + Pro Plus.
  ["bar-mode-step1", "scripts/bar-mode-step1-check.mjs", "BAR MODE step 1: menu/route/nav files identical to main, Settings +2 lines; card + its fetch only for owner on Pro Plus; ON lists real shops only"],
  ["bar-mode-step2", "scripts/bar-mode-step2-check.mjs", "BAR MODE step 2: menu files = base + exactly the listed Bar entries; /bar/mine asked only on Pro Plus by owner/manager/cashier; bar page renders tables, tabs, duplicate-name hint, offline refusal"],
  ["bar-layout", "scripts/bar-layout-check.mjs", "BAR LAYOUT: branch switch carries nothing across; drafts per person x branch x tab; grid order holds still; New Sale renders byte-identical to before; sidebar hides only on /bar"],
  ["customer-pick", "scripts/customer-pick-check.mjs", "PAYMENT PANEL CUSTOMER PICK: the Customers page Add Customer modal, moved to a shared component, renders byte-identical (EN/FR, with/without the same-phone match); same create body, 409 and cache refreshes"],
  ["photo-upload",  "scripts/photo-upload-check.mjs", "every product photo is re-encoded (JPEG, ≤1600 px, ~1 MB); nothing over the hard cap is sent; no upload sends the picked file as-is"],
  ["staff-deactivate-confirm", "scripts/staff-deactivate-confirm-check.mjs", "Settings → Staff asks before deactivating (same dialog as Accountant Log); a flip on either screen refreshes both staff lists"],
  ["query-invalidate", "scripts/query-invalidation-check.mjs", "LAUNCH-BATCH-2b: Inventory names its query keys (v5 array form refetched the whole app); the rest may only shrink"],
  ["export-check",  "scripts/report-export-check.mjs",   "regression #7 — CSV round-trips through a real spreadsheet parser"],
  ["marketing",     "scripts/marketing-render-check.mjs","admin.html marketing screens RENDER against the real inline script"],
  ["admin-sync",    "scripts/sync-admin-copy.mjs --check","admin/index.html is a generated copy, not a drifting duplicate"],
  ["referral",      "scripts/referral-render-check.mjs", "the /register?code= link prefills, locks and never claims success early"],
  ["sw-guard",      "scripts/admin-sw-guard-check.mjs",  "the Capacitor wrap never installs a service worker (no stale shell)"],
  ["marketer-i18n", "scripts/marketer-i18n-check.mjs",   "every marketer string has a French entry — a miss FAILS instead of rendering English"],
  ["write-timeout", "scripts/write-timeout-check.mjs",   "only DB-constraint-safe writes may time out early and queue"],
  ["responsive",    "scripts/responsive-check.mjs",      "wide tables scroll instead of clipping; the drawer reuses the ONE nav"],
  ["deployed",      "scripts/deployed-admin-check.mjs",  "the LIVE hosts actually serve the marketer UI (needs network)"],
  // F-A: the two duplicate-capture surfaces. The staging rig proves the API
  // refuses and that release-info returns the sibling; NEITHER proves the screen
  // says anything. Both surfaces sit behind state a parent sets asynchronously
  // (a mutation's onError, a fetch in useEffect) and neither runs under
  // renderToString — which is why they are module-scope props-only components.
  ["buffer-dup-ui",  "scripts/buffer-duplicate-warning-check.mjs", "the duplicate prompt and the release warning render, in both languages"],
  ["gb-send-to-ui", "scripts/gb-send-to-render-check.mjs", "GB-SEND-TO: the release result names each transfer, approval and failure (both languages); old backend = NOT created; Transfer now only while something stays in the buffer"],
  // F-C: is the receive screen actually BLIND? The root cause of 1,108 uncounted
  // lines was a PREFILL (String(it.quantity) into the count input), which is a
  // rendering fact — invisible to the API gates and to `vite build`, since esbuild
  // does not evaluate a useState initialiser.
  ["receive-blind",  "scripts/receive-blind-render-check.mjs", "no sent quantity on the receiver's screen, and no prefill in any input"],
  // OWNER CONFIRM-IN-PLACE: confirm-receipt queues after 8 s, so on a slow line the
  // owner's short count is refused only at REPLAY. That row must be answerable
  // (Recount / Continue anyway), surfaced, and never re-sent as-is by Retry all.
  ["owner-mismatch-queue", "scripts/owner-mismatch-queue-check.mjs", "a queued owner short count is answerable, surfaced, and never retried as-is"],
  // PRODUCT IMPORT: SheetJS guessed CSV dates month-first — "03/04/2027" (3 April)
  // was stored as 2027-03-04 with NO error. Asserts the STORED value, not a message.
  ["import-dates", "scripts/product-import-dates-check.mjs", "a CSV expiry date is stored as typed (DD/MM), impossible / US dates are rejected rows"],
  // PUSH LOGOUT: a web logout (no token) fell back to {all:true} and retired every phone
  // the user owned — on prod, half of all person-addressed alerts had no live device.
  ["push-logout", "scripts/push-logout-check.mjs", "logout revokes THIS phone's token only — web never, missing/stale token revokes nothing"],
  // PUSH ASK: Android allows TWO permission dialogs per install. Our card asks first; only a
  // tap on yes may open Android's dialog; "Plus tard" is free; the badge reads THIS phone.
  ["push-ask", "scripts/push-ask-check.mjs", "only a tap opens Android's dialog; Plus tard is free; 3/7/14/30 ladder; badge reads this phone"],
  // SUPPORT MESSAGING + LOGIN DIAGNOSTICS: the admin Messages screen against the REAL inline
  // script (honest reach, never "delivered"), the shop thread, the login failure line, and
  // /messages registered everywhere a route lives (incl. NOT hidden in Lite).
  ["messages-ui", "scripts/support-messaging-render-check.mjs", "admin Messages renders honest reach; owner thread + login failure render; /messages wired in all places, Lite too"],
  // MP-RECEIPT-PRINT-SCOPE: 0957ac41 moved the line-item normaliser into
  // buildBodyLines but kept using it in THREE call sites inside the component,
  // where it does not exist — every print path threw "saleItems is not defined".
  // mount-check STUBS this component to null, so nothing could catch it.
  ["receipt-print", "scripts/receipt-print-paths-check.mjs", "print paths resolve their line items and build a real ESC/POS payload"],
  // MP-ZERO-STOCK-INVISIBLE: InventoryPage had no render coverage at all, so a
  // product that vanished from the Stock tab looked identical to a green suite.
  ["zero-stock",    "scripts/inventory-zero-stock-check.mjs", "a zero-stock product lists at quantity 0 instead of reading as 'does not exist'"],
  // MP-EXPENSE-TRACKER: admin.html has no build step, so this drives the REAL
  // inline script — the only way to prove the screen renders rather than parses.
  ["expenses",      "scripts/expense-render-check.mjs", "the expense screen renders, never converts the authoritative table, and keeps USD cents"],
  // MP-DEGRADED-TTL: `degraded` was a one-way latch on native — one failed write
  // put the app in queue-only mode until restart, because no write could reach
  // axios to produce the 2xx that was its only exit.
  ["degraded-ttl",  "scripts/degraded-ttl-check.mjs", "the degraded signal expires after 120s instead of latching for the whole session"],
  // CLOSE-REFUSAL DIALOG (2026-11-24): ShiftWidgets changed; New Sale renders it (shift indicator) — must stay byte-identical
  ["close-dlg-newsale", "scripts/close-dialog-newsale-identical.mjs", "New Sale renders identically with the real ShiftWidgets (EN/FR, 3 roles, shift open or not) after the close-refusal dialog"],
  // TEST A (2026-11-23): an online bar bill got an OFFLINE-… receipt (8 s first attempt vs ~16 s server)
  ["bar-bill-online", "scripts/bar-bill-online-check.mjs", "an online bar bill waits for the server (no 8 s cut, no degraded short-cut); offline still queues; New Sale unchanged"],
  ["shift-warn-tap", "scripts/shift-warning-tap-check.mjs", "the shift-open-too-long warning is tappable (click / Enter / Space) and opens Close shift on the bar floor and Cash"],
  // FAMILY HERITAGE: every failure this feature has had was SILENT — a page that
  // deployed and was unreachable, a portal copy two months stale, a label saying
  // "Active" for an account that could do nothing.
  ["fh-portal",     "scripts/fh-portal-check.mjs", "the Family sections are reachable, keep the two identities apart, and both service workers were bumped"],
  // GOODS-BUFFER LOCATION: in buffer mode the Goods Buffer screen offers no other location.
  ["gb-landing",    "scripts/goods-buffer-landing-check.mjs", "buffer mode: no 'where it landed' picker, no location filter, no location on edit; Lite keeps them"],
  // ORANGE STEP 3a: the web on the prod sites calls the same-site /api; the APK keeps its direct address.
  ["api-base", "scripts/api-base-check.mjs", "web on book./pos. → same-site /api; Android, staging, previews, dev keep their built address; one place decides; learn.html same rule; 20 s first attempt only via the proxy"],
  ["fh-portal-render", "scripts/fh-portal-render-check.mjs", "the Family sections RENDER against the real inline script: no 'Active' on a blocked child, no Approve the server would refuse"],
  ["pay-return",    "scripts/pay-return-check.mjs", "PAY-RETURN: the app payer comes back through /pay-return — App Link (manifest + assetlinks.json + vercel.json) or the public browser page; the right confirm call per provider"],
];

const results = [];
for (const [name, script, why] of CHECKS) {
  // split so an entry may carry argv (e.g. "…/sync-admin-copy.mjs --check")
  const r = spawnSync(process.execPath, script.split(/\s+/), { cwd: ROOT, stdio: "inherit" });
  results.push([name, r.status === 0, why]);
}

const failed = results.filter(([, ok]) => !ok);
console.log("\n── release checks ─────────────────────────────────────────────");
for (const [name, ok, why] of results) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(15)} ${why}`);
console.log(`  ${results.length - failed.length}/${results.length} suites passed\n`);
process.exit(failed.length ? 1 : 0);
