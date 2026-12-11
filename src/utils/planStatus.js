// PLAN-STATUS-LINE (STAGING 2026-12-11): the "what do I have, until when" line at the top of the
// plan page. Pure — reads only the /subscriptions/my-plan payload the page already fetches
// (plan_id, plan.name, plan_expires_at, trial_active, trial_ends_at, days_remaining_in_trial),
// so every payment method (Flutterwave, PayPal, manual/admin) shows the same thing.
//
// Expiry never rewrites plan_id: planReconcile only sets subscription_status='restricted' and
// keeps plan_id + plan_expires_at, so "Your Pro plan ended on …" can always name the plan.

const PAID_TIERS = new Set(["lite", "pro", "pro_plus", "gold", "premium", "mpdozie_lite", "mpdozie_lite_2"]);
const NAMES = { lite: "Lite", pro: "Pro", pro_plus: "Pro Plus", gold: "Gold", premium: "Premium" };
const DAY = 86400000;

/** dd/mm/yyyy in the device's local time (Cameroon and Nigeria are both WAT) — the format the
 *  receipts and notifications already use, for both languages. */
export function fmtDayMonthYear(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/**
 * @returns {null | { kind: "paid"|"trial"|"expired"|"trial_ended", text: string, heading: string }}
 *   null = nothing reliable to say (payload not loaded / free floor with no trial date).
 */
export function planStatusLine(my, en, now = Date.now()) {
  if (!my || typeof my !== "object") return null;
  const choose = en ? "Choose your plan" : "Choisissez votre forfait";
  const renew = en ? "Renew or change your plan" : "Renouveler ou changer de plan";
  const planId = my.plan_id || null;
  const name = (my.plan && my.plan.name) || NAMES[planId] || planId;
  const expMs = my.plan_expires_at ? new Date(my.plan_expires_at).getTime() : null;

  if (PAID_TIERS.has(planId)) {
    if (expMs != null && !Number.isNaN(expMs) && expMs <= now) {
      const day = fmtDayMonthYear(my.plan_expires_at);
      return { kind: "expired", heading: choose,
        text: en ? `Your ${name} plan ended on ${day}` : `Votre plan ${name} a pris fin le ${day}` };
    }
    const day = expMs != null && !Number.isNaN(expMs) ? fmtDayMonthYear(my.plan_expires_at) : null;
    return { kind: "paid", heading: renew,
      text: day
        ? (en ? `Your plan: ${name} · active until ${day}` : `Votre plan : ${name} · actif jusqu'au ${day}`)
        : (en ? `Your plan: ${name} · active` : `Votre plan : ${name} · actif`) };
  }

  const endMs = my.trial_ends_at ? new Date(my.trial_ends_at).getTime() : null;
  if (endMs == null || Number.isNaN(endMs)) return null;
  const day = fmtDayMonthYear(my.trial_ends_at);
  if (endMs > now) {
    // Same number the trial banner shows (server-computed); local ceil only as a fallback.
    const left = Number.isFinite(my.days_remaining_in_trial) && my.days_remaining_in_trial > 0 ?my.days_remaining_in_trial : Math.max(1, Math.ceil((endMs - now) / DAY));
    return { kind: "trial", heading: choose,
      text: en
        ? `Free trial · ${left} ${left === 1 ? "day" : "days"} left (until ${day})`
        : `Essai gratuit · ${left} ${left === 1 ? "jour restant" : "jours restants"} (jusqu'au ${day})` };
  }
  return { kind: "trial_ended", heading: choose,
    text: en ? `Your free trial ended on ${day}` : `Votre essai gratuit a pris fin le ${day}` };
}
