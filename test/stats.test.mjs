import { test } from "node:test";
import assert from "node:assert/strict";
import { record, tilt, computeStats, aggregateMistakes, SESSION_GAP_SECONDS } from "../src/core/stats.mjs";
import { game } from "./fixtures.mjs";

test("record counts wins, draws, losses and the score", () => {
  const r = record([game({ result: "win" }), game({ result: "draw" }), game({ result: "loss" }), game({ result: "loss" })]);
  assert.deepEqual(r, { n: 4, w: 1, d: 1, l: 2, score_pct: 37.5 });
  assert.equal(record([]).score_pct, null);
});

test("tilt: results right after a loss, within one session only", () => {
  const t0 = 1764000000;
  const gs = [
    game({ end_time: t0, result: "loss" }),
    game({ end_time: t0 + 600, result: "loss" }), // after a loss
    game({ end_time: t0 + 1200, result: "win" }), // after a loss
    game({ end_time: t0 + 1800, result: "win" }), // after a win
    game({ end_time: t0 + 1800 + SESSION_GAP_SECONDS + 1, result: "loss" }), // new session: counted nowhere
  ];
  const t = tilt(gs);
  assert.equal(t.after_loss_same_session.n, 2);
  assert.equal(t.after_loss_same_session.score_pct, 50);
  assert.equal(t.after_win_same_session.n, 1);
  assert.equal(t.by_game_number_in_session["1-3"].n, 4);
  assert.equal(t.by_game_number_in_session["4-6"].n, 1);
});

test("computeStats: losses by termination, rating trend, openings with 3+ games", () => {
  const gs = [
    game({ end_time: 1, my_rating: 900, result: "loss", termination: "timeout" }),
    game({ end_time: 2, my_rating: 950, result: "loss", termination: "checkmated" }),
    game({ end_time: 3, my_rating: 1000, result: "win", termination: "resigned" }),
  ];
  const s = computeStats(gs);
  assert.deepEqual(s.how_i_lose, { timeout: 1, checkmated: 1 });
  assert.deepEqual(s.rating_trend.rapid, { first: 900, last: 1000, peak: 1000, low: 900 });
  assert.equal(s.openings_min3_games[0].n, 3);
  assert.equal(s.by_platform, undefined);
});

test("computeStats keeps ratings from different platforms apart", () => {
  const s = computeStats([game({ source: "chesscom", my_rating: 1000 }), game({ source: "lichess", my_rating: 1500 })]);
  assert.ok(s.rating_trend["chesscom rapid"]);
  assert.ok(s.rating_trend["lichess rapid"]);
  assert.equal(s.by_platform.lichess.n, 1);
});

test("computeStats handles no games and unknown ratings", () => {
  assert.equal(computeStats([]).total.n, 0);
  const s = computeStats([game({ opp_rating: null })]);
  assert.equal(s.by_rating_gap.unknown.n, 1);
});

const move = (o) => ({ side: "me", class: null, accuracy: 100, phase: "middlegame", time_pressure: false, time_spent: 10, win_before: 50, win_after: 50, loss: 0, played: "Nf3", best: "Nf3", opp_best_reply: "e5", move_no: "1.", fen: "f", ply: 1, ...o });

test("aggregateMistakes: rates, blunder types, thrown wins, decisive mistakes", () => {
  const a1 = {
    url: "u1", result: "loss", decisive_ply: 3, moves: [
      move({ ply: 1 }),
      move({ ply: 2, side: "opp", class: "blunder" }), // the opponent's error is ignored
      move({ ply: 3, class: "blunder", loss: 60, win_before: 90, win_after: 30, played: "Bd3", best: "Qxh7+", opp_best_reply: "Rxd3", time_pressure: true, time_spent: 2 }),
    ],
  };
  const a2 = { url: "u2", result: "win", decisive_ply: null, moves: [move({ ply: 1, class: "inaccuracy", loss: 12, phase: "opening" }), move({ ply: 3 })] };
  const r = aggregateMistakes([a1, a2]);
  assert.equal(r.games, 2);
  assert.deepEqual(r.per_game, { inaccuracies: 0.5, mistakes: 0, blunders: 0.5 });
  assert.equal(r.blunder_types.reply_wins_material, 1);
  assert.equal(r.blunder_types.missed_capture, 1);
  assert.equal(r.blunder_types.missed_check, 1);
  assert.equal(r.thrown_wins, 1);
  assert.equal(r.time.error_rate_under_pressure_pct, 100);
  assert.equal(r.time.error_rate_moves_under_3s_pct, 100);
  assert.equal(r.decisive_mistakes.length, 1);
  assert.equal(r.decisive_mistakes[0].move, "1. Bd3");
  assert.equal(r.costliest_errors[0].game, "u1");
});
