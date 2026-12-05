import { test, before } from "node:test";
import assert from "node:assert/strict";

// config.mjs reads its settings on import: isolate this file from any real config first.
let games, configMod;
before(async () => {
  process.env.CHESS_COACH_CONFIG = "/nonexistent/config.json";
  delete process.env.CHESSCOM_USER;
  delete process.env.LICHESS_USER;
  configMod = await import("../src/config.mjs");
  games = await import("../src/games.mjs");
});

const { game } = await import("./fixtures.mjs");

test("resolveAccounts: explicit username, defaults to chess.com", () => {
  assert.deepEqual(configMod.resolveAccounts({ username: "alice" }), [{ platform: "chesscom", username: "alice" }]);
  assert.deepEqual(configMod.resolveAccounts({ username: "alice", platform: "lichess" }), [{ platform: "lichess", username: "alice" }]);
});

test("resolveAccounts: clear errors when nothing is configured", () => {
  assert.throws(() => configMod.resolveAccounts({}), /no username configured/);
  assert.throws(() => configMod.resolveAccounts({ platform: "lichess" }), /lichess_username/);
  assert.throws(() => configMod.resolveAccounts({ username: "a", platform: "fics" }), /unknown platform/);
});

test("filterGames combines filters", () => {
  const gs = [
    game({ id: "a", source: "chesscom", time_control: "600", color: "white", result: "win", date: "2026-11-01", opening: "Italian Game" }),
    game({ id: "b", source: "lichess", time_control: "300+3", time_class: "blitz", color: "black", result: "loss", date: "2026-11-20", opening: "Sicilian Defense" }),
    game({ id: "c", source: "chesscom", time_control: "600", color: "black", result: "loss", date: "2026-12-01", opening: "Sicilian Defense", rated: false }),
  ];
  const ids = (f) => games.filterGames(gs, f).map((g) => g.id);
  assert.deepEqual(ids({ platform: "lichess" }), ["b"]);
  assert.deepEqual(ids({ time_control: "600", result: "loss" }), ["c"]);
  assert.deepEqual(ids({ opening: "sicilian", since: "2026-11-15", until: "2026-11-30" }), ["b"]);
  assert.deepEqual(ids({ rated: false }), ["c"]);
  assert.deepEqual(ids({ time_class: "blitz" }), ["b"]);
});

test("findGame by id, full URL or URL segment", () => {
  const gs = [game({ id: "uuid-1", url: "https://www.chess.com/game/live/123" }), game({ id: "AbCd1234", url: "https://lichess.org/AbCd1234/black" })];
  assert.equal(games.findGame(gs, "uuid-1").id, "uuid-1");
  assert.equal(games.findGame(gs, "123").id, "uuid-1");
  assert.equal(games.findGame(gs, "https://lichess.org/AbCd1234/black").id, "AbCd1234");
  assert.equal(games.findGame(gs, "nope"), undefined);
});
