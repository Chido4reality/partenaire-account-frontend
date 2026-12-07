// BAR LAYOUT (Peter 2026-11-18) — the /bar look from docs/bar-mockup.png.png: dark navy page, solid
// colour product boxes, amber accent (the app's own --brand), a cream "Counter sale" card.
// Injected by BarPage only, and every rule is scoped under .bar-screen (or .bar-shell, the class Layout
// puts on its desktop shell on /bar only) — New Sale and every other page keep their look. Inside
// .bar-cart the POS cart's own colour tokens are re-pointed to cream / navy; its logic is untouched.
//
// BAR FIT (Peter 2026-11-18): the whole screen fits the VISIBLE window on every device with no page
// scroll: header + tables row are compact (flex:none), the body takes the rest (flex:1, min-height:0);
// only the product grid scrolls in its own area; the cart / table card runs full height with its
// middle scrolling and Total + actions always visible. Columns: 2 below 900px, 3 from 900px, 4 from
// 1366px; box, picture and fonts scale with clamp(). Below 900px the Home cart is the existing bottom
// sheet and the table card sits under the grid with a capped height. Proof: scripts/bar-fit/shots.mjs.
export const BAR_CSS = `
@supports (height:100dvh){.bar-shell{height:100dvh !important}}
@supports (-webkit-touch-callout:none){.bar-shell{height:100svh !important}}   /* iPad Safari: the bottom bar draws over 100dvh (see index.css .mp-shell-h) */
.bar-screen{--bar-bg:#0b1730;--bar-bg2:#0f1f3f;--bar-line:rgba(148,163,184,.28);--bar-amber:var(--brand,#FBC503);
  --bg-base:transparent;height:100%;min-height:0;overflow:hidden;display:flex;flex-direction:column;
  background:radial-gradient(120% 80% at 50% 0%,#132a52 0%,var(--bar-bg) 60%);color:#f8fafc}
.bar-screen *{box-sizing:border-box}
.bar-top{flex:none;display:flex;align-items:center;gap:clamp(8px,1.2vw,14px);padding:clamp(6px,1.1vh,12px) 16px;flex-wrap:nowrap;min-width:0}
.bar-brand{display:flex;align-items:center;gap:8px;font-family:var(--font-display);font-weight:800;font-size:clamp(16px,1.6vw,22px);white-space:nowrap}
.bar-brand small{font-weight:500;opacity:.65;font-size:inherit}
.bar-vsep{flex:none;width:1px;height:28px;background:var(--bar-line)}
.bar-select{min-width:0;max-width:40vw;background:var(--bar-bg2);color:#f8fafc;border:1px solid var(--bar-line);border-radius:10px;padding:clamp(5px,.9vh,8px) 10px;font-weight:600;font-size:15px}
/* OUR look, never the native one: Safari drew a white box with our white text on it (2026-12-02); the arrow is drawn here */
select.bar-select{-webkit-appearance:none;appearance:none;padding-right:30px;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 12 8%27%3E%3Cpath d=%27M1 1l5 5 5-5%27 fill=%27none%27 stroke=%27%23f8fafc%27 stroke-width=%272%27/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 10px center;background-size:12px 8px}
select.bar-select option{background:#0f1f3f;color:#f8fafc}
.bar-top-right{margin-left:auto;display:flex;gap:8px;flex:none}
.bar-outline-btn{display:inline-flex;align-items:center;gap:8px;background:transparent;color:#f8fafc;border:1.5px solid var(--bar-line);
  border-radius:12px;padding:clamp(5px,.9vh,9px) 14px;font-weight:700;font-size:clamp(13px,1.1vw,15px);cursor:pointer;white-space:nowrap}
.bar-outline-btn.is-accent,.bar-outline-btn[aria-pressed="true"]{border-color:var(--bar-amber)}
.bar-lbl-short{display:none}
.bar-icon-btn{flex:none;background:transparent;border:1.5px solid var(--bar-line);color:#f8fafc;border-radius:10px;padding:5px 10px;cursor:pointer;font-size:18px;line-height:1}
.bar-row{flex:none;display:flex;align-items:center;gap:12px;margin:0 16px;padding:clamp(5px,.9vh,10px) 10px;background:rgba(15,31,63,.75);
  border:1px solid var(--bar-line);border-radius:14px;min-width:0}
.bar-home{flex:none;display:inline-flex;align-items:center;gap:8px;padding:clamp(5px,.9vh,9px) 16px;border-radius:10px;font-weight:800;font-size:clamp(14px,1.2vw,16px);cursor:pointer;
  background:transparent;color:#f8fafc;border:1.5px solid var(--bar-line)}
.bar-home svg{width:20px;height:20px}
.bar-home.is-on{background:var(--bar-amber);color:var(--on-brand,#152B52);border-color:var(--bar-amber)}
.bar-row-sep{flex:none;width:1px;height:28px;background:var(--bar-line)}
.bar-row-scroll{flex:1;min-width:0;display:flex;align-items:center;gap:10px;overflow-x:auto;white-space:nowrap;scrollbar-width:thin;padding:2px 0}
.bar-row-group{display:inline-flex;align-items:center;gap:8px}
.bar-zone{font-weight:700;font-size:14px;opacity:.95;padding:0 4px}
.bar-pill{flex:none;padding:clamp(5px,.8vh,8px) 14px;border-radius:10px;font-size:clamp(13px,1.1vw,15px);cursor:pointer;background:transparent;color:#f8fafc;border:1.5px solid rgba(248,250,252,.75)}
.bar-pill.has-bill{border-color:var(--bar-amber);color:var(--bar-amber)}
.bar-pill.is-on{background:var(--bar-amber);border-color:var(--bar-amber);color:var(--on-brand,#152B52);box-shadow:0 0 0 3px rgba(251,197,3,.35)}
.bar-msg{flex:none;margin:6px 16px 0;padding:6px 12px;border-radius:10px;font-size:14px;border:1px solid}
.bar-panel{flex:none;max-height:45%;overflow-y:auto;margin:8px 16px 0}
/* table / counter-tab view */
.bar-body{flex:1;min-height:0;display:flex;gap:clamp(10px,1.4vw,18px);padding:10px 12px 12px 16px}
.bar-left{flex:1;min-width:0;min-height:0;overflow-y:auto}
/* Home: the embedded POS fills one grid cell (its root is height:100%) */
.bar-home-body{flex:1;min-height:0;display:grid;grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr);padding-top:6px}
.bar-shift{margin-bottom:8px}
/* the quick-sell grid */
.bar-quick-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:2px 0 clamp(8px,1.4vh,14px)}
.bar-quick-title{margin:0;font-family:var(--font-display);font-weight:800;font-size:clamp(22px,2.6vw,38px);line-height:1.05;color:#fff}
.bar-quick-sub{font-size:clamp(13px,1.2vw,17px);opacity:.7;margin-top:2px}
.bar-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(8px,1.1vw,14px)}
.bar-box{--box:#1d4ed8;--pic:34px;--name:15px;--price:12px;display:flex;align-items:center;gap:8px;min-width:0;
  min-height:clamp(92px,13vh,150px);padding:10px;border-radius:16px;cursor:pointer;text-align:left;color:#fff;
  background:var(--box);border:1.5px solid rgba(255,255,255,.35);
  background:linear-gradient(160deg,color-mix(in srgb,var(--box) 82%,#fff 18%) 0%,var(--box) 55%,color-mix(in srgb,var(--box) 80%,#000 20%) 100%);
  border:1.5px solid color-mix(in srgb,var(--box) 60%,#fff 40%);box-shadow:0 6px 18px rgba(0,0,0,.35);transition:transform .08s}
.bar-box:active{transform:scale(.97)}
.bar-box-pic{flex:none;width:var(--pic);height:calc(var(--pic) * 1.35);object-fit:contain;border-radius:10px}
.bar-box-icon{color:rgba(255,255,255,.92);padding:calc(var(--pic) * .1)}
.bar-box-emoji{display:flex;align-items:center;justify-content:center;font-size:calc(var(--pic) * .7)}
.bar-box-text{flex:1;display:flex;flex-direction:column;gap:clamp(4px,.8vh,10px);min-width:0;padding-left:8px;border-left:1.5px solid rgba(255,255,255,.35)}
.bar-box-name{font-family:var(--font-display);font-weight:800;font-size:var(--name);line-height:1.15;overflow:hidden;display:-webkit-box;
  -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:break-word;word-break:break-word}
.bar-box-name.is-long{font-size:calc(var(--name) * .84)}
.bar-box-name.is-xlong{font-size:calc(var(--name) * .74)}   /* FIX LIST 2026-12-03 #2: > 30 characters still whole in 2 lines on a phone */
.bar-box-price{flex:none;align-self:flex-start;max-width:100%;font-weight:800;font-size:var(--price);padding:2px 7px;border-radius:9px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.3);white-space:nowrap}
.bar-empty{grid-column:1/-1;opacity:.7;padding:20px 0}
/* FIX LIST 2026-12-03: "All items" on a table — category chips (the shop's order); the product buttons wrap their names */
.bar-cat-chips{display:flex;gap:6px;flex-wrap:wrap}
.bar-cat-chip{min-height:36px;padding:6px 12px;border-radius:999px;border:1.5px solid rgba(148,163,184,.5);background:transparent;color:inherit;font-weight:700;font-size:14px;cursor:pointer}
.bar-cat-chip.is-on{background:var(--bar-amber);border-color:var(--bar-amber);color:var(--on-brand,#152B52)}
.bar-found button{white-space:normal;text-align:left;max-width:100%;overflow-wrap:anywhere}
@media (min-width:600px){.bar-box{--pic:42px;--name:16px;--price:13px;gap:10px;padding:12px}.bar-box-text{padding-left:10px}.bar-box-price{padding:3px 9px}}
@media (min-width:900px){
  .bar-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
  .bar-box{--pic:clamp(38px,4vw,60px);--name:clamp(15px,1.5vw,21px);--price:clamp(12px,1.1vw,16px);gap:clamp(8px,.9vw,14px);padding:clamp(10px,1vw,14px)}
  .bar-box-text{padding-left:clamp(8px,.9vw,14px)}
}
@media (min-width:1366px){
  .bar-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
  .bar-box{--pic:clamp(46px,3.4vw,72px);--name:clamp(16px,1.25vw,24px);--price:clamp(13px,.95vw,17px)}
}
/* the cream cards */
.bar-card{background:#FBF3E4;color:#13203a;border-radius:18px;box-shadow:0 10px 30px rgba(0,0,0,.35);overflow:hidden;display:flex;flex-direction:column;min-height:0;min-width:0}
.bar-side-card{width:clamp(300px,32%,440px);flex:none}
.bar-card-head{flex:none;display:flex;align-items:center;gap:10px;padding:clamp(10px,1.6vh,18px) 18px clamp(6px,1vh,10px);font-family:var(--font-display);font-weight:800;font-size:clamp(18px,1.8vw,26px);min-width:0}
.bar-card-head span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar-card-head svg{flex:none;width:26px;height:26px}
.bar-card-body{flex:1;min-height:0;padding:0 18px 10px;overflow-y:auto;display:grid;gap:8px;align-content:start}
.bar-card-foot{flex:none;display:grid;gap:8px;padding:10px 18px 14px;border-top:1px solid #e8dcc4}
.bar-card-foot:empty{display:none}
.bar-foot-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;min-width:0}
.bar-foot-row .bar-total,.bar-foot-row .bar-money{flex:1;min-width:0}
.bar-card button.bar-cbtn{background:transparent;color:#13203a;border:1.5px solid #c9bfa9;border-radius:10px;padding:8px 14px;font-weight:700;cursor:pointer}
.bar-card button.bar-cmain{background:var(--bar-amber);color:var(--on-brand,#152B52);border:none;border-radius:12px;padding:11px 16px;font-weight:800;font-size:16px;cursor:pointer}
.bar-card button:disabled{opacity:.5;cursor:not-allowed}
.bar-card select,.bar-card input{background:#fff;color:#13203a;border:1px solid #d8ccb3;border-radius:10px;padding:8px}
.bar-line{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid #e8dcc4;font-size:15px;min-width:0}
.bar-line>*{min-width:0;overflow-wrap:anywhere}
.bar-draft-line>span:first-of-type{order:-1;flex:1 1 100%}
.bar-draft-line>span:nth-of-type(2){margin-left:auto}
/* portrait tablets (desktop shell, no phone bottom nav): the POS cart strip sits on the bottom edge */
.bar-shell button[aria-label="Open cart"],.bar-shell button[aria-label="Ouvrir le panier"]{bottom:0 !important}
.bar-total{display:flex;justify-content:space-between;align-items:baseline;gap:8px;background:#F4E7CF;border-radius:14px;padding:10px 14px;font-weight:800}
.bar-total b{font-size:clamp(18px,1.8vw,26px);white-space:nowrap}
.bar-money{background:#F4E7CF;border-radius:14px;padding:8px 14px;color:#13203a}
.bar-noshift{display:inline-block;padding:6px 10px;border-radius:10px;background:#fef3c7;border:1px solid #f59e0b;color:#92400e;font-size:12.5px;font-weight:700;white-space:nowrap}
.bar-approved{display:inline-block;padding:6px 10px;border-radius:10px;background:#dcfce7;border:1px solid #22c55e;color:#14532d;font-size:12.5px;font-weight:700}
.bar-bill-box{margin:12px 16px;max-width:560px}
/* the POS cart, re-pointed to the cream card (logic and markup unchanged) */
.bar-screen .bar-cart{--bg-surface:#FBF3E4;--bg-elevated:#F4E7CF;--bg-card:#fff8ec;--bg-base:#FBF3E4;--text-primary:#13203a;--text-secondary:#3b4660;
  --text-muted:#6b7280;--border:#e3d5ba;--border-hover:#cdbb98;--brand-light:#9a6b00;color:#13203a;
  width:clamp(300px,32%,440px);flex:none;min-width:0;margin:0 12px 12px 0;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.35);align-self:stretch}
.bar-screen .bar-cart *{min-width:0;max-width:100%}
.bar-screen .bar-cart .bar-pay-row>*{flex:1}
.bar-cart-customer{flex:none;padding:10px 14px 0}
.bar-cart-customer:empty{display:none}
/* below 900px: grid full width; the table card sits under it with its own capped height */
@media (max-width:899px){
  .bar-body{flex-direction:column;padding:8px 12px 12px}
  .bar-left{flex:1 1 0;min-height:110px}
  .bar-side-card{width:auto;max-height:58%}
  /* portrait tablets (768–899): the long header labels ran 36 px past the edge at 768 (pre-4c, found in the 4c tablet check) */
  .bar-lbl-long{display:none}.bar-lbl-short{display:inline}
}
@media (max-width:767px){
  .bar-menu-btn,.bar-brand,.bar-vsep{display:none}
  .bar-lbl-long{display:none}.bar-lbl-short{display:inline}
  .bar-top{padding:8px 12px}.bar-row{margin:0 12px;gap:8px;padding:6px 8px}.bar-home{padding:6px 12px}
  .bar-panel{margin:8px 12px 0}
}
/* JOB 3 PHASE 4c — PHONE (< 600 px, 360–414): a table = TWO panes with a switch ("T2" / "+ Add items"), each the full
   height, instead of a 230 px card squeezed under the grid; every control at least 40 px high */
.bar-phone-switch,.bar-phone-next,.bar-hint-phone{display:none}
/* tablets 600–899: the header exactly as before (Orders / Finished / ⚙ icons, Tabs as a word) — the phone words are < 600 only */
@media (min-width:600px) and (max-width:899px){.bar-top-right .bar-word:not(.is-tab),.bar-top-right .bar-ico-phone{display:none}}
@media (max-width:599px){
  .bar-phone-switch{display:flex;gap:8px;flex:none}
  .bar-hint-phone{display:inline}.bar-hint-wide{display:none}
  .bar-phone-switch button{flex:1;min-width:0;min-height:44px;border-radius:12px;border:1.5px solid rgba(248,250,252,.6);background:transparent;color:#f8fafc;
    font-weight:800;font-size:15px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 10px}
  .bar-phone-switch button.is-on{background:var(--bar-amber);border-color:var(--bar-amber);color:var(--on-brand,#152B52)}
  .bar-pane-off{display:none !important}
  .bar-body .bar-left{flex:1 1 auto}
  .bar-side-card{max-height:none;flex:1 1 auto}
  .bar-phone-next{display:flex;position:sticky;bottom:0;margin-top:10px;width:100%;min-height:48px;align-items:center;justify-content:center;gap:8px;border:none;
    border-radius:12px;background:var(--bar-amber);color:var(--on-brand,#152B52);font-weight:800;font-size:15px;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.35)}
  .bar-screen button,.bar-screen select,.bar-screen input:not([type=checkbox]):not([type=radio]){min-height:40px}
  /* ⋯: a 40 px tap area, the SAME 30 px visible circle (a bigger circle hid the product names) */
  /* ⋯: a 40 px tap area at the box's top-right corner, a 24 px visible circle; the NAME keeps clear of it (Peter 2026-12-02:
     "TXN Test…", "Brake Pa…" were covered) */
  .bar-screen .bar-box-more{width:40px;height:40px;min-width:40px;top:0;right:0;border:none;background:radial-gradient(circle,rgba(15,23,42,.55) 0 11px,rgba(255,255,255,.45) 11px 12px,transparent 12.5px)}
  .bar-screen .bar-box-name{padding-right:22px}
  /* FIX LIST 2026-12-03 #2: on a phone the NAME gets the box's whole width, on top (2 lines, never "Bière blonde…" /
     "LG2…"); the picture and the price share the line under it. Beside the picture the name had ~70 px at 360 px. */
  .bar-screen .bar-box{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-areas:"name name" "pic price";align-items:center;row-gap:6px;column-gap:8px;
    --pic:26px;min-height:0;align-content:start}
  .bar-screen .bar-box-text{display:contents}
  .bar-screen .bar-box-name{grid-area:name;align-self:start}
  .bar-screen .bar-box-name.is-xlong{-webkit-line-clamp:3}   /* > 30 characters (e.g. "LG2 Pneu tubeless renforcé 195/65 R15"): a 3rd line, never cut */
  .bar-screen .bar-box-pic{grid-area:pic}
  .bar-screen .bar-box-price,.bar-screen .bar-box-fin{grid-area:price;justify-self:start;align-self:center}
  /* the header on a phone = TWO lines (Peter 2026-12-02): 1) the branch in full ("Bonaberı" was cut), 2) Orders · Finished ·
     Tabs · Set up, each an icon over a short word. 16 px in the select = no iOS zoom on focus. */
  .bar-top{flex-wrap:wrap;row-gap:8px}
  .bar-top .bar-select{flex:1 1 100%;max-width:none;width:100%;font-size:16px;white-space:normal;overflow-wrap:anywhere}
  .bar-top-right{flex:1 1 100%;margin-left:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:6px}
  .bar-top-right>button{min-width:0;flex-wrap:wrap;justify-content:center;align-content:center;gap:2px 4px;padding:4px 2px;font-size:12px;line-height:1.15}
  .bar-top-right>button .bar-lbl-short.bar-word{order:5;flex:1 1 100%;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  /* Bill blocked: the waiting rounds flash where the hint scrolled them */
  .bar-round-waiting.is-flash{animation:bar-flash 1.6s ease-out 1}
  @keyframes bar-flash{0%,40%{background:rgba(245,158,11,.35)}100%{background:transparent}}
  .bar-bill-blocked{flex:1 1 100%;border-color:#f59e0b !important;color:#92400e !important;font-weight:800 !important}
  /* the tab card scrolls as ONE piece (a fixed foot took the whole card and hid the rounds + Serve); the money block and
     Bill / Take payment stack at full width */
  .bar-side-card{overflow-y:auto}
  .bar-side-card .bar-card-body{flex:none;overflow:visible}
  .bar-foot-row>*{flex:1 1 100%}
  /* the shared shift chip (layout/MobileShiftChip) sets an inline min-height of 34 → only !important lifts it, here only */
  .bar-screen button[aria-label="Open shift panel"],.bar-screen button[aria-label="Ouvrir le panneau du poste"]{min-height:40px !important}
}
/* FIX LIST 2026-12-05 #1 — PHONE: the tab card full screen. ⤢ Expand / ⤡ Reduce sits in the card head (< 600 px only);
   .is-tab-full on .bar-screen hides the header (branch + Orders / Finished / Tabs / Set up), the tables row, the pane
   switch, the grid pane and the messages line, so the card takes the whole window. */
.bar-full-btn{display:none}
@media (max-width:599px){
  .bar-card-head .bar-full-btn{display:inline-flex;align-items:center;gap:6px;margin-left:auto;flex:none;min-height:40px;padding:0 12px;border-radius:10px;
    border:1.5px solid #c9bfa9;background:transparent;color:#13203a;font-weight:800;font-size:14px;font-family:var(--font-body);cursor:pointer;white-space:nowrap}
  .bar-card-head .bar-full-btn[aria-pressed="true"]{background:var(--bar-amber);border-color:var(--bar-amber);color:var(--on-brand,#152B52)}
  .bar-screen.is-tab-full .bar-top,.bar-screen.is-tab-full .bar-row,.bar-screen.is-tab-full .bar-phone-switch,
  .bar-screen.is-tab-full .bar-left,.bar-screen.is-tab-full .bar-needshift-line{display:none !important}
  /* FIX LIST 2026-12-07 #2: the full-width "Shift open since …" line was half-cut above the expanded card → hidden; the card shows its slim copy */
  .bar-screen.is-tab-full>.shift-age-warning{display:none !important}
  html.bar-tab-full .mp-m-top,html.bar-tab-full .mp-m-search,html.bar-tab-full .mp-m-nav{display:none !important}
  .bar-screen.is-tab-full .bar-body{padding:8px}
  .bar-screen.is-tab-full .bar-side-card{display:flex !important;flex:1 1 auto;max-height:none}
}
`;
