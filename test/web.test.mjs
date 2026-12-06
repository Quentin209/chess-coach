import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { statFindings, reviewFindings, explainMistake, openingLabel, headline } from "../web/js/coach.js";
import { esc, connectView } from "../web/js/views.js";
import { buildSite } from "../scripts/build-site.mjs";

const rec = (w, d, l) => ({ n: w + d + l, w, d, l, score_pct: Math.round((100 * (w + d / 2)) / (w + d + l)) });

test("statFindings flags timeouts and a bad opening, and stays quiet on small samples", () => {
  assert.deepEqual(statFindings({ total: rec(2, 0, 2) }), []);
  const s = {
    total: rec(20, 0, 20), how_i_lose: { timeout: 10, resigned: 30 }, by_color: {}, tilt: null,
    openings_min3_games: [{ opening: "black | Sicilian Defense", ...rec(1, 0, 8) }],
  };
  const ids = statFindings(s).map((f) => f.id);
  assert.ok(ids.includes("timeouts") && ids.includes("opening-worst"));
  assert.match(statFindings(s).find((f) => f.id === "opening-worst").body, /Sicilian Defense \(as Black\)/);
});

test("reviewFindings needs five games and reports hanging pieces", () => {
  assert.deepEqual(reviewFindings({ games: 3 }), []);
  const agg = {
    games: 10, thrown_wins: 0, blunders_by_phase: { middlegame: 10 }, blunder_types: { reply_wins_material: 8, missed_check: 0, missed_capture: 0 },
    error_rate_by_phase_pct: {}, time: { share_of_moves_under_pressure_pct: 0, error_rate_under_pressure_pct: 0, error_rate_calm_pct: 0 },
    per_game: { blunders: 1, mistakes: 1, inaccuracies: 2 },
  };
  assert.ok(reviewFindings(agg).some((f) => f.id === "hanging" && f.tag === "hanging-piece"));
});

test("explainMistake and headline read well", () => {
  const text = explainMistake({ move_no: "12.", played: "Qh5", win_before: 60, win_after: 20, opp_best_reply: "Bxh5", best: "Nf3", time_spent: 1 });
  assert.match(text, /Qh5/); assert.match(text, /winning material/); assert.match(text, /Better was Nf3/);
  assert.match(headline({ total: { n: 50 } }, null), /50 games found/);
  assert.equal(openingLabel("Plain"), "Plain");
});

test("views escape everything that comes from the network", () => {
  assert.equal(esc(`<img src=x onerror="a">&'`), "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
  assert.match(connectView({ error: "<b>boom</b>" }), /&lt;b&gt;boom/);
});

test("buildSite assembles the website with the shared core and chess.js", async () => {
  const dest = await fs.mkdtemp(path.join(os.tmpdir(), "site-"));
  await buildSite(dest);
  for (const f of ["index.html", "js/app.js", "core/review.mjs", "core/sources/lichess.mjs", "vendor/chess.js", "vendor/stockfish/stockfish-19-lite-single.wasm", ".nojekyll"]) {
    await fs.access(path.join(dest, f));
  }
  await fs.rm(dest, { recursive: true });
});

test("play: a level is suggested from the player's rating and every level is well formed", async () => {
  const { LEVELS, suggestLevel } = await import("../web/js/levels.js");
  assert.equal(suggestLevel(null), "casual");
  assert.equal(suggestLevel(600), "beginner");
  assert.equal(suggestLevel(1040), "casual");
  assert.equal(suggestLevel(1500), "club");
  assert.equal(suggestLevel(2500), "master");
  for (const l of LEVELS) assert.ok(l.skill >= 0 && l.skill <= 20 && l.depth >= 1);
  assert.deepEqual(LEVELS.map((l) => l.skill), [...LEVELS.map((l) => l.skill)].sort((a, b) => a - b));
});

test("ask: the context has no identity, SSE parsing handles split chunks and errors, text rendering escapes", async () => {
  const { buildContext, parseSSE, renderText, MODELS } = await import("../web/js/ask.js");
  const rec = { n: 10, w: 5, d: 1, l: 4, score_pct: 55 };
  const ctx = buildContext({
    stats: { total: rec, period: { from: "2026-01-01", to: "2026-02-01" }, by_time_class: { blitz: rec }, by_color: { white: rec }, rating_trend: { blitz: { first: 500, last: 600, peak: 610 } }, how_i_lose: { timeout: 3 }, how_i_win: { resigned: 4 }, tilt: { after_loss_same_session: { n: 0 } } },
    agg: null, draws: { draws: 0 }, openings: [{ opening: "white | Italian Game", ...rec }],
  });
  assert.match(ctx, /blitz: 10 games/);
  assert.match(ctx, /fewer than 5 games reviewed/);
  assert.doesNotMatch(ctx, /http|https|username/i);

  const part1 = 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}\ndata: {"type":"content_block_del';
  const r1 = parseSSE(part1);
  assert.deepEqual(r1.texts, ["Hel"]);
  const r2 = parseSSE(r1.rest + 'ta","delta":{"type":"text_delta","text":"lo"}}\n');
  assert.deepEqual(r2.texts, ["lo"]);
  assert.equal(parseSSE('data: {"type":"error","error":{"message":"Overloaded"}}\n').error, "Overloaded");

  assert.equal(renderText("<script>**x**"), "&lt;script&gt;<b>x</b>");
  assert.ok(MODELS.every((m) => m.id.startsWith("claude-")));
});
