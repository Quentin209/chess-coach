// Aggregates for coaching: engine-free stats over games, and mistake patterns over analyses.

const pct = (part, whole) => (whole ? +((100 * part) / whole).toFixed(1) : null);
const avg = (xs) => (xs.length ? +(xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1) : null);
const groupBy = (items, key) => items.reduce((acc, it) => { const k = key(it) ?? "unknown"; (acc[k] ||= []).push(it); return acc; }, {});
const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]));
const countBy = (items, key) => mapValues(groupBy(items, key), (v) => v.length);

export function record(games) {
  const w = games.filter((g) => g.result === "win").length;
  const d = games.filter((g) => g.result === "draw").length;
  return { n: games.length, w, d, l: games.length - w - d, score_pct: pct(w + d / 2, games.length) };
}

// A new session starts after this long without a game.
export const SESSION_GAP_SECONDS = 45 * 60;

// Results of the game played right after a loss / a win, within the same session,
// and by position of the game in the session (fatigue).
export function tilt(games) {
  const chrono = [...games].sort((a, b) => a.end_time - b.end_time);
  const afterLoss = [], afterWin = [];
  const byIndex = { "1-3": [], "4-6": [], "7+": [] };
  let index = 0;
  chrono.forEach((g, i) => {
    const prev = chrono[i - 1];
    const sameSession = prev && g.end_time - prev.end_time < SESSION_GAP_SECONDS;
    index = sameSession ? index + 1 : 1;
    byIndex[index <= 3 ? "1-3" : index <= 6 ? "4-6" : "7+"].push(g);
    if (sameSession && prev.result === "loss") afterLoss.push(g);
    if (sameSession && prev.result === "win") afterWin.push(g);
  });
  return {
    after_loss_same_session: record(afterLoss),
    after_win_same_session: record(afterWin),
    by_game_number_in_session: mapValues(byIndex, record),
  };
}

