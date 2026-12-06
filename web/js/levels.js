// Opponent strength levels (Stockfish Skill Level and search depth). No imports: usable and testable anywhere.
export const LEVELS = [
  { id: "beginner", name: "Beginner", about: "Plays quickly and makes many mistakes", skill: 0, depth: 1 },
  { id: "casual", name: "Casual", about: "Sees simple tactics, misses the rest", skill: 4, depth: 3 },
  { id: "club", name: "Club player", about: "Solid, punishes hanging pieces", skill: 9, depth: 6 },
  { id: "strong", name: "Strong", about: "Hard to beat without a good plan", skill: 15, depth: 10 },
  { id: "master", name: "Full strength", about: "Stockfish at its best", skill: 20, depth: 14 },
];

// A level close to the player's rating (chess.com or Lichess), when known.
export const suggestLevel = (rating) => (!rating ? "casual" : rating < 800 ? "beginner" : rating < 1200 ? "casual" : rating < 1700 ? "club" : rating < 2100 ? "strong" : "master");
