// VAT PHASE 1 — Reports → VAT. VAT collected per day and for the chosen period (GET /reports/vat), with CSV.
// Only sales that RECORDED VAT count; VAT given back on returns is taken off (see the backend route's comment for
// which returns). Prices include VAT, so "Taxable" is the money customers paid for goods, VAT inside.
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import api from "../utils/api";
import { useCurrency } from "../utils/useCurrency";
import { rateText } from "../utils/vat";
import { toCsv, buildVatRows } from "../utils/reportExports";

export default function VatReportTab({ from, to, locationId, lang }) {
  const en = lang === "en";
  const fmt = useCurrency();
  const qs = `from=${from}&to=${to}${locationId ? `&location_id=${locationId}` : ""}`;
  const { data, isLoading, isError } = useQuery({
    queryKey: ["reports-vat", from, to, locationId || ""],
    queryFn: () => api.get(`/reports/vat?${qs}`).then((r) => r.data?.data || null),
  });
  const t = (data && data.totals) || {};
  const days = (data && data.days) || [];
  const rates = (data && data.rates) || [];

  const exportCsv = () => {
    const rows = buildVatRows(data);
    if (!rows.length) { toast(en ? "No VAT in this range" : "Aucune TVA sur cette période"); return; }
    const blob = new Blob([toCsv(rows)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `vat_${from}_${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const tiles = [
    [en ? "VAT collected" : "TVA collectée", fmt(t.vat || 0)],
    [en ? "VAT given back (returns)" : "TVA rendue (retours)", fmt(t.returns_vat || 0)],
    [en ? "Net VAT" : "TVA nette", fmt(t.net_vat || 0)],
    [en ? "Taxable sales (VAT incl.)" : "Ventes taxables (TTC)", fmt(t.taxable || 0)],
  ];
  return (
    <div data-vat-report>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: "var(--text-muted)", minWidth: 0 }}>
          {en ? "Prices include VAT." : "Prix TVA comprise."}
          {rates.length ? ` ${en ? "Rate:" : "Taux :"} ${rates.map((r) => (en ? `${rateText(r, lang)}%` : `${rateText(r, lang)} %`)).join(", ")}` : ""}
        </div>
        <button className="btn btn-secondary" data-vat-csv onClick={exportCsv}>📊 {en ? "Export CSV" : "Exporter CSV"}</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
        {tiles.map(([k, v], i) => (
          <div key={i} style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px", minWidth: 0 }}>
            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{k}</div>
            <div style={{ fontSize: 18, fontWeight: 700, overflowWrap: "anywhere" }}>{v}</div>
          </div>
        ))}
      </div>
      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table className="data-table" style={{ width: "100%", fontSize: 13, minWidth: 560 }}>
          <thead><tr>
            {["Date", en ? "Sales" : "Ventes", en ? "Taxable (incl.)" : "Taxable (TTC)", en ? "VAT" : "TVA",
              en ? "Returns VAT" : "TVA retours", en ? "Net VAT" : "TVA nette"].map((h) =>
              <th key={h} style={{ textAlign: h === "Date" ? "left" : "right", padding: "10px 12px", whiteSpace: "nowrap" }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={6} style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{en ? "Loading…" : "Chargement…"}</td></tr>
            ) : isError ? (
              <tr><td colSpan={6} style={{ padding: 20, textAlign: "center", color: "#f87171" }}>{en ? "Could not load the VAT report." : "Impossible de charger le rapport TVA."}</td></tr>
            ) : !days.length ? (
              <tr><td colSpan={6} style={{ padding: 20, textAlign: "center", color: "var(--text-muted)" }}>{en ? "No VAT in this period." : "Aucune TVA sur cette période."}</td></tr>
            ) : (
              <>
                {days.map((d) => (
                  <tr key={d.date} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "8px 12px", whiteSpace: "nowrap" }}>{d.date}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right" }}>{d.sales_count}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(d.taxable)}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(d.vat)}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap", color: d.returns_vat ? "#f87171" : undefined }}>{d.returns_vat ? `−${fmt(d.returns_vat)}` : fmt(0)}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap", fontWeight: 700 }}>{fmt(d.net_vat)}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: "2px solid var(--border)", fontWeight: 800 }}>
                  <td style={{ padding: "8px 12px" }}>TOTAL</td>
                  <td style={{ padding: "8px 12px", textAlign: "right" }}>{t.sales_count || 0}</td>
                  <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(t.taxable || 0)}</td>
                  <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(t.vat || 0)}</td>
                  <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap" }}>{t.returns_vat ? `−${fmt(t.returns_vat)}` : fmt(0)}</td>
                  <td style={{ padding: "8px 12px", textAlign: "right", whiteSpace: "nowrap" }}>{fmt(t.net_vat || 0)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
