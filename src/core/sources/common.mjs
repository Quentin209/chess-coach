// Helpers shared by the game sources.

// Identifies the client, as both chess.com and Lichess ask. No personal data in it.
export const USER_AGENT = "chess-coach-mcp/0.2 (+https://github.com/Quentin209/chess-coach)";

// Terminations that end a game in a draw (chess.com codes; Lichess codes are mapped onto these).
export const DRAW_TERMINATIONS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient", "draw"]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Browsers do not let a page set User-Agent; Node sends it, as both APIs ask for.
const IN_BROWSER = typeof document !== "undefined" || typeof WorkerGlobalScope !== "undefined";

export async function fetchWithRetry(url, { headers = {}, notFound, retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: IN_BROWSER ? headers : { "User-Agent": USER_AGENT, ...headers } });
    if (res.status === 404 && notFound) throw new Error(notFound);
    if (res.status === 429 && attempt < retries) { await sleep(2000 * (attempt + 1)); continue; }
    if (res.status === 429) throw new Error(`rate limited by ${new URL(url).host}; wait a minute and retry`);
    if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${res.status} for ${url}`);
    return res;
  }
}

export async function getJson(url, opts) {
  return (await fetchWithRetry(url, opts)).json();
}

// Number of half-moves in a PGN (comments, move numbers, NAGs and the result are ignored).
export function countPlies(pgn) {
  const body = pgn.replace(/^\[.*\]\s*$/gm, "").replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ");
  return body
    .split(/\s+/)
    .filter((t) => t && !/^\d+\.+$/.test(t) && !/^\$\d+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t))
    .map((t) => t.replace(/^\d+\.+/, ""))
    .filter(Boolean).length;
}
