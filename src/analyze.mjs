// Move-by-move Stockfish review of one game, cached on disk.
import fs from "node:fs/promises";
import path from "node:path";
import { Chess } from "chess.js";
import { config } from "./config.mjs";
import { engine } from "./engine.mjs";

// A move is classified by how many points of winning chance (0-100) it costs the player who made it.
export const THRESHOLDS = { inaccuracy: 10, mistake: 20, blunder: 30 };
const ANALYSIS_VERSION = 2;

// Lichess's centipawn -> win% model, and its per-move accuracy formula.
export const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
export const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

export function classify(loss) {
  if (loss >= THRESHOLDS.blunder) return "blunder";
  if (loss >= THRESHOLDS.mistake) return "mistake";
  if (loss >= THRESHOLDS.inaccuracy) return "inaccuracy";
  return null;
}

// White's winning chances in a position, given the engine eval of it.
export function whiteWin(ev, chess) {
  if (chess.isCheckmate()) return chess.turn() === "w" ? 0 : 100;
  if (chess.isDraw()) return 50;
  if (ev.mate != null) return ev.mate > 0 ? 100 : 0;
  return winPct(Math.max(-2000, Math.min(2000, ev.cp ?? 0)));
}

const PIECE_VALUE = { q: 9, r: 5, b: 3, n: 3 };

// Endgame once non-pawn material (both sides) is 22 or less; opening up to move 12.
export function phaseOf(chess, fullmove) {
  let material = 0;
  for (const row of chess.board()) for (const sq of row) if (sq && PIECE_VALUE[sq.type]) material += PIECE_VALUE[sq.type];
  if (material <= 22) return "endgame";
  if (fullmove <= 12) return "opening";
  return "middlegame";
}

export const parseClock = (s) => {
  const [h, m, sec] = s.split(":").map(Number);
  return h * 3600 + m * 60 + sec;
};

// "600" -> {base: 600, inc: 0}; "180+2" -> {base: 180, inc: 2}; daily ("1/86400") or null -> null.
export function parseTimeControl(tc) {
  if (!tc || tc.includes("/")) return null;
  const [base, inc] = tc.split("+").map(Number);
  return Number.isFinite(base) ? { base, inc: inc || 0 } : null;
}

const uciMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export function uciToSan(fen, uci) {
  if (!uci) return null;
  try { return new Chess(fen).move(uciMove(uci)).san; } catch { return uci; }
}

export function pvToSan(fen, pv) {
  const c = new Chess(fen);
  const san = [];
  for (const u of pv) {
    try { san.push(c.move(uciMove(u)).san); } catch { break; }
  }
  return san.join(" ");
}

function evalString(ev, chess) {
  if (chess.isCheckmate()) return "mate";
  if (ev.mate != null) return `#${ev.mate}`;
  return ((ev.cp ?? 0) / 100).toFixed(1);
}

const cacheFile = (game) => path.join(config.dataDir, "analysis", `${game.source || "chesscom"}-${game.id}.json`);

