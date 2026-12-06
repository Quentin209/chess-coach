// Endgame technique drills. Many players reach a won ending (queen or rook against a bare king) and still
// draw it: by stalemate, by running out of moves to try, or by the clock. These positions train the finish.
// Best moves were checked with Stockfish; the answer checker also accepts any other move that keeps the win.

const drill = (id, fen, title, goal, best, best_line, tags) => ({
  id: `drill-${id}`, kind: "mine", drill: { title, goal }, fen, turn: "w",
  best, best_line, best_win_pct: 100, played: "a stalemate or a draw", punished_by: null, loss: 100,
  phase: "endgame", tags: ["endgame", "drill", ...tags], move_no: "1.",
  game: { date: "Endgame drill", opening: title, url: "", result: "win" },
});

export const ENDGAME_DRILLS = [
  drill("q-mate-g7", "7k/8/5K2/8/8/8/8/6Q1 w - - 0 1", "Queen: mate, don't stalemate", "Checkmate in one. One tempting queen move stalemates Black.", "Qg7#", "Qg7#", ["stalemate"]),
  drill("q-mate-f8", "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1", "Queen: the quiet move that stalemates", "Checkmate in one. Check that the black king still has a square before you play.", "Qf8#", "Qf8#", ["stalemate"]),
  drill("q-corner", "k7/8/2K5/8/8/8/1Q6/8 w - - 0 1", "Queen and king: finish in the corner", "Checkmate in one. Not every queen move that traps the king is mate.", "Qb7#", "Qb7#", ["stalemate"]),
  drill("r-mate", "k7/8/1K6/8/8/8/8/7R w - - 0 1", "Rook and king: the back-rank finish", "Checkmate in one.", "Rh8#", "Rh8#", ["mate"]),
  drill("q-box", "8/8/8/3k4/8/8/8/KQ6 w - - 0 1", "Queen and king: shrink the box", "Queen against a bare king. Take away rows with the queen, then bring your king.", "Qe1", "Qe1 Kd4 Ka2 Kd5 Kb3 Kd6", ["technique"]),
  drill("r-cut", "8/8/8/8/3k4/8/R7/K7 w - - 0 1", "Rook and king: cut the king off", "Rook against a bare king. Cut the king off along a rank, then march your king over.", "Re2", "Re2 Kd3 Re8 Kd4 Ka2 Kc4", ["technique"]),
  drill("promote", "8/3P4/2K1k3/8/8/8/8/8 w - - 0 1", "Pawn on the seventh: promote", "Your pawn is one step from queening. Take the queen.", "d8=Q", "d8=Q Kf5 Qh4 Kg6", ["technique"]),
];
