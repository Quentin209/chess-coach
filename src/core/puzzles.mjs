// Puzzle sources: your own mistakes (from Stockfish reviews) and the public Lichess puzzle API.
import { Chess } from "chess.js";
import { fetchWithRetry } from "./sources/common.mjs";

const isCapture = (san) => /x/.test(san || "");
const isCheck = (san) => /[+#]/.test(san || "");
const stripSuffix = (san) => (san || "").replace(/[+#!?]+$/, "");
export const sameMove = (a, b) => stripSuffix(a) === stripSuffix(b);

// What kind of mistake this was, so the training can be targeted and measured per kind.
export function mistakeTags(m) {
  const tags = [m.phase];
  if (isCapture(m.opp_best_reply)) tags.push("hanging-piece");
  if (isCheck(m.best) && !isCheck(m.played)) tags.push("missed-check");
  if (isCapture(m.best) && !isCapture(m.played)) tags.push("missed-capture");
  if (m.win_before >= 80) tags.push("thrown-win");
  if (m.time_pressure) tags.push("time-pressure");
  return tags;
}

// Positions where you went wrong and the engine knows better: one puzzle per mistake or blunder.
// Positions that were already lost (< 25% winning chances) teach nothing and are skipped.
export function puzzlesFromAnalysis(a) {
  return a.moves
    .filter((m) => m.side === "me" && (m.class === "mistake" || m.class === "blunder") && m.best && m.win_before >= 25 && !sameMove(m.best, m.played))
    .map((m) => ({
      id: `mine-${a.source || "chesscom"}-${a.id}-${m.ply}`,
      kind: "mine",
      fen: m.fen,
      turn: m.fen.split(" ")[1],
      best: m.best,
      best_line: m.best_line,
      best_win_pct: m.win_before,
      played: m.played,
      punished_by: m.opp_best_reply,
      loss: m.loss,
      phase: m.phase,
      tags: mistakeTags(m),
      move_no: m.move_no,
      game: { url: a.url, date: a.date, opening: a.opening, result: a.result },
    }));
}

// Lichess puzzle themes to practise, chosen from the aggregated mistake patterns.
export function weaknessThemes(agg) {
  if (!agg || !agg.games) return ["hangingPiece", "fork", "mateIn1"];
  const themes = [];
  const t = agg.blunder_types;
  const blunders = Object.values(agg.blunders_by_phase || {}).reduce((s, n) => s + n, 0) || 1;
  if (t.reply_wins_material / blunders >= 0.3) themes.push("hangingPiece");
  if (t.missed_capture) themes.push("capturingDefender");
  if (t.missed_check) themes.push("mateIn2");
  if (agg.thrown_wins >= 2) themes.push("advantage");
  const rate = agg.error_rate_by_phase_pct || {};
  const worst = Object.entries(rate).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (worst === "endgame") themes.push("endgame");
  if (worst === "opening") themes.push("opening");
  if (worst === "middlegame") themes.push("middlegame");
  return themes.length ? [...new Set(themes)] : ["hangingPiece", "fork", "mateIn1"];
}

// Replays a Lichess puzzle game and returns the position the solver starts from, or null.
// The first solution move belongs to the solver and must be legal there.
export function lichessStartFen(pgn, solution) {
  const chess = new Chess();
  const moves = pgn.trim().split(/\s+/).filter((t) => !/^\d+\.+$/.test(t));
  const fens = [chess.fen()];
  for (const san of moves) {
    try { chess.move(san); } catch { return null; }
    fens.push(chess.fen());
  }
  for (const fen of [fens.at(-1), fens.at(-2)]) {
    if (!fen) continue;
    try {
      const c = new Chess(fen);
      c.move({ from: solution[0].slice(0, 2), to: solution[0].slice(2, 4), promotion: solution[0][4] });
      return fen;
    } catch {}
  }
  return null;
}

export function normalizeLichessPuzzle(data) {
  const { puzzle: p, game: g } = data;
  const fen = lichessStartFen(g.pgn, p.solution);
  if (!fen) return null;
  return {
    id: `lichess-${p.id}`,
    kind: "lichess",
    fen,
    turn: fen.split(" ")[1],
    solution_uci: p.solution,
    rating: p.rating,
    themes: p.themes,
    tags: p.themes,
    current_fen: fen,
    step: 0,
    game: { url: `https://lichess.org/training/${p.id}` },
  };
}

export const DIFFICULTIES = ["easiest", "easier", "normal", "harder", "hardest"];

export async function fetchLichessPuzzle({ theme, difficulty = "easier" } = {}) {
  const params = new URLSearchParams();
  if (theme) params.set("angle", theme);
  if (difficulty) params.set("difficulty", difficulty);
  const res = await fetchWithRetry(`https://lichess.org/api/puzzle/next?${params}`);
  return normalizeLichessPuzzle(await res.json());
}
