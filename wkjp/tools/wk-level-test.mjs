#!/usr/bin/env node
// Tests the WaniKani level estimate (wkSrs, wkLagFor, wkCounter, wkLevelPlan, wkPace).
//   node wkjp/tools/wk-level-test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const site = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const html = readFileSync(join(site, "index.html"), "utf8");
const start = html.indexOf("<script>"), end = html.indexOf("/* __PURE_END__ */");
if (start < 0 || end < start) throw new Error("pure section not found in index.html");
const { wkSrs, wkLagFor, wkCounter, wkLevelPlan, wkMedian, wkPace, wkSpent } =
  new Function(html.slice(start + 8, end) + "\nreturn {wkSrs,wkLagFor,wkCounter,wkLevelPlan,wkMedian,wkPace,wkSpent};")();

let fails = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log("FAIL " + what); } };
const near = (a, b, what, tol = 0.01) => ok(Math.abs(a - b) <= tol, `${what}: got ${a}, want ${b}`);
const H = 3600e3, now = 1e12;

const s = wkSrs(1, 0);
near(s.R[1], 4, "perfect: four reviews"); near(s.H[1], 82, "perfect: 4+8+23+47 hours");
near(wkSrs(1, 0, true).H[1], 37, "levels 1 and 2 are faster");
// simulate the misses to check the expected number of reviews
let sum = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 200000; i++) { let st = 1; while (st < 5) { sum++; st = rnd() < 0.8 ? st + 1 : Math.max(1, st - 1); } }
near(wkSrs(0.8, 0).R[1], sum / 200000, "expected reviews match a simulation", 0.03);
near(2 * (wkLagFor(12, 0.9) + wkSrs(0.9, wkLagFor(12, 0.9)).H[1]), 288, "the lag reproduces a 12-day level", 0.1);
ok(wkLagFor(0, 0.9) === 8, "no history: 8 hours");

const c = wkCounter(1, 0);
near(c.due(1, 0, 11), 2, "due now, again in 8 h"); near(c.due(1, 5, 4), 0, "not due in time");
near(c.due(8, 0, 10000), 1, "burned after the last one"); near(c.after(1, 82), 4, "all four fit in 82 h");

const k = (id, o = {}) => ({ id, t: "k", st: 0, open: true, passed: false, avail: 0, comps: [], ...o });
const plan = (items, o = {}) => wkLevelPlan({ level: 10, items, others: [], now, acc: 1, lag: 0, secR: 10, secL: 60, ...o });
let p = plan(Array.from({ length: 10 }, (_, i) => k(i)));
ok(p.need === 9, "90% of 10 kanji"); near(p.left, 9 * 100, "nine lessons and 36 reviews");
near((p.up - now) / H, 82, "all open: 82 h"); ok(p.pct === 0, "nothing done");
ok(p.lessons === 10, "every open lesson counts toward the load");

const rad = { id: 100, t: "r", st: 0, open: true, passed: false, avail: 0, comps: [] };
p = plan([rad, k(1, { open: false, comps: [100] })]);
near((p.up - now) / H, 164, "a locked kanji waits for its radical"); near(p.left, 200, "and the radical's study counts");
p = plan([{ ...rad, passed: true, st: 5 }, k(1, { comps: [100], st: 4, avail: now + 2 * H })]);
near((p.up - now) / H, 2, "one review away"); near(p.left, 10, "one review left"); ok(p.pct === 95, "95% done");
p = plan([k(1, { passed: true, st: 3, avail: now })]);
ok(p.left === 0 && p.up === now && p.pct === 100, "passed stays passed after a drop");
p = plan([k(1), k(2, { t: "v", open: false, comps: [1] })]);
near(p.left, 100, "vocabulary isn't needed to level up"); near(p.allLeft, 200, "but is part of the whole level");
const real = plan([k(1)], { acc: 0.8, lag: 10 });
ok(real.up > real.best && real.left > 100, "misses and waiting cost time");
ok(plan([k(1)], { others: [[5, now], [8, now + 500 * H]] }).reviews === 5, "other levels' reviews due by then");
ok(plan([]).left === 0, "no items");
const loop = plan([k(1, { open: false, comps: [2] }), k(2, { open: false, comps: [1] })]);
ok(Number.isFinite(loop.up), "a loop in the data ends");

ok(wkMedian([9, 30, 10]) === 10 && wkMedian([8, 10]) === 9 && wkMedian([]) === 0, "median");
const docs = [{ days: { d1: { reviews: 600 }, d2: { reviews: 900 } }, counts: { d1: { rv: 60 } } }];
near(wkPace(docs, "reviews", "rv", 50), 10, "only days with a count"); ok(wkPace(docs, "reviews", "rv", 100) === 0, "too few");

const sp = wkSpent({ stats: [{ mc: 100, mi: 10, rc: 100, ri: 20 }, { mc: 50, mi: 0, rc: 0, ri: 0 }], lessons: 30, secR: 12, secL: 60, startedAt: now - 10 * 24 * H, now });
ok(sp.reviews === 150 && sp.answers === 280, "one right meaning per finished review");
near(sp.sec, 150 * 12 + 30 * 60, "time so far"); near(sp.perDay, 360, "a day");
ok(wkSpent({ stats: [], lessons: 0, secR: 12, secL: 60 }).perDay === 0, "nothing yet");

console.log(fails ? `${fails} of ${n} checks failed` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
