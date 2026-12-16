// VAT PHASE 1 — Settings → Shop → "Tax / VAT" (owner only; Peter 2026-12-16).
// Off by default. Phase 1 = prices INCLUDE VAT: the money a customer pays never changes, the receipts and the
// VAT report show how much of it is VAT. Switching VAT on needs a rate AND the shop's tax number (server checks
// the same, and the database too). Saved on its own (PUT /settings/tax) — never through the shop form's Save.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import api from "../../utils/api";
import { useTaxSettings, TAX_QUERY_KEY } from "../../utils/useTaxSettings";
import { parseRate, rateText, vatIncluded, vatLineLabel, taxNumberLine } from "../../utils/vat";

// The country's standard rate, offered as a starting value (checked 2026-12-16: Nigeria Tax Act 2025 — 7.5 %;
// Cameroon CGI — 17.5 % + 10 % council surtax = 19.25 %). The owner confirms it with their accountant.
export function defaultRateFor(country, lang = "en") {
  const c = String(country || "").toLowerCase();
  const r = c.includes("niger") ? "7.5" : c.includes("camer") ? "19.25" : "";
  return lang === "fr" ? r.replace(".", ",") : r;   // FR writes 19,25
}

const errText = (e, en) => {
  const d = e?.response?.data || {};
  return (en ? d.message_en : d.message_fr) || d.message || (en ? "Could not save." : "Enregistrement impossible.");
};

