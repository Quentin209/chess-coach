// Exercise store with spaced repetition (Leitner boxes), persisted in data/training.json.
import fs from "node:fs/promises";
import path from "node:path";
import { Chess } from "chess.js";
import { config } from "./config.mjs";

const STORE_VERSION = 1;
const DAY = 86_400_000;
const RETRY_DELAY_MS = 10 * 60_000;

// Box 0 = new or just failed (due now); a correct answer moves the puzzle up one box.
export const BOX_INTERVAL_DAYS = [0, 1, 3, 7, 21];
export const MAX_BOX = BOX_INTERVAL_DAYS.length - 1;

const storeFile = () => path.join(config.dataDir, "training.json");

export async function loadStore() {
  try {
    const s = JSON.parse(await fs.readFile(storeFile(), "utf8"));
    if (s.version === STORE_VERSION) return s;
  } catch {}
  return { version: STORE_VERSION, puzzles: {}, history: [] };
}

export async function saveStore(store) {
  await fs.mkdir(config.dataDir, { recursive: true });
  const file = storeFile();
  await fs.writeFile(file + ".tmp", JSON.stringify(store));
  await fs.rename(file + ".tmp", file); // atomic
}

// Adds puzzles that are not in the store yet. Returns how many were new.
export function addPuzzles(store, puzzles, now = new Date()) {
  let added = 0;
  for (const p of puzzles) {
    if (store.puzzles[p.id]) continue;
    store.puzzles[p.id] = { ...p, box: 0, due: now.toISOString(), attempts: 0, correct: 0, createdAt: now.toISOString() };
    added++;
  }
  return added;
}

// Records the outcome of a puzzle: promotes it on success, sends it back to box 0 on failure.
export function recordResult(store, id, correct, now = new Date()) {
  const p = store.puzzles[id];
  p.attempts++;
  if (correct) p.correct++;
  p.box = correct ? Math.min(MAX_BOX, p.box + 1) : 0;
  // A failed puzzle comes back later in the same session, not right away.
  const wait = correct ? BOX_INTERVAL_DAYS[p.box] * DAY : RETRY_DELAY_MS;
  p.due = new Date(now.getTime() + wait).toISOString();
  p.lastSeen = now.toISOString();
  delete p.pending;
  store.history.push({ t: now.toISOString(), id, kind: p.kind, correct, tags: p.tags ?? p.themes ?? [], box: p.box });
  return p;
}

// Next puzzle to work on: the one waiting the longest among those due, optionally filtered.
export function pickDue(store, { kind, tag, phase } = {}, now = new Date()) {
  const due = Object.values(store.puzzles).filter((p) =>
    new Date(p.due) <= now &&
    (!kind || p.kind === kind) &&
    (!phase || p.phase === phase) &&
    (!tag || (p.tags ?? []).includes(tag) || (p.themes ?? []).includes(tag)));
  // A multi-move puzzle already under way comes first so an interrupted session resumes.
  const started = (p) => ((p.step ?? 0) > 0 ? 1 : 0);
  return due.sort((a, b) => started(b) - started(a) || new Date(a.due) - new Date(b.due) || a.box - b.box)[0] ?? null;
}

// Plain-text board, from the point of view of the side to move.
export function renderBoard(fen) {
  const chess = new Chess(fen);
  const black = chess.turn() === "b";
  const rows = chess.board().map((row, r) => ({
    rank: 8 - r,
    cells: row.map((sq) => (sq ? (sq.color === "w" ? sq.type.toUpperCase() : sq.type) : ".")),
  }));
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const ordered = black ? [...rows].reverse().map((r) => ({ ...r, cells: [...r.cells].reverse() })) : rows;
  const fileRow = "   " + (black ? [...files].reverse() : files).join(" ");
  return [fileRow, ...ordered.map((r) => `${r.rank}  ${r.cells.join(" ")}`), fileRow].join("\n");
}

export function trainingStats(store, now = new Date()) {
  const puzzles = Object.values(store.puzzles);
  const byBox = Object.fromEntries(BOX_INTERVAL_DAYS.map((_, i) => [`box_${i}`, puzzles.filter((p) => p.box === i).length]));
  const rate = (hs) => (hs.length ? +((100 * hs.filter((h) => h.correct).length) / hs.length).toFixed(1) : null);
  const recent = store.history.slice(-30);
  const earlier = store.history.slice(-60, -30);

  const tagStats = {};
  for (const h of store.history) for (const t of new Set(h.tags)) (tagStats[t] ||= []).push(h);
  const byTag = Object.entries(tagStats)
    .filter(([, hs]) => hs.length >= 3)
    .map(([tag, hs]) => ({ tag, attempts: hs.length, success_pct: rate(hs) }))
    .sort((a, b) => a.success_pct - b.success_pct);

  const days = new Set(store.history.map((h) => h.t.slice(0, 10)));
  // Consecutive days with at least one attempt, ending today (or yesterday if you haven't trained yet today).
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  let streak = 0;
  let d = days.has(day(now)) ? now.getTime() : now.getTime() - DAY;
  while (days.has(day(d))) { streak++; d -= DAY; }

  return {
    puzzles: puzzles.length,
    mine: puzzles.filter((p) => p.kind === "mine").length,
    lichess: puzzles.filter((p) => p.kind === "lichess").length,
    due_now: puzzles.filter((p) => new Date(p.due) <= now).length,
    mastered: puzzles.filter((p) => p.box === MAX_BOX).length,
    by_box: byBox,
    attempts: store.history.length,
    success_pct: { all: rate(store.history), last_30: rate(recent), previous_30: rate(earlier) },
    weakest_tags: byTag.slice(0, 8),
    days_trained_streak: streak,
  };
}
