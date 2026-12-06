// HTML for each screen. Pure functions: state in, markup out. Everything dynamic goes through esc().

import { openingLabel } from "./coach.js";
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const TERMINATION = {
  checkmated: "Checkmated", resigned: "Resigned", timeout: "Out of time", abandoned: "Left the game",
  agreed: "Agreed draw", repetition: "Repetition", stalemate: "Stalemate", insufficient: "Insufficient material",
  "50move": "50-move rule", timevsinsufficient: "Time vs insufficient material", draw: "Draw", cheat: "Cheat detection",
};
const POOL = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", classical: "Classical", daily: "Daily" };
const PLATFORM = { chesscom: "chess.com", lichess: "Lichess" };
export const label = (k) => TERMINATION[k] ?? k;

const wdlBar = (r) => {
  const n = r.n || 1;
  return `<div class="wdl" role="img" aria-label="${r.w} wins, ${r.d} draws, ${r.l} losses"><i class="w" style="width:${(100 * r.w) / n}%"></i><i class="d" style="width:${(100 * r.d) / n}%"></i><i class="l" style="width:${(100 * r.l) / n}%"></i></div>`;
};

function sparkline(values, w = 120, h = 32) {
  if (values.length < 2) return "";
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (w - 2) + 1).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

const finding = (f, { train = false } = {}) => `
  <article class="finding ${esc(f.level)}">
    <div class="finding-head"><span class="chip ${esc(f.level)}">${{ high: "Fix first", medium: "Worth fixing", info: "Good to know", good: "Strength" }[f.level] ?? ""}</span><h3>${esc(f.title)}</h3></div>
    <p>${esc(f.body)}</p>
    ${f.action ? `<p class="action"><b>What to do.</b> ${esc(f.action)}</p>` : ""}
    ${train && f.tag ? `<button class="btn small" data-action="train-tag" data-tag="${esc(f.tag)}">Train this</button>` : ""}
  </article>`;

// ---------------------------------------------------------------------------------------------

export function connectView({ error } = {}) {
  return `
  <section class="hero">
    <h1>Find out why you lose.</h1>
    <p class="lead">Connect your chess.com or Lichess account. The coach reads your games, reviews them with Stockfish right in your browser, and trains you on <em>your own</em> mistakes.</p>
    <form id="connect-form" class="connect" autocomplete="off">
      <label>chess.com username<input name="chesscom" placeholder="e.g. magnus" autocapitalize="off" spellcheck="false"></label>
      <label>Lichess username<input name="lichess" placeholder="e.g. DrNykterstein" autocapitalize="off" spellcheck="false"></label>
      <button class="btn primary" type="submit">Analyze my games</button>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : `<p class="hint">Fill in one or both. Any public username works.</p>`}
    </form>
    <p class="features">Also in the box: <b>play against the coach</b> with live comments, <b>replay</b> any reviewed game move by move, <b>endgame drills</b>, and an optional <b>AI chat</b> (bring your own key).</p>
    <ul class="trust">
      <li>No password, no sign-up</li>
      <li>Your games stay in your browser</li>
      <li>Free and open source</li>
    </ul>
  </section>
  <section class="steps">
    <article><span class="n">1</span><h3>Connect</h3><p>Type your username. Only your public games are read.</p></article>
    <article><span class="n">2</span><h3>Understand</h3><p>See how you lose, which openings cost you points and how you play after a defeat. Then have Stockfish review your games move by move, right in your browser.</p></article>
    <article><span class="n">3</span><h3>Improve</h3><p>Your own blunders become exercises. Lichess puzzles on your weak spots join them, and what you miss comes back until you get it right.</p></article>
  </section>`;
}

export function shell({ view, accounts, body, busy }) {
  const tab = (id, text) => `<button class="tab${view === id ? " active" : ""}" data-action="nav" data-view="${id}" ${view === id ? 'aria-current="page"' : ""}>${text}</button>`;
  return `
  <div class="subbar">
    <nav class="tabs" aria-label="Sections">${tab("overview", "Overview")}${tab("report", "Coach report")}${tab("train", "Train")}${tab("progress", "Progress")}${tab("play", "Play")}${tab("ask", "Ask")}</nav>
    <div class="account">
      ${accounts.map((a) => `<span class="pill">${esc(PLATFORM[a.platform])}: ${esc(a.username)}</span>`).join("")}
      <button class="link" data-action="sync" ${busy ? "disabled" : ""}>Sync new games</button>
      <button class="link danger" data-action="disconnect">Disconnect</button>
    </div>
  </div>
  ${body}`;
}

