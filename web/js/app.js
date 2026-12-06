// Chess Coach website: connect → sync → overview → review (Stockfish in a worker) → coach report → train.
import { fetchChesscom } from "../core/sources/chesscom.mjs";
import { fetchLichess } from "../core/sources/lichess.mjs";
import { filterGames } from "../core/filter.mjs";
import { computeStats, aggregateMistakes } from "../core/stats.mjs";
import { reviewGame, ANALYSIS_VERSION, winChancesFor } from "../core/review.mjs";
import { emptyStore, addPuzzles, trainingStats } from "../core/training.mjs";
import { nextFor, checkAnswer, revealSolution } from "../core/session.mjs";
import { puzzlesFromAnalysis, weaknessThemes, fetchLichessPuzzle } from "../core/puzzles.mjs";
import { ENDGAME_DRILLS } from "../core/endgames.mjs";
import { drawAnalysis, drawFindings } from "../core/draws.mjs";
import { progressSeries, trainingEffect, focusPlan } from "../core/progress.mjs";
import { statFindings, reviewFindings, explainMistake, headline } from "./coach.js";
import { mountReplay } from "./replay.js";
import { mountPlay } from "./play.js";
import { mountAsk, buildContext, forgetKey } from "./ask.js";
import { EnginePool } from "./engine-pool.js";
import { createBoard } from "./board.js";
import * as db from "./db.js";
import { esc, connectView, shell, filtersBar, overviewView, reviewPanel, reportView, trainView, progressView, busyOverlay } from "./views.js";

const app = document.getElementById("app");
const overlay = document.getElementById("overlay");

const S = {
  accounts: [], games: [], reviews: new Map(), store: emptyStore(),
  filters: {}, view: "connect", settings: { count: 10, depth: 10 },
  progress: null, notice: "", session: {}, trainFilter: null, busy: false, cancel: false,
};
let pool = null;
const getPool = () => (pool ||= new EnginePool());
const key = (g) => `${g.source}-${g.id}`;

// ---------------------------------------------------------------------------------------------
// data

async function loadAll() {
  S.accounts = (await db.get("kv", "accounts")) ?? [];
  S.games = ((await db.all("games")) ?? []).sort((a, b) => b.end_time - a.end_time);
  S.reviews = new Map(((await db.all("reviews")) ?? []).filter((a) => a.version === ANALYSIS_VERSION).map((a) => [`${a.source}-${a.id}`, a]));
  S.store = (await db.get("kv", "training")) ?? emptyStore();
  S.store.ingested ||= {};
}

const saveStore = () => db.put("kv", "training", S.store);
const filteredGames = () => filterGames(S.games, S.filters);
const filteredReviews = () => {
  const keys = new Set(filteredGames().map(key));
  return [...S.reviews.entries()].filter(([k]) => keys.has(k)).map(([, a]) => a);
};

function showBusy(o) { overlay.innerHTML = o ? busyOverlay(o) : ""; }

async function sync() {
  S.busy = true;
  try {
    for (const acc of S.accounts) {
      const label = acc.platform === "lichess" ? "Lichess" : "chess.com";
      const stateKey = `sync:${acc.platform}:${acc.username.toLowerCase()}`;
      const state = (await db.get("kv", stateKey)) ?? {};
      showBusy({ title: `Reading your ${label} games`, detail: "This takes a few seconds." });
      const onProgress = (p) => showBusy({ title: `Reading your ${label} games`, detail: `${p.games} games found${p.total && p.done != null ? ` · month ${p.done} of ${p.total}` : ""}`, done: p.done, total: p.total && p.done != null ? p.total : 0 });
      const res = acc.platform === "lichess"
        ? await fetchLichess(acc.username, state, { onProgress })
        : await fetchChesscom(acc.username, state, { maxMonths: 12, onProgress });
      await db.putMany("games", res.games.map((g) => [key(g), g]));
      await db.put("kv", stateKey, res.state);
    }
    await loadAll();
    return null;
  } catch (e) {
    return e.message || String(e);
  } finally {
    S.busy = false;
    showBusy(null);
  }
}

// ---------------------------------------------------------------------------------------------
// views

