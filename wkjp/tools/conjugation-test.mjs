#!/usr/bin/env node
// Tests for the Genki tab's conjugation engine and lesson sentences.
// Loads the pure functions of site/index.html (from its first <script> to
// /* __PURE_END__ */) and checks them against hand-written cases.
//   node wkjp/tools/conjugation-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const names = ["conjugate", "judgeConj", "conjWeight", "guessVerbGroup", "lintGenkiSentences", "CONJ_VERB_FORMS", "CONJ_ADJ_FORMS",
  "VERB_LIST", "VERB_SETS", "TE_PATTERNS", "tePattern", "verbTe", "teWrong", "verbWhy", "verbPool", "verbSpelled", "verbQuestion", "vbScore"];
const P = new Function(html.slice(start + 8, end) + `\nreturn {${names.join(",")}};`)();

let fails = 0, n = 0;
const eq = (got, want, what) => {
  n++;
  if (got !== want) { fails++; console.log(`FAIL ${what}: got ${got}, want ${want}`); }
};

// [kana, written, group, ます, て, た, ない]
const VERBS = [
  // godan, one per ending
  ["かう", "買う", "u", "かいます", "かって", "かった", "かわない"],
  ["かく", "書く", "u", "かきます", "かいて", "かいた", "かかない"],
  ["およぐ", "泳ぐ", "u", "およぎます", "およいで", "およいだ", "およがない"],
  ["はなす", "話す", "u", "はなします", "はなして", "はなした", "はなさない"],
  ["まつ", "待つ", "u", "まちます", "まって", "まった", "またない"],
  ["しぬ", "死ぬ", "u", "しにます", "しんで", "しんだ", "しなない"],
  ["あそぶ", "遊ぶ", "u", "あそびます", "あそんで", "あそんだ", "あそばない"],
  ["のむ", "飲む", "u", "のみます", "のんで", "のんだ", "のまない"],
  ["とる", "撮る", "u", "とります", "とって", "とった", "とらない"],
  // る-ending u-verbs that look like ru-verbs
  ["かえる", "帰る", "u", "かえります", "かえって", "かえった", "かえらない"],
  ["はいる", "入る", "u", "はいります", "はいって", "はいった", "はいらない"],
  ["はしる", "走る", "u", "はしります", "はしって", "はしった", "はしらない"],
  ["しる", "知る", "u", "しります", "しって", "しった", "しらない"],
  ["きる", "切る", "u", "きります", "きって", "きった", "きらない"],
  ["いる", "要る", "u", "いります", "いって", "いった", "いらない"],
  // ru-verbs
  ["みる", "見る", "ru", "みます", "みて", "みた", "みない"],
  ["おきる", "起きる", "ru", "おきます", "おきて", "おきた", "おきない"],
  ["たべる", "食べる", "ru", "たべます", "たべて", "たべた", "たべない"],
  ["きる", "着る", "ru", "きます", "きて", "きた", "きない"],
  ["いる", null, "ru", "います", "いて", "いた", "いない"],
  // exceptions
  ["いく", "行く", "u", "いきます", "いって", "いった", "いかない"],
  ["ある", null, "u", "あります", "あって", "あった", "ない"],
  ["する", null, "irregular", "します", "して", "した", "しない"],
  ["くる", "来る", "irregular", "きます", "きて", "きた", "こない"],
  ["べんきょうする", "勉強する", "irregular", "べんきょうします", "べんきょうして", "べんきょうした", "べんきょうしない"],
  ["つれてくる", "連れて来る", "irregular", "つれてきます", "つれてきて", "つれてきた", "つれてこない"],
  // phrases: only the verb at the end changes
  ["しゃしんをとる", "写真を撮る", "u", "しゃしんをとります", "しゃしんをとって", "しゃしんをとった", "しゃしんをとらない"],
  ["シャワーをあびる", "シャワーを浴びる", "ru", "シャワーをあびます", "シャワーをあびて", "シャワーをあびた", "シャワーをあびない"],
];
for (const [kana, kanji, g, ...want] of VERBS) {
  P.CONJ_VERB_FORMS.forEach((f, i) => {
    const c = P.conjugate({ kana, kanji, pos: "verb", verb_group: g }, f);
    eq(c && c.kana, want[i], `${kanji || kana} (${g}) ${f}`);
  });
}

// the written form changes with the kana
const W = (kana, kanji, g, f) => (P.conjugate({ kana, kanji, pos: "verb", verb_group: g }, f) || {}).text;
eq(W("かえる", "帰る", "u", "te"), "帰って", "帰る te written");
eq(W("いく", "行く", "u", "ta"), "行った", "行く ta written");
eq(W("くる", "来る", "irregular", "nai"), "来ない", "来る nai written");
eq(W("くる", "来る", "irregular", "masu"), "来ます", "来る masu written");
eq(W("べんきょうする", "勉強する", "irregular", "te"), "勉強して", "勉強する te written");
eq(W("ある", null, "u", "nai"), "ない", "ある nai written");

