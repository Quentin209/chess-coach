// Node-side training: persists the store, uses the local Stockfish, reads the review cache.
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";
import { engine } from "./engine.mjs";
import { analyzeGame } from "./analyze.mjs";
import { ANALYSIS_VERSION, winChancesFor } from "./core/review.mjs";
import { aggregateMistakes } from "./core/stats.mjs";
import { addPuzzles } from "./core/training.mjs";
import { loadStore, saveStore } from "./store.mjs";
import { puzzlesFromAnalysis, weaknessThemes, fetchLichessPuzzle } from "./core/puzzles.mjs";
import { nextFor, checkAnswer, revealSolution } from "./core/session.mjs";

export { ACCEPTABLE_LOSS, parseMove, publicView } from "./core/session.mjs";

// Winning chances (0-100) of `color` after playing `fen`, evaluated with the local engine.
export async function engineEvaluate(fen, color, depth = 12) {
  return winChancesFor(await engine().analyse(fen, depth), fen, color);
}

export async function cachedAnalyses() {
  const dir = path.join(config.dataDir, "analysis");
  const out = [];
  for (const f of await fs.readdir(dir).catch(() => [])) {
    if (!f.endsWith(".json")) continue;
    try {
      const a = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      if (a.version === ANALYSIS_VERSION) out.push({ file: f, analysis: a });
    } catch {}
  }
  return out;
}

// Turns every reviewed game not yet ingested into puzzles. Returns how many puzzles were added
// and whether the store changed (a reviewed game with no usable mistake still gets marked as ingested).
export async function ingestAnalyses(store, analyses, now = new Date()) {
  store.ingested ||= {};
  let added = 0, changed = false;
  for (const { file, analysis } of analyses) {
    if (store.ingested[file]) continue;
    added += addPuzzles(store, puzzlesFromAnalysis(analysis), now);
    store.ingested[file] = true;
    changed = true;
  }
  return { added, changed };
}

// Reviews the given games with Stockfish (cached reviews are reused) and builds exercises from the mistakes.
export async function buildExercises(games, depth) {
  const store = await loadStore();
  const reviewed = [];
  for (const g of games) reviewed.push(await analyzeGame(g, depth));
  const added = addPuzzles(store, reviewed.flatMap(puzzlesFromAnalysis));
  store.ingested ||= {};
  for (const a of reviewed) store.ingested[`${a.source || "chesscom"}-${a.id}.json`] = true;
  await saveStore(store);
  return { games_reviewed: reviewed.length, new_exercises: added, total_exercises: Object.keys(store.puzzles).length };
}

export async function nextExercise(filters = {}, now = new Date()) {
  const store = await loadStore();
  const { changed } = await ingestAnalyses(store, await cachedAnalyses(), now);
  const result = nextFor(store, filters, now);
  if (changed) await saveStore(store);
  if (!result.exercise) {
    result.message += Object.keys(store.puzzles).length
      ? " Add more with build_exercises / fetch_lichess_puzzles."
      : " Run build_exercises (from your own mistakes) or fetch_lichess_puzzles.";
  }
  return result;
}

export async function submitAnswer(id, moveText, { evaluate = engineEvaluate, now = new Date() } = {}) {
  const store = await loadStore();
  const result = await checkAnswer(store, id, moveText, { evaluate, now });
  if (!result.error) await saveStore(store);
  return result;
}

export async function revealExercise(id, now = new Date()) {
  const store = await loadStore();
  const result = revealSolution(store, id, now);
  if (!result.error) await saveStore(store);
  return result;
}

// Fetches Lichess puzzles matching your weaknesses (or a chosen theme) into the store.
export async function fetchLichessPuzzles({ theme, count = 5, difficulty = "easier" } = {}, { fetchOne = fetchLichessPuzzle, pause = 250 } = {}) {
  const store = await loadStore();
  const themes = theme ? [theme] : weaknessThemes(await weaknessAggregate());
  const added = [];
  const seen = new Set(Object.keys(store.puzzles));
  for (let attempt = 0; added.length < count && attempt < count * 4; attempt++) {
    const t = themes[attempt % themes.length];
    const p = await fetchOne({ theme: t, difficulty });
    if (p && !seen.has(p.id)) { seen.add(p.id); added.push(p); }
    if (pause) await new Promise((r) => setTimeout(r, pause));
  }
  addPuzzles(store, added);
  await saveStore(store);
  return { new_puzzles: added.length, themes, difficulty, ratings: added.map((p) => p.rating), total_exercises: Object.keys(store.puzzles).length };
}

export async function weaknessAggregate() {
  const analyses = (await cachedAnalyses()).map((x) => x.analysis);
  return analyses.length ? aggregateMistakes(analyses) : null;
}
