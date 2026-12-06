import { test } from "node:test";
import assert from "node:assert/strict";
import { countPlies } from "../src/core/sources/common.mjs";
import { normalizeChesscom } from "../src/core/sources/chesscom.mjs";
import { normalizeLichess, parseLichessNdjson } from "../src/core/sources/lichess.mjs";
import { SCHOLARS_PGN, chesscomGame, chesscomVariant, lichessWin, lichessDraw, lichessNdjson } from "./fixtures.mjs";

test("countPlies ignores headers, clock comments, move numbers and the result", () => {
  assert.equal(countPlies(SCHOLARS_PGN), 7);
  assert.equal(countPlies("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1/2-1/2"), 6);
  assert.equal(countPlies("1.e4 e5 2.Nf3 $1 Nc6 *"), 4);
  assert.equal(countPlies(lichessWin.pgn), 5);
});

test("chess.com: normalizes a loss from the loser's side", () => {
  const g = normalizeChesscom(chesscomGame, "Alice"); // username match is case-insensitive
  assert.equal(g.source, "chesscom");
  assert.equal(g.id, chesscomGame.uuid);
  assert.equal(g.color, "black");
  assert.equal(g.result, "loss");
  assert.equal(g.termination, "checkmated");
  assert.equal(g.opponent, "bob");
  assert.equal(g.my_rating, 1000);
  assert.equal(g.opp_rating, 1010);
  assert.equal(g.my_accuracy, 41.2);
  assert.equal(g.opening, "Bishops Opening");
  assert.equal(g.eco, "C23");
  assert.equal(g.moves, 7);
  assert.equal(g.date, "2025-11-24");
});

test("chess.com: a win reports how the opponent lost", () => {
  const g = normalizeChesscom(chesscomGame, "bob");
  assert.equal(g.result, "win");
  assert.equal(g.termination, "checkmated");
});

test("chess.com: draws and variants", () => {
  const draw = { ...chesscomGame, white: { ...chesscomGame.white, result: "repetition" }, black: { ...chesscomGame.black, result: "repetition" } };
  assert.equal(normalizeChesscom(draw, "alice").result, "draw");
  assert.equal(normalizeChesscom(chesscomVariant, "alice"), null);
});

test("Lichess: normalizes speed, clock, status and accuracy", () => {
  const g = normalizeLichess(lichessWin, "alice");
  assert.equal(g.source, "lichess");
  assert.equal(g.color, "white");
  assert.equal(g.result, "win");
  assert.equal(g.termination, "resigned");
  assert.equal(g.time_class, "blitz");
  assert.equal(g.time_control, "300+3");
  assert.equal(g.opening, "Italian Game");
  assert.equal(g.my_accuracy, 81);
  assert.equal(g.opp_accuracy, null);
  assert.equal(g.url, "https://lichess.org/AbCd1234");
  assert.equal(g.end_time, 1764000420);
});

test("Lichess: black's point of view and draws", () => {
  const g = normalizeLichess(lichessWin, "carol");
  assert.equal(g.color, "black");
  assert.equal(g.result, "loss");
  assert.equal(g.url, "https://lichess.org/AbCd1234/black");
  assert.equal(normalizeLichess(lichessDraw, "alice").result, "draw");
});

test("Lichess: zero increment gives a chess.com-style time control", () => {
  const g = normalizeLichess({ ...lichessWin, clock: { initial: 600, increment: 0 } }, "alice");
  assert.equal(g.time_control, "600");
});

test("Lichess: NDJSON parsing skips aborted games and variants, tracks the newest game", () => {
  const { games, maxCreatedAt } = parseLichessNdjson(lichessNdjson, "alice");
  assert.deepEqual(games.map((g) => g.id), ["AbCd1234", "EfGh5678"]);
  assert.equal(maxCreatedAt, 1764003000000);
});
