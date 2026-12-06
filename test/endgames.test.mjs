import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { ENDGAME_DRILLS } from "../src/core/endgames.mjs";
import { drawAnalysis, drawFindings, drawTerminations } from "../src/core/draws.mjs";
import { emptyStore, addPuzzles } from "../src/core/training.mjs";
import { nextFor, checkAnswer } from "../src/core/session.mjs";

test("every drill is a legal position whose best move is legal; mate drills mate", () => {
  const ids = new Set();
  for (const d of ENDGAME_DRILLS) {
    assert.ok(!ids.has(d.id)); ids.add(d.id);
    const c = new Chess(d.fen);
    const m = c.move(d.best);
    if (d.best.endsWith("#")) assert.ok(c.isCheckmate(), d.id);
    assert.ok(d.tags.includes("endgame"));
  }
});

test("stalemate drills have a stalemating queen move that the checker rejects", async () => {
  const d = ENDGAME_DRILLS.find((x) => x.id === "drill-q-mate-g7");
  const trap = new Chess(d.fen);
  trap.move("Qg6");
  assert.ok(trap.isStalemate());
  const store = emptyStore();
  addPuzzles(store, [d]);
  const evaluate = async (fen) => (new Chess(fen).isStalemate() ? 50 : 100);
  assert.equal((await checkAnswer(store, d.id, "Qg6", { evaluate })).correct, false);
  assert.equal((await checkAnswer(store, d.id, "Qg7#", { evaluate })).correct, true);
  assert.equal(nextFor(store, { tag: "endgame" }, new Date(Date.now() + 1e9)).exercise.drill.title.length > 0, true);
});

const mv = (side, wb, wa) => ({ side, win_before: wb, win_after: wa, move_no: "30.", played: "Qg6", best: "Qg7#" });
test("drawAnalysis explains draws thrown from a won position", () => {
  const thrown = { result: "draw", termination: "stalemate", url: "u", date: "2026-01-01", moves: [mv("me", 60, 85), mv("opp", 15, 12), mv("me", 88, 50)] };
  const saved = { result: "draw", termination: "repetition", url: "v", date: "2026-01-02", moves: [mv("me", 10, 12), mv("opp", 88, 90), mv("me", 15, 50)] };
  const d = drawAnalysis([thrown, saved, { result: "win", moves: [] }]);
  assert.equal(d.draws, 2);
  assert.equal(d.thrown.length, 1);
  assert.equal(d.saved, 1);
  assert.match(d.thrown[0].explanation, /stalemated/);
  assert.match(d.thrown[0].explanation, /88%/);
  assert.deepEqual(drawTerminations([{ result: "draw", termination: "stalemate" }, { result: "loss" }]), { stalemate: 1 });
  const many = { draws: 5, thrown: [1, 2], saved: 0, by_termination: { stalemate: 1 } };
  assert.equal(drawFindings(many)[0].tag, "drills");
});
