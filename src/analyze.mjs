// Node-side game review: runs the shared review logic with the local Stockfish and caches it on disk.
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";
import { engine } from "./engine.mjs";
import { ANALYSIS_VERSION, reviewGame } from "./core/review.mjs";

export * from "./core/review.mjs";

const cacheFile = (game) => path.join(config.dataDir, "analysis", `${game.source || "chesscom"}-${game.id}.json`);

export async function analyzeGame(game, depth = config.depth.game) {
  const file = cacheFile(game);
  try {
    const cached = JSON.parse(await fs.readFile(file, "utf8"));
    if (cached.version === ANALYSIS_VERSION && cached.depth >= depth) return cached;
  } catch {}

  const eng = engine();
  const out = await reviewGame(game, (fen, d) => eng.analyse(fen, d), depth);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(out));
  return out;
}
