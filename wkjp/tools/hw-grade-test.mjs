#!/usr/bin/env node
// Tests for the Genki tab's workbook grading helpers: the prompt sent to
// Claude, reading its reply, the score and romaji → kana.
// Loads the pure functions of site/index.html (from its first <script> to
// /* __PURE_END__ */). The worksheet below is invented, not from the book.
//   node wkjp/tools/hw-grade-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const names = ["gkHwItems", "gkHwPath", "gkHwKana", "gkHwPrompt", "gkHwParse", "gkHwScore", "GK_HW_SCHEMA", "gkHwAllRight", "gkHwItemDone", "gkDoneMerge", "gkDonePath", "gkSheetDone", "gkHwSame", "gkHwRevMerge", "gkHwArchive", "gkHwSaveRevs", "askSystem", "askTurns", "askPrune", "glossSpots"];
const P = new Function(html.slice(start + 8, end) + `\nreturn {${names.join(",")}};`)();

let fails = 0, n = 0;
const ok = (cond, what) => { n++; if (!cond) { fails++; console.log(`FAIL ${what}`); } };
const eq = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

const WB = {
  v: 1, page: 999, lesson: 5, worksheet: "5-X", title: "Test sheet", gradable: true, skip_reason: null,
  exercises: [
    {
      id: "I", instructions: "Change the adjective to the past tense.", context: null,
      example: { prompt: "あつい", answer: "あつかったです" },
      items: [
        { n: 1, prompt: "さむい → past", picture: null, kind: "conjugate", choices: null, personal: false, model: "さむかったです" },
        { n: 2, prompt: "しずか → past", picture: null, kind: "conjugate", choices: null, personal: false, model: "しずかでした" },
        { n: 3, prompt: "やすい → past negative", picture: null, kind: "conjugate", choices: null, personal: false, model: "やすくなかったです" },
      ],
    },
    {
      id: "II", instructions: "Answer about yourself.", context: "Ken's weekend: 土 movie ✓, 日 tennis ✗",
      example: null,
      items: [
        { n: 1, prompt: "週末は何をしましたか。", picture: "a boy at a cinema", kind: "free", choices: null, personal: true, model: "映画を見ました。" },
        { n: 2, prompt: "___は ___です。", picture: null, kind: "fill", choices: null, personal: false, model: "これ / ペン" },
        { n: 3, prompt: "Pick one", picture: null, kind: "choice", choices: ["に", "で"], personal: false, model: "で" },
      ],
    },
  ],
};

// ids and paths
eq(P.gkHwItems(WB).map(x => x.id), ["I-1", "I-2", "I-3", "II-1", "II-2", "II-3"], "item ids");
eq(P.gkHwItems(null), [], "no worksheet");
eq(P.gkHwPath("2026-12-09", 48), "genki/hw/2026-12-09-wb-048.json", "save path");

// romaji → kana; kana, kanji and blanks stay
eq(P.gkHwKana("samukatta desu"), "さむかったです", "romaji words");
eq(P.gkHwKana("kore / pen"), "これ / ぺん", "blanks keep their separator");
eq(P.gkHwKana("eiga wo mimashita."), "えいがをみました。", "punctuation");
eq(P.gkHwKana("映画を見ました。"), "映画を見ました。", "IME text unchanged");
eq(P.gkHwKana("hon'ya"), "ほんや", "n apostrophe");
eq(P.gkHwKana(""), "", "empty");

