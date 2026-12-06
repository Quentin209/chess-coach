import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { mistakeTags, puzzlesFromAnalysis, weaknessThemes, lichessStartFen, normalizeLichessPuzzle, sameMove } from "../src/core/puzzles.mjs";
import { afterQh5, analysisWithBlunder } from "./fixtures.mjs";

test("sameMove ignores check and annotation marks", () => {
  assert.ok(sameMove("Qxf7#", "Qxf7"));
  assert.ok(sameMove("Nf3+", "Nf3"));
  assert.ok(!sameMove("Nf3", "Nc3"));
});

test("mistakeTags describes what went wrong", () => {
  const base = { phase: "middlegame", played: "Nf3", best: "Nc3", opp_best_reply: "e5", win_before: 50, time_pressure: false };
  assert.deepEqual(mistakeTags(base), ["middlegame"]);
  assert.deepEqual(mistakeTags({ ...base, opp_best_reply: "Bxf3" }), ["middlegame", "hanging-piece"]);
  assert.ok(mistakeTags({ ...base, best: "Qh5+" }).includes("missed-check"));
  assert.ok(!mistakeTags({ ...base, best: "Qh5+", played: "Qg4+" }).includes("missed-check"));
  assert.ok(mistakeTags({ ...base, best: "Nxe5" }).includes("missed-capture"));
  assert.ok(mistakeTags({ ...base, win_before: 85 }).includes("thrown-win"));
  assert.ok(mistakeTags({ ...base, time_pressure: true }).includes("time-pressure"));
});

test("puzzlesFromAnalysis keeps playable mistakes of mine only", () => {
  const a = analysisWithBlunder();
  const extra = (o) => ({ ...a.moves[0], ...o });
  a.moves.push(
    extra({ ply: 8, class: "blunder", win_before: 10, win_after: 0 }), // already lost: no lesson
    extra({ ply: 9, side: "opp", class: "blunder" }), // the opponent's mistake
    extra({ ply: 10, class: "inaccuracy", win_before: 60 }), // too small
    extra({ ply: 11, class: "mistake", best: null, win_before: 60 }), // no best move known
  );
  const puzzles = puzzlesFromAnalysis(a);
  assert.equal(puzzles.length, 1);
  const p = puzzles[0];
  assert.equal(p.id, "mine-chesscom-g1-6");
  assert.equal(p.fen, afterQh5);
  assert.equal(p.turn, "b");
  assert.equal(p.best, "g6");
  assert.equal(p.played, "Nf6");
  assert.equal(p.punished_by, "Qxf7#");
  assert.deepEqual(p.tags, ["opening", "hanging-piece"]);
  assert.equal(p.game.url, "https://example.test/game");
});

test("weaknessThemes follows the player's weak spots", () => {
  assert.deepEqual(weaknessThemes(null), ["hangingPiece", "fork", "mateIn1"]);
  const agg = {
    games: 10,
    blunder_types: { reply_wins_material: 8, missed_capture: 2, missed_check: 1 },
    blunders_by_phase: { middlegame: 10 },
    thrown_wins: 3,
    error_rate_by_phase_pct: { opening: 5, middlegame: 20, endgame: 8 },
  };
  assert.deepEqual(weaknessThemes(agg), ["hangingPiece", "capturingDefender", "mateIn2", "advantage", "middlegame"]);
  const calm = { games: 10, blunder_types: { reply_wins_material: 0, missed_capture: 0, missed_check: 0 }, blunders_by_phase: {}, thrown_wins: 0, error_rate_by_phase_pct: {} };
  assert.deepEqual(weaknessThemes(calm), ["hangingPiece", "fork", "mateIn1"]);
});

const NF6 = "e4 e5 Bc4 Nc6 Qh5 Nf6";
const beforeMate = (() => { const c = new Chess(); for (const m of NF6.split(" ")) c.move(m); return c.fen(); })();

test("lichessStartFen: the position where the solver's first move is legal", () => {
  assert.equal(lichessStartFen(NF6, ["h5f7"]), beforeMate);
  // Some puzzle exports include the solver's own first move at the end of the game text.
  assert.equal(lichessStartFen(NF6 + " Qxf7#", ["h5f7"]), beforeMate);
  assert.equal(lichessStartFen("e4 e5 Xx9", ["h5f7"]), null);
  assert.equal(lichessStartFen("e4 e5", ["a1a8"]), null);
});

test("normalizeLichessPuzzle", () => {
  const p = normalizeLichessPuzzle({ game: { id: "G", pgn: NF6 }, puzzle: { id: "abcde", rating: 1200, solution: ["h5f7"], themes: ["mateIn1", "short"], initialPly: 5 } });
  assert.equal(p.id, "lichess-abcde");
  assert.equal(p.kind, "lichess");
  assert.equal(p.fen, beforeMate);
  assert.equal(p.turn, "w");
  assert.equal(p.step, 0);
  assert.equal(p.game.url, "https://lichess.org/training/abcde");
  assert.equal(normalizeLichessPuzzle({ game: { pgn: "e4" }, puzzle: { id: "z", solution: ["a1a8"], themes: [] } }), null);
});
