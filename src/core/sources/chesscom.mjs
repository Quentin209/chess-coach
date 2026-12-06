// chess.com Published-Data API (public, no auth): https://www.chess.com/news/view/published-data-api
import { getJson, countPlies, DRAW_TERMINATIONS } from "./common.mjs";

const API = "https://api.chess.com/pub/player";

// Fetches monthly archives. Past months already in `state.months` are skipped;
// the current and previous month are always refreshed (games may still be added).
// `onProgress({ done, total, games })` is called after each month, for a progress bar.
// `maxMonths` limits a first sync to the most recent months (useful in the browser for prolific players).
export async function fetchChesscom(username, state = {}, { now = new Date(), onProgress, maxMonths } = {}) {
  const months = { ...(state.months || {}) };
  const { archives } = await getJson(`${API}/${encodeURIComponent(username.toLowerCase())}/games/archives`, {
    notFound: `chess.com player "${username}" not found`,
  });
  const fresh = new Set([0, 1].map((k) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }));
  const games = [];
  let requests = 0;
  const recent = maxMonths && !Object.keys(months).length ? archives.slice(-maxMonths) : archives;
  const pending = recent.filter((url) => !months[url.split("/games/")[1]] || fresh.has(url.split("/games/")[1]));
  for (const url of pending) {
    const month = url.split("/games/")[1];
    const data = await getJson(url);
    requests++;
    for (const g of data.games || []) {
      const n = normalizeChesscom(g, username);
      if (n) games.push(n);
    }
    months[month] = true;
    onProgress?.({ done: requests, total: pending.length, games: games.length });
  }
  return { games, state: { months }, requests };
}

function openingFromPgn(pgn) {
  const url = pgn.match(/\[ECOUrl "([^"]+)"\]/)?.[1];
  if (!url) return null;
  return decodeURIComponent(url.split("/openings/")[1] || "").replace(/-/g, " ").replace(/\.\.\./g, "…") || null;
}

// chess.com game JSON -> normalized game (see README "Data model"). Returns null for variants.
export function normalizeChesscom(g, username) {
  if (g.rules !== "chess" || !g.pgn) return null;
  const me = g.white.username.toLowerCase() === username.toLowerCase() ? "white" : "black";
  const opp = me === "white" ? "black" : "white";
  const r = g[me].result;
  const result = r === "win" ? "win" : DRAW_TERMINATIONS.has(r) ? "draw" : "loss";
  return {
    id: g.uuid || g.url.split("/").pop(),
    source: "chesscom",
    url: g.url,
    date: new Date(g.end_time * 1000).toISOString().slice(0, 10),
    end_time: g.end_time,
    time_class: g.time_class, // bullet | blitz | rapid | daily
    time_control: g.time_control, // "600", "180+2", "1/86400"
    rated: g.rated,
    color: me,
    me: g[me].username,
    my_rating: g[me].rating ?? null,
    opponent: g[opp].username,
    opp_rating: g[opp].rating ?? null,
    result,
    // How the game ended: the loser's code on a win, our own code otherwise.
    termination: result === "win" ? g[opp].result : r,
    eco: g.pgn.match(/\[ECO "([^"]+)"\]/)?.[1] ?? null,
    opening: openingFromPgn(g.pgn),
    my_accuracy: g.accuracies?.[me] ?? null,
    opp_accuracy: g.accuracies?.[opp] ?? null,
    moves: countPlies(g.pgn),
    pgn: g.pgn,
  };
}