export default function TaxSettingsCard({ lang, org }) {
  const en = lang === "en";
  const qc = useQueryClient();
  const tax = useTaxSettings();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [rateTouched, setRateTouched] = useState(false);

  useEffect(() => {
    if (!tax || form) return;
    setForm({
      enabled: !!tax.tax_enabled,
      rate: tax.tax_rate_bp ? rateText(tax.tax_rate_bp, lang) : defaultRateFor(org?.country, lang),
      label: tax.tax_label || "",
      number: tax.tax_number || "",
      onReceipt: tax.tax_on_receipt !== false,
    });
  }, [tax, form, lang, org?.country]);
  // the shop's country can arrive AFTER the VAT settings: offer its rate then, unless the owner already typed one
  useEffect(() => {
    if (!form || rateTouched || String(form.rate).trim() !== "") return;
    const d = defaultRateFor(org?.country, lang);
    if (d) setForm((f) => ({ ...f, rate: d }));
  }, [form, rateTouched, org?.country, lang]);

  const card = { background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 16, padding: 24, minWidth: 0 };
  const title = <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>🧾 {en ? "Tax / VAT" : "Taxe / TVA"}</div>;

  if (!tax) return null;
  if (tax.tax_available === false) {
    return (
      <div data-vat-settings style={card}>
        {title}
        <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{en ? "VAT is not available yet." : "La TVA n'est pas encore disponible."}</div>
      </div>
    );
  }
  if (!form) return null;

  const bp = parseRate(form.rate);
  const rateBad = String(form.rate).trim() !== "" && bp == null;
  const numberMissing = form.enabled && !String(form.number).trim();
  const rateMissing = form.enabled && bp == null;
  const preview = { tax_label: form.label, tax_number: form.number, country: org?.country };
  const example = 36000;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (rateMissing || rateBad) { toast.error(en ? "Enter a VAT rate between 0.01 and 50" : "Saisissez un taux de TVA entre 0,01 et 50"); return; }
    if (numberMissing) { toast.error(en ? "Enter the shop's tax number to switch VAT on" : "Saisissez le numéro fiscal de la boutique pour activer la TVA"); return; }
    setSaving(true);
    try {
      const r = await api.put("/settings/tax", {
        tax_enabled: form.enabled, tax_mode: "included",
        ...(bp != null ? { tax_rate_bp: bp } : {}),
        tax_label: form.label.trim(), tax_number: form.number.trim(), tax_on_receipt: form.onReceipt,
      });
      qc.setQueryData(TAX_QUERY_KEY, r.data?.data || null);
      qc.invalidateQueries({ queryKey: TAX_QUERY_KEY });
      qc.invalidateQueries({ queryKey: ["org-settings"] });
      toast.success(en ? "✓ VAT settings saved" : "✓ Réglages TVA enregistrés");
    } catch (e) { toast.error(errText(e, en)); }
    finally { setSaving(false); }
  };

  const row = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" };
  return (
    <div data-vat-settings style={card}>
      {title}
      <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 16, lineHeight: 1.5 }}>
        {en
          ? "Only for shops registered for VAT. Your prices already include VAT: what customers pay does not change — receipts and the VAT report show how much of it is VAT."
          : "Uniquement pour les boutiques assujetties à la TVA. Vos prix incluent déjà la TVA : ce que paient les clients ne change pas — les reçus et le rapport TVA montrent la part de TVA."}
      </div>

      <label style={{ ...row, cursor: "pointer", marginBottom: 14 }}>
        <span style={{ fontWeight: 600, fontSize: 14 }}>{en ? "Charge VAT on sales" : "Appliquer la TVA aux ventes"}</span>
        <input type="checkbox" data-vat-on checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} style={{ width: 20, height: 20 }} />
      </label>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
        <div className="form-group" style={{ minWidth: 0 }}>
          <label className="label">{en ? "VAT rate (%)" : "Taux de TVA (%)"}{form.enabled ? " *" : ""}</label>
          <input className="input" data-vat-rate inputMode="decimal" value={form.rate} onChange={(e) => { setRateTouched(true); set("rate", e.target.value); }}
            placeholder={defaultRateFor(org?.country, lang) || (lang === "fr" ? "7,5" : "7.5")} style={rateBad ? { borderColor: "#f87171" } : undefined} />
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
            {en ? "Nigeria 7.5% · Cameroon 19.25% (check with your accountant)" : "Nigeria 7,5 % · Cameroun 19,25 % (à vérifier avec votre comptable)"}
          </div>
        </div>
        <div className="form-group" style={{ minWidth: 0 }}>
          <label className="label">{en ? "Shop tax number (TIN / NIU)" : "Numéro fiscal (NIU / TIN)"}{form.enabled ? " *" : ""}</label>
          <input className="input" data-vat-number value={form.number} maxLength={60} onChange={(e) => set("number", e.target.value)}
            placeholder={en ? "Printed on receipts" : "Imprimé sur les reçus"} style={numberMissing ? { borderColor: "#f87171" } : undefined} />
        </div>
        <div className="form-group" style={{ minWidth: 0 }}>
          <label className="label">{en ? "Label on receipts" : "Libellé sur les reçus"}</label>
          <input className="input" data-vat-label value={form.label} maxLength={20} onChange={(e) => set("label", e.target.value)} placeholder={en ? "VAT" : "TVA"} />
        </div>
        <div className="form-group" style={{ minWidth: 0 }}>
          <label className="label">{en ? "Prices" : "Prix"}</label>
          <div style={{ fontSize: 13, padding: "10px 0" }}>{en ? "Prices include VAT" : "Prix TVA comprise"}</div>
        </div>
      </div>

      <label style={{ ...row, cursor: "pointer", marginTop: 6 }}>
        <span style={{ fontSize: 13 }}>{en ? "Show VAT on receipts" : "Afficher la TVA sur les reçus"}</span>
        <input type="checkbox" data-vat-receipt checked={form.onReceipt} onChange={(e) => set("onReceipt", e.target.checked)} style={{ width: 18, height: 18 }} />
      </label>

      {bp != null && (
        <div data-vat-example style={{ marginTop: 14, padding: "10px 12px", borderRadius: 10, background: "rgba(16,185,129,0.08)", border: "1px solid rgba(16,185,129,0.3)", fontSize: 12, lineHeight: 1.6, overflowWrap: "anywhere" }}>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{en ? "Example" : "Exemple"}</div>
          <div>{en ? "Total" : "Total"} {example.toLocaleString(en ? "en-US" : "fr-FR")} → {vatLineLabel(preview, bp, lang)} {vatIncluded(example, bp).toLocaleString(en ? "en-US" : "fr-FR")}</div>
          {taxNumberLine(preview, lang) && <div>{taxNumberLine(preview, lang)}</div>}
        </div>
      )}

      <button onClick={save} disabled={saving} data-vat-save className="btn btn-primary" style={{ marginTop: 16, width: "100%", height: 44, fontWeight: 700 }}>
        {saving ? "..." : (en ? "✓ Save VAT settings" : "✓ Enregistrer la TVA")}
      </button>
    </div>
  );
}
