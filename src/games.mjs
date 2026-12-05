// Local game cache: one JSON file per account, merged across platforms on read.
import fs from "node:fs/promises";
import path from "node:path";
import { config, resolveAccounts } from "./config.mjs";
import { fetchChesscom } from "./sources/chesscom.mjs";
import { fetchLichess } from "./sources/lichess.mjs";

const FETCHERS = { chesscom: fetchChesscom, lichess: fetchLichess };
const CACHE_VERSION = 2;

const cacheFile = ({ platform, username }) => path.join(config.dataDir, `games-${platform}-${username.toLowerCase()}.json`);

async function loadCache(account) {
  try {
    const c = JSON.parse(await fs.readFile(cacheFile(account), "utf8"));
    if (c.version === CACHE_VERSION) return c;
  } catch {}
  return { version: CACHE_VERSION, ...account, state: {}, games: {} };
}

async function saveCache(account, cache) {
  await fs.mkdir(config.dataDir, { recursive: true });
  const file = cacheFile(account);
  await fs.writeFile(file + ".tmp", JSON.stringify(cache));
  await fs.rename(file + ".tmp", file); // atomic: never leave a half-written cache
}

export async function syncAccount(account) {
  const cache = await loadCache(account);
  const { games, state, requests } = await FETCHERS[account.platform](account.username, cache.state);
  let added = 0;
  for (const g of games) {
    if (!cache.games[g.id]) added++;
    cache.games[g.id] = g;
  }
  cache.state = state;
  cache.syncedAt = new Date().toISOString();
  await saveCache(account, cache);
  return { ...account, requests, new_games: added, total_games: Object.keys(cache.games).length };
}

export async function syncGames(args = {}) {
  const out = [];
  for (const account of resolveAccounts(args)) out.push(await syncAccount(account));
  return out;
}

// All games of the selected accounts, most recent first. Syncs an account whose cache is empty.
export async function loadGames(args = {}, { autoSync = true } = {}) {
  const all = [];
  for (const account of resolveAccounts(args)) {
    let cache = await loadCache(account);
    if (!Object.keys(cache.games).length && autoSync) {
      await syncAccount(account);
      cache = await loadCache(account);
    }
    all.push(...Object.values(cache.games));
  }
  return all.sort((a, b) => b.end_time - a.end_time);
}

export function filterGames(games, f = {}) {
  const lc = (s) => (s || "").toLowerCase();
  return games.filter((g) =>
    (!f.platform || g.source === f.platform) &&
    (!f.time_class || g.time_class === f.time_class) &&
    (!f.time_control || g.time_control === f.time_control) &&
    (!f.color || g.color === f.color) &&
    (!f.result || g.result === f.result) &&
    (!f.since || g.date >= f.since) &&
    (!f.until || g.date <= f.until) &&
    (!f.opening || lc(g.opening).includes(lc(f.opening))) &&
    (!f.opponent || lc(g.opponent) === lc(f.opponent)) &&
    (f.rated === undefined || g.rated === f.rated));
}

export function findGame(games, id) {
  return games.find((g) => g.id === id || g.url === id || g.url.split("/").includes(id));
}
