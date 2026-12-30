#!/usr/bin/env node
// Tests for the immersion check's pure helpers: reading subtitle files, file
// names, counting words and the score. Loads the pure functions of
// site/index.html. Every line of Japanese below is invented.
//   node wkjp/tools/immersion-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const names = ["imParse", "imName", "imId", "imGrammar", "imFold", "imKnownSet", "imKnows", "imScore", "imVerdict", "imLearn", "IM_GR", "imEntryId", "imGroup", "imOrder"];
const P = new Function(html.slice(start + 8, end) + `\nreturn {${names.join(",")}};`)();

let fails = 0, n = 0;
const ok = (cond, what) => { n++; if (!cond) { fails++; console.log(`FAIL ${what}`); } };
const eq = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
const said = (raw) => P.imParse(raw).map((c) => c.s);

// subtitle files
eq(P.imParse("1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>（クマ）おはよう</i>\r\n\r\n2\r\n00:01:00,000 --> 00:01:01,000\r\n♪ らららの歌 ♪\r\n\r\n3\r\n00:01:02,000 --> 00:01:03,000\r\n笹(ささ)がある\r\nThere is bamboo\r\n"),
  [{ t: 1000, d: 2500, s: "おはよう" }, { t: 62000, d: 1000, s: "笹がある" }], "srt: tags, speaker, song, reading and English dropped");
eq(said("WEBVTT\n\n00:01.000 --> 00:02.000 align:start\n水がある\n\n00:02.000 --> 00:03.000\n水がある\n\n00:09.000 --> 00:10.000\n水がある"), ["水がある", "水がある"], "vtt: a rolling repeat counts once, a later one again");
eq(said("[Script Info]\nTitle: x\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,{\\an8}はい、\\N行く\nDialogue: 0,0:00:01.00,0:00:02.00,OP-JP,,0,0,0,,うたうよ\nDialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,まだ"), ["まだ", "はい、 行く"], "ass: by time, without the opening, commas kept");
eq(said("0:12 今日は暑い。水を飲む？\n0:15\nはい"), ["今日は暑い。", "水を飲む？", "はい"], "pasted: timestamps dropped, a line per sentence");

// file names
eq(P.imName("[Subs] Kuma Cafe - 07 [1080p][ABCD1234].ass"), { show: "Kuma Cafe", ep: 7 }, "name: - 07");
eq(P.imName("Kuma.Cafe.S01E12.WEB.ja.srt"), { show: "Kuma Cafe", ep: 12 }, "name: S01E12");
eq(P.imName("くまカフェ 第3話.srt"), { show: "くまカフェ", ep: 3 }, "name: 第3話");
eq(P.imName("Kuma Cafe.txt"), { show: "Kuma Cafe", ep: 0 }, "name: no number");
ok(/^[a-f0-9]{16}$/.test(P.imId("くまカフェ", 3)), "id fits nginx's pattern");
eq(P.imId(" Kuma Cafe", 3, "a"), P.imId("kuma cafe", 3, "b"), "same show and episode, same id");
ok(P.imId("Kuma Cafe", 3) !== P.imId("Kuma Cafe", 4) && P.imId("Kuma Cafe", 0, "a") !== P.imId("Kuma Cafe", 0, "b"), "other episodes and titles get their own");

// videos that stand alone
const vid = (title, show = "nijapanese") => ({ kind: "video", show, ep: 0, title });
ok(/^[a-f0-9]{16}$/.test(P.imEntryId(vid("くまの一日"))), "video id fits nginx's pattern");
eq(P.imEntryId(vid("Kuma Day ")), P.imEntryId(vid("kuma day")), "same title, same id");
ok(new Set([vid("a"), vid("b"), vid("a", ""), { show: "nijapanese", ep: 0, title: "a" }].map(P.imEntryId)).size === 4, "another title, source or kind gets its own");
eq(P.imEntryId({ show: "Kuma Cafe", ep: 3, title: "" }), P.imId("Kuma Cafe", 3, ""), "episodes keep the ids they had");
eq([P.imGroup(vid("a")), P.imGroup({ show: "nijapanese" })], ["v:nijapanese", "s:nijapanese"], "a source and a show of one name stay apart");
eq([vid("Goose EP10"), vid("Goose EP9"), { show: "Z", ep: 2, title: "" }, { show: "Z", ep: 1, title: "" }].sort(P.imOrder).map((e) => e.title || e.ep), [1, 2, "Goose EP9", "Goose EP10"], "order: episodes, then titles by number");