function render() {
  if (S.view === "connect" || !S.accounts.length) { app.innerHTML = connectView({ error: S.error }); S.error = null; return; }
  let body = "";
  if (S.view === "overview") body = renderOverview();
  else if (S.view === "report") body = renderReport();
  else if (S.view === "progress") body = renderProgress();
  else if (S.view === "play") body = `<div id="play-root"></div>`;
  else if (S.view === "ask") body = `<div id="ask-root"></div>`;
  else if (S.view === "replay") body = `<div id="replay-root"></div>`;
  else body = renderTrain();
  app.innerHTML = shell({ view: S.view, accounts: S.accounts, body, busy: S.busy });
  unmountPlay?.();
  unmountPlay = null;
  mountBoards();
  if (S.view === "train") mountTrainBoard();
  if (S.view === "play") mountPlayView();
  if (S.view === "ask") mountAskView();
  if (S.view === "replay") mountReplayView();
}

function panelHtml() {
  const rv = filteredReviews().length;
  return reviewPanel({ reviewedCount: rv, totalGames: filteredGames().length, progress: S.progress, settings: S.settings }) + (S.notice ? `<p class="muted">${esc(S.notice)}</p>` : "");
}

function refreshPanel() {
  const el = app.querySelector(".review-panel");
  if (!el) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = panelHtml();
  el.replaceWith(...wrap.childNodes);
  [...app.querySelectorAll(".review-panel + p.muted")].slice(1).forEach((n) => n.remove());
}

function renderOverview() {
  const games = filteredGames();
  const stats = computeStats(games);
  const findings = [...statFindings(stats)];
  const reviews = filteredReviews();
  if (reviews.length >= 5) findings.push(...reviewFindings(aggregateMistakes(reviews)).filter((f) => f.id !== "baseline"));
  findings.push(...drawFindings(drawAnalysis(reviews)));
  return filtersBar({ games: S.games, filters: S.filters }) + overviewView({ stats, findings, games }) + panelHtml();
}

function costliest(reviews) {
  return reviews
    .flatMap((a) => a.moves.filter((m) => m.side === "me" && (m.class === "mistake" || m.class === "blunder")).map((m) => ({ a, m })))
    .sort((x, y) => y.m.loss - x.m.loss)
    .slice(0, 8)
    .map(({ a, m }) => ({ fen: m.fen, orientation: a.color, date: a.date, opening: a.opening, url: a.url, text: explainMistake(m), best_line: m.best_line, key: `${a.source}-${a.id}`, ply: m.ply }));
}

function renderReport() {
  const stats = computeStats(filteredGames());
  const reviews = filteredReviews();
  const agg = reviews.length ? aggregateMistakes(reviews) : null;
  const enough = agg && agg.games >= 5;
  return filtersBar({ games: S.games, filters: S.filters }) + panelHtml() +
    (enough
      ? reportView({ findings: [...reviewFindings(agg), ...drawFindings(drawAnalysis(reviews))], draws: drawAnalysis(reviews), agg, errors: costliest(reviews), headline: headline(stats, agg) })
      : `<p class="empty">${reviews.length ? `${reviews.length} of 5 games reviewed. Review a few more to get your coach report.` : "Review at least 5 games to get your coach report."}</p>`);
}

function askContext() {
  const games = filteredGames(), reviews = filteredReviews();
  const stats = computeStats(games);
  const agg = reviews.length >= 5 ? aggregateMistakes(reviews) : null;
  return buildContext({
    stats, agg, draws: drawAnalysis(reviews), openings: (stats.openings_min3_games ?? []).slice(0, 8),
    training: S.store.history.length ? trainingStats(S.store) : null, progress: progressSeries(reviews),
  });
}
function mountAskView() { unmountPlay = mountAsk(document.getElementById("ask-root"), { getContext: askContext }); }

