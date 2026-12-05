#!/usr/bin/env node
// chess-coach MCP server: fetches your chess.com / Lichess games, reviews them with Stockfish,
// and exposes stats so Claude can coach you.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { syncGames, loadGames, filterGames, findGame } from "./src/games.mjs";
import { analyzeGame, compactAnalysis, THRESHOLDS } from "./src/analyze.mjs";
import { computeStats, aggregateMistakes } from "./src/stats.mjs";
import { shutdownEngine } from "./src/engine.mjs";
import { config, PLATFORMS } from "./src/config.mjs";

const VERSION = "0.2.0";
const server = new McpServer({ name: "chess-coach", version: VERSION });

// Any failure (no username, network, missing Stockfish) reaches Claude as a readable message.
const safe = (fn) => async (args) => {
  try { return await fn(args); }
  catch (e) { return { isError: true, content: [{ type: "text", text: `Error: ${e.message}` }] }; }
};
const json = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 1) }] });

const configured = PLATFORMS.filter((p) => config.usernames[p]).map((p) => `${p}: ${config.usernames[p]}`).join(", ") || "none";
const account = {
  username: z.string().optional().describe(`Player to look at. Defaults to the configured accounts (${configured}).`),
  platform: z.enum(PLATFORMS).optional().describe("Restrict to one platform. Required with 'username' for Lichess."),
};
const filters = {
  ...account,
  time_class: z.enum(["bullet", "blitz", "rapid", "classical", "daily"]).optional(),
  time_control: z.string().optional().describe("Exact time control, e.g. '600' (10 min), '180+2', '300+3'"),
  color: z.enum(["white", "black"]).optional(),
  result: z.enum(["win", "loss", "draw"]).optional(),
  since: z.string().optional().describe("YYYY-MM-DD, inclusive"),
  until: z.string().optional().describe("YYYY-MM-DD, inclusive"),
  opening: z.string().optional().describe("Substring of the opening name, e.g. 'Sicilian'"),
  opponent: z.string().optional(),
  rated: z.boolean().optional(),
};

const games = async (args) => filterGames(await loadGames(args), args);

server.tool("sync_games",
  "Download new games from chess.com and/or Lichess into the local cache. Run it at the start of a coaching session.",
  account,
  safe(async (a) => json(await syncGames(a))));

server.tool("list_games",
  "List games, most recent first, with filters (platform, time control, colour, result, dates, opening, opponent). No PGN.",
  { ...filters, limit: z.number().int().min(1).max(200).default(20) },
  safe(async (a) => {
    const gs = await games(a);
    return json({ matched: gs.length, games: gs.slice(0, a.limit).map(({ pgn, end_time, ...g }) => g) });
  }));

server.tool("get_game",
  "Full record and PGN of one game, by id (from list_games) or URL.",
  { id: z.string(), ...account },
  safe(async (a) => {
    const g = findGame(await loadGames(a), a.id);
    return json(g ?? { error: "game not found: run sync_games or check the id" });
  }));

server.tool("player_stats",
  "Engine-free overview: results by time control, colour and platform, rating trend, how games are lost and won (mate, resignation, time, abandonment), openings (score %), rating gap, game length, time of day, tilt (results right after a loss, game number in the session).",
  filters,
  safe(async (a) => json(computeStats(await games(a)))));

server.tool("analyze_game",
  `Move-by-move Stockfish review of one game. Returns accuracy and every inaccuracy / mistake / blunder (a drop of at least ${THRESHOLDS.inaccuracy} / ${THRESHOLDS.mistake} / ${THRESHOLDS.blunder} points of winning chance), each with the best move and line, the phase, clock and time spent, the opponent reply that punishes it, and the FEN. 'decisive' marks the move that lost the game. Without an id, reviews the latest game matching the filters.`,
  { ...filters, id: z.string().optional(), depth: z.number().int().min(8).max(22).default(config.depth.game), include_opponent_errors: z.boolean().default(false) },
  safe(async (a) => {
    const gs = await games(a);
    const g = a.id ? findGame(gs, a.id) : gs[0];
    if (!g) return json({ error: "no game found" });
    return json(compactAnalysis(await analyzeGame(g, a.depth), { includeOpponent: a.include_opponent_errors }));
  }));

server.tool("mistake_patterns",
  "Stockfish review of the N most recent games matching the filters (cached reviews are reused), aggregated: errors by phase, effect of time pressure and fast moves, blunder types (material left hanging, allowed check, missed capture or check), thrown wins, decisive mistakes, and the costliest errors as FEN positions to train on. About 5-10 s per game not yet reviewed.",
  { ...filters, games: z.number().int().min(1).max(60).default(15), depth: z.number().int().min(8).max(18).default(config.depth.batch) },
  safe(async (a) => {
    const selected = (await games(a)).slice(0, a.games);
    if (!selected.length) return json({ error: "no game matches these filters" });
    const analyses = [];
    for (const g of selected) analyses.push(await analyzeGame(g, a.depth));
    return json(aggregateMistakes(analyses));
  }));

process.on("exit", shutdownEngine);
await server.connect(new StdioServerTransport());
