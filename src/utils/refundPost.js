// F2 (2026-12-02): a refund / exchange must never show an error when the server RECORDED it and only the answer was lost.
//   newRefundId()   one v4 uuid per refund in the modal → the request's local_id (pa_returns.local_id)
//   postWithRetry() no answer / a 5xx → the SAME request again (same local_id), quietly, up to `waits.length` more
//                   times; the server answers the recorded refund. A 4xx is a real refusal: thrown at once, as before.
export function newRefundId() {
  if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export async function postWithRetry(send, waits = [1200, 2500]) {
  for (let i = 0; ; i++) {
    try { return await send(); }
    catch (e) {
      const st = e?.response?.status;
      if (i >= waits.length || (st && st < 500)) throw e;
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}