// the prompt: rules, then only the answered items
const answers = { "I-1": "さむかったです", "I-2": " しずかだった ", "II-1": "テニスをしました", "II-3": "で" };
const { system, user } = P.gkHwPrompt(WB, answers);
ok(/Lesson 5/.test(system), "system names the lesson");
ok(/Never rewrite a correct answer/.test(system), "system: no fancier rewrites");
ok(/personal/.test(system) && /never whether the content is true/.test(system), "system: personal items");
ok(/Kana instead of kanji is fine/.test(system), "system: kana is fine");
ok(/skipped, not wrong/.test(system), "system: blanks skipped");
ok(/reference/.test(system) && /Accept any correct answer/.test(system), "system: model is a reference only");
ok(/\[I-1\] \(conjugate\) さむい → past/.test(user), "item line");
ok(/answer: しずかだった\n/.test(user), "answer trimmed");
ok(!/\[I-3\]|\[II-2\]/.test(user), "blank items not sent");
ok(/\[II-1\] \(free, personal\)/.test(user), "personal flagged");
ok(/picture: a boy at a cinema/.test(user), "picture sent");
ok(/Context: Ken's weekend/.test(user), "context sent");
ok(/Example: あつい → あつかったです/.test(user), "example sent");
ok(/choices: に \| で/.test(user), "choices sent");
ok(/reference: さむかったです/.test(user), "model as reference");
ok(/Workbook p\.999, worksheet 5-X: Test sheet/.test(user), "header");
ok(!/Exercise II: .*\n\[II-2\]/.test(user), "no blank exercise items");

// the schema is closed, as structured outputs need
ok(P.GK_HW_SCHEMA.additionalProperties === false && P.GK_HW_SCHEMA.properties.items.items.additionalProperties === false, "schema closed");

// reading the reply
const reply = {
  items: [
    { id: "I-1", ok: true, fix: "寒かったです", why: "Correct." },          // ok: a fix is dropped
    { id: "[I-2]", ok: false, fix: "しずかでした", why: "polite past of a な-adjective is でした" },
    { id: "I-3", ok: false, fix: "x", why: "not answered, ignored" },     // blank: not graded
    { id: "II-1", ok: false, fix: "テニスをしました", why: "same as answer" }, // fix equal to the answer is dropped
    { id: "ZZ-9", ok: true, fix: "", why: "unknown id" },
    { id: "I-1", ok: false, fix: "dup", why: "duplicate ignored" },
  ],
};
const g = P.gkHwParse(reply, WB, answers);
eq(Object.keys(g).sort(), ["I-1", "I-2", "II-1"], "graded ids");
eq(g["I-1"], { ok: true, fix: "", why: "Correct." }, "ok drops the fix");
eq(g["I-2"], { ok: false, fix: "しずかでした", why: "polite past of a な-adjective is でした" }, "fix kept, [id] read");
eq(g["II-1"].fix, "", "fix equal to the answer dropped");
eq(P.gkHwParse(null, WB, answers), {}, "no reply");

// the score; II-3 is answered but missing from the reply
eq(P.gkHwScore(WB, answers, g), { ok: 1, fix: 2, skipped: 2, ungraded: 1, total: 6 }, "score");
// an answer edited after grading counts as not graded
const edited = { ...answers, "I-1": "さむいでした" };
eq(P.gkHwScore(WB, edited, g, answers), { ok: 0, fix: 2, skipped: 2, ungraded: 2, total: 6 }, "edited answer");
eq(P.gkHwScore(WB, {}, null), { ok: 0, fix: 0, skipped: 6, ungraded: 0, total: 6 }, "nothing typed");

// done: all answered and ✅ makes a page done by itself
const all = { "I-1": "a", "I-2": "b", "I-3": "c", "II-1": "d", "II-2": "e", "II-3": "f" };
const allOk = Object.fromEntries(Object.keys(all).map((id) => [id, { ok: true, fix: "", why: "" }]));
ok(P.gkHwAllRight(WB, all, allOk, all), "all answered and ✅: done");
ok(!P.gkHwAllRight(WB, { ...all, "II-3": "" }, allOk, all), "a blank: not done");
ok(!P.gkHwAllRight(WB, all, { ...allOk, "I-2": { ok: false, fix: "x", why: "" } }, all), "a ✏️: not done");
ok(!P.gkHwAllRight(WB, { ...all, "I-1": "z" }, allOk, all), "edited since grading: not done");
ok(!P.gkHwAllRight(WB, {}, null), "nothing: not done");

// an item's done state: tick against its typed pages, the later wins
const pg = (gradable, done_at) => ({ gradable, done_at });
eq(P.gkHwItemDone(null, []), false, "no tick, no pages");
eq(P.gkHwItemDone({ done: true, at: 5 }, []), true, "ticked");
eq(P.gkHwItemDone(null, [pg(true, 10), pg(true, 20), pg(false, 0)]), true, "all typed pages done (listening page ignored)");
eq(P.gkHwItemDone(null, [pg(true, 10), pg(true, 0)]), false, "one typed page not done");
eq(P.gkHwItemDone(null, [pg(false, 0)]), false, "no typed pages: needs a tick");
eq(P.gkHwItemDone({ done: false, at: 30 }, [pg(true, 10), pg(true, 20)]), false, "untick after the pages: not done");
eq(P.gkHwItemDone({ done: false, at: 5 }, [pg(true, 10), pg(true, 20)]), true, "pages done after the untick: done");
eq(P.gkHwItemDone({ done: true, at: 5 }, [pg(true, 0)]), true, "ticked by hand with a page open");

// merging tick files: per item the later change wins
eq(P.gkDoneMerge({ items: { a: { done: true, at: "2026-12-17T10:00:00Z" }, b: { done: true, at: "2026-12-17T10:00:00Z" } } },
  { items: { a: { done: false, at: "2026-12-17T11:00:00Z" }, b: { done: false, at: "2026-12-17T09:00:00Z" }, c: { done: true, at: "2026-12-17T12:00:00Z" }, d: null } }),
  { a: { done: false, at: "2026-12-17T11:00:00Z" }, b: { done: true, at: "2026-12-17T10:00:00Z" }, c: { done: true, at: "2026-12-17T12:00:00Z" } }, "tick merge");
eq(P.gkDoneMerge(null, null), {}, "empty merge");
eq(P.gkDonePath("2026-12-10"), "genki/hw/2026-12-10-wb-000.json", "tick file fits the hw pattern");
ok(/^genki\/hw\/\d{4}-\d{2}-\d{2}-wb-\d{3}\.json$/.test(P.gkDonePath("2026-12-10")), "tick file matches nginx's regex");

// a saved sheet's done time: done_at, or for older sheets an all-✅ grading
eq(P.gkSheetDone(null, WB), 0, "no sheet");
eq(P.gkSheetDone({ done_at: "2026-12-17T10:00:00Z", answers: {}, grading: null }, WB), Date.parse("2026-12-17T10:00:00Z"), "done_at");
eq(P.gkSheetDone({ done_at: null, answers: all, grading: allOk, graded_at: "2026-12-17T10:00:00Z" }, WB), 0, "done_at null wins over all ✅");
eq(P.gkSheetDone({ answers: all, grading: allOk, graded_at: "2026-12-17T10:00:00Z" }, WB), Date.parse("2026-12-17T10:00:00Z"), "older sheet, all ✅");
eq(P.gkSheetDone({ answers: answers, grading: g, graded_at: "2026-12-17T10:00:00Z" }, WB), 0, "older sheet with ✏️");

// earlier attempts
{
  const T = (h) => `2026-12-17T${String(h).padStart(2, "0")}:00:00.000Z`, G = { "I-1": { ok: true, fix: "", why: "" } };
  const sheet = { answers: { "I-1": "a", "I-2": " " }, graded: { "I-1": "a" }, grading: G, graded_at: T(10), model: "m", revs: [] };
  const ats = (rs) => rs.map((r) => r.at);
  ok(P.gkHwSame({ a: " x ", b: "" }, { a: "x" }), "revs: spaces and blanks don't make answers differ");
  ok(!P.gkHwSame({ a: "x" }, { a: "x", b: "y" }), "revs: one more answer differs");
  eq(P.gkHwArchive(sheet, T(11), true), [{ at: T(10), answers: { "I-1": "a" }, grading: G, graded_at: T(10), model: "m", redo: true }], "revs: graded answers set aside");
  const edited = P.gkHwArchive({ ...sheet, answers: { "I-1": "b" } }, T(11));
  eq([ats(edited), edited[0].grading, edited[0].answers, edited[1].answers], [[T(11), T(10)], null, { "I-1": "b" }, { "I-1": "a" }], "revs: ungraded edits kept beside the graded answers");
  eq(P.gkHwArchive({ answers: {}, grading: null, revs: edited }, T(12)), edited, "revs: an empty sheet adds nothing");
  eq(P.gkHwArchive({ answers: { "I-1": "b" }, grading: null, revs: edited }, T(12)), edited, "revs: the same draft isn't kept twice");
  const saved = { answers: { "I-1": "phone" }, grading: G, graded_at: T(12), revs: [{ at: T(9), answers: { "I-1": "old" }, grading: G, graded_at: T(9) }] };
  eq(ats(P.gkHwSaveRevs({ answers: { "I-1": "new" }, graded_at: T(13) }, edited, saved)), [T(12), T(11), T(10), T(9)], "revs: a save keeps the server's sheet and its attempts");
  eq(ats(P.gkHwSaveRevs({ answers: { "I-1": "phone" }, graded_at: T(13) }, [], saved)), [T(9)], "revs: a re-grade of the same answers isn't an attempt");
  eq(ats(P.gkHwSaveRevs({ answers: { "I-1": "a" }, graded_at: T(10) }, edited, null)), [T(11)], "revs: the current answers aren't listed as earlier");
}

// Ask Claude
{
  const ex = WB.exercises[0], it = ex.items[0];
  const s = P.askSystem({ wb: WB, ex, it, id: "I-1", answer: "さむいでした", g: { ok: false, fix: "さむかったです", why: "past" } }, 5);
  ok(["さむいでした", "さむかったです", "Lesson 5", "needs fixing", "item I-1"].every((x) => s.includes(x)), "ask: the answer and its grading are in the prompt");
  ok(!P.askSystem(null, 0).includes("Their answer"), "ask: general chat has no answer in it");
  const m = Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: String(i) }));
  eq(P.askTurns(m, 4).map((x) => x.content), ["4", "5", "6"], "ask: turns start with the learner's");
  const mixed = "The verb 行く becomes 行って. 一冊 is one book, 一 is one, and 行って again. 何 and 何.";
  const W = (ja, reading) => ({ ja, reading });
  eq(P.glossSpots(mixed, [W("行く", "いく"), W("行って", "いって"), W("一", "いち"), W("何", "なに"), W("何", "なん")]).map((s) => [s.i, s.w.reading]),
    [[9, "いく"], [20, "いって"], [mixed.indexOf("一 is"), "いち"], [mixed.lastIndexOf("行って"), "いって"], [mixed.indexOf("何"), "なに"], [mixed.lastIndexOf("何"), "なん"]], "glossSpots: repeats found, no part of a longer kanji run");
  eq(Object.keys(P.askPrune({ a: { at: 1, msgs: m }, b: { at: 3, msgs: m }, c: { at: 2, msgs: m }, d: { at: 9, msgs: [] } }, 2)), ["b", "c"], "ask: newest threads kept");
}

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
