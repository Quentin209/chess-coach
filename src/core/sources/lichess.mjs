// Lichess game export (public, no auth): GET /api/games/user/{username}, NDJSON.
// Spec: https://github.com/lichess-org/api (operation apiGamesUser).
import { fetchWithRetry, countPlies } from "./common.mjs";

const SPEEDS = { ultraBullet: "bullet", bullet: "bullet", blitz: "blitz", rapid: "rapid", classical: "classical", correspondence: "daily" };

// Lichess status -> chess.com-style termination code, so stats treat both sources alike.
const STATUS = {
  mate: "checkmated", resign: "resigned", outoftime: "timeout", timeout: "abandoned",
  stalemate: "stalemate", draw: "draw", insufficientMaterialClaim: "insufficient", cheat: "cheat",
};

// Lichess streams ~20 games/s to anonymous clients, so one sync is capped at this many games.
// The first sync takes the most recent ones; later syncs only fetch games newer than the last one.
export const LICHESS_MAX_GAMES_PER_SYNC = 1000;

// `onProgress({ games, total })` is called as games stream in, for a progress bar.
export async function fetchLichess(username, state = {}, { maxGames = LICHESS_MAX_GAMES_PER_SYNC, onProgress } = {}) {
  const params = new URLSearchParams({ pgnInJson: "true", clocks: "true", opening: "true", accuracy: "true", max: String(maxGames) });
  if (state.since) params.set("since", String(state.since));
  const res = await fetchWithRetry(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}`, {
    headers: { Accept: "application/x-ndjson" },
    notFound: `Lichess player "${username}" not found`,
  });
  const games = [];
  let maxCreatedAt = 0;
  await readNdjson(res, (g) => {
    maxCreatedAt = Math.max(maxCreatedAt, g.createdAt || 0);
    const n = normalizeLichess(g, username);
    if (n) games.push(n);
    onProgress?.({ games: games.length, total: maxGames });
  });
  return { games, state: { since: Math.max(state.since || 0, maxCreatedAt ? maxCreatedAt + 1 : 0) || undefined }, requests: 1 };
}

// Reads an NDJSON response line by line as it streams (works in Node and in browsers).
async function readNdjson(res, onObject) {
  if (!res.body?.getReader) {
    for (const line of (await res.text()).split("\n")) if (line.trim()) onObject(JSON.parse(line));
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line.trim()) onObject(JSON.parse(line));
    }
    if (done) break;
  }
  if (buffer.trim()) onObject(JSON.parse(buffer));
}

export function parseLichessNdjson(text, username) {
  const games = [];
  let maxCreatedAt = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const g = JSON.parse(line);
    maxCreatedAt = Math.max(maxCreatedAt, g.createdAt || 0);
    const n = normalizeLichess(g, username);
    if (n) games.push(n);
  }
  return { games, maxCreatedAt };
}

const playerName = (p) => p?.user?.name ?? (p?.aiLevel ? `Stockfish level ${p.aiLevel}` : "Anonymous");

// Lichess game JSON -> normalized game. Returns null for variants and unfinished/aborted games.
export function normalizeLichess(g, username) {
  if (g.variant !== "standard" || !g.pgn) return null;
  const termination = STATUS[g.status];
  if (!termination) return null; // created, started, aborted, noStart, unknownFinish, variantEnd
  const me = g.players.white?.user?.name?.toLowerCase() === username.toLowerCase() ? "white" : "black";
  const opp = me === "white" ? "black" : "white";
  const result = g.winner ? (g.winner === me ? "win" : "loss") : "draw";
  const tc = g.clock ? (g.clock.increment ? `${g.clock.initial}+${g.clock.increment}` : String(g.clock.initial)) : null;
  const end = Math.round((g.lastMoveAt || g.createdAt) / 1000);
  return {
    id: g.id,
    source: "lichess",
    url: `https://lichess.org/${g.id}${me === "black" ? "/black" : ""}`,
    date: new Date(end * 1000).toISOString().slice(0, 10),
    end_time: end,
    time_class: SPEEDS[g.speed] ?? g.speed,
    time_control: tc ?? (g.daysPerTurn ? `1/${g.daysPerTurn * 86400}` : null),
    rated: g.rated,
    color: me,
    me: playerName(g.players[me]),
    my_rating: g.players[me]?.rating ?? null,
    opponent: playerName(g.players[opp]),
    opp_rating: g.players[opp]?.rating ?? null,
    result,
    termination,
    eco: g.opening?.eco ?? null,
    opening: g.opening?.name ?? null,
    my_accuracy: g.players[me]?.analysis?.accuracy ?? null,
    opp_accuracy: g.players[opp]?.analysis?.accuracy ?? null,
    moves: countPlies(g.pgn),
    pgn: g.pgn,
  };
}
