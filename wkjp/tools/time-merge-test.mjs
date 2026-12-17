#!/usr/bin/env node
// Tests timeMergeDays: synced (ua "auto: …") srs/input time and hand-entered
// time for the same day count once, as the larger of the two.
//   node wkjp/tools/time-merge-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const { timeMergeDays } = new Function(html.slice(start + 8, end) + "\nreturn {timeMergeDays};")();

let fails = 0, n = 0;
const eq = (got, want, what) => {
  n++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) { fails++; console.log(`FAIL ${what}: got ${g}, want ${w}`); }
};
const known = { srs: 1, input: 1, talk: 1, practice: 1 };
const auto = (days) => ({ ua: "auto: Anki review time (base-station)", days });
const browser = (days) => ({ ua: "Mozilla/5.0", days });

eq(timeMergeDays([auto({ "2026-12-17": { srs: 1200 } }), browser({ "2026-12-17": { srs: 900, talk: 300 } })], known),
  { "2026-12-17": { srs: 1200, talk: 300 } }, "manual less than synced: synced wins, not added");
eq(timeMergeDays([auto({ "2026-12-17": { srs: 600 } }), browser({ "2026-12-17": { srs: 1800 } })], known),
  { "2026-12-17": { srs: 1800 } }, "manual more than synced: manual wins");
eq(timeMergeDays([browser({ "2026-12-17": { srs: 600 } }), browser({ "2026-12-17": { srs: 300 } })], known),
  { "2026-12-17": { srs: 900 } }, "browsers still add up");
eq(timeMergeDays([auto({ "2026-12-17": { input: 3600 } }), auto({ "2026-12-17": { srs: 600 } }), browser({ "2026-12-16": { input: 1200 } })], known),
  { "2026-12-16": { input: 1200 }, "2026-12-17": { input: 3600, srs: 600 } }, "different days and sources");
eq(timeMergeDays([browser({ "2026-12-17": { practice: 300, talk: 120 } }), auto({ "2026-12-17": { srs: 60 } })], known),
  { "2026-12-17": { practice: 300, talk: 120, srs: 60 } }, "in-app kinds untouched");
eq(timeMergeDays([browser({ "bad": { srs: 5 }, "2026-12-17": { nope: 5, srs: -1 } })], known), {}, "junk ignored");
eq(timeMergeDays([{ ua: "manual backfill, Dec 3-16 2026", days: { "2026-12-03": { srs: 820 } } }, browser({ "2026-12-03": { srs: 100 } })], known),
  { "2026-12-03": { srs: 920 } }, "manual backfill files are manual: they add");

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