export function computeStats(games) {
  if (!games.length) return { total: record(games), note: "no games match these filters" };
  const chrono = [...games].sort((a, b) => a.end_time - b.end_time);
  const multiSource = new Set(games.map((g) => g.source)).size > 1;
  // Ratings from different platforms are not comparable, so trends are split by platform.
  const poolKey = (g) => (multiSource ? `${g.source} ${g.time_class}` : g.time_class);

  const ratingTrend = mapValues(groupBy(chrono, poolKey), (gs) => {
    const r = gs.map((g) => g.my_rating).filter((x) => x != null);
    return r.length ? { first: r[0], last: r.at(-1), peak: Math.max(...r), low: Math.min(...r) } : null;
  });

  const ratingGap = (g) => {
    if (g.my_rating == null || g.opp_rating == null) return "unknown";
    const d = g.opp_rating - g.my_rating;
    return d < -100 ? "opp <-100" : d < -25 ? "opp -100..-25" : d <= 25 ? "±25" : d <= 100 ? "opp +25..+100" : "opp >+100";
  };
  const hour = (g) => { const h = new Date(g.end_time * 1000).getHours(); return h < 6 ? "00-06h" : h < 12 ? "06-12h" : h < 18 ? "12-18h" : "18-24h"; };
  const length = (g) => { const m = Math.ceil(g.moves / 2); return m <= 20 ? "≤20 moves" : m <= 40 ? "21-40" : m <= 60 ? "41-60" : "60+"; };
  const accuracy = (gs) => avg(gs.map((g) => g.my_accuracy).filter((x) => x != null));

  const openings = Object.entries(groupBy(games, (g) => `${g.color} | ${(g.opening || "?").split(/[:\s]+/).slice(0, 5).join(" ")}`))
    .filter(([, v]) => v.length >= 3)
    .map(([k, v]) => ({ opening: k, ...record(v) }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 25);

  return {
    total: record(games),
    period: { from: chrono[0].date, to: chrono.at(-1).date },
    by_platform: multiSource ? mapValues(groupBy(games, (g) => g.source), record) : undefined,
    by_time_class: mapValues(groupBy(games, (g) => g.time_class), record),
    rating_trend: ratingTrend,
    by_color: mapValues(groupBy(games, (g) => g.color), record),
    how_i_lose: countBy(games.filter((g) => g.result === "loss"), (g) => g.termination),
    how_i_win: countBy(games.filter((g) => g.result === "win"), (g) => g.termination),
    by_rating_gap: mapValues(groupBy(games, ratingGap), record),
    by_game_length: mapValues(groupBy(games, length), record),
    by_hour: mapValues(groupBy(games, hour), record),
    tilt: tilt(games),
    platform_accuracy: {
      wins: accuracy(games.filter((g) => g.result === "win")),
      losses: accuracy(games.filter((g) => g.result === "loss")),
      games_with_accuracy: games.filter((g) => g.my_accuracy != null).length,
    },
    openings_min3_games: openings,
  };
}

const isCapture = (san) => /x/.test(san || "");
const isCheck = (san) => /[+#]/.test(san || "");

export function aggregateMistakes(analyses) {
  const mine = analyses.flatMap((a) => a.moves.filter((m) => m.side === "me").map((m) => ({ ...m, game: a })));
  const errors = mine.filter((m) => m.class);
  const blunders = errors.filter((m) => m.class === "blunder");
  const errorRate = (moves) => pct(moves.filter((m) => m.class).length, moves.length);
  const timed = mine.filter((m) => m.time_spent != null);
  const perGame = (cls) => +(errors.filter((m) => m.class === cls).length / analyses.length).toFixed(2);
  const position = (m) => ({
    game: m.game.url, opening: m.game.opening, move: `${m.move_no} ${m.played}`, best: m.best, best_line: m.best_line,
    win_pct: `${m.win_before} → ${m.win_after}`, phase: m.phase, clock_s: m.clock, time_spent_s: m.time_spent,
    punished_by: m.opp_best_reply, fen: m.fen,
  });

  return {
    games: analyses.length,
    record: record(analyses),
    avg_accuracy: {
      all: avg(mine.map((m) => m.accuracy)),
      wins: avg(mine.filter((m) => m.game.result === "win").map((m) => m.accuracy)),
      losses: avg(mine.filter((m) => m.game.result === "loss").map((m) => m.accuracy)),
    },
    per_game: { inaccuracies: perGame("inaccuracy"), mistakes: perGame("mistake"), blunders: perGame("blunder") },
    error_rate_by_phase_pct: mapValues(groupBy(mine, (m) => m.phase), errorRate),
    blunders_by_phase: countBy(blunders, (m) => m.phase),
    time: {
      share_of_moves_under_pressure_pct: pct(mine.filter((m) => m.time_pressure).length, mine.length),
      error_rate_under_pressure_pct: errorRate(mine.filter((m) => m.time_pressure)),
      error_rate_calm_pct: errorRate(mine.filter((m) => !m.time_pressure)),
      error_rate_moves_under_3s_pct: errorRate(timed.filter((m) => m.time_spent < 3)),
      error_rate_moves_3s_plus_pct: errorRate(timed.filter((m) => m.time_spent >= 3)),
    },
    blunder_types: {
      reply_wins_material: blunders.filter((m) => isCapture(m.opp_best_reply)).length,
      reply_is_check_or_mate: blunders.filter((m) => isCheck(m.opp_best_reply)).length,
      missed_capture: blunders.filter((m) => isCapture(m.best) && !isCapture(m.played)).length,
      missed_check: blunders.filter((m) => isCheck(m.best) && !isCheck(m.played)).length,
    },
    thrown_wins: errors.filter((m) => m.win_before >= 80 && m.win_after < 60).length,
    decisive_mistakes: analyses.filter((a) => a.decisive_ply)
      .map((a) => mine.find((m) => m.game === a && m.ply === a.decisive_ply))
      .filter(Boolean).map(position),
    costliest_errors: [...errors].sort((a, b) => b.loss - a.loss).slice(0, 12).map(position),
  };
}
