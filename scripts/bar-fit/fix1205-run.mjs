// FIX LIST 2026-12-05 — SPLIT run of fix1205.mjs (one build, then each case its own child; memory gate 1.2 GB / floor 0.9).
//   node scripts/bar-fit/fix1205-run.mjs            → every case, 360 + 430, FR + EN (+ tablet/desktop where it matters)
//   FIX_TEETH=<n> node scripts/bar-fit/fix1205-run.mjs → the mutated bundle, only the case that tooth must turn RED
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { splitRun } from "../lib/splitRun.mjs";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "fix1205.mjs");
const T = process.env.FIX_TEETH || "";
const grid = (c, ws = [360, 430], ls = ["fr", "en"]) => ws.flatMap((w) => ls.map((l) => ({ label: `${c} ${w} ${l}`, env: { FIX_CASE: c, FIX_W: String(w), FIX_LANG: l, FIX_TEETH: T } })));
const ALL = [...grid("E1"), ...grid("E1w", [768, 1280], ["fr"]), ...grid("E2", [360], ["fr", "en"]), ...grid("E3", [360, 430]), ...grid("E4", [360, 430], ["fr"]), ...grid("E4", [1280], ["fr"]),
  ...grid("E5"), ...grid("E6")];   // FIX LIST 2026-12-07: Reports tables at phone width · shift warning in the expanded card
const FOR_TOOTH = { 1: grid("E1", [360], ["fr"]), 2: grid("E2", [360], ["en"]), 3: grid("E3", [360], ["en"]), 4: grid("E3", [360], ["en"]), 5: grid("E3", [360], ["en"]),
  6: grid("E3", [360], ["en"]), 7: grid("E3", [360], ["en"]), 8: grid("E4", [360], ["fr"]),
  9: grid("E5", [360], ["en"]), 10: grid("E5", [360], ["fr"]), 11: grid("E5", [360], ["fr"]), 12: grid("E6", [360], ["fr"]), 13: grid("E6", [360], ["en"]) };
// FIX_ONLY="E3,E4" → only those cases · FIX_REUSE=1 → keep the bundle already built (ONLY when no src/ file changed since)
const ONLY = (process.env.FIX_ONLY || "").split(",").filter(Boolean);
const cases = (T ? FOR_TOOTH[T] : ALL).filter((c) => !ONLY.length || ONLY.includes(c.env.FIX_CASE));
await splitRun({ name: `fix list 2026-12-05${T ? ` TEETH ${T}` : ""}${ONLY.length ? ` ONLY ${ONLY}` : ""}`, script, build: { env: { FIX_BUILD: "1", FIX_TEETH: T, BAR_FIT_NOMINIFY: "1", GOMEMLIMIT: "200MiB", GOGC: "25", NODE_OPTIONS: "--max-old-space-size=256" } }, cases, teeth: !!T, waitSec: 600 });
