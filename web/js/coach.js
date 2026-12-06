// The coach's voice: turns numbers into plain-language findings. No AI, no network:
// every sentence is built from your own stats, and says how many games it rests on.

const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0);
const isCapture = (san) => /x/.test(san || "");
const isCheck = (san) => /[+#]/.test(san || "");
// "black | Sicilian Defense" -> "Sicilian Defense (as Black)"
export const openingLabel = (k) => { const m = /^(white|black) \| (.*)$/.exec(k || ""); return m ? `${m[2]} (as ${m[1] === "white" ? "White" : "Black"})` : k; };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Findings that need no engine, from computeStats().
export function statFindings(s) {
  const out = [];
  if (!s.total || s.total.n < 10) return out;
  const losses = s.total.l;

  const timeouts = s.how_i_lose?.timeout ?? 0;
  if (losses >= 10 && timeouts / losses >= 0.15) {
    out.push({
      id: "timeouts", level: timeouts / losses >= 0.25 ? "high" : "medium", tag: null,
      title: "You lose games on the clock",
      body: `${timeouts} of your ${losses} losses (${pct(timeouts, losses)}%) were lost on time.`,
      action: "Give yourself a budget for the opening and play known moves quickly. Below one minute, choose simple, safe moves instead of searching for the perfect one.",
    });
  }

  const abandoned = s.how_i_lose?.abandoned ?? 0;
  if (losses >= 10 && abandoned / losses >= 0.08) {
    out.push({
      id: "abandoned", level: "medium", tag: null,
      title: "Games lost by leaving",
      body: `${plural(abandoned, "game")} (${pct(abandoned, losses)}% of your losses) ended because you left or disconnected.`,
      action: "If a game is lost, resign instead of leaving: it is the same result, and it avoids habits that carry into the next game.",
    });
  }

  const w = s.by_color?.white, b = s.by_color?.black;
  if (w && b && w.n >= 15 && b.n >= 15 && Math.abs(w.score_pct - b.score_pct) >= 12) {
    const [strong, weak, sc, wc, nc] = w.score_pct > b.score_pct ? ["White", "Black", w, b] : ["Black", "White", b, w];
    out.push({
      id: "color", level: "info", tag: null,
      title: `Much better with ${strong}`,
      body: `You score ${sc.score_pct}% with ${strong} (${sc.n} games) but ${wc.score_pct}% with ${weak} (${wc.n} games).`,
      action: `Look at your openings as ${weak}: the table below shows which ones cost you points.`,
    });
  }

  const t = s.tilt;
  if (t && t.after_loss_same_session.n >= 25 && t.after_win_same_session.n >= 25 && t.after_win_same_session.score_pct - t.after_loss_same_session.score_pct >= 8) {
    out.push({
      id: "tilt", level: "medium", tag: null,
      title: "You play worse right after a loss",
      body: `Right after a loss you score ${t.after_loss_same_session.score_pct}% (${t.after_loss_same_session.n} games), after a win ${t.after_win_same_session.score_pct}% (${t.after_win_same_session.n} games).`,
      action: "After a loss, take a five-minute break before the next game. It is the cheapest rating gain there is.",
    });
  }

  const openings = (s.openings_min3_games ?? []).filter((o) => o.n >= 5);
  const worst = [...openings].sort((a, c) => a.score_pct - c.score_pct)[0];
  if (worst && worst.score_pct <= 35) {
    out.push({
      id: "opening-worst", level: "medium", tag: null,
      title: "An opening that does not work for you",
      body: `${openingLabel(worst.opening)}: ${worst.w} wins, ${worst.d} draws, ${worst.l} losses (${worst.score_pct}% over ${worst.n} games).`,
      action: "Review these games, or pick a simpler setup you understand better, for a few weeks.",
    });
  }
  const best = [...openings].sort((a, c) => c.score_pct - a.score_pct)[0];
  if (best && best.score_pct >= 65 && best !== worst) {
    out.push({
      id: "opening-best", level: "good", tag: null,
      title: "An opening that works for you",
      body: `${openingLabel(best.opening)}: ${best.score_pct}% over ${best.n} games.`,
      action: "Keep playing it, and learn its main ideas well.",
    });
  }

  const hours = Object.entries(s.by_hour ?? {}).filter(([, r]) => r.n >= 30);
  if (hours.length >= 2) {
    const sorted = [...hours].sort((a, c) => a[1].score_pct - c[1].score_pct);
    const [lowK, low] = sorted[0], [highK, high] = sorted.at(-1);
    if (high.score_pct - low.score_pct >= 12) {
      out.push({
        id: "hours", level: "info", tag: null,
        title: "Your results depend on the time of day",
        body: `${highK}: ${high.score_pct}% (${high.n} games). ${lowK}: ${low.score_pct}% (${low.n} games).`,
        action: "Try to play your serious games in your best window.",
      });
    }
  }

  for (const [pool, r] of Object.entries(s.rating_trend ?? {})) {
    if (r && r.last - r.first >= 50) {
      out.push({
        id: `gain-${pool}`, level: "good", tag: null,
        title: `Rising in ${pool}`,
        body: `${r.first} → ${r.last} (peak ${r.peak}).`,
        action: "Whatever you changed recently is working.",
      });
    }
  }
  return out;
}

// Findings from the engine review, from aggregateMistakes(). Needs at least 5 reviewed games.
export function reviewFindings(a) {
  const out = [];
  if (!a || a.games < 5) return out;
  const blunders = Object.values(a.blunders_by_phase ?? {}).reduce((x, y) => x + y, 0);
  const t = a.blunder_types;

  if (blunders >= 6 && t.reply_wins_material / blunders >= 0.4) {
    out.push({
      id: "hanging", level: "high", tag: "hanging-piece",
      title: "You leave pieces hanging",
      body: `In ${t.reply_wins_material} of your ${blunders} blunders, the opponent simply won material on the next move (${a.games} games reviewed).`,
      action: "Before every move, ask two questions: what does my move leave undefended, and what is my opponent threatening? Train it with the exercises below.",
    });
  }

  if (a.thrown_wins >= 2) {
    out.push({
      id: "thrown-wins", level: "high", tag: "thrown-win",
      title: "You let winning positions slip",
      body: `${plural(a.thrown_wins, "time")} you were clearly winning (over 80%) and one move dropped you below 60%.`,
      action: "When you are ahead, look at checks, captures and threats first. Forcing moves end games; quiet moves give the opponent time.",
    });
  }

  if (t.missed_check >= 2 || t.missed_capture >= 3) {
    const parts = [];
    if (t.missed_check) parts.push(`${plural(t.missed_check, "check")}`);
    if (t.missed_capture) parts.push(`${plural(t.missed_capture, "capture")}`);
    out.push({
      id: "missed-forcing", level: "medium", tag: t.missed_check >= 2 ? "missed-check" : "missed-capture",
      title: "You miss forcing moves",
      body: `In your blunders, the best move was a forcing one you did not play: ${parts.join(" and ")}.`,
      action: "Make it a habit: scan every check and capture, for both sides, before choosing a quiet move.",
    });
  }

  const rates = Object.entries(a.error_rate_by_phase_pct ?? {}).filter(([, v]) => v != null);
  if (rates.length >= 2) {
    const avg = rates.reduce((x, [, v]) => x + v, 0) / rates.length;
    const [phase, rate] = [...rates].sort((x, y) => y[1] - x[1])[0];
    if (rate >= avg * 1.3 && rate >= 8) {
      out.push({
        id: "phase", level: "medium", tag: phase,
        title: `Most of your mistakes come in the ${phase}`,
        body: `${rate}% of your ${phase} moves are inaccuracies or worse, against ${Math.round(avg)}% on average across phases.`,
        action: { opening: "Pick one opening per colour and learn the first 8 to 10 moves and the ideas behind them.", middlegame: "Slow down when the position gets complicated: that is where games are decided.", endgame: "Study the basic endgames: king and pawn, rook endings, and how to convert an extra pawn." }[phase],
      });
    }
  }

  const tm = a.time;
  if (tm.share_of_moves_under_pressure_pct >= 5 && tm.error_rate_under_pressure_pct >= 1.5 * (tm.error_rate_calm_pct || 1)) {
    out.push({
      id: "pressure", level: "medium", tag: "time-pressure",
      title: "Time pressure breaks your play",
      body: `Under time pressure ${tm.error_rate_under_pressure_pct}% of your moves are errors, against ${tm.error_rate_calm_pct}% when you have time.`,
      action: "Bank time in the opening with known moves, and keep a reserve for the critical moments.",
    });
  }

  out.push({
    id: "baseline", level: "info", tag: null,
    title: "Your baseline",
    body: `Over ${a.games} reviewed games you average ${a.per_game.blunders} blunders, ${a.per_game.mistakes} mistakes and ${a.per_game.inaccuracies} inaccuracies per game. Review again after a few weeks of training: this is the number to beat.`,
    action: null,
  });
  return out;
}

// A plain-language explanation of one mistake, from a review move (see reviewMoves).
export function explainMistake(m) {
  const lines = [`You played ${m.move_no} ${m.played}, which dropped your winning chances from ${Math.round(m.win_before)}% to ${Math.round(m.win_after)}%.`];
  if (m.opp_best_reply) {
    if (/#/.test(m.opp_best_reply)) lines.push(`It allowed ${m.opp_best_reply}: checkmate.`);
    else if (isCapture(m.opp_best_reply)) lines.push(`It allowed ${m.opp_best_reply}, winning material.`);
    else if (isCheck(m.opp_best_reply)) lines.push(`It allowed the check ${m.opp_best_reply}.`);
    else lines.push(`The opponent's strongest answer was ${m.opp_best_reply}.`);
  }
  if (m.best) {
    if ((isCheck(m.best) && !isCheck(m.played)) || (isCapture(m.best) && !isCapture(m.played))) {
      lines.push(`A forcing move was available: ${m.best}.`);
    } else lines.push(`Better was ${m.best}.`);
  }
  if (m.time_pressure) lines.push("You were short of time here.");
  else if (m.time_spent != null && m.time_spent < 3) lines.push(`You played this in ${Math.round(m.time_spent)} seconds.`);
  return lines.join(" ");
}

// One sentence for the top of the page.
export function headline(stats, agg) {
  if (agg && agg.games >= 5) {
    return `You blunder ${agg.per_game.blunders} times per game on average (${agg.games} games reviewed). Here is what to fix first.`;
  }
  if (stats.total?.n) return `${stats.total.n} games found. Run the review to find out why you lose.`;
  return "No games found for these filters.";
}
