// Play a game against the coach: a weakened Stockfish plays the other side, a full-strength one watches your moves.
import { Chess } from "chess.js";
import { UciWorker } from "./engine-pool.js";
import { createBoard } from "./board.js";
import { whiteWin, classify, moveAccuracy, uciToSan, reviewGame } from "../core/review.mjs";
import { puzzlesFromAnalysis } from "../core/puzzles.mjs";
import { explainMistake } from "./coach.js";
import { esc } from "./views.js";
import { LEVELS, suggestLevel } from "./levels.js";

const START = new Chess().fen();
const pov = (ev, chess, color) => { const w = whiteWin(ev, chess); return color === "w" ? w : 100 - w; };

const RESULT = { win: "Won", loss: "Lost", draw: "Drawn" };
export function setupHtml({ rating, saved, history = [] }) {
  const rec = suggestLevel(rating);
  const resume = saved ? `<section class="card play-setup resume"><h2>Game in progress</h2>
    <p class="muted">Against ${esc(LEVELS.find((l) => l.id === saved.levelId)?.name ?? "the coach")}, you play ${saved.me === "w" ? "White" : "Black"}, ${saved.sans.length} moves played${saved.savedAt ? ` (${esc(saved.savedAt.slice(0, 10))})` : ""}.</p>
    <div class="row"><button class="btn primary" data-play="resume">Resume</button><button class="btn" data-play="discard">Discard</button></div></section>` : "";
  const past = history.length ? `<section class="card play-setup"><h2>Your games against the coach</h2>
    <table><thead><tr><th>Date</th><th>Level</th><th>You</th><th>Result</th><th class="r">Moves</th><th></th></tr></thead><tbody>
    ${history.slice(0, 15).map((g) => `<tr><td>${esc(g.date)}</td><td>${esc(g.level)}</td><td>${g.color === "w" ? "White" : "Black"}</td><td>${esc(RESULT[g.result] ?? g.result)}${g.accuracy != null ? ` · ${g.accuracy}%` : ""}</td><td class="r">${Math.ceil(g.plies / 2)}</td><td class="r"><button class="link" data-action="replay" data-source="coach" data-id="${esc(g.id)}">Replay</button> <button class="link" data-play="copy" data-id="${esc(g.id)}">Copy PGN</button></td></tr>`).join("")}
    </tbody></table></section>` : "";
  return resume + `<section class="card play-setup">
    <h2>Play against the coach</h2>
    <p class="muted">A second engine watches every move you play and tells you, as you go, when a move costs you. After the game, your mistakes become exercises.</p>
    <form id="play-form" class="connect">
      <label>Level <select name="level">${LEVELS.map((l) => `<option value="${l.id}" ${l.id === rec ? "selected" : ""}>${esc(l.name)}: ${esc(l.about)}${l.id === rec ? " (suggested)" : ""}</option>`).join("")}</select></label>
      <label>You play <select name="color"><option value="random">Random</option><option value="white">White</option><option value="black">Black</option></select></label>
      <button class="btn primary" type="submit">Start the game</button>
    </form></section>` + past;
}

