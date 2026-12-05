// Récupération et cache local des parties via l'API publique chess.com (sans auth).
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";

export const DATA = config.dataDir;
const UA = "chess-coach-mcp/0.1";

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 2000));
    return getJson(url);
  }
  if (!res.ok) throw new Error(`chess.com ${res.status} sur ${url}`);
  return res.json();
}

const gamesFile = (user) => path.join(DATA, `games-${user.toLowerCase()}.json`);

export async function loadCache(user) {
  try {
    return JSON.parse(await fs.readFile(gamesFile(user), "utf8"));
  } catch {
    return { user, months: {}, games: {} };
  }
}

async function saveCache(user, cache) {
  await fs.mkdir(DATA, { recursive: true });
  await fs.writeFile(gamesFile(user), JSON.stringify(cache));
}

// Télécharge les archives mensuelles. Les mois passés déjà en cache ne sont pas re-téléchargés ;
// le mois courant (et le précédent) sont toujours rafraîchis.
export async function syncGames(user) {
  const cache = await loadCache(user);
  const { archives } = await getJson(`https://api.chess.com/pub/player/${user.toLowerCase()}/games/archives`);
  const now = new Date();
  const fresh = new Set([0, 1].map((k) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
    return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }));
  let fetched = 0, added = 0;
  for (const url of archives) {
    const month = url.split("/games/")[1];
    if (cache.months[month] && !fresh.has(month)) continue;
    const { games } = await getJson(url);
    fetched++;
    for (const g of games) {
      if (g.rules !== "chess" || !g.pgn) continue;
      const s = summarize(g, user);
      if (!cache.games[s.id]) added++;
      cache.games[s.id] = s;
    }
    cache.months[month] = true;
  }
  cache.syncedAt = new Date().toISOString();
  await saveCache(user, cache);
  return { months_fetched: fetched, new_games: added, total_games: Object.keys(cache.games).length };
}

const DRAWS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

function openingName(pgn) {
  const url = pgn.match(/\[ECOUrl "([^"]+)"\]/)?.[1];
  if (!url) return null;
  return decodeURIComponent(url.split("/openings/")[1] || "").replace(/-/g, " ").replace(/\.\.\./g, "…");
}

export function summarize(g, user) {
  const me = g.white.username.toLowerCase() === user.toLowerCase() ? "white" : "black";
  const opp = me === "white" ? "black" : "white";
  const r = g[me].result;
  const result = r === "win" ? "win" : DRAWS.has(r) ? "draw" : "loss";
  const termination = result === "win" ? g[opp].result : result === "draw" ? r : r; // comment la partie s'est finie
  const id = g.uuid || g.url.split("/").pop();
  const plies = (g.pgn.split(/\n\n/)[1] || "").match(/\d+\.\.\.|\d+\./g)?.length ?? 0;
  return {
    id,
    url: g.url,
    date: new Date(g.end_time * 1000).toISOString().slice(0, 10),
    end_time: g.end_time,
    time_class: g.time_class,
    time_control: g.time_control,
    rated: g.rated,
    color: me,
    my_rating: g[me].rating,
    opponent: g[opp].username,
    opp_rating: g[opp].rating,
    result,
    termination,
    eco: g.pgn.match(/\[ECO "([^"]+)"\]/)?.[1] ?? null,
    opening: openingName(g.pgn),
    my_accuracy: g.accuracies?.[me] ?? null,
    opp_accuracy: g.accuracies?.[opp] ?? null,
    moves: plies,
    pgn: g.pgn,
  };
}

export async function allGames(user) {
  const cache = await loadCache(user);
  return Object.values(cache.games).sort((a, b) => b.end_time - a.end_time);
}

export function filterGames(games, f = {}) {
  return games.filter((g) =>
    (!f.time_class || g.time_class === f.time_class) &&
    (!f.time_control || g.time_control === f.time_control) &&
    (!f.color || g.color === f.color) &&
    (!f.result || g.result === f.result) &&
    (!f.since || g.date >= f.since) &&
    (!f.until || g.date <= f.until) &&
    (!f.opening || (g.opening || "").toLowerCase().includes(f.opening.toLowerCase())) &&
    (!f.opponent || g.opponent.toLowerCase() === f.opponent.toLowerCase()) &&
    (f.rated === undefined || g.rated === f.rated));
}
