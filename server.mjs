#!/usr/bin/env node
// Serveur MCP "chess-coach" : récupère tes parties chess.com, les analyse avec Stockfish,
// et expose des stats pour que Claude te coache.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { syncGames, allGames, filterGames } from "./src/chesscom.mjs";
import { analyzeGame, compactAnalysis, aggregateMistakes, computeStats, THRESHOLDS } from "./src/analyze.mjs";
import { shutdownEngine } from "./src/engine.mjs";
import { config, requireUsername } from "./src/config.mjs";

const server = new McpServer({ name: "chess-coach", version: "0.1.0" });

// Toute erreur (pseudo manquant, réseau, Stockfish absent) revient à Claude comme message lisible.
const safe = (fn) => async (args) => {
  try { return await fn(args); }
  catch (e) { return { isError: true, content: [{ type: "text", text: `Erreur : ${e.message}` }] }; }
};

const json = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 1) }] });
const user = z.string().optional().describe(`Pseudo chess.com (défaut : ${config.username ?? "non configuré"})`);
const filters = {
  username: user,
  time_class: z.enum(["bullet", "blitz", "rapid", "daily"]).optional(),
  time_control: z.string().optional().describe("Cadence exacte chess.com, ex. '600' (10 min), '180+2', '60'"),
  color: z.enum(["white", "black"]).optional(),
  result: z.enum(["win", "loss", "draw"]).optional(),
  since: z.string().optional().describe("Date AAAA-MM-JJ incluse"),
  until: z.string().optional().describe("Date AAAA-MM-JJ incluse"),
  opening: z.string().optional().describe("Sous-chaîne du nom d'ouverture, ex. 'Sicilian'"),
  opponent: z.string().optional(),
  rated: z.boolean().optional(),
};

async function games(args, { autoSync = true } = {}) {
  const u = requireUsername(args.username);
  let gs = await allGames(u);
  if (!gs.length && autoSync) { await syncGames(u); gs = await allGames(u); }
  return filterGames(gs, args);
}

server.tool("sync_games", "Télécharge/met à jour les parties chess.com du joueur dans le cache local. À appeler avant une session de coaching pour avoir les dernières parties.",
  { username: user },
  safe(async ({ username }) => json(await syncGames(requireUsername(username)))));

server.tool("list_games", "Liste les parties (plus récentes d'abord) avec filtres : cadence, couleur, résultat, dates, ouverture, adversaire. Ne renvoie pas le PGN.",
  { ...filters, limit: z.number().int().min(1).max(200).default(20) },
  safe(async (a) => {
    const gs = await games(a);
    return json({ matched: gs.length, games: gs.slice(0, a.limit).map(({ pgn, end_time, ...g }) => g) });
  }));

server.tool("get_game", "Renvoie le PGN complet d'une partie (id = uuid renvoyé par list_games, ou URL chess.com).",
  { id: z.string(), username: user },
  safe(async ({ id, username }) => {
    const gs = await games({ username });
    const g = gs.find((x) => x.id === id || x.url === id || x.url.endsWith("/" + id));
    if (!g) return json({ error: "partie introuvable — lance sync_games ou vérifie l'id" });
    return json(g);
  }));

server.tool("player_stats", "Statistiques globales sans moteur : bilan par cadence/couleur, évolution Elo, comment je perds/gagne (abandon, mat, temps), ouvertures (score %), écart Elo, longueur, heure, tilt (résultat après une défaite, n° de partie dans la session).",
  filters,
  safe(async (a) => json(computeStats(await games(a)))));

server.tool("analyze_game", `Analyse Stockfish coup par coup d'une partie. Renvoie précision, imprécisions/erreurs/gaffes (perte de chances de gain ≥ ${THRESHOLDS.inaccuracy}/${THRESHOLDS.mistake}/${THRESHOLDS.blunder} pts), et pour chacune : coup joué, meilleur coup + variante, phase, pendule, temps passé, réponse adverse qui punit, FEN. 'decisive' marque le coup qui a fait perdre la partie. Sans id : analyse la dernière partie (filtres possibles).`,
  { ...filters, id: z.string().optional(), depth: z.number().int().min(8).max(22).default(config.depth.game), include_opponent_errors: z.boolean().default(false) },
  safe(async (a) => {
    const gs = await games(a);
    const g = a.id ? gs.find((x) => x.id === a.id || x.url === a.id || x.url.endsWith("/" + a.id)) : gs[0];
    if (!g) return json({ error: "aucune partie trouvée" });
    const an = await analyzeGame(g, a.depth);
    return json(compactAnalysis(an, { includeOpp: a.include_opponent_errors }));
  }));

server.tool("mistake_patterns", "Analyse Stockfish de N parties (les plus récentes correspondant aux filtres, cache réutilisé) puis agrège : erreurs par phase, effet de la pression au temps et des coups joués vite, type de gaffes (matériel laissé, échec/mat permis, prise ratée), coups décisifs des défaites, erreurs les plus coûteuses avec FEN. ~5-15 s par partie non encore analysée.",
  { ...filters, games: z.number().int().min(1).max(60).default(15), depth: z.number().int().min(8).max(18).default(config.depth.batch) },
  safe(async (a) => {
    const gs = (await games(a)).slice(0, a.games);
    const analyses = [];
    for (const g of gs) analyses.push(await analyzeGame(g, a.depth));
    if (!analyses.length) return json({ error: "aucune partie ne correspond aux filtres" });
    return json(aggregateMistakes(analyses));
  }));

process.on("exit", shutdownEngine);
await server.connect(new StdioServerTransport());