export function mountPlay(root, { rating, saveExercises, storage }) {
  let history = [], saved = null, gameId, archived;
  let opp = null, coach = null, board = null, chess, me, level, evals, busy, over, comments, hintSquare;
  const $ = (s) => root.querySelector(s);

  const workers = () => {
    opp ||= new UciWorker();
    coach ||= new UciWorker();
  };

  async function showSetup() {
    board = null;
    [saved, history] = [await storage.load(), (await storage.history()) ?? []];
    root.innerHTML = setupHtml({ rating, saved, history });
  }
  showSetup();
  root.addEventListener("submit", (e) => {
    if (e.target.id !== "play-form") return;
    e.preventDefault();
    const f = new FormData(e.target);
    start(LEVELS.find((l) => l.id === f.get("level")), f.get("color") === "random" ? (Math.random() < 0.5 ? "w" : "b") : f.get("color")[0]);
  });
  root.addEventListener("click", (e) => {
    const a = e.target.closest("[data-play]")?.dataset.play;
    if (a === "hint") hint();
    else if (a === "takeback") takeback();
    else if (a === "resign") finish("resign");
    else if (a === "again") showSetup();
    else if (a === "resume") start(LEVELS.find((l) => l.id === saved.levelId) ?? LEVELS[1], saved.me, saved);
    else if (a === "discard") storage.clear().then(showSetup);
    else if (a === "copy") navigator.clipboard?.writeText(history.find((g) => g.id === e.target.dataset.id)?.pgn ?? "").then(() => { e.target.textContent = "Copied"; });
    else if (a === "review") reviewAndSave();
  });

  async function start(lv, color, resume = null) {
    workers();
    level = lv; me = color; chess = new Chess(); evals = []; comments = []; over = false; busy = false; hintSquare = null; archived = false; gameId = resume?.id ?? `play-${Date.now()}`;
    if (resume) { for (const san of resume.sans) chess.move(san); comments = resume.comments ?? []; }
    await opp.option("Skill Level", level.skill);
    root.innerHTML = `<div class="session"><div class="board-wrap"><div id="play-board"></div></div><div class="panel" id="play-panel"></div></div>`;
    board = createBoard($("#play-board"), { orientation: me === "w" ? "white" : "black", onMove });
    const last = chess.history({ verbose: true }).at(-1);
    board.setPosition(chess.fen(), { orientation: me === "w" ? "white" : "black", lastMove: last ? { from: last.from, to: last.to } : undefined });
    if (chess.isGameOver()) { checkEnd(); return; }
    evaluate();
    panel();
    if (chess.turn() !== me) engineMove();
  }

  // Evaluates the current position with the coach engine; evals[ply] is a promise of the engine's verdict.
  function evaluate() {
    const fen = chess.fen(), ply = chess.history().length;
    evals[ply] = coach.analyse(fen, 10).catch(() => null);
    return evals[ply];
  }

  async function onMove(mv) {
    if (over || busy || chess.turn() !== me) return;
    const ply = chess.history().length;
    const before = evals[ply] ?? coach.analyse(chess.fen(), 10).catch(() => null);
    const fenBefore = chess.fen();
    chess.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
    hintSquare = null;
    judge(ply, mv.san, fenBefore, before);
    if (!checkEnd()) engineMove();
    panel();
    return "keep";
  }

  // The coach's verdict on my move, shown when the engine has looked at the new position.
  async function judge(ply, san, fenBefore, beforeP) {
    const afterP = evaluate();
    const [before, after] = await Promise.all([beforeP, afterP]);
    if (!before || !after) return;
    const posBefore = new Chess(fenBefore);
    const replay = new Chess(fenBefore);
    replay.move(san);
    const loss = Math.max(0, pov(before, posBefore, me) - pov(after, replay, me));
    const cls = classify(loss);
    comments[ply] = { san, cls, loss, win_before: pov(before, posBefore, me), win_after: pov(after, replay, me), best: uciToSan(fenBefore, before.best), reply: uciToSan(replay.fen(), after.best), accuracy: moveAccuracy(loss) };
    panel();
  }

  async function engineMove() {
    busy = true; panel();
    const fen = chess.fen();
    const [uci] = await Promise.all([opp.bestMove(fen, level.depth), new Promise((r) => setTimeout(r, 350))]);
    if (over || chess.fen() !== fen || !uci) { busy = false; panel(); return; }
    const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    board.playMove(m.san);
    evaluate();
    busy = false;
    checkEnd();
    panel();
  }

  function checkEnd() {
    if (!chess.isGameOver()) return false;
    finish(chess.isCheckmate() ? "mate" : chess.isStalemate() ? "stalemate" : chess.isThreefoldRepetition() ? "repetition" : chess.isInsufficientMaterial() ? "insufficient" : "draw");
    return true;
  }

  function finish(how) {
    over = true;
    let result = "draw";
    if (how === "resign") result = "loss";
    else if (how === "mate") result = chess.turn() === me ? "loss" : "win";
    root.dataset.result = result;
    root.dataset.how = how;
    board.setLocked(true);
    archive();
    panel();
  }

  function hint() {
    if (over || busy || chess.turn() !== me) return;
    evals[chess.history().length]?.then((ev) => {
      if (!ev?.best) return;
      hintSquare = ev.best.slice(0, 2);
      board.clearMarks();
      board.mark(hintSquare, "hint");
      panel();
    });
  }

  function takeback() {
    if (over || busy || chess.history().length < 2 || chess.turn() !== me) return;
    chess.undo(); chess.undo();
    comments.length = chess.history().length;
    evals.length = chess.history().length + 1;
    board.setPosition(chess.fen(), { orientation: me === "w" ? "white" : "black" });
    panel();
  }

  function persist() {
    if (!chess || !storage) return;
    if (over) return;
    storage.save({ id: gameId, sans: chess.history(), me, levelId: level.id, comments: comments.map((c) => c ?? null), savedAt: new Date().toISOString() });
  }

  async function archive() {
    if (archived) return;
    archived = true;
    await storage.clear();
    const entry = { id: gameId, date: new Date().toISOString().slice(0, 10), level: level.name, color: me, result: root.dataset.result, how: root.dataset.how, plies: chess.history().length, pgn: chess.pgn(), accuracy: null };
    history = [entry, ...((await storage.history()) ?? [])].slice(0, 50);
    await storage.saveHistory(history);
  }

  function panel() {
    const el = $("#play-panel");
    if (!el) return;
    persist();
    const hist = chess.history();
    const rows = [];
    for (let i = 0; i < hist.length; i += 2) {
      const cell = (p) => (hist[p] ? `<span class="${comments[p]?.cls ? "m-" + comments[p].cls : ""}">${esc(hist[p])}</span>` : "");
      rows.push(`<span class="no">${i / 2 + 1}.</span>${cell(i)} ${cell(i + 1)}`);
    }
    // The latest comment on one of my moves.
    const last = [...comments.keys()].reverse().find((p) => comments[p] && (p % 2 === (me === "w" ? 0 : 1)));
    const c = last != null ? comments[last] : null;
    let note = "";
    if (c) {
      if (c.cls) note = `<div class="feedback bad"><b>${esc(c.san)}: ${esc(c.cls)}.</b> Your winning chances went from ${Math.round(c.win_before)}% to ${Math.round(c.win_after)}%. ${c.best ? `Better was <b>${esc(c.best)}</b>. ` : ""}${c.reply && c.reply !== c.best ? `The strongest reply is ${esc(c.reply)}.` : ""}</div>`;
      else note = `<div class="feedback good">${esc(c.san)}: a good move (${Math.round(c.accuracy)}% accuracy).</div>`;
    }
    const status = over ? resultText() : busy ? "The coach is thinking…" : chess.turn() === me ? "Your move." : "…";
    const actions = over
      ? `<button class="btn primary" data-play="review">Review my game and keep my mistakes</button><button class="btn" data-play="again">New game</button>`
      : `<button class="btn" data-play="hint" ${busy ? "disabled" : ""}>Hint</button><button class="btn" data-play="takeback" ${busy || hist.length < 2 ? "disabled" : ""}>Take back</button><button class="btn" data-play="resign">Resign</button>`;
    el.innerHTML = `<p class="meta">Against: ${esc(level.name)} · you play ${me === "w" ? "White" : "Black"}</p>
      <h2 class="prompt">${esc(status)}</h2>${note}
      <div class="row">${actions}</div>
      <div class="moves">${rows.join("<br>")}</div>
      <div id="play-review"></div>`;
  }

  function resultText() {
    const r = root.dataset.result, how = root.dataset.how;
    if (r === "win") return "You won by checkmate!";
    if (how === "resign") return "You resigned.";
    if (r === "loss") return "You were checkmated.";
    return { stalemate: "Draw by stalemate.", repetition: "Draw by repetition.", insufficient: "Draw: not enough material." }[how] ?? "Draw.";
  }

  async function reviewAndSave() {
    const out = $("#play-review");
    out.innerHTML = `<p class="muted">The coach is going through your game…</p>`;
    const pgn = chess.pgn();
    const game = {
      id: gameId, source: "coach", url: "", date: new Date().toISOString().slice(0, 10), color: me === "w" ? "white" : "black",
      result: root.dataset.result, termination: root.dataset.how, opening: null, time_control: null, pgn, moves: chess.history().length,
    };
    const a = await reviewGame(game, (fen, d) => coach.analyse(fen, d), 10);
    const mistakes = a.moves.filter((m) => m.side === "me" && m.class);
    const added = await saveExercises(a);
    const entry = history.find((g) => g.id === gameId);
    if (entry) { entry.accuracy = a.me.accuracy; await storage.saveHistory(history); }
    out.innerHTML = `<h3>Your game, reviewed</h3>
      <p>Accuracy ${a.me.accuracy ?? "–"}% · ${a.me.blunders} blunder${a.me.blunders === 1 ? "" : "s"}, ${a.me.mistakes} mistake${a.me.mistakes === 1 ? "" : "s"}, ${a.me.inaccuracies} inaccurac${a.me.inaccuracies === 1 ? "y" : "ies"}.</p>
      ${mistakes.filter((m) => m.class !== "inaccuracy").slice(0, 3).map((m) => `<p class="line">${esc(explainMistake(m))}</p>`).join("")}
      <p class="muted">${added ? `${added} exercise${added === 1 ? "" : "s"} added to your training.` : "No new exercise from this game."}</p>`;
  }

  return () => { opp?.terminate(); coach?.terminate(); };
}
