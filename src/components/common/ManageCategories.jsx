// MANAGE CATEGORIES (FIX LIST 2026-12-03 #4, Peter) — owner / manager: add, rename (FR + EN), reorder, archive / bring
// back the shop's categories (Drinks, Food, Cocktails…). The guest menu and Bar Mode list them in THIS order. Nothing is
// ever deleted: an archived category leaves the pickers and its products show under « Autres ». Server:
// /products/categories (GET ?archived=1, POST, PATCH /:id, PUT /order, POST /:id/archive | /unarchive).
// CategorySelect — the picker in Add / Edit product: the active categories in order + "No category"; a product whose own
// category is archived keeps it (shown "(archived)"); owner / manager get "Manage categories" next to it.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../../utils/api";

const L = (lang, en, fr) => (lang === "en" ? en : fr);
const errText = (lang, e) => {
  const d = e?.response?.data;
  if (d) return (lang === "en" ? d.message_en : d.message_fr) || d.message || L(lang, "Refused.", "Refusé.");
  return L(lang, "No connection — try again.", "Pas de connexion — réessayez.");
};
const nameOf = (lang, c) => (lang === "en" && c.name_en) || c.name;

export function useAllCategories(enabled = true) {
  return useQuery({ queryKey: ["categories", "all"], enabled, staleTime: 30000,
    queryFn: () => api.get("/products/categories?archived=1").then((r) => r.data?.data || []) });
}

