// F2 (2026-12-02) — the app side of "a recorded refund never shows an error": src/utils/refundPost.js, run as-is in node.
//   C1 newRefundId → a v4 uuid, a new one each call
//   C2 no answer, then 502, then 200 → ONE result, 3 sends, the SAME body (same local_id) each time; no error
//   C3 a 4xx refusal → thrown at once, 1 send (a real refusal is shown, never retried)
//   C4 no answer 3 times → the error is shown after 3 sends (nothing hidden for ever)
//   C5 VoidReturnModal: the body carries local_id from ONE ref per modal, and the post goes through postWithRetry
// Teeth: REFUND_TEETH=1 → the retry gives up at once (waits []) → C2 must go RED.
import { readFileSync } from "node:fs";
import { newRefundId, postWithRetry } from "../src/utils/refundPost.js";
let passes = 0, fails = 0;
const check = (name, ok, detail = "") => { ok ? passes++ : fails++; console.log(`  ${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : "  [" + detail + "]"}`); };
const W = process.env.REFUND_TEETH === "1" ? [] : [5, 5];
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const a = newRefundId(), b = newRefundId();
check("C1 newRefundId → a v4 uuid, new each call", V4.test(a) && V4.test(b) && a !== b, `${a} ${b}`);

const err = (status) => Object.assign(new Error(status ? `HTTP ${status}` : "Network Error"), status ? { response: { status } } : {});
const body = { local_id: a, items_returned: [{ product_id: "p", qty: 1 }] };
const sent = [];
const answers = [() => { throw err(0); }, () => { throw err(502); }, () => ({ data: { success: true, data: { return_ref: "RET-1" } } })];
let r = null, e2 = null;
try { r = await postWithRetry(async () => { sent.push(JSON.stringify(body)); return answers[sent.length - 1](); }, W); } catch (e) { e2 = e; }
check("C2 no answer, then 502, then 200 → the result, 3 sends of the SAME body (same local_id), no error",
  !e2 && r?.data?.data?.return_ref === "RET-1" && sent.length === 3 && new Set(sent).size === 1 && sent[0].includes(a), JSON.stringify({ e: e2 && e2.message, sends: sent.length }));

let n3 = 0, e3 = null;
try { await postWithRetry(async () => { n3++; throw err(409); }, W); } catch (e) { e3 = e; }
check("C3 a 4xx refusal → thrown at once, ONE send", e3?.response?.status === 409 && n3 === 1, `sends ${n3}`);

let n4 = 0, e4 = null;
try { await postWithRetry(async () => { n4++; throw err(0); }, W); } catch (e) { e4 = e; }
check("C4 no answer every time → the error is shown after 3 sends", !!e4 && n4 === 3, `sends ${n4}`);

const M = readFileSync(new URL("../src/components/common/VoidReturnModal.jsx", import.meta.url), "utf8");
check("C5 the modal: local_id from ONE ref per modal; the post goes through postWithRetry",
  /local_id: refundIdRef\.current \|\| \(refundIdRef\.current = newRefundId\(\)\)/.test(M) && /const refundIdRef = useRef\(null\)/.test(M)
  && /const postReturn = \(h\) => postWithRetry\(\(\) => api\.post\(/.test(M), "wiring not found");
console.log(`\nRESULT ${passes} pass / ${fails} fail`);
process.exit(fails ? 1 : 0);
