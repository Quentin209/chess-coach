import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Chess } from "chess.js";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "chess-coach-ex-"));
let ex, training, puzzles, fixtures;
before(async () => {
  process.env.CHESS_COACH_CONFIG = "/nonexistent/config.json";
  process.env.CHESS_COACH_DATA = dataDir;
  ex = await import("../src/exercises.mjs");
  training = { ...(await import("../src/core/training.mjs")), ...(await import("../src/store.mjs")) };
  puzzles = await import("../src/core/puzzles.mjs");
  fixtures = await import("./fixtures.mjs");
});
after(() => rmSync(dataDir, { recursive: true, force: true }));

const T0 = new Date("2026-12-01T10:00:00Z");
const noEngine = async () => { throw new Error("engine must not be needed"); };

async function seedMine() {
  const store = { version: 1, puzzles: {}, history: [] };
  training.addPuzzles(store, puzzles.puzzlesFromAnalysis(fixtures.analysisWithBlunder()), T0);
  await training.saveStore(store);
  return "mine-chesscom-g1-6";
}

// Position after 1.e4 e5 2.Bc4 Nc6 3.Qh5, Black to move. Solution: 3...g6 4.Qf3 Nf6.
async function seedLichess() {
  const fen = fixtures.afterQh5;
  const store = { version: 1, puzzles: {}, history: [] };
  training.addPuzzles(store, [{
    id: "lichess-test1", kind: "lichess", fen, current_fen: fen, turn: "b", step: 0, rating: 1100,
    solution_uci: ["g7g6", "h5f3", "g8f6"], themes: ["opening", "short"], tags: ["opening", "short"], game: { url: "https://lichess.org/training/test1" },
  }], T0);
  await training.saveStore(store);
  return "lichess-test1";
}

const stored = async (id) => (await training.loadStore()).puzzles[id];

beforeEach(() => {
  rmSync(path.join(dataDir, "training.json"), { force: true });
  rmSync(path.join(dataDir, "analysis"), { recursive: true, force: true });
});

test("an exact answer passes, is promoted, and shows the lesson from the game", async () => {
  const id = await seedMine();
  const r = await ex.submitAnswer(id, "g6", { evaluate: noEngine, now: T0 });
  assert.equal(r.correct, true);
  assert.equal(r.first_try, true);
  assert.equal(r.exact_match, true);
  assert.equal(r.in_your_game.played, "Nf6");
  assert.equal(r.in_your_game.punished_by, "Qxf7#");
  assert.equal((await stored(id)).box, 1);
});

test("UCI notation is accepted too", async () => {
  const id = await seedMine();
  assert.equal((await ex.submitAnswer(id, "g7g6", { evaluate: noEngine, now: T0 })).correct, true);
});

test("a different move passes when the engine finds it nearly as good", async () => {
  const id = await seedMine();
  const r = await ex.submitAnswer(id, "Qe7", { evaluate: async () => 40, now: T0 }); // 45 -> 40: loses 5 points
  assert.equal(r.correct, true);
  assert.equal(r.exact_match, false);
});

test("a different move fails when it throws the advantage away", async () => {
  const id = await seedMine();
  const r = await ex.submitAnswer(id, "Nf6", { evaluate: async () => 0, now: T0 });
  assert.equal(r.correct, false);
  assert.equal(r.counted_as_failed, true);
  assert.equal(r.engine_best, undefined); // the solution is not leaked
  assert.equal(JSON.stringify(r).includes("g6"), false);
});

test("without the engine only the exact move counts", async () => {
  const id = await seedMine();
  assert.equal((await ex.submitAnswer(id, "Qe7", { evaluate: noEngine, now: T0 })).correct, false);
});

test("after a failure, a later correct answer does not promote and is not a first try", async () => {
  const id = await seedMine();
  await ex.submitAnswer(id, "Nf6", { evaluate: async () => 0, now: T0 });
  await ex.submitAnswer(id, "Nf6", { evaluate: async () => 0, now: T0 }); // second miss: not counted twice
  assert.equal((await stored(id)).attempts, 1);
  const r = await ex.submitAnswer(id, "g6", { evaluate: noEngine, now: T0 });
  assert.equal(r.correct, true);
  assert.equal(r.first_try, false);
  const p = await stored(id);
  assert.equal(p.box, 0);
  assert.equal(p.attempts, 1);
  assert.equal(p.pending, undefined);
});

test("an illegal move is rejected without counting", async () => {
  const id = await seedMine();
  const r = await ex.submitAnswer(id, "Ke5", { evaluate: noEngine, now: T0 });
  assert.match(r.error, /not a legal move/);
  assert.equal((await stored(id)).attempts, 0);
  assert.match((await ex.submitAnswer("nope", "g6")).error, /unknown exercise/);
});

test("revealing the solution counts as a failure", async () => {
  const id = await seedMine();
  const r = await ex.revealExercise(id, T0);
  assert.equal(r.best, "g6");
  assert.equal(r.counted_as_failed, true);
  const p = await stored(id);
  assert.equal(p.attempts, 1);
  assert.equal(p.box, 0);
});