// tokens the way kuromoji gives them
const T = (surface_form, basic_form, pos, pos_detail_1 = "*", conjugated_form = "*", reading = surface_form) => ({ surface_form, basic_form, pos, pos_detail_1, conjugated_form, reading, word_type: "KNOWN" });
const te = T("て", "て", "助詞", "接続助詞"), wo = T("を", "を", "助詞", "格助詞"), ta = T("た", "た", "助動詞", "*", "基本形");
const eat = (f) => T(f === "基本形" ? "食べる" : "食べ", "食べる", "動詞", "自立", f, "タベ");
const bear = T("クマ", "クマ", "名詞", "一般"), name = T("田中", "田中", "名詞", "固有名詞");
eq(P.imGrammar([eat("連用形"), te, T("いる", "いる", "動詞", "非自立", "基本形")]), ["て / で joining", "〜ている / 〜てる", "plain verbs (する, 行く)"], "grammar: ている, in the plain form");
eq(P.imGrammar([eat("連用形"), ta]), ["plain past (〜た)"], "grammar: plain past, and not 〜ほうがいい");
eq(P.imGrammar([eat("連用形"), T("まし", "ます", "助動詞", "*", "連用形"), ta]), [], "grammar: ました isn't the plain past");
eq(P.imGrammar([eat("連用形"), T("ちゃっ", "ちゃう", "動詞", "非自立", "連用タ接続"), ta]), ["plain past (〜た)", "〜てしまう / 〜ちゃう"], "grammar: ちゃった");
eq(P.imGrammar([eat("基本形"), T("よ", "よ", "助詞", "終助詞")]), ["plain verbs (する, 行く)"], "grammar: a plain verb before よ");
const bp = JSON.parse(readFileSync(join(site, "bunpro.json"), "utf8")).levels, titles = new Set(Object.values(bp).flat().map((x) => x[0]));
P.IM_GR.forEach((g) => g.bp.forEach((t) => ok(titles.has(t), `"${t}" is a Bunpro title`)));

// counting
const zoo = [T("動物", "動物", "名詞", "一般", "*", "ドウブツ"), T("園", "園", "名詞", "接尾", "*", "エン")];
const ep = P.imFold([
  { d: 2000, ts: [...zoo, wo, eat("基本形")] },
  { d: 0, ts: [name, bear, wo, eat("連用形"), ta, T("。", "。", "記号")] },
  { d: 0, ts: [T("ああ", "ああ", "感動詞")] },
], new Set(["動物園"]), (b) => ({ 食べる: "たべる" })[b] || b);
eq(ep.w, [["動物園", "どうぶつえん"], ["食べる", "たべる"], ["クマ"]], "compound joined, name skipped");
eq([ep.l, ep.fn, ep.sec], [[[0, 1], [1, 2], []], 4, 2], "lines, particles and time");
ok(!JSON.stringify(ep).includes("田中"), "names aren't kept");

// known or not
const K = P.imKnownSet([{ c: "泳ぐ", r: ["およぐ"] }, { c: "勉強する", r: "べんきょうする" }, { c: "あした", r: "" }, { c: "分かる", r: "わかる" }, { c: "〜さい", r: "" }, { c: "静かな", r: "しずかな" }]);
for (const [b, r, want] of [["泳ぐ", "", 1], ["泳げる", "", 1], ["勉強", "", 1], ["明日", "あした", 1], ["わかる", "", 1], ["静か", "", 1], ["する", "", 1], ["で", "", 1], ["笹", "ささ", 0], ["食べる", "たべる", 0]])
  eq(P.imKnows(K, b, r, false), !!want, `knows ${b}`);
eq([P.imKnows(K, "コーヒー", "", true), P.imKnows(K, "コーヒー", "", false)], [true, false], "katakana switch");

// the score: words 動物園 食べる 食べる クマ, 4 particles and endings
const K2 = P.imKnownSet([{ c: "食べる", r: "たべる" }]);
const s = P.imScore(ep, K2, { kata: true, lesson: 7, titles: new Set() });
eq([s.words, s.known, s.cover, s.lines, s.clear], [4, 3, 7 / 8, 2, .5], "score");
eq(s.unknown, [{ b: "動物園", r: "どうぶつえん", n: 1 }], "unknown words");
eq(s.beyond.map((g) => g.k), ["plain verbs (する, 行く)", "plain past (〜た)"], "grammar past Lesson 7");
eq(P.imScore(ep, K2, { kata: true, lesson: 7, titles: new Set(["う-Verb (Past)", "Verbs (Non-past)"]) }).beyond, [], "started on Bunpro counts as studied");
eq([.96, .92, .85, .5].map((c) => P.imVerdict(c)[0]), ["easy", "good", "hard", "no"], "verdicts");
eq([.896, .894].map((c) => P.imVerdict(c)[0]), ["good", "hard"], "the verdict goes by the number shown");
eq(P.imLearn([{ unknown: [{ b: "a", r: "", n: 2 }] }, { unknown: [{ b: "b", r: "", n: 3 }, { b: "a", r: "", n: 2 }] }]).map((x) => [x.b, x.n, x.eps]), [["a", 4, 2], ["b", 3, 1]], "words to learn first");

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
