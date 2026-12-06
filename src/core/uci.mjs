// Parsing of Stockfish's UCI output, shared by the Node engine and the browser worker.

// Builds { cp, mate, best, pv } (White's point of view) from the last "info ... score ... pv ..."
// line and the "bestmove" line of one search.
export function parseSearchResult(fen, lastInfoLine, bestmoveLine) {
  const sign = fen.split(" ")[1] === "w" ? 1 : -1;
  let cp = null, mate = null;
  const m = lastInfoLine?.match(/score (cp|mate) (-?\d+)/);
  if (m) {
    if (m[1] === "cp") cp = sign * Number(m[2]);
    else mate = sign * Number(m[2]);
  }
  const best = bestmoveLine.split(" ")[1];
  const pv = lastInfoLine?.split(" pv ")[1]?.split(" ").slice(0, 6) ?? [];
  return { cp, mate, best: best === "(none)" ? null : best, pv };
}

export const isScoreLine = (line) => typeof line === "string" && line.startsWith("info") && line.includes(" score ") && line.includes(" pv ");
