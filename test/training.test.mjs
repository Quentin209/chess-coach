import { test, before } from "node:test";
import assert from "node:assert/strict";

let t;
before(async () => {
  process.env.CHESS_COACH_CONFIG = "/nonexistent/config.json";
  t = await import("../src/core/training.mjs");
});

const T0 = new Date("2026-12-01T10:00:00Z");
const at = (days, minutes = 0) => new Date(T0.getTime() + days * 86_400_000 + minutes * 60_000);
const puzzle = (id, extra = {}) => ({ id, kind: "mine", fen: "x", tags: ["opening"], phase: "opening", ...extra });

test("new puzzles start due in box 0 and are never duplicated", () => {
  const store = { puzzles: {}, history: [] };
  assert.equal(t.addPuzzles(store, [puzzle("a"), puzzle("b")], T0), 2);
  assert.equal(t.addPuzzles(store, [puzzle("a"), puzzle("c")], T0), 1);
  assert.equal(store.puzzles.a.box, 0);
  assert.equal(store.puzzles.a.due, T0.toISOString());
});

test("correct answers climb the boxes with growing intervals, a failure resets to box 0", () => {
  const store = { puzzles: {}, history: [] };
  t.addPuzzles(store, [puzzle("a")], T0);
  const days = [];
  for (let i = 0; i < 5; i++) {
    const p = t.recordResult(store, "a", true, T0);
    days.push([p.box, (new Date(p.due) - T0) / 86_400_000]);
  }
  assert.deepEqual(days, [[1, 1], [2, 3], [3, 7], [4, 21], [4, 21]]); // capped at the last box
  const failed = t.recordResult(store, "a", false, T0);
  assert.equal(failed.box, 0);
  assert.equal(new Date(failed.due) - T0, 10 * 60_000); // comes back later this session, not instantly
  assert.equal(failed.attempts, 6);
  assert.equal(failed.correct, 5);
  assert.equal(store.history.length, 6);
});

test("pickDue: only due puzzles, longest-waiting first, filters, in-progress first", () => {
  const store = { puzzles: {}, history: [] };
  t.addPuzzles(store, [puzzle("old", { tags: ["hanging-piece"] }), puzzle("new", { kind: "lichess", themes: ["fork"], tags: ["fork"], phase: undefined }), puzzle("later")], at(-3));
  store.puzzles.old.due = at(-2).toISOString();
  store.puzzles.new.due = at(-1).toISOString();
  store.puzzles.later.due = at(2).toISOString();
  assert.equal(t.pickDue(store, {}, T0).id, "old");
  assert.equal(t.pickDue(store, { kind: "lichess" }, T0).id, "new");
  assert.equal(t.pickDue(store, { tag: "fork" }, T0).id, "new");
  assert.equal(t.pickDue(store, { tag: "hanging-piece" }, T0).id, "old");
  assert.equal(t.pickDue(store, { phase: "endgame" }, T0), null);
  store.puzzles.new.step = 2;
  assert.equal(t.pickDue(store, {}, T0).id, "new"); // a puzzle already under way resumes first
  assert.equal(t.pickDue({ puzzles: {}, history: [] }, {}, T0), null);
});

test("renderBoard is drawn from the side to move's point of view", () => {
  const white = t.renderBoard("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1").split("\n");
  assert.equal(white[0], "   a b c d e f g h");
  assert.equal(white[1], "8  r n b q k b n r");
  assert.equal(white[8], "1  R N B Q K B N R");
  const black = t.renderBoard("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1").split("\n");
  assert.equal(black[0], "   h g f e d c b a");
  assert.equal(black[1], "1  R N B K Q B N R");
  assert.equal(black[8], "8  r n b k q b n r");
});

test("trainingStats: boxes, due, success trend, weakest tags, streak", () => {
  const store = { puzzles: {}, history: [] };
  t.addPuzzles(store, [puzzle("a"), puzzle("b", { tags: ["fork"] })], T0);
  store.puzzles.a.box = 4;
  const log = (id, correct, when, tags) => store.history.push({ t: when.toISOString(), id, kind: "mine", correct, tags, box: 0 });
  for (let i = 0; i < 3; i++) log("b", false, at(-2), ["fork"]);
  log("a", true, at(-1), ["opening"]);
  log("a", true, T0, ["opening"]);
  const s = t.trainingStats(store, T0);
  assert.equal(s.puzzles, 2);
  assert.equal(s.mastered, 1);
  assert.equal(s.due_now, 2);
  assert.equal(s.attempts, 5);
  assert.equal(s.success_pct.all, 40);
  assert.deepEqual(s.weakest_tags[0], { tag: "fork", attempts: 3, success_pct: 0 });
  assert.equal(s.days_trained_streak, 3); // two days ago, yesterday and today
});

test("streak survives a day not trained yet today, and is zero after a longer break", () => {
  const store = { puzzles: {}, history: [{ t: at(-1).toISOString(), id: "a", kind: "mine", correct: true, tags: [] }] };
  assert.equal(t.trainingStats(store, T0).days_trained_streak, 1);
  assert.equal(t.trainingStats(store, at(3)).days_trained_streak, 0);
});
