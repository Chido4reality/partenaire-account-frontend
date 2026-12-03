// MANAGE CATEGORIES (FIX LIST 2026-12-03 #4) — the shop's categories in ITS order (GET /products/categories: active only,
// sort_order then name). Used by Bar Mode ("All items" on a table: one chip per category, « Autres » last) and by the
// product picker. A product whose category is archived / missing / none → « Autres ».
import { useQuery } from "@tanstack/react-query";
import api from "../../utils/api";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
export const OTHER = "__other__";
export const catName = (lang, c) => (lang === "en" && c.name_en) || c.name;

export function useCategories(enabled = true) {
  return useQuery({ queryKey: ["categories"], enabled, staleTime: 60000,
    queryFn: () => api.get("/products/categories").then((r) => r.data?.data || []) });
}

// the products under one chip: a category id, or OTHER (no / unknown / archived category)
export function productsIn(products, cats, chip) {
  const known = new Set((cats || []).map((c) => c.id));
  return (products || []).filter((p) => (chip === OTHER ? !p.category_id || !known.has(p.category_id) : p.category_id === chip));
}

// the chip row: only categories that have a product here, in the shop's order; « Autres » last when some product has none
export function CategoryChips({ lang, cats, products, value, onChange }) {
  const has = new Set((products || []).map((p) => p.category_id).filter(Boolean));
  const shown = (cats || []).filter((c) => has.has(c.id));
  const other = productsIn(products, cats, OTHER).length > 0;
  if (!shown.length) return null;   // no categories at this shop: the search alone, as before
  const chip = (id, label) => (
    <button key={id} type="button" className={`bar-cat-chip${value === id ? " is-on" : ""}`} aria-pressed={value === id} data-cat={id}
      onClick={() => onChange(value === id ? null : id)}>{label}</button>
  );
  return (
    <div className="bar-cat-chips" role="group" aria-label={L(lang, "Categories", "Catégories")}>
      {shown.map((c) => chip(c.id, `${c.icon ? c.icon + " " : ""}${catName(lang, c)}`))}
      {other && chip(OTHER, L(lang, "Other", "Autres"))}
    </div>
  );
}
