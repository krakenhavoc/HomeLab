#!/usr/bin/env node
// Tests timeMergeDays: synced (ua "auto: …") srs/input time and hand-entered
// time for the same day count once, as the larger of the two. Also the shared
// manual-time file (entries → days), the duration parser and a day's sources.
//   node wkjp/tools/time-merge-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const { timeMergeDays, timeManualClean, timeManualDays, timeManualApply, parseDur, timeDaySources, TIME_MANUAL_ID } =
  new Function(html.slice(start + 8, end) + "\nreturn {timeMergeDays,timeManualClean,timeManualDays,timeManualApply,parseDur,timeDaySources,TIME_MANUAL_ID};")();
import { createHash } from "node:crypto";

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

// the shared manual file
eq(TIME_MANUAL_ID, createHash("sha256").update("wkjp:manual").digest("hex").slice(0, 16), "manual id is sha256(wkjp:manual)[:16]");
const E = (id, day, kind, sec, note = "") => ({ id, day, kind, sec, note, at: "2026-12-17T10:00:00Z", by: "x" });
const list = [E("aaaa1", "2026-12-14", "tutor", 3600, "iTalki w/ Kenya"), E("aaaa2", "2026-12-14", "tutor", 1800), E("aaaa3", "2026-12-15", "srs", 600)];
eq(timeManualDays(list), { "2026-12-14": { tutor: 5400 }, "2026-12-15": { srs: 600 } }, "two entries on one day add up");
eq(timeManualClean([...list, E("aaaa1", "2026-12-16", "tutor", 60), E("bad!", "2026-12-16", "tutor", 60), E("aaaa9", "2026-12-16", "talk", 60),
  E("aaaa8", "x", "tutor", 60), E("aaaa7", "2026-12-16", "input", 0), null]).map((e) => e.id), ["aaaa1", "aaaa2", "aaaa3"], "junk and duplicates dropped");
eq(timeManualApply(list, { op: "del", id: "aaaa2" }).map((e) => e.id), ["aaaa1", "aaaa3"], "delete one entry, not the whole kind");
eq(timeManualApply(list, { op: "edit", entry: { id: "aaaa3", sec: 900, note: "fixed" } }).find((e) => e.id === "aaaa3"),
  { ...E("aaaa3", "2026-12-15", "srs", 900, "fixed") }, "edit keeps the rest");
eq(timeManualApply(list, { op: "add", entry: E("aaaa0", "2026-11-02", "writeout", 1200) })[0].id, "aaaa0", "add, sorted by day");
eq(timeManualApply([], { op: "edit", entry: E("aaaa5", "2026-12-01", "input", 60) }).length, 1, "edit of a vanished entry adds it back");
// the manual file is a manual doc for the merge: its srs still meets synced Anki time by the larger
const manDoc = { device: TIME_MANUAL_ID, ua: "manual: time logged by hand", days: timeManualDays(list) };
eq(timeMergeDays([manDoc, auto({ "2026-12-15": { srs: 1200 } }), browser({ "2026-12-14": { talk: 60 } })], { ...known, tutor: 1 }),
  { "2026-12-14": { tutor: 5400, talk: 60 }, "2026-12-15": { srs: 1200 } }, "manual file merges like a device, synced srs by the larger");

// durations
for (const [t, want] of [["45", 45], ["90m", 90], ["90 min", 90], ["1h30", 90], ["1h 30m", 90], ["1:30", 90], ["1.5h", 90], ["2h", 120], ["2 hours", 120], ["", NaN], ["abc", NaN], ["1h75x", NaN]])
  eq(String(parseDur(t)), String(want), `parseDur(${JSON.stringify(t)})`);

// a day's sources
const srcs = timeDaySources([manDoc, auto({ "2026-12-15": { srs: 1200 } }), browser({ "2026-12-15": { talk: 300, srs: 60, nope: 9 } }),
  { ua: "manual backfill, Dec 3-16", days: { "2026-12-15": { input: 900 } } }], "2026-12-15", { ...known, tutor: 1 });
eq(srcs.map((x) => `${x.src}:${x.kind}:${x.sec}`), ["synced:srs:1200", "app:talk:300", "manual:srs:60", "manual:input:900"], "sources: shared file skipped, older manual kinds, backfill");

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
