// MP-AUTH-STATE-HYGIENE — single place that wipes every client-side
// trace of a session. Used by logout AND the user-change tripwire so
// the two can never drift. queryClient is passed in (it's created in
// App.jsx) — clearing the React Query cache is the most-missed step.
import { useAuthStore, useLangStore, useOfflineStore, useSettingsStore } from "../store";

// JOB 3 PHASE 4c: the table-pad key (a DEVICE setting) — kept by nukeClientState, read by the guest page /order/pad
export const PAD_STORAGE_KEY = "stenamo-pad-v1";

const PERSIST_STORES = [useAuthStore, useLangStore, useOfflineStore, useSettingsStore];

export function nukeClientState(queryClient) {
  // 1. React Query cache (cached profile/org/lists/etc.)
  try { queryClient && queryClient.clear(); } catch (_) {}
  // 2. zustand persist stores — clearStorage() drops the persisted copy
  //    AND the rehydrated value, before the blanket localStorage wipe.
  PERSIST_STORES.forEach((s) => {
    try { s.persist && s.persist.clearStorage && s.persist.clearStorage(); } catch (_) {}
  });
  // 3/4. Everything else this app stored — EXCEPT the table-pad key (JOB 3 PHASE 4c): a pad is a DEVICE setting an
  //      owner / manager made, not part of anyone's session. A staff member logging out on a pad must leave it a pad
  //      (only an owner / manager can stop pad mode — Bar Mode → "Stop pad mode", which revokes it on the server).
  let pad = null;
  try { pad = localStorage.getItem(PAD_STORAGE_KEY); } catch (_) {}
  try { localStorage.clear(); } catch (_) {}
  if (pad) { try { localStorage.setItem(PAD_STORAGE_KEY, pad); } catch (_) {} }
  try { sessionStorage.clear(); } catch (_) {}
  // (No idb-keyval / react-query-persist-client / IndexedDB persistence
  //  is configured in this app — verified; nothing more to clear.)
}

export function isPadDevice() { try { const v = JSON.parse(localStorage.getItem(PAD_STORAGE_KEY) || "null"); return !!(v && typeof v.key === "string" && v.key.length >= 30); } catch (_) { return false; } }

// Hard navigation (NOT reload) so React + React Query start from zero. A table pad goes back to its guest screen.
export function hardRedirectToLogin(flash) {
  if (isPadDevice()) { window.location.replace("/order/pad"); return; }
  const url = flash ? `/login?flash=${encodeURIComponent(flash)}` : "/login";
  window.location.replace(url);
}
