// BAR LAYOUT (Peter 2026-11-18) — the left side of /bar: "Quick sell · Today's best sellers", an
// "All items" button, and a grid of large coloured product boxes (mockup docs/bar-mockup.png.png).
// Order: GET /bar/:id/quick-items (ids only — QuickPins.jsx useQuickItems: pins first, then the ranking), held still while the current cart / draft has items
// (utils/barLayout.js stableOrder). Product details (name, price, photo, category) come from the
// caller's product list. Each tap = 1 unit, through the caller's onTap (POS addToCart at Home, the
// table's draft on a table). No money logic here.
//
// FINISHED TODAY (JOB 3 PHASE 2): `kit` = the bar screen's ONE finished kit (components/bar/Finished.jsx): a finished
// product is grey with "Finished today" instead of its price; long-press / ⋯ marks it; a grey box tapped opens its card.
import { useRef, useState } from "react";
import { finishedWord } from "./Finished";
import { useQuickItems, quickSubtitle } from "./QuickPins";
import { stableOrder, gridProducts, productColor, productPhoto, productIconKind, categoryIcon } from "../../utils/barLayout";

const L = (lang, en, fr) => (lang === "en" ? en : fr);

// neutral line icons drawn here — never a brand picture
const ICONS = {
  bottle: <path d="M10 2h4v4l2 3v12a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3V2zm0 9h4" />,
  glass: <path d="M6 3h12l-1.5 16a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2L6 3zm.8 6h10.4" />,
  plate: <path d="M3 13h18a9 9 0 0 1-18 0zm9-5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM2 13h20" />,
};
function ProductPicture({ p, photos }) {
  const [broken, setBroken] = useState(false);
  const src = productPhoto(p, photos);   // PRODUCT PHOTOS: thumbnail only, switch ON only; the box size is fixed (barTheme .bar-box-pic)
  if (src && !broken) return <img className="bar-box-pic" src={src} alt="" decoding="async" onError={() => setBroken(true)} />;
  const emoji = categoryIcon(p);
  if (emoji) return <span className="bar-box-pic bar-box-emoji" aria-hidden="true">{emoji}</span>;
  return (
    <svg className="bar-box-pic bar-box-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[productIconKind(p)]}
    </svg>
  );
}

export default function QuickGrid({ lang, barId, products, busy, onTap, priceText, allOpen, onAll, max = 12, kit = null }) {
  const q = useQuickItems(barId);
  const orderRef = useRef(null);
  // before the ranking answers, the product list's own order; then the ranking, held still while busy
  const fresh = q.data && q.data.ids.length ? q.data.ids : (products || []).map((p) => p.id);
  const pinned = new Set((q.data && q.data.pinned) || []);   // QUICK SELL PINS: 📌 on the boxes an owner / manager pinned
  const order = stableOrder(orderRef.current, fresh, busy);
  orderRef.current = order;
  const items = gridProducts(order, products, max);
  const tapBox = (p) => { if (!kit || !kit.tap(p, onTap)) onTap(p); };

  return (
    <section className="bar-quick" aria-label={L(lang, "Quick sell", "Vente rapide")}>
      <div className="bar-quick-head">
        <div>
          <h2 className="bar-quick-title">{L(lang, "Quick sell", "Vente rapide")}</h2>
          <div className="bar-quick-sub">{quickSubtitle(lang, q.data)}</div>{/* "Today's" only when it IS today's (Peter 2026-12-02) */}
        </div>
        <button type="button" className="bar-outline-btn" onClick={onAll} aria-pressed={!!allOpen}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" />
            <rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" />
          </svg>
          {allOpen ? L(lang, "Quick sell", "Vente rapide") : L(lang, "All items", "Tous les articles")}
        </button>
      </div>
      {!allOpen && (
        <div className="bar-grid">
          {items.map((p) => {
            const name = (lang === "en" && p.name_en) || p.name;
            const done = !!kit && kit.isFinished(p.id);
            return (
              <div className="bar-box-cell" key={p.id}>
                <button type="button" className={`bar-box${done ? " is-finished" : ""}`} style={{ "--box": productColor(p) }} onClick={() => tapBox(p)}
                  data-product={p.id} data-finished={done ? (kit.isManual(p.id) ? "manual" : "stock") : undefined} data-pinned={pinned.has(p.id) ? "1" : undefined}
                  {...(kit ? kit.press(p, onTap) : {})}
                  aria-label={`${pinned.has(p.id) ? L(lang, "Pinned: ", "Épinglé : ") : ""}${name} · ${priceText(p)}${done ? ` · ${finishedWord(lang)}` : ""}`}>
                  <ProductPicture p={p} photos={!!(q.data && q.data.photos)} />
                  <span className="bar-box-text">
                    <span className={`bar-box-name${String(name).length > 30 ? " is-long is-xlong" : String(name).length > 22 ? " is-long" : ""}`}>{pinned.has(p.id) && <span className="bar-box-pin" aria-hidden="true">📌</span>}{name}</span>{/* BAR FIT: a long name gets a smaller font */}
                    {done ? <span className="bar-box-fin">{finishedWord(lang)}</span> : <span className="bar-box-price">{priceText(p)}</span>}
                  </span>
                </button>
                {kit && kit.more(p, onTap)}
              </div>
            );
          })}
          {!items.length && <div className="bar-empty">{L(lang, "No product to show yet — use “All items”.", "Aucun produit à afficher — utilisez « Tous les articles ».")}</div>}
        </div>
      )}
    </section>
  );
}
