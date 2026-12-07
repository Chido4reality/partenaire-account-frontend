// BAR FIT — a light local build of the app for the screenshot harness (the Vite dev server needs ~1 GB
// on this box). esbuild bundles src/main.jsx for the browser; index.css goes through the project's own
// PostCSS (Tailwind + autoprefixer) first. No service worker, no PWA — layout only.
// postcss / tailwind / autoprefixer are loaded INSIDE indexCss (2026-12-07): the esbuild step of the low-memory build
// never pays for them; esbuild is loaded inside bundleApp so the CSS step never pays for it.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

// mutate (teeth tests): [{ file: /regex on the path/, from: "exact text", to: "text" }] — applied to a COPY in
// the bundle only (the tree is never touched); a "from" not found exactly once throws, so a teeth run can
// never pass on an unmutated file.
// index.css through Tailwind + autoprefixer, with any teeth mutation aimed at it (FIX LIST 2026-12-05: a tooth may target
// index.css too, same exactly-once rule as the JS files). Returns { css, hits } — hits[i] = 1 where mutation i landed.
export async function indexCss(ROOT, mutate = []) {
  const path = resolve(ROOT, "src/index.css");
  let src = readFileSync(path, "utf8");
  const hits = mutate.map(() => 0);
  mutate.forEach((m, i) => {
    if (!m.file.test(path.split(String.fromCharCode(92)).join("/"))) return;
    const n = src.split(m.from).length - 1;
    if (n !== 1) throw new Error(`teeth mutation ${i} expected 1 copy in ${path}, found ${n}`);
    src = src.replace(m.from, m.to); hits[i]++;
  });
  const [{ default: postcss }, { default: tailwind }, { default: autoprefixer }] = await Promise.all([import("postcss"), import("tailwindcss"), import("autoprefixer")]);
  const r = await postcss([tailwind({ config: resolve(ROOT, "tailwind.config.js") }), autoprefixer]).process(src, { from: path });
  return { css: r.css, hits };
}

// precss (LOW-MEMORY BUILD, 2026-12-07): the file a SEPARATE process wrote with indexCss() — Tailwind's memory is gone
// before esbuild starts, so the two peaks never add up (the one-process build fell below the 0.9 GB floor three times).
export async function bundleApp(ROOT, OUTDIR, { mutate = [], precss = null } = {}) {
  const { build } = await import("esbuild");
  rmSync(OUTDIR, { recursive: true, force: true });
  mkdirSync(OUTDIR, { recursive: true });
  const hits = mutate.map(() => 0);
  const cssPlugin = { name: "postcss-index", setup(b) {
    b.onLoad({ filter: /src[\\/]index\.css$/ }, async () => {
      if (precss) {
        mutate.forEach((m, i) => { if (m.file.test("src/index.css")) hits[i]++; });   // applied by the CSS process (it throws if not exactly once)
        return { contents: readFileSync(precss, "utf8"), loader: "css" };
      }
      const r = await indexCss(ROOT, mutate);
      r.hits.forEach((h, i) => { hits[i] += h; });
      return { contents: r.css, loader: "css" };
    });
  } };
  const mutatePlugin = { name: "teeth-mutate", setup(b) {
    if (!mutate.length) return;
    b.onLoad({ filter: /src[\\/].*\.(jsx?|mjs)$/ }, (a) => {
      const idx = mutate.map((m, i) => (m.file.test(a.path.split(String.fromCharCode(92)).join("/")) ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) return undefined;
      let src = readFileSync(a.path, "utf8");
      for (const i of idx) {
        if (mutate[i].whole !== undefined) { src = mutate[i].whole; hits[i]++; continue; }   // a whole file (a BASE build)
        const n = src.split(mutate[i].from).length - 1;
        if (n !== 1) throw new Error(`teeth mutation ${i} expected 1 copy in ${a.path}, found ${n}`);
        src = src.replace(mutate[i].from, mutate[i].to); hits[i]++; }
      return { contents: src, loader: "jsx" };
    });
  } };
  await build({
    entryPoints: { bundle: resolve(ROOT, "src/main.jsx") }, outdir: OUTDIR, bundle: true, format: "esm", splitting: true,
    jsx: "automatic", loader: { ".js": "jsx", ".png": "file", ".jpg": "file", ".jpeg": "file", ".svg": "file", ".webp": "file", ".woff2": "file", ".mp3": "file" },
    define: { "import.meta.env": JSON.stringify({ MODE: "bar-fit", DEV: false, PROD: true, VITE_API_URL: "/api" }), "process.env.NODE_ENV": '"production"' },
    minify: process.env.BAR_FIT_NOMINIFY !== "1", sourcemap: false, logLevel: "error", plugins: [cssPlugin, mutatePlugin], external: ["https://*"], publicPath: "/",
  });
  const missed = hits.map((h, i) => (h === 1 ? -1 : i)).filter((i) => i >= 0);
  if (missed.length) throw new Error(`teeth mutation(s) ${missed.join(",")} did not land exactly once`);
  const html = readFileSync(resolve(ROOT, "index.html"), "utf8")
    .replace(/<script[^>]*src="\/src\/main\.jsx"[^>]*><\/script>/, `<link rel="stylesheet" href="/bundle.css"><script type="module" src="/bundle.js"></script>`);
  writeFileSync(resolve(OUTDIR, "index.html"), html);
  return OUTDIR;
}

// CLI: node scripts/bar-fit/bundle.mjs → builds into <tmp>/bar-fit-app (then BAR_FIT_PREBUILT=1 for shots.mjs)
if (process.argv[1] && process.argv[1].split(String.fromCharCode(92)).join("/").endsWith("scripts/bar-fit/bundle.mjs")) {
  const os = await import("node:os"); const { fileURLToPath } = await import("node:url");
  const root = resolve(fileURLToPath(import.meta.url), "../../..");
  // BAR_CART_TEETH=1|2 → a MUTATED copy into <tmp>/bar-fit-app-teeth<N> (see cart-teeth.mjs)
  const t = process.env.BAR_CART_TEETH;
  const mutate = t ? (await import("./cart-teeth.mjs")).CART_TEETH[t] : [];
  if (t && !mutate) throw new Error(`unknown BAR_CART_TEETH=${t}`);
  let out = t ? `bar-fit-app-teeth${t}` : "bar-fit-app";
  // BAR_PICK_TEETH=1 → the payment panel's customer pick broken (pick-teeth.mjs) → <tmp>/bar-fit-app-pickteeth
  if (process.env.BAR_PICK_TEETH) { mutate.push(...(await import("./pick-teeth.mjs")).PICK_TEETH); out = "bar-fit-app-pickteeth"; }
  // BAR_FIT_BASE=<git ref> → every src file that differs from <ref> is bundled AS IT IS AT <ref> → <tmp>/bar-fit-app-base
  if (process.env.BAR_FIT_BASE) {
    const { execFileSync } = await import("node:child_process");
    const ref = process.env.BAR_FIT_BASE, git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 });
    const changed = git("diff", "--name-only", ref, "--", "src").split("\n").filter(Boolean);
    for (const f of changed) {
      let whole; try { whole = git("show", `${ref}:${f}`); } catch { continue; }   // new since <ref>: the base never imports it
      mutate.push({ file: new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"), whole });
    }
    console.log(`base ${ref}: ${mutate.length} file(s) as at ${ref}: ${changed.join(", ")}`);
    out = "bar-fit-app-base";
  }
  console.log("built", await bundleApp(root, resolve(os.tmpdir(), out), { mutate }));
}
