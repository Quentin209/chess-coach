// Training session logic: serve the next exercise, check answers, reveal solutions.
// Pure functions over a store object; the caller persists it. Shared by the Node server and the website.
import { Chess } from "chess.js";
import { pickDue, recordResult, renderBoard } from "./training.mjs";
import { sameMove } from "./puzzles.mjs";

// A move that costs less than this many winning-chance points is accepted as a good alternative.
export const ACCEPTABLE_LOSS = 10;

const uci = (m) => m.from + m.to + (m.promotion ?? "");
const uciMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
export const sideName = (fen) => (fen.split(" ")[1] === "w" ? "white" : "black");

// Parses a move typed by the user (SAN like "Nf3" or "exd5", or UCI like "g1f3") on a position.
export function parseMove(fen, text) {
  const t = String(text).trim();
  for (const attempt of [() => new Chess(fen).move(t), () => new Chess(fen).move(uciMove(t.toLowerCase()), { strict: false })]) {
    try { return attempt(); } catch {}
  }
  return null;
}

export const countDue = (store, now = new Date()) => Object.values(store.puzzles).filter((p) => new Date(p.due) <= now).length;

// What the user sees: the position, never the answer.
export function publicView(p, dueLeft) {
  const fen = p.current_fen ?? p.fen;
  return {
    id: p.id,
    kind: p.kind,
    to_move: sideName(fen),
    fen,
    board: renderBoard(fen),
    ...(p.kind === "lichess" ? { rating: p.rating, move_in_puzzle: Math.floor((p.step ?? 0) / 2) + 1, solver_moves: Math.ceil(p.solution_uci.length / 2) } : {}),
    ...(p.drill ? { drill: p.drill } : {}),
    ...(p.kind === "mine" && !p.drill ? { from_your_game: { date: p.game.date, opening: p.game.opening, move: p.move_no, phase: p.phase } } : {}),
    box: p.box,
    attempts: p.attempts,
    puzzles_due_after_this: Math.max(0, dueLeft - 1),
  };
}

export function nextFor(store, filters = {}, now = new Date()) {
  const p = pickDue(store, filters, now);
  if (!p) {
    const total = Object.keys(store.puzzles).length;
    return { exercise: null, message: total ? "Nothing is due right now. Come back later, or add more exercises." : "No exercises yet." };
  }
  return { exercise: publicView(p, countDue(store, now)) };
}

const solutionSan = (fen, ucis) => {
  const c = new Chess(fen);
  const out = [];
  for (const u of ucis) { try { out.push(c.move(uciMove(u)).san); } catch { break; } }
  return out;
};

// Checks an answer and updates the store. `evaluate(fen, color, depth)` resolves to the winning chances
// (0-100) of `color` in `fen`; it is only called for a move that is not the stored best move.
export async function checkAnswer(store, id, moveText, { evaluate, now = new Date() } = {}) {
  const p = store.puzzles[id];
  if (!p) return { error: `unknown exercise "${id}"` };
  const fen = p.current_fen ?? p.fen;
  const move = parseMove(fen, moveText);
  if (!move) return { error: `"${moveText}" is not a legal move here. Try again (e.g. Nf3, exd5, O-O or g1f3). This does not count as an attempt.` };

  const alreadyFailed = !!p.pending?.failed;
  const fail = (extra) => {
    if (!alreadyFailed) recordResult(store, id, false, now);
    p.pending = { failed: true };
    return { correct: false, counted_as_failed: !alreadyFailed, ...extra };
  };
  const finish = (extra) => {
    if (!alreadyFailed) recordResult(store, id, true, now);
    delete p.pending;
    p.step = 0;
    if (p.kind === "lichess") p.current_fen = p.fen;
    return { correct: true, first_try: !alreadyFailed, box: p.box, next_review: p.due, ...extra };
  };

  if (p.kind === "mine") {
    const exact = sameMove(move.san, p.best);
    let loss = 0;
    if (!exact) {
      const after = new Chess(fen);
      after.move(move.san);
      try { loss = p.best_win_pct - (await evaluate(after.fen(), p.turn, 12)); }
      catch { loss = Infinity; } // engine unavailable: only the exact move counts
    }
    if (exact || loss < ACCEPTABLE_LOSS) {
      return finish({
        move: move.san, exact_match: exact, engine_best: p.best, best_line: p.best_line,
        in_your_game: { played: p.played, punished_by: p.punished_by, winning_chances_lost: p.loss, game: p.game.url },
      });
    }
    return fail({ move: move.san, message: "That move does not hold up. Look again before asking for the solution." });
  }

  // Lichess puzzle: the solution is a forced line, solver moves at even indices.
  const expected = p.solution_uci[p.step];
  const after = new Chess(fen);
  after.move(move.san);
  if (uci(move) !== expected && !(after.isCheckmate() && (p.themes ?? []).some((t) => /^mateIn/.test(t)))) {
    return fail({ move: move.san, message: "Not the move. Look for the forcing idea." });
  }
  p.step++;
  if (p.step < p.solution_uci.length) {
    const reply = after.move(uciMove(p.solution_uci[p.step]));
    p.step++;
    p.current_fen = after.fen();
    if (p.step < p.solution_uci.length) {
      return { correct: true, solved: false, move: move.san, opponent_replied: reply.san, next: publicView(p, countDue(store, now)) };
    }
  }
  return finish({ solved: true, move: move.san, themes: p.themes, rating: p.rating, puzzle: p.game.url });
}

export function revealSolution(store, id, now = new Date()) {
  const p = store.puzzles[id];
  if (!p) return { error: `unknown exercise "${id}"` };
  if (!p.pending?.failed) recordResult(store, id, false, now);
  delete p.pending;
  const fen = p.current_fen ?? p.fen;
  let out;
  if (p.kind === "mine") {
    out = { best: p.best, best_line: p.best_line, in_your_game: { played: p.played, punished_by: p.punished_by, winning_chances_lost: p.loss, game: p.game.url } };
  } else {
    out = { solution: solutionSan(fen, p.solution_uci.slice(p.step ?? 0)), themes: p.themes, puzzle: p.game.url };
    p.step = 0;
    p.current_fen = p.fen;
  }
  return { revealed: true, counted_as_failed: true, ...out };
}