export function filtersBar({ games, filters }) {
  const classes = [...new Set(games.map((g) => g.time_class))].sort();
  const platforms = [...new Set(games.map((g) => g.source))];
  const opt = (v, text, sel) => `<option value="${esc(v)}" ${sel === v ? "selected" : ""}>${esc(text)}</option>`;
  return `<div class="filters">
    <label>Time control <select data-filter="time_class">${opt("", "All", filters.time_class)}${classes.map((c) => opt(c, POOL[c] ?? c, filters.time_class)).join("")}</select></label>
    ${platforms.length > 1 ? `<label>Platform <select data-filter="platform">${opt("", "Both", filters.platform)}${platforms.map((p) => opt(p, PLATFORM[p], filters.platform)).join("")}</select></label>` : ""}
  </div>`;
}

export function overviewView({ stats, findings, games }) {
  if (!stats.total?.n) return `<p class="empty">No games match these filters.</p>`;
  const t = stats.total;
  const pools = Object.entries(stats.rating_trend ?? {}).filter(([, r]) => r);
  const series = (pool) => {
    const [src, tc] = pool.includes(" ") ? pool.split(" ") : [null, pool];
    return games.filter((g) => g.time_class === tc && (!src || g.source === src) && g.my_rating != null).sort((a, b) => a.end_time - b.end_time).slice(-150).map((g) => g.my_rating);
  };
  const losses = Object.entries(stats.how_i_lose ?? {}).sort((a, b) => b[1] - a[1]);
  const wins = Object.entries(stats.how_i_win ?? {}).sort((a, b) => b[1] - a[1]);
  const bars = (entries, total, cls) => entries.map(([k, n]) => `<div class="hbar"><span>${esc(label(k))}</span><div class="track"><i class="${cls}" style="width:${(100 * n) / total}%"></i></div><b>${Math.round((100 * n) / total)}%</b><small>${n}</small></div>`).join("");
  const openings = (stats.openings_min3_games ?? []).slice(0, 10);

  return `
  <section class="kpis">
    <div class="kpi"><small>Games</small><b>${t.n.toLocaleString()}</b><span>${esc(stats.period.from)} → ${esc(stats.period.to)}</span></div>
    <div class="kpi"><small>Score</small><b>${t.score_pct}%</b><span>${t.w} wins · ${t.d} draws · ${t.l} losses</span>${wdlBar(t)}</div>
    ${pools.map(([pool, r]) => `<div class="kpi"><small>${esc(pool.split(" ").map((p) => PLATFORM[p] ?? POOL[p] ?? p).join(" "))}</small><b>${r.last}</b><span class="${r.last >= r.first ? "up" : "down"}">${r.last >= r.first ? "▲" : "▼"} ${Math.abs(r.last - r.first)} since the first game · peak ${r.peak}</span>${sparkline(series(pool))}</div>`).join("")}
  </section>

  ${findings.length ? `<h2>What your games say</h2><section class="findings">${findings.map((f) => finding(f)).join("")}</section>` : ""}

  <div class="cols">
    <section class="card"><h2>How you lose</h2>${losses.length ? bars(losses, t.l || 1, "loss") : "<p class=empty>No losses.</p>"}</section>
    <section class="card"><h2>How you win</h2>${wins.length ? bars(wins, t.w || 1, "win") : "<p class=empty>No wins.</p>"}</section>
  </div>

  <div class="cols">
    <section class="card"><h2>By time control</h2>
      <table><thead><tr><th>Mode</th><th class="r">Games</th><th>Results</th><th class="r">Score</th></tr></thead><tbody>
      ${Object.entries(stats.by_time_class).sort((a, b) => b[1].n - a[1].n).map(([k, r]) => `<tr><td>${esc(POOL[k] ?? k)}</td><td class="r">${r.n}</td><td>${wdlBar(r)}</td><td class="r">${r.score_pct}%</td></tr>`).join("")}
      </tbody></table>
    </section>
    <section class="card"><h2>White and Black</h2>
      <table><thead><tr><th>Colour</th><th class="r">Games</th><th>Results</th><th class="r">Score</th></tr></thead><tbody>
      ${["white", "black"].filter((c) => stats.by_color[c]).map((c) => `<tr><td>${c[0].toUpperCase() + c.slice(1)}</td><td class="r">${stats.by_color[c].n}</td><td>${wdlBar(stats.by_color[c])}</td><td class="r">${stats.by_color[c].score_pct}%</td></tr>`).join("")}
      </tbody></table>
      <h3 class="sub">After a loss, same session</h3>
      <p class="muted">${stats.tilt.after_loss_same_session.n ? `${stats.tilt.after_loss_same_session.score_pct}% over ${stats.tilt.after_loss_same_session.n} games, against ${stats.tilt.after_win_same_session.score_pct ?? "–"}% after a win.` : "Not enough games in one sitting to tell."}</p>
    </section>
  </div>

  ${openings.length ? `<section class="card"><h2>Your openings</h2>
    <table><thead><tr><th>Opening</th><th class="r">Games</th><th>Results</th><th class="r">Score</th></tr></thead><tbody>
    ${openings.map((o) => `<tr><td>${esc(openingLabel(o.opening))}</td><td class="r">${o.n}</td><td>${wdlBar(o)}</td><td class="r">${o.score_pct}%</td></tr>`).join("")}
    </tbody></table></section>` : ""}`;
}