export function CategorySelect({ lang, value, onChange, canManage, onManage }) {
  const q = useAllCategories();
  const all = q.data || [];
  const active = all.filter((c) => !c.archived);
  const own = value && !active.some((c) => c.id === value) ? all.find((c) => c.id === value) : null;
  return (
    <div className="form-group">
      <label className="label" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <span>{L(lang, "Category", "Catégorie")}</span>
        {canManage && <button type="button" className="manage-cats-link" onClick={onManage}
          style={{ background: "none", border: "none", color: "var(--brand-light)", cursor: "pointer", fontSize: 12, padding: 0 }}>
          {L(lang, "Manage categories", "Gérer les catégories")}</button>}
      </label>
      <select className="input category-select" value={value || ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{L(lang, "No category", "Sans catégorie")}</option>
        {active.map((c) => <option key={c.id} value={c.id}>{c.icon ? `${c.icon} ` : ""}{nameOf(lang, c)}</option>)}
        {own && <option value={own.id}>{nameOf(lang, own)} ({L(lang, "archived", "archivée")})</option>}
      </select>
    </div>
  );
}

export default function ManageCategories({ lang, onClose }) {
  const qc = useQueryClient();
  const q = useAllCategories();
  const [err, setErr] = useState(null);
  const [okMsg, setOkMsg] = useState(null);
  const [add, setAdd] = useState({ name: "", name_en: "", icon: "" });
  const [edit, setEdit] = useState(null);   // { id, name, name_en, icon }
  const done = (text) => { setErr(null); setOkMsg(text); qc.invalidateQueries({ queryKey: ["categories"] }); };
  const run = useMutation({
    mutationFn: ({ method, path, body }) => api[method](`/products/categories${path}`, body).then((r) => r.data?.data),
    onError: (e) => { setOkMsg(null); setErr(errText(lang, e)); },
  });
  const all = q.data || [];
  const active = all.filter((c) => !c.archived), archived = all.filter((c) => c.archived);
  const move = (i, d) => {
    const ids = active.map((c) => c.id); const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run.mutate({ method: "put", path: "/order", body: { ids } }, { onSuccess: () => done(L(lang, "Order saved.", "Ordre enregistré.")) });
  };
  const row = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 0", borderBottom: "1px solid var(--border)" };
  const small = { minHeight: 40, minWidth: 40, padding: "6px 10px" };
  return (
    <div className="modal-overlay manage-cats" role="dialog" aria-label={L(lang, "Manage categories", "Gérer les catégories")}
      style={{ position: "fixed", inset: 0, zIndex: 1300, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "stretch", justifyContent: "center" }}>
      <div style={{ background: "var(--bg-card, #fff)", color: "var(--text-primary)", width: "100%", maxWidth: 560, overflowY: "auto", padding: 16, boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: 19, flex: 1 }}>🗂 {L(lang, "Manage categories", "Gérer les catégories")}</h2>
          <button type="button" className="btn btn-secondary manage-cats-close" onClick={onClose}>{L(lang, "Close", "Fermer")}</button>
        </div>
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 10px" }}>
          {L(lang, "The guest menu and Bar Mode show your categories in this order. Archiving hides a category — its products show under “Other”. Nothing is deleted.",
            "Le menu client et le mode Bar affichent vos catégories dans cet ordre. Archiver masque une catégorie — ses produits passent dans « Autres ». Rien n'est supprimé.")}</p>
        {err && <div role="alert" style={{ color: "#b91c1c", margin: "6px 0" }}>{err}</div>}
        {okMsg && <div role="status" style={{ color: "#15803d", margin: "6px 0" }}>{okMsg}</div>}

        <form className="manage-cats-add" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8, padding: 10, borderRadius: 10, border: "1px solid var(--border)" }}
          onSubmit={(e) => { e.preventDefault(); run.mutate({ method: "post", path: "", body: add }, { onSuccess: () => { setAdd({ name: "", name_en: "", icon: "" }); done(L(lang, "Category added.", "Catégorie ajoutée.")); } }); }}>
          <input className="input cat-add-name" required maxLength={40} value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })}
            placeholder={L(lang, "French name (Boissons)", "Nom français (Boissons)")} aria-label={L(lang, "French name", "Nom français")} />
          <input className="input cat-add-name-en" maxLength={40} value={add.name_en} onChange={(e) => setAdd({ ...add, name_en: e.target.value })}
            placeholder={L(lang, "English name (Drinks)", "Nom anglais (Drinks)")} aria-label={L(lang, "English name", "Nom anglais")} />
          <input className="input" maxLength={4} value={add.icon} onChange={(e) => setAdd({ ...add, icon: e.target.value })} placeholder={L(lang, "Emoji (optional) 🍺", "Emoji (facultatif) 🍺")} aria-label="Emoji" />
          <button type="submit" className="btn btn-primary cat-add-btn" disabled={run.isPending || !add.name.trim()}>+ {L(lang, "Add category", "Ajouter la catégorie")}</button>
        </form>

        {q.isLoading && <div style={{ padding: 12 }}>⏳</div>}
        {q.isError && <div role="alert" style={{ color: "#b91c1c", padding: 12 }}>{L(lang, "Could not load the categories — check the connection.", "Impossible de charger les catégories — vérifiez la connexion.")}</div>}
        {q.isSuccess && !active.length && <div style={{ padding: 12, opacity: 0.7 }}>{L(lang, "No category yet — add Drinks, Food…", "Aucune catégorie — ajoutez Boissons, Cuisine…")}</div>}
        <div className="manage-cats-list">
          {active.map((c, i) => (
            <div key={c.id} className="cat-row" data-cat={c.id} style={row}>
              {edit && edit.id === c.id ? (
                <form style={{ display: "grid", gridTemplateColumns: "1fr", gap: 6, width: "100%" }}
                  onSubmit={(e) => { e.preventDefault(); run.mutate({ method: "patch", path: `/${c.id}`, body: { name: edit.name, name_en: edit.name_en, icon: edit.icon } },
                    { onSuccess: () => { setEdit(null); done(L(lang, "Category renamed.", "Catégorie renommée.")); } }); }}>
                  <input className="input cat-edit-name" required maxLength={40} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label={L(lang, "Name (French)", "Nom (français)")} />
                  <input className="input cat-edit-name-en" maxLength={40} value={edit.name_en} onChange={(e) => setEdit({ ...edit, name_en: e.target.value })} aria-label={L(lang, "Name in English", "Nom en anglais")} />
                  <input className="input" maxLength={4} value={edit.icon} onChange={(e) => setEdit({ ...edit, icon: e.target.value })} aria-label="Emoji" />
                  <span style={{ display: "flex", gap: 6 }}>
                    <button type="submit" className="btn btn-primary cat-save" disabled={run.isPending}>{L(lang, "Save", "Enregistrer")}</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setEdit(null)}>{L(lang, "Cancel", "Annuler")}</button>
                  </span>
                </form>
              ) : (<>
                <span style={{ display: "grid", gap: 2 }}>
                  <button type="button" className="btn btn-secondary cat-up" style={small} disabled={run.isPending || i === 0} aria-label={L(lang, "Move up", "Monter")} onClick={() => move(i, -1)}>▲</button>
                  <button type="button" className="btn btn-secondary cat-down" style={small} disabled={run.isPending || i === active.length - 1} aria-label={L(lang, "Move down", "Descendre")} onClick={() => move(i, 1)}>▼</button>
                </span>
                <span style={{ flex: 1, minWidth: 120, overflowWrap: "anywhere" }}>
                  <b className="cat-name">{c.icon ? `${c.icon} ` : ""}{c.name}</b>
                  {c.name_en && <span style={{ color: "var(--text-muted)", fontSize: 13 }}> · {c.name_en}</span>}
                </span>
                <button type="button" className="btn btn-secondary cat-rename" style={small} onClick={() => setEdit({ id: c.id, name: c.name, name_en: c.name_en || "", icon: c.icon || "" })}>
                  {L(lang, "Rename", "Renommer")}</button>
                <button type="button" className="btn btn-secondary cat-archive" style={small} disabled={run.isPending}
                  onClick={() => run.mutate({ method: "post", path: `/${c.id}/archive`, body: {} }, { onSuccess: () => done(L(lang, "Category archived.", "Catégorie archivée.")) })}>
                  {L(lang, "Archive", "Archiver")}</button>
              </>)}
            </div>
          ))}
        </div>
        {archived.length > 0 && (<>
          <h3 style={{ fontSize: 15, margin: "16px 0 4px" }}>{L(lang, "Archived", "Archivées")}</h3>
          {archived.map((c) => (
            <div key={c.id} className="cat-row is-archived" data-cat={c.id} style={{ ...row, opacity: 0.75 }}>
              <span style={{ flex: 1, overflowWrap: "anywhere" }}>{c.name}{c.name_en ? ` · ${c.name_en}` : ""}</span>
              <button type="button" className="btn btn-secondary cat-unarchive" style={small} disabled={run.isPending}
                onClick={() => run.mutate({ method: "post", path: `/${c.id}/unarchive`, body: {} }, { onSuccess: () => done(L(lang, "Category back in the list.", "Catégorie remise dans la liste.")) })}>
                {L(lang, "Bring back", "Remettre")}</button>
            </div>
          ))}
        </>)}
      </div>
    </div>
  );
}
