// End-to-end checks that need local binaries but no network:
// the MCP server over stdio, and a real Stockfish review (skipped when Stockfish is missing).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = mkdtempSync(path.join(os.tmpdir(), "chess-coach-test-"));

let analyze, engineMod, sources, fixtures, stockfish;
before(async () => {
  process.env.CHESS_COACH_CONFIG = "/nonexistent/config.json";
  process.env.CHESS_COACH_DATA = dataDir;
  delete process.env.CHESSCOM_USER;
  delete process.env.LICHESS_USER;
  analyze = await import("../src/analyze.mjs");
  engineMod = await import("../src/engine.mjs");
  sources = await import("../src/core/sources/chesscom.mjs");
  fixtures = await import("./fixtures.mjs");
  const bin = engineMod.stockfishBinary();
  stockfish = (bin !== "stockfish" && existsSync(bin)) || spawnSync("which", ["stockfish"]).status === 0;
});
after(() => {
  engineMod?.shutdownEngine();
  rmSync(dataDir, { recursive: true, force: true });
});

test("MCP server lists its tools and reports a missing username as a tool error", async () => {
  const env = { ...process.env, CHESS_COACH_CONFIG: "/nonexistent/config.json", CHESS_COACH_DATA: dataDir };
  delete env.CHESSCOM_USER;
  delete env.LICHESS_USER;
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, "server.mjs")], env }));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "analyze_game", "build_exercises", "fetch_lichess_puzzles", "get_game", "list_games", "mistake_patterns",
      "next_exercise", "player_stats", "reveal_exercise", "submit_answer", "sync_games", "training_stats",
    ]);
    const res = await client.callTool({ name: "player_stats", arguments: {} });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /no username configured/);
  } finally {
    await client.close();
  }
});

test("Stockfish finds that 3...Nf6 is a blunder in the Scholar's mate", { timeout: 60000 }, async (t) => {
  if (!stockfish) return t.skip("Stockfish not installed");
  const game = sources.normalizeChesscom(fixtures.chesscomGame, "alice");
  const a = await analyze.analyzeGame(game, 10);
  const nf6 = a.moves.find((m) => m.played === "Nf6");
  assert.equal(nf6.class, "blunder");
  assert.equal(nf6.opp_best_reply, "Qxf7#");
  assert.equal(a.decisive_ply, nf6.ply);
  assert.equal(a.eval_curve.at(-1), "mate");
  // The second call is served from the cache.
  assert.deepEqual(await analyze.analyzeGame(game, 10), a);
  assert.ok(existsSync(path.join(dataDir, "analysis", `chesscom-${game.id}.json`)));
});
