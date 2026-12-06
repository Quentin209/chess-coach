import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { normalizeChesscom } from "../src/core/sources/chesscom.mjs";
import { winPct, moveAccuracy, classify, parseTimeControl, parseClock, phaseOf, uciToSan, pvToSan, reviewMoves, compactAnalysis } from "../src/analyze.mjs";
import { chesscomGame } from "./fixtures.mjs";

test("winPct: 50% at equality, symmetric, bounded", () => {
  assert.equal(winPct(0), 50);
  assert.ok(Math.abs(winPct(300) + winPct(-300) - 100) < 1e-9);
  assert.ok(winPct(2000) > 99 && winPct(-2000) < 1);
});

test("moveAccuracy: 100 for a perfect move, falls with the loss, never negative", () => {
  assert.ok(moveAccuracy(0) > 99.9);
  assert.ok(moveAccuracy(10) > moveAccuracy(30));
  assert.equal(moveAccuracy(500), 0);
});

test("classify uses the 10 / 20 / 30 thresholds", () => {
  assert.equal(classify(9.9), null);
  assert.equal(classify(10), "inaccuracy");
  assert.equal(classify(20), "mistake");
  assert.equal(classify(30), "blunder");
});

test("time controls and clocks", () => {
  assert.deepEqual(parseTimeControl("600"), { base: 600, inc: 0 });
  assert.deepEqual(parseTimeControl("180+2"), { base: 180, inc: 2 });
  assert.equal(parseTimeControl("1/86400"), null);
  assert.equal(parseTimeControl(null), null);
  assert.equal(parseClock("0:09:31"), 571);
  assert.equal(parseClock("1:00:00.5"), 3600.5);
});

test("phaseOf: opening, middlegame, endgame", () => {
  assert.equal(phaseOf(new Chess(), 1), "opening");
  assert.equal(phaseOf(new Chess(), 20), "middlegame");
  assert.equal(phaseOf(new Chess("4k3/8/8/8/8/8/4P3/4K3 w - - 0 50"), 50), "endgame");
});

test("UCI to SAN", () => {
  const start = new Chess().fen();
  assert.equal(uciToSan(start, "g1f3"), "Nf3");
  assert.equal(uciToSan(start, null), null);
  assert.equal(pvToSan(start, ["e2e4", "e7e5", "g1f3"]), "e4 e5 Nf3");
});

// Replays the Scholar's mate with hand-made evals (White's win %): 3...Nf6?? lets White mate.
function scholarsReview() {
  const game = normalizeChesscom(chesscomGame, "alice");
  const parsed = new Chess();
  parsed.loadPgn(game.pgn);
  const history = parsed.history({ verbose: true });
  const board = new Chess();
  const fens = [board.fen()];
  for (const mv of history) { board.move(mv.san); fens.push(board.fen()); }
  const ww = [52, 53, 52, 55, 50, 55, 100, 100];
  const evals = ww.map((w, i) => ({ ww: w, str: "0.0", best: null, pv: [] }));
  evals[5].best = "g7g6"; // what Black should have played
  evals[5].pv = ["g7g6", "h5f3"];
  evals[6].best = "h5f7"; // White's punishing reply
  return { game, review: reviewMoves(game, history, fens, evals) };
}

test("reviewMoves flags 3...Nf6 as Black's decisive blunder", () => {
  const { review } = scholarsReview();
  const nf6 = review.moves[5];
  assert.equal(nf6.played, "Nf6");
  assert.equal(nf6.side, "me");
  assert.equal(nf6.class, "blunder");
  assert.equal(nf6.loss, 45);
  assert.equal(nf6.best, "g6");
  assert.equal(nf6.best_line, "g6 Qf3");
  assert.equal(nf6.opp_best_reply, "Qxf7#");
  assert.equal(nf6.phase, "opening");
  assert.equal(review.decisive_ply, 6);
  assert.equal(review.me.blunders, 1);
  assert.equal(review.opp.blunders, 0);
});

test("reviewMoves reads clocks and time spent per move", () => {
  const { review } = scholarsReview();
  const nf6 = review.moves[5];
  assert.equal(nf6.clock, 571);
  assert.equal(nf6.time_spent, 19); // 9:50 before, 9:31 after, no increment
  assert.equal(nf6.time_pressure, false);
  assert.equal(review.moves[0].time_spent, 2); // first move measured from the base time
});

test("no decisive mistake is reported in a won game", () => {
  const { review } = (() => {
    const game = normalizeChesscom(chesscomGame, "bob");
    const parsed = new Chess();
    parsed.loadPgn(game.pgn);
    const history = parsed.history({ verbose: true });
    const board = new Chess();
    const fens = [board.fen()];
    for (const mv of history) { board.move(mv.san); fens.push(board.fen()); }
    const evals = [52, 53, 52, 55, 50, 55, 100, 100].map((w) => ({ ww: w, str: "0.0", best: null, pv: [] }));
    return { review: reviewMoves(game, history, fens, evals) };
  })();
  assert.equal(review.decisive_ply, null);
});

test("compactAnalysis keeps only my errors unless asked", () => {
  const { game, review } = scholarsReview();
  const a = { ...game, depth: 10, ...review, eval_curve: Array(8).fill("0.0") };
  const compact = compactAnalysis(a);
  assert.equal(compact.my_errors.length, 1);
  assert.equal(compact.my_errors[0].move, "3... Nf6");
  assert.equal(compact.my_errors[0].decisive, true);
  assert.equal(compact.opp_errors, undefined);
  assert.deepEqual(compactAnalysis(a, { includeOpponent: true }).opp_errors, []);
});