let unmountPlay = null;
function mountPlayView() {
  const ratings = S.games.filter((g) => g.my_rating && g.time_class === "rapid").sort((a, b) => b.end_time - a.end_time);
  const rating = ratings[0]?.my_rating ?? S.games.find((g) => g.my_rating)?.my_rating;
  unmountPlay = mountPlay(document.getElementById("play-root"), {
    rating,
    storage: {
      load: () => db.get("kv", "play:current"),
      save: (g) => db.put("kv", "play:current", g),
      clear: () => db.put("kv", "play:current", null),
      history: () => db.get("kv", "play:history"),
      saveHistory: (h) => db.put("kv", "play:history", h),
    },
    saveExercises: async (analysis) => {
      S.reviews.set(`${analysis.source}-${analysis.id}`, analysis);
      await db.put("reviews", `${analysis.source}-${analysis.id}`, analysis);
      const added = addPuzzles(S.store, puzzlesFromAnalysis(analysis));
      S.store.ingested[`${analysis.source}-${analysis.id}.json`] = true;
      await saveStore();
      return added;
    },
  });
}

async function mountReplayView() {
  const root = document.getElementById("replay-root");
  const t = S.replayTarget;
  let game, k, title;
  if (t.source === "coach") {
    const e = ((await db.get("kv", "play:history")) ?? []).find((g) => g.id === t.id);
    if (!e) { root.textContent = "This game was not found."; return; }
    game = { id: e.id, source: "coach", url: "", date: e.date, color: e.color === "w" ? "white" : "black", result: e.result, termination: e.how, opening: null, time_control: null, pgn: e.pgn, moves: e.plies };
    k = `coach-${e.id}`;
    title = `Game against the coach, ${e.date}`;
  } else {
    game = S.games.find((g) => key(g) === t.key);
    if (!game) { root.textContent = "This game was not found."; return; }
    k = t.key;
    title = `${game.opening || "Game"}, ${game.date}`;
  }
  let analysis = S.reviews.get(k);
  if (!analysis) {
    root.innerHTML = `<p class="muted center">The coach is going through this game…</p>`;
    try {
      analysis = await getPool().withEngine((analyse) => reviewGame(game, analyse, 10));
    } catch (e) { root.textContent = `Could not review this game: ${e.message}`; return; }
    S.reviews.set(k, analysis);
    await db.put("reviews", k, analysis);
  }
  if (S.view !== "replay") return;
  unmountPlay = mountReplay(root, { analysis, title, startPly: Number(t.ply) || 0, evaluate, onBack: () => { S.view = S.replayBack || "overview"; render(); } });
}

function renderProgress() {
  const reviews = filteredReviews();
  const tstats = trainingStats(S.store);
  const agg = reviews.length >= 5 ? aggregateMistakes(reviews) : null;
  return filtersBar({ games: S.games, filters: S.filters }) + progressView({
    series: progressSeries(reviews), effect: trainingEffect(S.store, reviews),
    plan: focusPlan(agg ? reviewFindings(agg) : [], tstats), reviewedCount: reviews.length,
  }) + panelHtml();
}

function renderTrain() {
  const stats = trainingStats(S.store);
  if (!S.session.exercise && !S.session.done && !S.session.loaded) { S.session = { ...nextFor(S.store, S.trainFilter ?? {}), loaded: true }; }
  const session = S.session;
  return trainView({ store: S.store, stats, session, hasReviews: S.reviews.size > 0, busy: S.busy });
}

function mountBoards() {
  app.querySelectorAll(".mini-board").forEach((el) => {
    createBoard(el, { interactive: false, orientation: el.dataset.orientation }).setPosition(el.dataset.fen, { orientation: el.dataset.orientation });
  });
}

// ---------------------------------------------------------------------------------------------
// review

async function review() {
  const need = S.settings.depth;
  const candidates = filteredGames().filter((g) => g.pgn && g.moves >= 10 && !(S.reviews.get(key(g))?.depth >= need)).slice(0, S.settings.count);
  S.notice = "";
  if (!candidates.length) { S.notice = "All of these games are already reviewed at this depth."; refreshPanel(); return; }
  S.cancel = false;
  S.progress = { done: 0, total: candidates.length, started: Date.now(), skipped: 0 };
  refreshPanel();
  const p = getPool();
  let next = 0, fatal = null;
  const worker = async () => {
    while (!S.cancel && !fatal) {
      const g = candidates[next++];
      if (!g) return;
      try {
        const a = await p.withEngine((analyse) => reviewGame(g, analyse, need));
        S.reviews.set(key(g), a);
        await db.put("reviews", key(g), a);
      } catch (e) {
        if (/Stockfish/.test(e.message)) { fatal = e; return; }
        S.progress.skipped++;
      }
      S.progress.done++;
      refreshPanel();
    }
  };
  await Promise.all(Array.from({ length: Math.min(p.size, candidates.length) }, worker));
  S.progress = null;
  if (fatal) S.notice = `Could not run the engine: ${fatal.message}`;
  render();
}

