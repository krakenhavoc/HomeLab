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
const names = ["gkHwItems", "gkHwPath", "gkHwKana", "gkHwPrompt", "gkHwParse", "gkHwScore", "GK_HW_SCHEMA"];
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

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