// the data's group wins over the ending; the guess only fills a gap
eq(P.conjugate({ kana: "かえる", pos: "verb", verb_group: "u" }, "nai").kana, "かえらない", "group u beats -eru");
eq(P.conjugate({ kana: "かえる", pos: "verb", verb_group: "ru" }, "nai").kana, "かえない", "group ru (替える) kept");
eq(P.conjugate({ kana: "きる", pos: "verb", verb_group: "u" }, "te").kana, "きって", "group u: 切る");
eq(P.conjugate({ kana: "きる", pos: "verb", verb_group: "ru" }, "te").kana, "きて", "group ru: 着る");
eq(P.conjugate({ kana: "たべる", pos: "verb" }, "te").kana, "たべて", "no group: guessed ru");
eq(P.conjugate({ kana: "のむ", pos: "verb" }, "te").kana, "のんで", "no group: guessed u");
eq(P.guessVerbGroup("べんきょうする"), "irregular", "guess する");
eq(P.conjugate({ kana: "たべる", pos: "verb", verb_group: "irregular" }, "te"), null, "irregular that isn't する/くる");

// [kana, written, pos, present, neg, past, past neg]
const ADJS = [
  ["たかい", "高い", "i-adj", "たかいです", "たかくないです", "たかかったです", "たかくなかったです"],
  ["おもしろい", "面白い", "i-adj", "おもしろいです", "おもしろくないです", "おもしろかったです", "おもしろくなかったです"],
  ["いい", null, "i-adj", "いいです", "よくないです", "よかったです", "よくなかったです"],
  ["かっこいい", null, "i-adj", "かっこいいです", "かっこよくないです", "かっこよかったです", "かっこよくなかったです"],
  ["かわいい", null, "i-adj", "かわいいです", "かわいくないです", "かわいかったです", "かわいくなかったです"],
  ["しずか", "静か", "na-adj", "しずかです", "しずかじゃないです", "しずかでした", "しずかじゃなかったです"],
  ["きれい", null, "na-adj", "きれいです", "きれいじゃないです", "きれいでした", "きれいじゃなかったです"],
  ["きらい", "嫌い", "na-adj", "きらいです", "きらいじゃないです", "きらいでした", "きらいじゃなかったです"],
  ["すき", "好き", "na-adj", "すきです", "すきじゃないです", "すきでした", "すきじゃなかったです"],
];
for (const [kana, kanji, pos, ...want] of ADJS) {
  P.CONJ_ADJ_FORMS.forEach((f, i) => {
    const c = P.conjugate({ kana, kanji, pos }, f);
    eq(c && c.kana, want[i], `${kanji || kana} (${pos}) ${f}`);
  });
}
eq(P.conjugate({ kana: "たかい", kanji: "高い", pos: "i-adj" }, "past").text, "高かったです", "高い past written");
eq(P.conjugate({ kana: "しずか", kanji: "静か", pos: "na-adj" }, "neg").text, "静かじゃないです", "静か neg written");
// no part of speech: きれい / きらい are na, not い
eq(P.conjugate({ kana: "きれい" }, "neg").kana, "きれいじゃないです", "no pos: きれい is na");
eq(P.conjugate({ kana: "さむい" }, "neg").kana, "さむくないです", "no pos: さむい is i");

// checking typed answers
const J = (ans, item, f) => P.judgeConj(ans, P.conjugate(item, f));
const kaeru = { kana: "かえる", kanji: "帰る", pos: "verb", verb_group: "u" };
eq(J("かえって", kaeru, "te"), true, "judge kana");
eq(J("帰って", kaeru, "te"), true, "judge kanji (IME)");
eq(J("カエッテ", kaeru, "te"), true, "judge katakana");
eq(J("kaette", kaeru, "te"), true, "judge romaji");
eq(J(" かえって。", kaeru, "te"), true, "judge spaces and 。");
eq(J("かえて", kaeru, "te"), false, "judge ru-verb mistake");
eq(J("帰て", kaeru, "te"), false, "judge kanji mistake");
eq(J("", kaeru, "te"), false, "judge empty");
const ii = { kana: "いい", pos: "i-adj" };
eq(J("よくないです", ii, "neg"), true, "judge いい neg");
eq(J("よくありません", ii, "neg"), true, "judge いい neg ありません");
eq(J("いくないです", ii, "neg"), false, "judge いくない");
eq(J("きれいじゃありませんでした", { kana: "きれい", pos: "na-adj" }, "pastNeg"), true, "judge na past neg ありません");
eq(J("きれくなかったです", { kana: "きれい", pos: "na-adj" }, "pastNeg"), false, "judge きれい as い");