// ---------------------------------------------------------------------------------------------
// training

const evaluate = (fen, color, depth) => getPool().withEngine(async (analyse) => winChancesFor(await analyse(fen, Math.min(depth, 12)), fen, color));

function setFeedback(kind, html) {
  S.session.feedback = { kind, html };
  const el = app.querySelector(".feedback");
  if (el) { el.className = `feedback ${kind}`; el.innerHTML = html; }
}

function mountTrainBoard() {
  const el = document.getElementById("train-board");
  const ex = S.session.exercise;
  if (!el || !ex) return;
  const board = createBoard(el, { orientation: ex.to_move, interactive: !S.session.done, onMove: (mv) => onTrainMove(mv, ex) });
  board.setPosition(S.session.fen ?? ex.fen, { orientation: ex.to_move, lastMove: S.session.lastMove });
  if (S.session.done) board.setLocked(true);
}

async function onTrainMove(mv, ex) {
  setFeedback("info", "Checking…");
  const r = await checkAnswer(S.store, ex.id, mv.san, { evaluate });
  if (r.error) { setFeedback("bad", esc(r.error)); return; }
  await saveStore();
  if (!r.correct) { setFeedback("bad", esc(r.message)); render(); return; }
  if (r.solved === false) {
    setFeedback("good", `Correct. ${esc(r.opponent_replied)} was played. Keep going.`);
    S.session = { exercise: r.next, loaded: true, feedback: S.session.feedback };
    setTimeout(render, 450);
    return "keep";
  }
  const lines = [`<b>Correct: ${esc(r.move)}.</b>${r.first_try === false ? " (Counted as a miss: you needed a second try.)" : ""}`];
  if (r.best_line && r.move !== r.engine_best) lines.push(`The engine prefers ${esc(r.best_line)}.`);
  else if (r.best_line) lines.push(`Line: ${esc(r.best_line)}.`);
  if (r.in_your_game && !ex.drill) lines.push(`In your game you played <b>${esc(r.in_your_game.played)}</b>${r.in_your_game.punished_by ? `, and ${esc(r.in_your_game.punished_by)} punished it` : ""}.`);
  if (r.themes?.length) lines.push(`Themes: ${esc(r.themes.join(", "))}.`);
  S.session = { exercise: ex, done: true, loaded: true, fen: mv.fenAfter, lastMove: { from: mv.from, to: mv.to } };
  setFeedback("good", lines.join(" "));
  render();
  return "keep";
}

function reveal() {
  const ex = S.session.exercise;
  const r = revealSolution(S.store, ex.id);
  if (r.error) return;
  saveStore();
  const text = ex.kind === "mine"
    ? `Best was <b>${esc(r.best)}</b>${r.best_line ? ` (${esc(r.best_line)})` : ""}. In your game you played ${esc(r.in_your_game.played)}${r.in_your_game.punished_by ? `, punished by ${esc(r.in_your_game.punished_by)}` : ""}. It will come back soon.`
    : `Solution: <b>${esc(r.solution.join(" "))}</b>. It will come back soon.`;
  S.session = { exercise: ex, done: true, loaded: true, fen: ex.fen };
  setFeedback("info", text);
  render();
}

async function addDrills() {
  const added = addPuzzles(S.store, ENDGAME_DRILLS);
  await saveStore();
  S.session = {};
  S.notice = added ? "" : "The endgame drills are already in your exercises.";
  render();
}

function nextExercise() { S.session = {}; render(); }

