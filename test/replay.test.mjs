import { test } from "node:test";
import assert from "node:assert/strict";
import { evalCurve, commentFor, curvePoints, indexFromX, movePairs } from "../web/js/replay-model.js";

const m = (side, wb, wa, extra = {}) => ({ side, win_before: wb, win_after: wa, move_no: "1.", played: "e4", best: "d4", ...extra });

test("evalCurve is always from my point of view", () => {
  // I move (60 -> 55), opponent moves (their 45 -> 30, so I am at 70).
  assert.deepEqual(evalCurve([m("me", 60, 55), m("opp", 45, 30)]), [60, 55, 70]);
  assert.deepEqual(evalCurve([]), [50]);
});

test("commentFor explains my mistakes, offers to retry them, and describes opponent errors", () => {
  const mine = commentFor(m("me", 80, 30, { class: "blunder", opp_best_reply: "Qxh5" }));
  assert.equal(mine.kind, "blunder");
  assert.equal(mine.tryable, true);
  assert.match(mine.text, /80% to 30%/);
  assert.equal(commentFor(m("me", 50, 50)).kind, "good");
  const opp = commentFor(m("opp", 60, 20, { class: "mistake" }));
  assert.equal(opp.kind, "opp");
  assert.match(opp.text, /by your opponent/);
  assert.equal(commentFor(undefined), null);
});

test("curve helpers map values and clicks to positions", () => {
  assert.deepEqual(curvePoints([0, 100], 300, 70), [[0, 70], [300, 0]]);
  assert.equal(indexFromX(150, 300, 11), 5);
  assert.equal(indexFromX(-5, 300, 11), 0);
  assert.equal(indexFromX(999, 300, 11), 10);
});

test("movePairs groups plies and only colours my own errors", () => {
  const rows = movePairs([m("me", 1, 1, { class: "mistake", played: "e4" }), m("opp", 1, 1, { class: "blunder", played: "e5" }), m("me", 1, 1, { played: "Nf3" })]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].white.cls, "mistake");
  assert.equal(rows[0].black.cls, null);
  assert.equal(rows[1].black, null);
  assert.equal(rows[1].white.idx, 3);
});
