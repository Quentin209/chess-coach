// A small interactive chessboard: click a piece, then a highlighted square. No dependencies besides chess.js.
import { Chess } from "chess.js";

// U+FE0E asks for the text glyph: iOS would otherwise draw the pawn as an emoji.
const GLYPH = { k: "♚︎", q: "♛︎", r: "♜︎", b: "♝︎", n: "♞︎", p: "♟︎" };
const FILES = "abcdefgh";

export function createBoard(root, { onMove, orientation = "white", interactive = true } = {}) {
  const chess = new Chess();
  let selected = null;
  let targets = [];
  let last = null; // { from, to }
  let marks = {}; // square -> css class, for hints and solutions
  let locked = !interactive;
  let flipped = orientation === "black";
  let pendingPromotion = null;

  root.classList.add("board");
  root.setAttribute("role", "grid");

  function squareName(row, col) {
    const file = flipped ? 7 - col : col;
    const rank = flipped ? row + 1 : 8 - row;
    return FILES[file] + rank;
  }

  function render() {
    const checkSquare = chess.inCheck() ? kingSquare(chess.turn()) : null;
    let html = "";
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sq = squareName(row, col);
        const piece = chess.get(sq);
        const dark = (FILES.indexOf(sq[0]) + Number(sq[1])) % 2 === 0;
        const cls = ["sq", dark ? "dark" : "light"];
        if (sq === selected) cls.push("selected");
        if (targets.includes(sq)) cls.push(piece ? "capture" : "target");
        if (last && (sq === last.from || sq === last.to)) cls.push("last");
        if (sq === checkSquare) cls.push("check");
        if (marks[sq]) cls.push(marks[sq]);
        const coord = (col === 0 ? `<i class="rank">${sq[1]}</i>` : "") + (row === 7 ? `<i class="file">${sq[0]}</i>` : "");
        html += `<div class="${cls.join(" ")}" data-sq="${sq}" role="gridcell" aria-label="${sq}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : ""}">${coord}${piece ? `<span class="piece ${piece.color}">${GLYPH[piece.type]}</span>` : ""}</div>`;
      }
    }
    if (pendingPromotion) {
      const color = chess.turn();
      html += `<div class="promo" role="dialog" aria-label="Choose a piece">${["q", "r", "b", "n"].map((t) => `<button data-promo="${t}" class="piece ${color}" aria-label="${t}">${GLYPH[t]}</button>`).join("")}</div>`;
    }
    root.innerHTML = html;
  }

  function kingSquare(color) {
    for (const row of chess.board()) for (const sq of row) if (sq && sq.type === "k" && sq.color === color) return sq.square;
    return null;
  }

  function select(sq) {
    selected = sq;
    targets = sq ? chess.moves({ square: sq, verbose: true }).map((m) => m.to) : [];
    render();
  }

  async function play(from, to, promotion) {
    const probe = new Chess(chess.fen());
    let move;
    try { move = probe.move({ from, to, promotion }); } catch { return select(null); }
    selected = null;
    targets = [];
    locked = true;
    const result = await onMove?.({ from, to, promotion, san: move.san, uci: from + to + (promotion ?? ""), fenBefore: chess.fen(), fenAfter: probe.fen() });
    // The caller decides whether the move stays on the board (by calling setPosition).
    if (result === "keep") { chess.load(probe.fen()); last = { from, to }; }
    locked = false;
    render();
  }

  root.addEventListener("click", (e) => {
    const promo = e.target.closest("[data-promo]");
    if (promo && pendingPromotion) {
      const { from, to } = pendingPromotion;
      pendingPromotion = null;
      return play(from, to, promo.dataset.promo);
    }
    if (locked) return;
    const el = e.target.closest("[data-sq]");
    if (!el) return;
    const sq = el.dataset.sq;
    if (selected && targets.includes(sq)) {
      const piece = chess.get(selected);
      if (piece.type === "p" && (sq[1] === "8" || sq[1] === "1")) {
        pendingPromotion = { from: selected, to: sq };
        selected = null;
        targets = [];
        return render();
      }
      return play(selected, sq);
    }
    const piece = chess.get(sq);
    if (piece && piece.color === chess.turn() && sq !== selected) select(sq);
    else select(null);
  });

  return {
    setPosition(fen, opts = {}) {
      chess.load(fen);
      if (opts.orientation) flipped = opts.orientation === "black";
      last = opts.lastMove ?? null;
      selected = null;
      targets = [];
      marks = {};
      pendingPromotion = null;
      render();
    },
    // Plays a move on the board without asking the caller (e.g. the opponent's reply).
    playMove(san) {
      const m = chess.move(san);
      last = { from: m.from, to: m.to };
      marks = {};
      render();
      return m;
    },
    mark(square, cls) { marks[square] = cls; render(); },
    clearMarks() { marks = {}; render(); },
    setLocked(v) { locked = v; },
    get fen() { return chess.fen(); },
    get turn() { return chess.turn(); },
  };
}