// Pure part of the review: turns positions + engine evals into classified moves.
// Kept separate from Stockfish so it can be unit-tested.
export function reviewMoves(game, history, fens, evals) {
  const clocks = [...game.pgn.matchAll(/\[%clk ([\d:.]+)\]/g)].map((m) => parseClock(m[1]));
  const tc = parseTimeControl(game.time_control);
  const myColor = game.color === "white" ? "w" : "b";
  const moves = history.map((mv, i) => {
    const before = evals[i], after = evals[i + 1];
    const pov = (w) => (mv.color === "w" ? w : 100 - w);
    const loss = Math.max(0, pov(before.ww) - pov(after.ww));
    const fullmove = Math.floor(i / 2) + 1;
    const clock = clocks[i] ?? null;
    const prevOwnClock = i >= 2 ? clocks[i - 2] : tc?.base ?? null;
    return {
      ply: i + 1,
      move_no: `${fullmove}${mv.color === "w" ? "." : "..."}`,
      side: mv.color === myColor ? "me" : "opp",
      played: mv.san,
      best: uciToSan(fens[i], before.best),
      best_line: before.pv?.length ? pvToSan(fens[i], before.pv) : null,
      eval_before: before.str,
      eval_after: after.str,
      win_before: +pov(before.ww).toFixed(1),
      win_after: +pov(after.ww).toFixed(1),
      loss: +loss.toFixed(1),
      accuracy: +moveAccuracy(loss).toFixed(1),
      class: classify(loss),
      phase: phaseOf(new Chess(fens[i]), fullmove),
      clock,
      time_spent: clock != null && prevOwnClock != null && tc ? Math.max(0, +(prevOwnClock - clock + tc.inc).toFixed(1)) : null,
      time_pressure: clock != null && tc ? clock < Math.max(20, 0.15 * tc.base) : false,
      // The opponent's best reply after the move: the threat or tactic the move allowed.
      opp_best_reply: uciToSan(fens[i + 1], after.best),
      fen: fens[i],
    };
  });

  const sideSummary = (side) => {
    const ms = moves.filter((m) => m.side === side);
    const count = (c) => ms.filter((m) => m.class === c).length;
    return {
      accuracy: ms.length ? +(ms.reduce((a, m) => a + m.accuracy, 0) / ms.length).toFixed(1) : null,
      inaccuracies: count("inaccuracy"),
      mistakes: count("mistake"),
      blunders: count("blunder"),
    };
  };

  // Decisive mistake: my first error that drops me under 25% with no recovery above 50% afterwards.
  let decisive = null;
  if (game.result !== "win") {
    const mine = (x) => (x.side === "me" ? x.win_after : 100 - x.win_after);
    for (const m of moves) {
      if (m.side !== "me" || !m.class || m.win_after >= 25) continue;
      if (moves.every((x) => x.ply <= m.ply || mine(x) <= 50)) { decisive = m.ply; break; }
    }
  }

  return { moves, me: sideSummary("me"), opp: sideSummary("opp"), decisive_ply: decisive };
}

export async function analyzeGame(game, depth = config.depth.game) {
  const file = cacheFile(game);
  try {
    const cached = JSON.parse(await fs.readFile(file, "utf8"));
    if (cached.version === ANALYSIS_VERSION && cached.depth >= depth) return cached;
  } catch {}

  const parsed = new Chess();
  parsed.loadPgn(game.pgn);
  const history = parsed.history({ verbose: true });
  const board = new Chess();
  const fens = [board.fen()];
  for (const mv of history) { board.move(mv.san); fens.push(board.fen()); }

  const eng = engine();
  const evals = [];
  for (const fen of fens) {
    const ev = await eng.analyse(fen, depth);
    const pos = new Chess(fen);
    evals.push({ ...ev, ww: whiteWin(ev, pos), str: evalString(ev, pos) });
  }

  const out = {
    version: ANALYSIS_VERSION,
    id: game.id, source: game.source, url: game.url, depth, date: game.date, color: game.color,
    result: game.result, termination: game.termination, opening: game.opening, time_control: game.time_control,
    ...reviewMoves(game, history, fens, evals),
    eval_curve: evals.map((e) => e.str),
  };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(out));
  return out;
}

// Compact view for the LLM: my errors only (and the opponent's on request).
export function compactAnalysis(a, { includeOpponent = false } = {}) {
  const pick = (m) => ({
    move: `${m.move_no} ${m.played}`, best: m.best, best_line: m.best_line, class: m.class,
    eval: `${m.eval_before} → ${m.eval_after}`, win_pct: `${m.win_before} → ${m.win_after}`,
    phase: m.phase, clock_s: m.clock, time_spent_s: m.time_spent, time_pressure: m.time_pressure,
    punished_by: m.opp_best_reply, fen: m.fen, decisive: m.ply === a.decisive_ply || undefined,
  });
  return {
    id: a.id, source: a.source, url: a.url, date: a.date, color: a.color, result: a.result, termination: a.termination,
    opening: a.opening, time_control: a.time_control, engine_depth: a.depth,
    me: a.me, opp: a.opp,
    my_errors: a.moves.filter((m) => m.side === "me" && m.class).map(pick),
    opp_errors: includeOpponent ? a.moves.filter((m) => m.side === "opp" && m.class).map(pick) : undefined,
    eval_every_5_moves: a.eval_curve.filter((_, i) => i % 10 === 0),
  };
}
