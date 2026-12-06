// Game filters, shared by the Node server and the website.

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
