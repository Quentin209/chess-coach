// Analyse Stockfish d'une partie + agrégats statistiques pour le coaching.
import fs from "node:fs/promises";
import path from "node:path";
import { Chess } from "chess.js";
import { DATA } from "./chesscom.mjs";
import { config } from "./config.mjs";
import { engine } from "./engine.mjs";

// Seuils de perte de "chances de gain" (en points de %, du point de vue du joueur qui joue).
export const THRESHOLDS = { inaccuracy: 10, mistake: 20, blunder: 30 };

const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const moveAccuracy = (loss) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
const PIECE = { q: 9, r: 5, b: 3, n: 3 };

function whiteWin(ev, chess) {
  if (chess.isCheckmate()) return chess.turn() === "w" ? 0 : 100;
  if (chess.isDraw() || chess.isStalemate()) return 50;
  if (ev.mate != null) return ev.mate > 0 ? 100 : 0;
  return winPct(Math.max(-2000, Math.min(2000, ev.cp ?? 0)));
}

function phaseOf(chess, fullmove) {
  let mat = 0;
  for (const row of chess.board()) for (const sq of row) if (sq && PIECE[sq.type]) mat += PIECE[sq.type];
  if (mat <= 22) return "finale";
  if (fullmove <= 12) return "ouverture";
  return "milieu";
}

const parseClock = (s) => {
  const [h, m, sec] = s.split(":").map(Number);
  return h * 3600 + m * 60 + sec;
};

function parseTimeControl(tc) {
  if (!tc || tc.includes("/")) return null; // parties en jours
  const [base, inc] = tc.split("+").map(Number);
  return { base, inc: inc || 0 };
}

