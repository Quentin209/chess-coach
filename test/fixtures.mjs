// Synthetic test data, shaped like the real chess.com and Lichess API responses.
// Players are fictional. The game is the Scholar's mate: 3...Nf6?? 4.Qxf7#.

export const SCHOLARS_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[White "bob"]
[Black "alice"]
[Result "1-0"]
[ECO "C23"]
[ECOUrl "https://www.chess.com/openings/Bishops-Opening"]
[TimeControl "600"]

1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:57]} 2. Bc4 {[%clk 0:09:55]} 2... Nc6 {[%clk 0:09:50]} 3. Qh5 {[%clk 0:09:52]} 3... Nf6 {[%clk 0:09:31]} 4. Qxf7# {[%clk 0:09:50]} 1-0
`;

export const chesscomGame = {
  url: "https://www.chess.com/game/live/1000001",
  uuid: "00000000-0000-0000-0000-000000000001",
  pgn: SCHOLARS_PGN,
  time_control: "600",
  end_time: 1764000000,
  rated: true,
  accuracies: { white: 99.1, black: 41.2 },
  time_class: "rapid",
  rules: "chess",
  white: { rating: 1010, result: "win", username: "bob" },
  black: { rating: 1000, result: "checkmated", username: "alice" },
};

export const chesscomVariant = { ...chesscomGame, uuid: "x", rules: "chess960" };

const lichessBase = {
  rated: true,
  variant: "standard",
  speed: "blitz",
  perf: "blitz",
  source: "pool",
  players: {
    white: { user: { name: "Alice", id: "alice" }, rating: 1500, analysis: { accuracy: 81 } },
    black: { user: { name: "carol", id: "carol" }, rating: 1550 },
  },
  opening: { eco: "C50", name: "Italian Game", ply: 5 },
  clock: { initial: 300, increment: 3, totalTime: 420 },
  pgn: `[Event "rated blitz game"]\n[TimeControl "300+3"]\n\n1. e4 { [%clk 0:05:00] } 1... e5 { [%clk 0:05:00] } 2. Nf3 { [%clk 0:05:01] } 2... Nc6 { [%clk 0:05:02] } 3. Bc4 { [%clk 0:05:03] } 1-0\n\n\n`,
};

export const lichessWin = { ...lichessBase, id: "AbCd1234", createdAt: 1764000000000, lastMoveAt: 1764000420000, status: "resign", winner: "white" };
export const lichessDraw = { ...lichessBase, id: "EfGh5678", createdAt: 1764001000000, lastMoveAt: 1764001400000, status: "draw" };
export const lichessAborted = { ...lichessBase, id: "IjKl9012", createdAt: 1764002000000, lastMoveAt: 1764002010000, status: "aborted" };
export const lichessVariant = { ...lichessBase, id: "MnOp3456", variant: "chess960", createdAt: 1764003000000, status: "mate", winner: "black" };

export const lichessNdjson = [lichessWin, lichessDraw, lichessAborted, lichessVariant].map((g) => JSON.stringify(g)).join("\n") + "\n";

// A normalized game with only the fields the stats need.
export function game(overrides = {}) {
  return {
    id: Math.random().toString(36).slice(2), source: "chesscom", url: "https://example.test/g", date: "2026-11-01",
    end_time: 1764000000, time_class: "rapid", time_control: "600", rated: true, color: "white",
    me: "alice", my_rating: 1000, opponent: "bob", opp_rating: 1000, result: "win", termination: "resigned",
    eco: null, opening: "Italian Game", my_accuracy: null, opp_accuracy: null, moves: 60, pgn: "",
    ...overrides,
  };
}

// Position after 1.e4 e5 2.Bc4 Nc6 3.Qh5, Black to move. The right move is 3...g6; 3...Nf6?? allows Qxf7#.
export const afterQh5 = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 3";

export function analysisWithBlunder() {
  return {
    version: 2, id: "g1", source: "chesscom", url: "https://example.test/game", date: "2026-12-01",
    opening: "Bishops Opening", result: "loss", depth: 10,
    moves: [{
      ply: 6, side: "me", class: "blunder", best: "g6", best_line: "g6 Qf3", played: "Nf6", fen: afterQh5,
      win_before: 45, win_after: 0, loss: 45, opp_best_reply: "Qxf7#", phase: "opening", move_no: "3...", time_pressure: false,
    }],
  };
}
