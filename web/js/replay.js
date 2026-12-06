// Replay of a reviewed game: step through the moves, see the coach's comment on each, try another move.
import { createBoard } from "./board.js";
import { sameMove } from "../core/puzzles.mjs";
import { evalCurve, commentFor, curvePoints, indexFromX, movePairs } from "./replay-model.js";
import { esc } from "./views.js";

export function mountReplay(root, { analysis, title, startPly = 0, evaluate, onBack }) {
  const moves = analysis.moves;
  const orientation = analysis.color === "black" ? "black" : "white";
  const me = analysis.color === "black" ? "b" : "w";
  const curve = evalCurve(moves);
  const pts = curvePoints(curve);
  let idx = Math.min(startPly, moves.length), trying = null, board;
  const fenAt = (i) => (i < moves.length ? moves[i].fen : null);

  // Positions: positions[i] is the position after i plies.
  const positions = [moves[0]?.fen ?? "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"];
  const replay = (async () => { const { Chess } = await import("chess.js"); const c = new Chess(positions[0]); for (const m of moves) { const mv = c.move(m.played); positions.push(c.fen()); m._from = mv.from; m._to = mv.to; } })();

  const shell = `<div class="replay">
    <div class="row"><button class="btn small" data-rp="back">← Back</button><span class="muted">${esc(title)}</span></div>
    <div class="session"><div class="board-wrap"><div id="rp-board"></div></div>
    <div class="panel"><div id="rp-info"></div>
      <div class="row rp-nav"><button class="btn" data-rp="start" aria-label="Start">⏮</button><button class="btn" data-rp="prev" aria-label="Previous move">◀</button><button class="btn" data-rp="next" aria-label="Next move">▶</button><button class="btn" data-rp="end" aria-label="End">⏭</button></div>
      <svg id="rp-curve" class="curve" viewBox="0 0 300 70" preserveAspectRatio="none" role="img" aria-label="Your winning chances during the game"></svg>
      <div class="moves rp-moves" id="rp-moves"></div></div></div></div>`;
  root.innerHTML = shell;
  const $ = (s) => root.querySelector(s);

  function draw() {
    const m = moves[idx - 1];
    const c = commentFor(m);
    $("#rp-info").innerHTML = `<h2 class="prompt">${idx === 0 ? "Start of the game" : `After move ${esc(m.move_no)} ${esc(m.played)}`}</h2>
      <p class="muted">Your winning chances: ${Math.round(curve[idx])}%</p>
      ${trying ? `<div class="feedback info">${trying.html}</div>` : c ? `<div class="feedback ${c.kind === "good" || c.kind === "neutral" ? (c.kind === "good" ? "good" : "") : c.kind === "opp" ? "info" : "bad"}">${esc(c.text)}</div>${c.tryable ? `<button class="btn" data-rp="try">Try another move</button>` : ""}` : ""}`;
    const line = `${pts.map((p) => p.join(",")).join(" ")}`;
    $("#rp-curve").innerHTML = `<rect width="300" height="70" class="curve-bg"/><line x1="0" y1="35" x2="300" y2="35" class="curve-mid"/><polyline points="${line}" class="curve-line"/><line x1="${pts[idx][0]}" y1="0" x2="${pts[idx][0]}" y2="70" class="curve-cur"/>`;
    $("#rp-moves").innerHTML = movePairs(moves).map((row) => {
      const cell = (c) => (c ? `<button class="mv ${c.idx === idx ? "cur" : ""} ${c.cls ? "m-" + c.cls : ""}" data-idx="${c.idx}">${esc(c.san)}</button>` : "");
      return `<span class="no">${row.no}.</span>${cell(row.white)} ${cell(row.black)}`;
    }).join("<br>");
    const cur = $("#rp-moves .cur"), box = $("#rp-moves");
    if (cur) box.scrollTop = cur.offsetTop - box.clientHeight / 2; // scroll the list only, never the page
  }

  function show(i, { keepTry = false } = {}) {
    if (!board) return;
    idx = Math.max(0, Math.min(moves.length, i));
    if (!keepTry) trying = null;
    const m = moves[idx - 1];
    board.setPosition(positions[idx], { orientation, lastMove: m ? { from: m._from, to: m._to } : undefined });
    board.setLocked(true);
    draw();
  }

  function tryMove(ply) {
    // ply is the 1-based number of my move being reconsidered; the position before it is positions[ply - 1].
    const m = moves[ply - 1];
    idx = ply - 1;
    trying = { ply, html: "Find a better move. Click a piece, then where it goes." };
    board.setPosition(positions[ply - 1], { orientation, lastMove: moves[ply - 2] ? { from: moves[ply - 2]._from, to: moves[ply - 2]._to } : undefined });
    board.setLocked(false);
    draw();
    root._try = m;
  }

  async function onMove(mv) {
    const m = root._try;
    if (!m) return;
    const exact = sameMove(mv.san, m.best);
    let ok = exact;
    if (!exact && evaluate) {
      trying.html = "Checking…"; draw();
      try { ok = m.win_before - (await evaluate(mv.fenAfter, me, 12)) < 10; } catch { ok = false; }
    }
    if (ok) {
      trying = { ply: trying.ply, html: `<b>Yes, ${esc(mv.san)}.</b> ${exact ? "That is the engine's choice." : "That holds the position."} ${m.best_line ? `Engine line: ${esc(m.best_line)}.` : ""} You played ${esc(m.played)} in the game.` };
      root._try = null;
      setTimeout(() => board.setLocked(true), 0); // after the board has applied the move
      draw();
      return "keep";
    }
    trying = { ply: trying.ply, html: `${esc(mv.san)} does not hold up. Try again, or move on.` };
    draw();
  }

  root.addEventListener("click", (e) => {
    const rp = e.target.closest("[data-rp]")?.dataset.rp;
    const mvBtn = e.target.closest("[data-idx]");
    if (mvBtn) return show(Number(mvBtn.dataset.idx));
    if (rp === "back") onBack();
    else if (rp === "start") show(0);
    else if (rp === "prev") show(idx - 1);
    else if (rp === "next") show(idx + 1);
    else if (rp === "end") show(moves.length);
    else if (rp === "try") tryMove(idx);
    const svg = e.target.closest("#rp-curve");
    if (svg) { const b = svg.getBoundingClientRect(); show(indexFromX(e.clientX - b.left, b.width, curve.length)); }
  });
  const onKey = (e) => {
    if (e.target.closest?.("input, select, textarea")) return;
    if (e.key === "ArrowLeft") { show(idx - 1); e.preventDefault(); }
    else if (e.key === "ArrowRight") { show(idx + 1); e.preventDefault(); }
    else if (e.key === "Home") show(0);
    else if (e.key === "End") show(moves.length);
  };
  document.addEventListener("keydown", onKey);

  replay.then(() => {
    board = createBoard($("#rp-board"), { orientation, onMove });
    show(idx);
  });
  return () => document.removeEventListener("keydown", onKey);
}