export function reviewPanel({ filtersOk, reviewedCount, totalGames, progress, settings }) {
  const pending = progress;
  const eta = pending && pending.done > 0 ? Math.max(1, Math.round(((Date.now() - pending.started) / pending.done) * (pending.total - pending.done) / 1000)) : null;
  return `
  <section class="card review-panel">
    <div>
      <h2>Review your games with Stockfish</h2>
      <p class="muted">${reviewedCount ? `${reviewedCount} games reviewed so far. Each review adds to your report and exercises.` : "Stockfish checks every move of your latest games and tells the coach where you went wrong."} The engine runs in your browser; nothing is uploaded.</p>
    </div>
    ${pending ? `
      <div class="progress" role="progressbar" aria-valuenow="${pending.done}" aria-valuemax="${pending.total}"><i style="width:${(100 * pending.done) / Math.max(1, pending.total)}%"></i></div>
      <p class="muted">Reviewed ${pending.done} of ${pending.total} games${eta ? ` · about ${eta >= 90 ? Math.round(eta / 60) + " min" : eta + " s"} left` : ""}.${pending.skipped ? ` ${pending.skipped} skipped.` : ""}</p>
      <button class="btn" data-action="cancel-review">Stop</button>` : `
      <div class="review-controls">
        <label>Games <select data-setting="count">${[5, 10, 20, 40, 80].map((n) => `<option ${settings.count === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>Depth <select data-setting="depth"><option value="10" ${settings.depth === 10 ? "selected" : ""}>Quick</option><option value="14" ${settings.depth === 14 ? "selected" : ""}>Thorough (about 3x slower)</option></select></label>
        <button class="btn primary" data-action="review" ${totalGames ? "" : "disabled"}>Review my last ${settings.count} games</button>
      </div>`}
  </section>`;
}

export function reportView({ findings, agg, errors, headline, draws }) {
  if (!agg) return `<p class="empty">Review at least 5 games to get your coach report.</p>`;
  const phases = Object.entries(agg.error_rate_by_phase_pct ?? {});
  return `
  <p class="lead">${esc(headline)}</p>
  <section class="kpis">
    <div class="kpi"><small>Games reviewed</small><b>${agg.games}</b><span>${agg.record.w} wins · ${agg.record.d} draws · ${agg.record.l} losses</span></div>
    <div class="kpi"><small>Blunders per game</small><b>${agg.per_game.blunders}</b><span>${agg.per_game.mistakes} mistakes · ${agg.per_game.inaccuracies} inaccuracies</span></div>
    <div class="kpi"><small>Accuracy</small><b>${agg.avg_accuracy.all ?? "–"}%</b><span>${agg.avg_accuracy.wins ? `wins ${agg.avg_accuracy.wins}%` : ""}${agg.avg_accuracy.losses ? ` · losses ${agg.avg_accuracy.losses}%` : ""}</span></div>
    ${phases.length ? `<div class="kpi"><small>Errors by phase</small><div class="phases">${phases.map(([p, v]) => `<div><span>${esc(p)}</span><b>${v}%</b></div>`).join("")}</div></div>` : ""}
  </section>
  <h2>What to work on</h2>
  <section class="findings">${findings.map((f) => finding(f, { train: true })).join("")}</section>
  ${drawsSection(draws)}
  <h2>Your costliest mistakes</h2>
  <section class="mistakes">${errors.map((e) => `
    <article class="mistake">
      <div class="mini-board" data-fen="${esc(e.fen)}" data-orientation="${esc(e.orientation)}"></div>
      <div>
        <p class="meta">${esc(e.opening || "Game")} · ${esc(e.date)} · <a href="${esc(e.url)}" target="_blank" rel="noopener">open game</a> · <button class="link" data-action="replay" data-source="own" data-key="${esc(e.key)}" data-ply="${esc(e.ply)}">Replay</button></p>
        <p>${esc(e.text)}</p>
        ${e.best_line ? `<p class="line"><b>Better line:</b> ${esc(e.best_line)}</p>` : ""}
      </div>
    </article>`).join("")}</section>`;
}

function drawsSection(d) {
  if (!d || !d.draws) return "";
  return `<h2>Why your games end in a draw</h2>
  <section class="card">
    <p class="muted">${d.draws} draws reviewed: <b>${d.thrown.length}</b> from a winning position, <b>${d.saved}</b> saved from a bad one, ${d.even} balanced. A draw from a clearly won position is almost never the right result: the win was not finished.</p>
    ${d.thrown.length ? `<ul class="draws">${d.thrown.slice(0, 6).map((t) => `<li><span class="meta">${esc(t.opening || "Game")} · ${esc(t.date)} · peak ${t.peak}% · <a href="${esc(t.url)}" target="_blank" rel="noopener">open game</a></span><br>${esc(t.explanation)}</li>`).join("")}</ul>
    <div class="row"><button class="btn primary" data-action="train-tag" data-tag="drills">Train endgame technique</button></div>` : ""}
  </section>`;
}

export function trainView({ store, stats, session, hasReviews, busy }) {
  const total = Object.keys(store.puzzles).length;
  const head = `<section class="kpis small">
    <div class="kpi"><small>Exercises</small><b>${stats.puzzles}</b><span>${stats.mine} from your games · ${stats.lichess} Lichess${stats.drills ? ` · ${stats.drills} endgame` : ""}</span></div>
    <div class="kpi"><small>Due now</small><b>${stats.due_now}</b><span>${stats.mastered} mastered</span></div>
    <div class="kpi"><small>Success rate</small><b>${stats.success_pct.all ?? "–"}${stats.success_pct.all != null ? "%" : ""}</b><span>${stats.attempts} attempts${stats.success_pct.previous_30 != null ? ` · last 30: ${stats.success_pct.last_30}% vs ${stats.success_pct.previous_30}% before` : ""}</span></div>
    <div class="kpi"><small>Streak</small><b>${stats.days_trained_streak}</b><span>day${stats.days_trained_streak === 1 ? "" : "s"} in a row</span></div>
  </section>`;
  if (!total) {
    return head + `<section class="card center"><h2>Let's build your exercises</h2>
      <p class="muted">${hasReviews ? "Your reviewed games contain positions where you went wrong. Turn them into exercises." : "First review some games in the Coach report, then come back: your mistakes become the exercises."}</p>
      <div class="row">
        ${hasReviews ? `<button class="btn primary" data-action="build-exercises" ${busy ? "disabled" : ""}>Build exercises from my games</button>` : `<button class="btn primary" data-action="nav" data-view="report">Go to the Coach report</button>`}
        <button class="btn" data-action="fetch-puzzles" ${busy ? "disabled" : ""}>Add Lichess puzzles</button>
        <button class="btn" data-action="add-drills">Add endgame drills</button>
      </div></section>`;
  }
  if (!session.exercise) {
    return head + `<section class="card center"><h2>All done for now</h2>
      <p class="muted">${esc(session.message || "Nothing is due. Exercises come back when they are due again.")}</p>
      <div class="row">
        ${hasReviews ? `<button class="btn" data-action="build-exercises" ${busy ? "disabled" : ""}>Add exercises from my games</button>` : ""}
        <button class="btn" data-action="fetch-puzzles" ${busy ? "disabled" : ""}>Add Lichess puzzles</button>
        <button class="btn" data-action="add-drills">Add endgame drills</button>
      </div></section>`;
  }
  const ex = session.exercise;
  const source = ex.drill
    ? `Endgame drill · ${esc(ex.drill.title)}`
    : ex.kind === "mine"
    ? `From your game on ${esc(ex.from_your_game.date)}${ex.from_your_game.opening ? ` · ${esc(ex.from_your_game.opening)}` : ""} · move ${esc(ex.from_your_game.move)}`
    : `Lichess puzzle · rated ${esc(ex.rating)}${ex.solver_moves > 1 ? ` · move ${ex.move_in_puzzle} of ${ex.solver_moves}` : ""}`;
  return head + `
  <section class="session">
    <div class="board-wrap"><div id="train-board"></div></div>
    <div class="panel">
      <p class="meta">${source}</p>
      <h2 class="prompt"><span class="turn ${esc(ex.to_move)}"></span>${ex.to_move === "white" ? "White" : "Black"} to move</h2>
      <p class="muted">${ex.drill ? esc(ex.drill.goal) : "Find the best move."} Click a piece, then where it goes.</p>
      <div class="feedback ${esc(session.feedback?.kind ?? "")}" aria-live="polite">${session.feedback ? session.feedback.html : ""}</div>
      <div class="row">
        ${session.done ? `<button class="btn primary" data-action="next-exercise">Next exercise</button>` : `<button class="btn" data-action="reveal">Show the solution</button>`}
        ${stats.due_now ? `<span class="muted">${Math.max(0, stats.due_now - (session.done ? 0 : 1))} more due</span>` : ""}
      </div>
    </div>
  </section>`;
}

export function busyOverlay({ title, detail, done, total }) {
  return `<div class="overlay" role="alert"><div class="dialog"><h2>${esc(title)}</h2><p class="muted">${esc(detail ?? "")}</p>
    ${total ? `<div class="progress"><i style="width:${(100 * done) / total}%"></i></div>` : `<div class="progress indeterminate"><i></i></div>`}</div></div>`;
}

const TAG_NAMES = { "hanging-piece": "Hanging pieces", "missed-check": "Missed checks", "missed-capture": "Missed captures", "thrown-win": "Thrown wins", "time-pressure": "Time pressure", opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };
const tagName = (t) => TAG_NAMES[t] ?? t;

export function progressView({ series, effect, plan, reviewedCount }) {
  const verdictCard = (title, v, unit, lowerIsBetter) => `
    <div class="kpi"><small>${title}</small><b>${v.last}${unit}</b>
      <span class="${v.trend === "better" ? "up" : v.trend === "worse" ? "down" : ""}">${v.trend === "flat" ? "No clear change" : `${v.trend === "better" ? "▲ Better" : "▼ Worse"}: ${v.first}${unit} → ${v.last}${unit}`}</span>
      ${sparkline(series.points.map((p) => p[{ "Blunders per game": "blunders", "Accuracy": "accuracy", "Pieces left hanging per game": "hanging", "Wins thrown away per game": "thrown_wins" }[title]]))}</div>`;

  let top;
  if (!series.enough) {
    top = `<section class="card center"><h2>Not enough reviewed games yet</h2>
      <p class="muted">Progress compares groups of 10 games over time. You have ${reviewedCount} reviewed. Review at least 15 games, ideally 40 or more, to see a trend. Games from different weeks make the comparison meaningful.</p>
      <div class="row"><button class="btn primary" data-action="nav" data-view="report">Review more games</button></div></section>`;
  } else {
    const better = ["blunders", "accuracy", "hanging"].filter((k) => series[k].trend === "better").length;
    const worse = ["blunders", "accuracy", "hanging"].filter((k) => series[k].trend === "worse").length;
    const line = better > worse ? "You are improving. Your recent games are cleaner than your first ones." : worse > better ? "Your recent games are less clean than your first ones. The plan below is where to start." : "No clear trend yet. Keep training, and review again in a few weeks.";
    top = `<p class="lead">${esc(line)}</p><p class="muted">Based on ${series.points.reduce((n, p) => n + p.games, 0)} reviewed games in ${series.batches} groups, from ${esc(series.points[0].from)} to ${esc(series.points.at(-1).to)}.</p>
      <section class="kpis">
        ${verdictCard("Blunders per game", series.blunders, "", true)}
        ${verdictCard("Accuracy", series.accuracy, "%", false)}
        ${verdictCard("Pieces left hanging per game", series.hanging, "", true)}
        ${verdictCard("Wins thrown away per game", series.thrown_wins, "", true)}
      </section>`;
  }

  let eff;
  if (!effect.started) eff = `<section class="card"><h2>Is the training working?</h2><p class="muted">Train a few exercises first. Once you have trained and then played new games, this compares your games before and after, kind of mistake by kind of mistake.</p></section>`;
  else if (!effect.enough) eff = `<section class="card"><h2>Is the training working?</h2><p class="muted">You started training on ${esc(effect.since)}. To compare, you need at least 5 reviewed games before and 5 after that day (you have ${effect.before} and ${effect.after}). Play, then come back and review your new games.</p></section>`;
  else eff = `<section class="card"><h2>Is the training working?</h2>
    <p>Since you started training on ${esc(effect.since)}: <b>${effect.blunders_before}</b> blunders per game before (${effect.before} games), <b>${effect.blunders_after}</b> after (${effect.after} games).</p>
    ${effect.tags.length ? `<table><thead><tr><th>Kind of mistake</th><th class="r">Exercises</th><th class="r">Success</th><th class="r">Per game before</th><th class="r">After</th><th class="r">Change</th></tr></thead><tbody>
    ${effect.tags.map((t) => `<tr><td>${esc(tagName(t.tag))}</td><td class="r">${t.attempts}</td><td class="r">${t.success_pct}%</td><td class="r">${t.before_per_game}</td><td class="r">${t.after_per_game}</td><td class="r ${t.change_pct < 0 ? "up" : t.change_pct > 0 ? "down" : ""}">${t.change_pct == null ? "–" : `${t.change_pct > 0 ? "+" : ""}${t.change_pct}%`}</td></tr>`).join("")}
    </tbody></table>` : `<p class="muted">Not enough exercises per kind of mistake yet (at least 5 each).</p>`}
    <p class="muted">A drop here is a sign, not a proof: opponents and time controls change too.</p></section>`;

  const planHtml = `<section class="card"><h2>Your plan for this week</h2>
    ${plan.items.length ? `<ol class="plan">${plan.items.map((i) => `<li><b>${esc(i.title)}.</b> ${esc(i.action ?? "")} <button class="btn small" data-action="train-tag" data-tag="${esc(i.tag)}">Train this</button></li>`).join("")}</ol>` : `<p class="muted">Review at least 5 games and the coach will pick what to work on.</p>`}
    <p class="muted">${plan.due_now ? `${plan.due_now} exercise${plan.due_now === 1 ? " is" : "s are"} due now.` : "No exercise is due."} ${plan.streak ? `You have trained ${plan.streak} day${plan.streak === 1 ? "" : "s"} in a row.` : "A few minutes a day beats a long session once a week."}</p>
    ${plan.weakest.length ? `<p class="muted">Weakest in training: ${plan.weakest.map((w) => `${esc(tagName(w.tag))} (${w.success_pct}%)`).join(", ")}.</p>` : ""}</section>`;
  return top + planHtml + eff;
}
