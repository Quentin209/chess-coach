import { test } from "node:test";
import assert from "node:assert/strict";
import { batches, progressSeries, trainingEffect, focusPlan } from "../src/core/progress.mjs";
import { analysisWithBlunder } from "./fixtures.mjs";

const at = (date, i, clean = false) => {
  const a = analysisWithBlunder();
  a.date = date; a.id = `g${i}`;
  if (clean) a.moves.forEach((m) => { m.class = null; m.loss = 0; });
  return a;
};
const run = (start, n, clean) => Array.from({ length: n }, (_, i) => at(`2026-${start}-${String(10 + i).padStart(2, "0")}`, `${start}${i}`, clean));

test("batches are chronological and a short tail joins the previous batch", () => {
  const bs = batches([...run("02", 12), ...run("01", 10)], 10);
  assert.equal(bs.length, 2);
  assert.equal(bs[0][0].date.slice(0, 7), "2026-01");
  assert.equal(bs[1].length, 12);
});

test("progressSeries needs two batches and reports a better trend", () => {
  assert.equal(progressSeries(run("01", 10)).enough, false);
  const s = progressSeries([...run("01", 10, false), ...run("02", 10, true)]);
  assert.equal(s.enough, true);
  assert.equal(s.blunders.trend, "better");
  assert.ok(s.blunders.last < s.blunders.first);
});

test("trainingEffect compares games before and after the first training attempt", () => {
  assert.deepEqual(trainingEffect({ history: [] }, run("01", 10)), { started: false });
  const hist = Array.from({ length: 6 }, (_, i) => ({ t: "2026-02-01T10:00:00Z", correct: i % 2 === 0, tags: ["hanging-piece"] }));
  const e = trainingEffect({ history: hist }, [...run("01", 6, false), ...run("02", 6, true)].map((a, i) => ({ ...a, date: i < 6 ? "2026-01-20" : "2026-02-05" })));
  assert.equal(e.enough, true);
  const tag = e.tags.find((t) => t.tag === "hanging-piece");
  assert.ok(tag.after_per_game < tag.before_per_game);
  assert.ok(e.blunders_after < e.blunders_before);
  assert.equal(trainingEffect({ history: hist }, run("01", 3)).enough, false);
});

test("focusPlan keeps the top problems that can be trained", () => {
  const p = focusPlan([{ level: "high", tag: "hanging-piece", title: "t", action: "a" }, { level: "info", tag: null }], { due_now: 4, days_trained_streak: 2, weakest_tags: [] });
  assert.equal(p.items.length, 1);
  assert.equal(p.due_now, 4);
});