// the traps come up more often
const w = (kana, pos, verb_group) => P.conjWeight({ kana, pos, verb_group });
eq(w("かえる", "verb", "u") > w("たべる", "verb", "ru"), true, "weight 帰る over 食べる");
eq(w("くる", "verb", "irregular") > w("のむ", "verb", "u"), true, "weight 来る over 飲む");
eq(w("いく", "verb", "u") > w("のむ", "verb", "u"), true, "weight 行く over 飲む");
eq(w("きれい", "na-adj") > w("しずか", "na-adj"), true, "weight きれい over 静か");
eq(w("いい", "i-adj") > w("たかい", "i-adj"), true, "weight いい over 高い");

// ichidan & godan: patterns, choices and questions
const V = s => P.VERB_LIST.find(v => P.verbSpelled(v) === s);
for (const [s, te, pat] of [["着る", "きて", "ichi"], ["切る", "きって", "trap"], ["来る", "きて", "irr"], ["聞く", "きいて", "ii"], ["行く", "いって", "irr"],
  ["遊ぶ", "あそんで", "nd"], ["泳ぐ", "およいで", "id"], ["話す", "はなして", "si"], ["取る", "とって", "tt"], ["帰る", "かえって", "trap"], ["変える", "かえて", "ichi"], ["借りる", "かりて", "ichi"]]) {
  eq(P.verbTe(V(s)), te, `verb ${s} て`); eq(P.tePattern(V(s)), pat, `verb ${s} pattern`);
}
eq(P.teWrong(V("切る")).join(), "きて,きいて,きんで", "切る: its look-alikes are the wrong choices");
eq(P.teWrong(V("遊ぶ")).includes("あそいで"), true, "遊ぶ: あそいで is a wrong choice");
for (const v of P.verbPool([])) {
  const x = P.teWrong(v);
  eq(x.length === 3 && !x.includes(P.verbTe(v)) && new Set(x).size === 3, true, `verb ${v.kana}: three different wrong choices`);
  eq(P.verbWhy(v).rule.includes(P.verbTe(v)), true, `verb ${v.kana}: the rule ends in its て-form`);
}
eq(P.VERB_SETS.flat().every(s => V(s)), true, "every look-alike is in the verb list");
eq(P.verbPool([{ kana: "きる", kanji: "着る", verb_group: "ru" }, { kana: "あらう", kanji: "洗う", verb_group: "u" }]).length, P.verbPool([]).length + 1, "verb pool: lesson verbs added once");
let seed = 7, bad1 = 0;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, seenPat = new Set();
for (const mode of ["mix", "te", "alike", "group"]) for (let i = 0; i < 400; i++) {
  const q = P.verbQuestion(mode, P.verbPool([]), {}, rnd, null);
  seenPat.add(q.pat);
  if (q.opts.filter(o => o.ok).length !== 1 || q.opts.length < 2 || new Set(q.opts.map(o => o.t)).size !== q.opts.length) bad1++;
  if (q.type === "alike" && q.opts.some(o => !o.ok && P.verbTe(o.v) === q.te)) bad1++;
}
eq(bad1, 0, "every question has one right answer");
eq(seenPat.size, P.TE_PATTERNS.length, "every pattern comes up");
let weak = 0;
for (let i = 0; i < 600; i++) if (P.verbQuestion("te", P.verbPool([]), Object.fromEntries(P.TE_PATTERNS.map(([k]) => [k, { s: 10, c: k === "trap" ? 2 : 10 }])), rnd, null).pat === "trap") weak++;
eq(weak > 150, true, "a weak pattern comes up more");
eq(P.vbScore({ s: 20, c: 10 }, true).s, 11, "old results fade");

// the original lesson sentences in genki.json
const gj = JSON.parse(readFileSync(join(site, "genki.json"), "utf8"));
const sents = gj.sentences || [];
const bad = P.lintGenkiSentences(sents);
n++;
if (bad.length) { fails++; console.log("FAIL genki.json sentences:", JSON.stringify(bad, null, 1)); }
for (let l = 1; l <= 6; l++) {
  const c = sents.filter(s => s.lesson === l).length;
  n++;
  if (c < 15) { fails++; console.log(`FAIL genki.json: lesson ${l} has ${c} sentences`); }
}
n++;
const dup = sents.map(s => s.j).filter((j, i, a) => a.indexOf(j) !== i);
if (dup.length) { fails++; console.log("FAIL genki.json duplicate sentences:", dup); }

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
