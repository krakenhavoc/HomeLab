#!/usr/bin/env node
// Tests for logging tutor lessons in the Genki tab: reading pasted lesson
// notes (the way base-station's genki.py lesson add does), merging the app's
// entries over lessons.json, the prep sheet's ✏️ and its prompt.
// The notes and sheets below are invented, not from the book.
//   node wkjp/tools/genki-log-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const names = ["gkExpandPages", "gkLessonsIn", "gkParseNotes", "gkMergeLog", "gkRecentFixes", "gkPrepPrompt", "GK_PREP_SCHEMA"];
const P = new Function(html.slice(start + 8, end) + `\nreturn {${names.join(",")}};`)();

let fails = 0, n = 0;
const ok = (cond, what) => { n++; if (!cond) { fails++; console.log(`FAIL ${what}`); } };
const eq = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// pages
eq(P.gkExpandPages("70-72"), [70, 71, 72], "range");
eq(P.gkExpandPages("50-3"), [50, 51, 52, 53], "short range");
eq(P.gkExpandPages("70, 72 and 74"), [70, 72, 74], "list");
eq(P.gkExpandPages("80〜81"), [80, 81], "wave dash");
eq(P.gkLessonsIn("Reviewed Ch.6, started Lesson 7 and 第8課; L13 is out of range"), [6, 7, 8], "lessons named");

// notes → entry
const vocab = (l) => (l === 7 ? [170, 171] : []);
const notes = `Date: 2026-12-21
What we did today:
- Reviewed Ch.6 te-form
- Ch.7 〜ている for ongoing actions
Homework:
1. Workbook p.70-71
2. Textbook pp. 180 & 182
3. Study Ch.7 vocab
4. Write 3 sentences with 〜ている, p.75
Notes:
Next time: role-play at a cafe`;
const e = P.gkParseNotes(notes, vocab);
eq(e.date, "2026-12-21", "date line");
eq(e.lessons, [6, 7], "lessons from covered + homework");
eq(e.covered, ["Reviewed Ch.6 te-form", "Ch.7 〜ている for ongoing actions"], "covered, bullets stripped");
eq(e.homework.map((h) => [h.book, h.pages]), [["wb", [70, 71]], ["tb", [180, 182]], ["tb", [170, 171]], ["wb", [75]]], "homework books and pages");
eq(e.homework[3].book_guessed, true, "no book named: workbook guessed");
eq(e.homework[0].done, false, "new items are open");
eq(e.notes, "Next time: role-play at a cafe", "notes");
const loose = P.gkParseNotes("Did Ch.7 dialogue\n宿題:\n・ワークブック p.73", vocab);
eq([loose.covered, loose.homework[0].book, loose.homework[0].pages, loose.lessons], [["Did Ch.7 dialogue"], "wb", [73], [7]], "no heading before covered; Japanese headings");
eq(P.gkParseNotes("", vocab), { date: null, lessons: [], covered: [], homework: [], notes: "" }, "empty");

// merge: the app's entry wins for its date
const base = [{ date: "2026-12-09", lessons: [5] }, { date: "2026-12-17", lessons: [6], homework: [{ text: "old" }] }, { date: "bad" }];
const app = [{ v: 1, date: "2026-12-17", lessons: [6], homework: [{ text: "new" }] }, { v: 1, date: "2026-12-21", lessons: [7] }];
const m = P.gkMergeLog(base, app);
eq(m.map((x) => x.date), ["2026-12-09", "2026-12-17", "2026-12-21"], "merged dates, sorted, junk dropped");
eq([m[1].homework[0].text, m[1].source, m[0].source], ["new", "app", undefined], "app wins and is marked");

// recent ✏️ from graded sheets, newest first
const sheets = [
  { page: 70, graded_at: "2026-12-20T10:00:00Z", answers: { "I-1": "たべて", "I-2": "のみて", "I-3": "" }, grading: { "I-1": { ok: true, fix: "" }, "I-2": { ok: false, fix: "のんで", why: "む → んで" }, "I-3": { ok: false, fix: "x" } } },
  { page: 71, graded_at: "2026-12-21T10:00:00Z", answers: { "II-1": "いきて" }, grading: { "II-1": { ok: false, fix: "いって", why: "行く is irregular" } } },
];
eq(P.gkRecentFixes(sheets, 5).map((f) => `${f.page}:${f.said}→${f.fix}`), ["71:いきて→いって", "70:のみて→のんで"], "fixes, blanks and ✅ skipped");
eq(P.gkRecentFixes(sheets, 1).length, 1, "capped");

// the prep prompt
const { system, user } = P.gkPrepPrompt({ lesson: 7, title: "Test title", grammar: ["〜ている"], covered: ["Ch.7 〜ている"], me: "name テスト; works in IT", fixes: [{ said: "のみて", fix: "のんで" }] });
ok(/Lesson 7/.test(system) && /male register/.test(system) && /私 or 僕/.test(system) && /never あたし/.test(system), "system: lesson, register");
ok(/exactly 5 short English lines/.test(system) && /exactly 5 sentences/.test(system) && /exactly 3 questions/.test(system), "system: counts");
ok(/〜ている/.test(user) && /works in IT/.test(user) && /のみて → のんで/.test(user), "user: grammar, about me, mistakes");
ok(!/About him/.test(P.gkPrepPrompt({ lesson: 6 }).user), "no About me line without one");
const closed = (s) => s.type !== "object" || (s.additionalProperties === false && Object.values(s.properties).every((p) => closed(p.type === "array" ? p.items : p)));
ok(closed(P.GK_PREP_SCHEMA), "schema closed");

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