async function buildExercises() {
  let added = 0;
  for (const [k, a] of S.reviews) {
    const id = `${a.source}-${a.id}.json`;
    if (S.store.ingested[id]) continue;
    added += addPuzzles(S.store, puzzlesFromAnalysis(a));
    S.store.ingested[id] = true;
  }
  await saveStore();
  S.session = {};
  S.notice = added ? "" : "No new exercises: your reviewed games had no mistake worth training.";
  render();
}

async function fetchPuzzles() {
  S.busy = true;
  showBusy({ title: "Finding Lichess puzzles", detail: "Picked from what your games show you need." });
  try {
    const reviews = [...S.reviews.values()];
    const themes = weaknessThemes(reviews.length >= 5 ? aggregateMistakes(reviews) : null);
    const added = [], seen = new Set(Object.keys(S.store.puzzles));
    for (let i = 0; added.length < 5 && i < 20; i++) {
      const p = await fetchLichessPuzzle({ theme: themes[i % themes.length], difficulty: "easier" });
      if (p && !seen.has(p.id)) { seen.add(p.id); added.push(p); }
      await new Promise((r) => setTimeout(r, 250));
    }
    addPuzzles(S.store, added);
    await saveStore();
  } catch (e) {
    S.notice = `Could not load puzzles: ${e.message}`;
  } finally {
    S.busy = false;
    showBusy(null);
    S.session = {};
    render();
  }
}

// ---------------------------------------------------------------------------------------------
// events

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  if (action === "home") { e.preventDefault(); return; }
  if (action === "nav") { S.view = el.dataset.view; S.notice = ""; S.trainFilter = null; S.session = {}; render(); }
  else if (action === "sync") { const err = await sync(); S.error = err; render(); }
  else if (action === "disconnect") {
    if (!confirm("Delete your games, reviews and training progress from this browser?")) return;
    pool?.terminate(); pool = null; forgetKey();
    await db.wipe();
    Object.assign(S, { accounts: [], games: [], reviews: new Map(), store: emptyStore(), filters: {}, view: "connect", progress: null, session: {}, notice: "" });
    render();
  }
  else if (action === "review") review();
  else if (action === "cancel-review") S.cancel = true;
  else if (action === "build-exercises") buildExercises();
  else if (action === "fetch-puzzles") fetchPuzzles();
  else if (action === "reveal") reveal();
  else if (action === "next-exercise") nextExercise();
  else if (action === "replay") { S.replayBack = S.view; S.replayTarget = { ...el.dataset }; S.view = "replay"; render(); window.scrollTo(0, 0); }
  else if (action === "add-drills") addDrills();
  else if (action === "train-tag") {
    let tag = el.dataset.tag;
    if (tag === "drills") { addPuzzles(S.store, ENDGAME_DRILLS); await saveStore(); tag = "drill"; }
    S.view = "train"; S.trainFilter = { tag }; S.session = {}; render(); }
});

document.addEventListener("change", (e) => {
  const f = e.target.closest("[data-filter]");
  if (f) { S.filters[f.dataset.filter] = f.value || undefined; render(); return; }
  const s = e.target.closest("[data-setting]");
  if (s) S.settings[s.dataset.setting] = Number(s.value);
  if (s) refreshPanel();
});

document.addEventListener("submit", async (e) => {
  if (e.target.id !== "connect-form") return;
  e.preventDefault();
  const form = new FormData(e.target);
  const accounts = ["chesscom", "lichess"].map((p) => ({ platform: p, username: String(form.get(p) ?? "").trim() })).filter((a) => a.username);
  if (!accounts.length) { S.error = "Enter at least one username."; render(); return; }
  if (accounts.some((a) => !/^[A-Za-z0-9_-]{2,40}$/.test(a.username))) { S.error = "Usernames use letters, digits, - and _ only."; render(); return; }
  S.accounts = accounts;
  const err = await sync();
  if (err || !S.games.length) {
    S.accounts = [];
    S.error = err || "No games found for these usernames.";
    render();
    return;
  }
  S.accounts = accounts;
  await db.put("kv", "accounts", accounts);
  S.view = "overview";
  render();
});

// ---------------------------------------------------------------------------------------------

await loadAll();
S.view = S.accounts.length ? "overview" : "connect";
render();