function uciToSan(fen, uci) {
  if (!uci) return null;
  try {
    const c = new Chess(fen);
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch { return uci; }
}

function evalStr(ev, chess) {
  if (chess.isCheckmate()) return "mat";
  if (ev.mate != null) return `#${ev.mate}`;
  return ((ev.cp ?? 0) / 100).toFixed(1);
}

const cacheFile = (id) => path.join(DATA, "analysis", `${id}.json`);

export async function analyzeGame(game, depth = config.depth.game) {
  try {
    const cached = JSON.parse(await fs.readFile(cacheFile(game.id), "utf8"));
    if (cached.depth >= depth) return cached;
  } catch {}

  const src = new Chess();
  src.loadPgn(game.pgn);
  const history = src.history({ verbose: true });
  const clocks = [...game.pgn.matchAll(/\[%clk ([\d:.]+)\]/g)].map((m) => parseClock(m[1]));
  const tc = parseTimeControl(game.time_control);

  const board = new Chess();
  const fens = [board.fen()];
  for (const mv of history) { board.move(mv.san); fens.push(board.fen()); }

  const eng = engine();
  const evals = [];
  for (const fen of fens) {
    const ev = await eng.analyse(fen, depth);
    const c = new Chess(fen);
    evals.push({ ...ev, ww: whiteWin(ev, c), str: evalStr(ev, c) });
  }

  const moves = [];
  const myColor = game.color === "white" ? "w" : "b";
  for (let i = 0; i < history.length; i++) {
    const mv = history[i];
    const before = evals[i], after = evals[i + 1];
    const mover = mv.color;
    const pov = (w) => (mover === "w" ? w : 100 - w);
    const loss = Math.max(0, pov(before.ww) - pov(after.ww));
    const cls = loss >= THRESHOLDS.blunder ? "blunder" : loss >= THRESHOLDS.mistake ? "mistake" : loss >= THRESHOLDS.inaccuracy ? "inaccuracy" : null;
    const fullmove = Math.floor(i / 2) + 1;
    const clk = clocks[i] ?? null;
    const prevOwn = i >= 2 ? clocks[i - 2] : tc?.base ?? null;
    const spent = clk != null && prevOwn != null && tc ? Math.max(0, +(prevOwn - clk + tc.inc).toFixed(1)) : null;
    const pressure = clk != null && tc ? clk < Math.max(20, 0.15 * tc.base) : false;
    const pos = new Chess(fens[i]);
    moves.push({
      ply: i + 1,
      move_no: `${fullmove}${mover === "w" ? "." : "..."}`,
      side: mover === myColor ? "me" : "opp",
      played: mv.san,
      best: uciToSan(fens[i], before.best),
      eval_before: before.str,
      eval_after: after.str,
      win_before: +pov(before.ww).toFixed(1),
      win_after: +pov(after.ww).toFixed(1),
      loss: +loss.toFixed(1),
      accuracy: +moveAccuracy(loss).toFixed(1),
      class: cls,
      phase: phaseOf(pos, fullmove),
      clock: clk,
      time_spent: spent,
      time_pressure: pressure,
      captured: mv.captured ?? null,
      // meilleure réponse adverse après le coup joué = la menace/tactique que le coup a permise
      opp_best_reply: uciToSan(fens[i + 1], after.best),
      best_line: before.pv.length ? pvToSan(fens[i], before.pv) : null,
      fen: fens[i],
    });
  }

  const side = (s) => {
    const ms = moves.filter((m) => m.side === s);
    const count = (c) => ms.filter((m) => m.class === c).length;
    return {
      accuracy: ms.length ? +(ms.reduce((a, m) => a + m.accuracy, 0) / ms.length).toFixed(1) : null,
      inaccuracies: count("inaccuracy"),
      mistakes: count("mistake"),
      blunders: count("blunder"),
    };
  };

  // Tournant décisif : premier de mes coups après lequel je passe sous 25 % sans jamais repasser au-dessus de 50 %.
  let decisive = null;
  if (game.result !== "win") {
    for (const m of moves) {
      if (m.side !== "me" || !m.class) continue;
      const rest = moves.filter((x) => x.ply > m.ply);
      if (m.win_after < 25 && rest.every((x) => (x.side === "me" ? x.win_after : 100 - x.win_after) <= 50)) { decisive = m.ply; break; }
    }
  }

  const out = {
    id: game.id, url: game.url, depth, date: game.date, color: game.color, result: game.result,
    termination: game.termination, opening: game.opening, time_control: game.time_control,
    me: side("me"), opp: side("opp"), decisive_ply: decisive,
    eval_curve: evals.map((e) => e.str),
    moves,
  };
  await fs.mkdir(path.dirname(cacheFile(game.id)), { recursive: true });
  await fs.writeFile(cacheFile(game.id), JSON.stringify(out));
  return out;
}

function pvToSan(fen, pv) {
  const c = new Chess(fen);
  const san = [];
  for (const u of pv) {
    try { san.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  return san.join(" ");
}

// Vue compacte pour le LLM : seulement mes erreurs (et celles de l'adversaire si demandé).
export function compactAnalysis(a, { includeOpp = false } = {}) {
  const pick = (m) => ({
    move: `${m.move_no} ${m.played}`, best: m.best, best_line: m.best_line, class: m.class,
    eval: `${m.eval_before} → ${m.eval_after}`, win_pct: `${m.win_before} → ${m.win_after}`,
    phase: m.phase, clock_s: m.clock, time_spent_s: m.time_spent, time_pressure: m.time_pressure,
    punished_by: m.opp_best_reply, fen: m.fen, decisive: m.ply === a.decisive_ply || undefined,
  });
  return {
    id: a.id, url: a.url, date: a.date, color: a.color, result: a.result, termination: a.termination,
    opening: a.opening, time_control: a.time_control, engine_depth: a.depth,
    me: a.me, opp: a.opp,
    my_errors: a.moves.filter((m) => m.side === "me" && m.class).map(pick),
    opp_errors: includeOpp ? a.moves.filter((m) => m.side === "opp" && m.class).map(pick) : undefined,
    eval_every_5_moves: a.eval_curve.filter((_, i) => i % 10 === 0),
  };
}

// Agrégat sur plusieurs parties analysées.
export function aggregateMistakes(analyses) {
  const mine = analyses.flatMap((a) => a.moves.filter((m) => m.side === "me").map((m) => ({ ...m, game: a })));
  const errs = mine.filter((m) => m.class);
  const by = (key, list = errs) => list.reduce((acc, m) => { const k = key(m); acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  const movesByPhase = by((m) => m.phase, mine);
  const blunders = errs.filter((m) => m.class === "blunder");
  const rate = (sub, all) => (all ? +(100 * sub / all).toFixed(1) : null);
  const pressureMoves = mine.filter((m) => m.time_pressure);
  const calmMoves = mine.filter((m) => !m.time_pressure);
  const decisive = analyses.filter((a) => a.decisive_ply).map((a) => a.moves.find((m) => m.ply === a.decisive_ply));
  const fast = mine.filter((m) => m.time_spent != null && m.time_spent < 3);
  const slow = mine.filter((m) => m.time_spent != null && m.time_spent >= 3);
  const acc = (list) => (list.length ? +(list.reduce((s, m) => s + m.accuracy, 0) / list.length).toFixed(1) : null);
  return {
    games: analyses.length,
    record: by((a) => a.result, analyses),
    avg_accuracy: { all: acc(mine), wins: acc(mine.filter((m) => m.game.result === "win")), losses: acc(mine.filter((m) => m.game.result === "loss")) },
    per_game: {
      inaccuracies: +(errs.filter((m) => m.class === "inaccuracy").length / analyses.length).toFixed(2),
      mistakes: +(errs.filter((m) => m.class === "mistake").length / analyses.length).toFixed(2),
      blunders: +(blunders.length / analyses.length).toFixed(2),
    },
    error_rate_by_phase_pct: Object.fromEntries(Object.entries(movesByPhase).map(([p, n]) => [p, rate(errs.filter((m) => m.phase === p).length, n)])),
    blunders_by_phase: by((m) => m.phase, blunders),
    time: {
      error_rate_under_pressure_pct: rate(pressureMoves.filter((m) => m.class).length, pressureMoves.length),
      error_rate_calm_pct: rate(calmMoves.filter((m) => m.class).length, calmMoves.length),
      error_rate_moves_under_3s_pct: rate(fast.filter((m) => m.class).length, fast.length),
      error_rate_moves_3s_plus_pct: rate(slow.filter((m) => m.class).length, slow.length),
      share_of_moves_under_pressure_pct: rate(pressureMoves.length, mine.length),
    },
    blunder_type: {
      lost_material_to_reply_capture: blunders.filter((m) => /x/.test(m.opp_best_reply || "")).length,
      allowed_check_or_mate: blunders.filter((m) => /[+#]/.test(m.opp_best_reply || "")).length,
      missed_capture: blunders.filter((m) => /x/.test(m.best || "") && !/x/.test(m.played)).length,
      missed_check: blunders.filter((m) => /\+|#/.test(m.best || "") && !/\+|#/.test(m.played)).length,
    },
    decisive_mistakes: decisive.filter(Boolean).map((m) => ({
      game: m.game?.url, move: `${m.move_no} ${m.played}`, best: m.best, phase: m.phase, clock_s: m.clock, punished_by: m.opp_best_reply, fen: m.fen,
    })),
    costliest_errors: [...errs].sort((a, b) => b.loss - a.loss).slice(0, 12).map((m) => ({
      game: m.game.url, opening: m.game.opening, move: `${m.move_no} ${m.played}`, best: m.best, best_line: m.best_line,
      win_pct: `${m.win_before} → ${m.win_after}`, phase: m.phase, clock_s: m.clock, time_spent_s: m.time_spent, punished_by: m.opp_best_reply, fen: m.fen,
    })),
  };
}

// Statistiques sans moteur : résultats, ouvertures, fins de partie, tilt, horaires.
export function computeStats(games) {
  const score = (gs) => (gs.length ? +(100 * gs.reduce((s, g) => s + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0) / gs.length).toFixed(1) : null);
  const wdl = (gs) => ({ n: gs.length, w: gs.filter((g) => g.result === "win").length, d: gs.filter((g) => g.result === "draw").length, l: gs.filter((g) => g.result === "loss").length, score_pct: score(gs) });
  const group = (gs, key) => gs.reduce((acc, g) => { const k = key(g) ?? "?"; (acc[k] ||= []).push(g); return acc; }, {});
  const mapG = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]));
  const count = (gs, key) => mapG(group(gs, key), (v) => v.length);

  const chrono = [...games].sort((a, b) => a.end_time - b.end_time);
  const afterLoss = [], afterWin = [];
  const sessionPos = { "1-3": [], "4-6": [], "7+": [] };
  let sessionIdx = 0;
  for (let i = 0; i < chrono.length; i++) {
    const prev = chrono[i - 1];
    const sameSession = prev && chrono[i].end_time - prev.end_time < 45 * 60;
    sessionIdx = sameSession ? sessionIdx + 1 : 1;
    sessionPos[sessionIdx <= 3 ? "1-3" : sessionIdx <= 6 ? "4-6" : "7+"].push(chrono[i]);
    if (sameSession && prev.result === "loss") afterLoss.push(chrono[i]);
    if (sameSession && prev.result === "win") afterWin.push(chrono[i]);
  }

  const byTC = group(games, (g) => g.time_class);
  const ratingTrend = mapG(byTC, (gs) => {
    const s = [...gs].sort((a, b) => a.end_time - b.end_time);
    return { first: s[0].my_rating, last: s.at(-1).my_rating, peak: Math.max(...s.map((g) => g.my_rating)), low: Math.min(...s.map((g) => g.my_rating)) };
  });

  const openings = Object.entries(group(games, (g) => `${g.color} | ${(g.opening || "?").split(" ").slice(0, 5).join(" ")}`))
    .filter(([, v]) => v.length >= 3).map(([k, v]) => ({ opening: k, ...wdl(v) })).sort((a, b) => b.n - a.n).slice(0, 25);

  const diffBucket = (g) => { const d = g.opp_rating - g.my_rating; return d < -100 ? "adv. <-100" : d < -25 ? "adv. -100..-25" : d <= 25 ? "±25" : d <= 100 ? "adv. +25..+100" : "adv. >+100"; };
  const hourBucket = (g) => { const h = new Date(g.end_time * 1000).getHours(); return h < 6 ? "00-06h" : h < 12 ? "06-12h" : h < 18 ? "12-18h" : "18-24h"; };
  const lengthBucket = (g) => { const m = Math.ceil(g.moves / 2); return m <= 20 ? "≤20 coups" : m <= 40 ? "21-40" : m <= 60 ? "41-60" : "60+"; };
  const accs = (gs) => { const a = gs.map((g) => g.my_accuracy).filter((x) => x != null); return a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(1) : null; };

  return {
    total: wdl(games),
    period: { from: chrono[0]?.date, to: chrono.at(-1)?.date },
    by_time_class: mapG(byTC, wdl),
    rating_trend: ratingTrend,
    by_color: mapG(group(games, (g) => g.color), wdl),
    how_i_lose: count(games.filter((g) => g.result === "loss"), (g) => g.termination),
    how_i_win: count(games.filter((g) => g.result === "win"), (g) => g.termination),
    by_rating_diff: mapG(group(games, diffBucket), wdl),
    by_game_length: mapG(group(games, lengthBucket), wdl),
    by_hour: mapG(group(games, hourBucket), wdl),
    tilt: { after_loss_same_session: wdl(afterLoss), after_win_same_session: wdl(afterWin), by_game_number_in_session: mapG(sessionPos, wdl) },
    chesscom_accuracy: { wins: accs(games.filter((g) => g.result === "win")), losses: accs(games.filter((g) => g.result === "loss")), games_with_accuracy: games.filter((g) => g.my_accuracy != null).length },
    openings_min3_games: openings,
  };
}
