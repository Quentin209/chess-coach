// Training sessions: build exercises, serve the next one, check answers, update the schedule.
import fs from "node:fs/promises";
import path from "node:path";
import { Chess } from "chess.js";
import { config } from "./config.mjs";
import { engine } from "./engine.mjs";
import { analyzeGame, whiteWin } from "./analyze.mjs";
import { aggregateMistakes } from "./stats.mjs";
import { addPuzzles, loadStore, saveStore, pickDue, recordResult, renderBoard } from "./training.mjs";
import { puzzlesFromAnalysis, sameMove, weaknessThemes, fetchLichessPuzzle } from "./puzzles.mjs";

// A move that costs less than this many winning-chance points is accepted as a good alternative.
export const ACCEPTABLE_LOSS = 10;
const ANALYSIS_VERSION = 2;

const uci = (m) => m.from + m.to + (m.promotion ?? "");
const uciMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const sideName = (fen) => (fen.split(" ")[1] === "w" ? "white" : "black");

// Parses a move typed by the user (SAN like "Nf3" or "exd5", or UCI like "g1f3") on a position.
export function parseMove(fen, text) {
  const t = String(text).trim();
  for (const attempt of [() => new Chess(fen).move(t), () => new Chess(fen).move(uciMove(t.toLowerCase()), { strict: false })]) {
    try { return attempt(); } catch {}
  }
  return null;
}

// Winning chances (0-100) of `color` after playing `fen`, evaluated with the local engine.
export async function engineEvaluate(fen, color, depth = 12) {
  const pos = new Chess(fen);
  const ev = await engine().analyse(fen, depth);
  const white = whiteWin(ev, pos);
  return color === "w" ? white : 100 - white;
}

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
    ...(p.kind === "mine" ? { from_your_game: { date: p.game.date, opening: p.game.opening, move: p.move_no, phase: p.phase } } : {}),
    box: p.box,
    attempts: p.attempts,
    puzzles_due_after_this: Math.max(0, dueLeft - 1),
  };
}

const countDue = (store, now) => Object.values(store.puzzles).filter((p) => new Date(p.due) <= now).length;

export async function cachedAnalyses() {
  const dir = path.join(config.dataDir, "analysis");
  const out = [];
  for (const f of await fs.readdir(dir).catch(() => [])) {
    if (!f.endsWith(".json")) continue;
    try {
      const a = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      if (a.version === ANALYSIS_VERSION) out.push({ file: f, analysis: a });
    } catch {}
  }
  return out;
}

// Turns every reviewed game not yet ingested into puzzles. Returns how many puzzles were added
// and whether the store changed (a reviewed game with no usable mistake still gets marked as ingested).
export async function ingestAnalyses(store, analyses, now = new Date()) {
  store.ingested ||= {};
  let added = 0, changed = false;
  for (const { file, analysis } of analyses) {
    if (store.ingested[file]) continue;
    added += addPuzzles(store, puzzlesFromAnalysis(analysis), now);
    store.ingested[file] = true;
    changed = true;
  }
  return { added, changed };
}

// Reviews the given games with Stockfish (cached reviews are reused) and builds exercises from the mistakes.
export async function buildExercises(games, depth) {
  const store = await loadStore();
  const reviewed = [];
  for (const g of games) reviewed.push(await analyzeGame(g, depth));
  const added = addPuzzles(store, reviewed.flatMap(puzzlesFromAnalysis));
  store.ingested ||= {};
  for (const a of reviewed) store.ingested[`${a.source || "chesscom"}-${a.id}.json`] = true;
  await saveStore(store);
  return { games_reviewed: reviewed.length, new_exercises: added, total_exercises: Object.keys(store.puzzles).length };
}

export async function nextExercise(filters = {}, now = new Date()) {
  const store = await loadStore();
  const { changed } = await ingestAnalyses(store, await cachedAnalyses(), now);
  const p = pickDue(store, filters, now);
  if (changed) await saveStore(store);
  if (!p) {
    const total = Object.keys(store.puzzles).length;
    return { exercise: null, message: total ? "Nothing is due right now. Come back later, or add more with build_exercises / fetch_lichess_puzzles." : "No exercises yet. Run build_exercises (from your own mistakes) or fetch_lichess_puzzles." };
  }
  return { exercise: publicView(p, countDue(store, now)) };
}

const solutionSan = (fen, ucis) => {
  const c = new Chess(fen);
  const out = [];
  for (const u of ucis) { try { out.push(c.move(uciMove(u)).san); } catch { break; } }
  return out;
};

export async function submitAnswer(id, moveText, { evaluate = engineEvaluate, now = new Date() } = {}) {
  const store = await loadStore();
  const p = store.puzzles[id];
  if (!p) return { error: `unknown exercise "${id}"` };
  const fen = p.current_fen ?? p.fen;
  const move = parseMove(fen, moveText);
  if (!move) return { error: `"${moveText}" is not a legal move here. Try again (e.g. Nf3, exd5, O-O or g1f3). This does not count as an attempt.` };

  const alreadyFailed = !!p.pending?.failed;
  const fail = async (extra) => {
    if (!alreadyFailed) recordResult(store, id, false, now);
    p.pending = { failed: true };
    await saveStore(store);
    return { correct: false, counted_as_failed: !alreadyFailed, ...extra };
  };
  const finish = async (extra) => {
    if (!alreadyFailed) recordResult(store, id, true, now);
    delete p.pending;
    p.step = 0;
    if (p.kind === "lichess") p.current_fen = p.fen;
    await saveStore(store);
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
      await saveStore(store);
      return { correct: true, solved: false, move: move.san, opponent_replied: reply.san, next: publicView(p, countDue(store, now)) };
    }
  }
  return finish({ solved: true, move: move.san, themes: p.themes, rating: p.rating, puzzle: p.game.url });
}

export async function revealExercise(id, now = new Date()) {
  const store = await loadStore();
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
  await saveStore(store);
  return { revealed: true, counted_as_failed: true, ...out };
}

// Fetches Lichess puzzles matching your weaknesses (or a chosen theme) into the store.
export async function fetchLichessPuzzles({ theme, count = 5, difficulty = "easier" } = {}, { fetchOne = fetchLichessPuzzle, pause = 250 } = {}) {
  const store = await loadStore();
  let themes = theme ? [theme] : weaknessThemes(await weaknessAggregate());
  const added = [];
  const seen = new Set(Object.keys(store.puzzles));
  for (let attempt = 0; added.length < count && attempt < count * 4; attempt++) {
    const t = themes[attempt % themes.length];
    const p = await fetchOne({ theme: t, difficulty });
    if (p && !seen.has(p.id)) { seen.add(p.id); added.push(p); }
    if (pause) await new Promise((r) => setTimeout(r, pause));
  }
  addPuzzles(store, added);
  await saveStore(store);
  return { new_puzzles: added.length, themes, difficulty, ratings: added.map((p) => p.rating), total_exercises: Object.keys(store.puzzles).length };
}

export async function weaknessAggregate() {
  const analyses = (await cachedAnalyses()).map((x) => x.analysis);
  return analyses.length ? aggregateMistakes(analyses) : null;
}