test("next_exercise hides the answer and shows the board from the mover's side", async () => {
  const id = await seedMine();
  const { exercise } = await ex.nextExercise({}, T0);
  assert.equal(exercise.id, id);
  assert.equal(exercise.to_move, "black");
  assert.equal(exercise.from_your_game.opening, "Bishops Opening");
  assert.match(exercise.board, /^ {3}h g f e d c b a/);
  const text = JSON.stringify(exercise);
  for (const secret of ["best", "Qxf7", "punished", "solution"]) assert.equal(text.includes(secret), false, `leaked "${secret}"`);
  assert.equal((await ex.nextExercise({ kind: "lichess" }, T0)).exercise, null);
});

test("next_exercise builds exercises from reviews already in the cache", async () => {
  mkdirSync(path.join(dataDir, "analysis"), { recursive: true });
  writeFileSync(path.join(dataDir, "analysis", "chesscom-g1.json"), JSON.stringify(fixtures.analysisWithBlunder()));
  writeFileSync(path.join(dataDir, "analysis", "chesscom-old.json"), JSON.stringify({ ...fixtures.analysisWithBlunder(), version: 1, id: "old" }));
  const { exercise } = await ex.nextExercise({}, T0);
  assert.equal(exercise.id, "mine-chesscom-g1-6");
  const store = await training.loadStore();
  assert.equal(Object.keys(store.puzzles).length, 1); // the outdated review was ignored
  assert.equal(store.ingested["chesscom-g1.json"], true);
});

test("nothing due gives a helpful message", async () => {
  const r = await ex.nextExercise({}, T0);
  assert.equal(r.exercise, null);
  assert.match(r.message, /No exercises yet/);
});

test("a multi-move Lichess puzzle is played through, with the opponent replying", async () => {
  const id = await seedLichess();
  const first = await ex.submitAnswer(id, "g6", { now: T0 });
  assert.equal(first.correct, true);
  assert.equal(first.solved, false);
  assert.equal(first.opponent_replied, "Qf3");
  assert.equal(first.next.to_move, "black");
  assert.equal(first.next.rating, 1100);
  assert.equal(new Chess(first.next.fen).get("g6").type, "p");
  assert.equal((await stored(id)).step, 2);
  const last = await ex.submitAnswer(id, "Nf6", { now: T0 });
  assert.equal(last.solved, true);
  assert.deepEqual(last.themes, ["opening", "short"]);
  const p = await stored(id);
  assert.equal(p.box, 1);
  assert.equal(p.step, 0);
  assert.equal(p.current_fen, p.fen);
});

test("a wrong move in a Lichess puzzle fails it once and the puzzle stays where it was", async () => {
  const id = await seedLichess();
  const r = await ex.submitAnswer(id, "Nf6", { now: T0 });
  assert.equal(r.correct, false);
  assert.equal(r.counted_as_failed, true);
  assert.equal((await stored(id)).step, 0);
});

test("revealing a Lichess puzzle returns the remaining line in SAN", async () => {
  const id = await seedLichess();
  assert.deepEqual((await ex.revealExercise(id, T0)).solution, ["g6", "Qf3", "Nf6"]);
});

test("any checkmate is accepted in a mate-in-N puzzle", async () => {
  // Two mates in one: Qb7# and Qh8# are both checkmate, the puzzle only lists one.
  const fen = "k7/8/1K6/8/8/8/8/7Q w - - 0 1";
  assert.equal(new Chess(fen).move("Qb7").san, "Qb7#");
  const store = { version: 1, puzzles: {}, history: [] };
  training.addPuzzles(store, [{ id: "lichess-m1", kind: "lichess", fen, current_fen: fen, turn: "w", step: 0, rating: 800, solution_uci: ["h1h8"], themes: ["mateIn1"], tags: ["mateIn1"], game: { url: "u" } }], T0);
  await training.saveStore(store);
  const r = await ex.submitAnswer("lichess-m1", "Qb7#", { now: T0 });
  assert.equal(r.correct, true);
  assert.equal(r.solved, true);
});

test("fetch_lichess_puzzles queues new puzzles only, cycling through the weak-spot themes", async () => {
  const seen = [];
  let n = 0;
  const fetchOne = async ({ theme, difficulty }) => {
    seen.push([theme, difficulty]);
    const k = n++ % 2; // the source only ever returns two distinct puzzles
    return { id: `lichess-p${k}`, kind: "lichess", fen: "x", rating: 1000 + k, themes: [theme], tags: [theme] };
  };
  const r = await ex.fetchLichessPuzzles({ count: 2 }, { fetchOne, pause: 0 });
  assert.equal(r.new_puzzles, 2);
  assert.deepEqual(r.themes, ["hangingPiece", "fork", "mateIn1"]); // no reviewed games yet: defaults
  assert.deepEqual(seen.map((s) => s[0]), ["hangingPiece", "fork"]);
  assert.equal(seen[0][1], "easier");
  const again = await ex.fetchLichessPuzzles({ theme: "pin", count: 3 }, { fetchOne, pause: 0 });
  assert.equal(again.new_puzzles, 0); // everything it fetched was already known
  assert.equal(again.total_exercises, 2);
});
