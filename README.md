# chess-coach

[![test](https://github.com/Quentin209/chess-coach/actions/workflows/test.yml/badge.svg)](https://github.com/Quentin209/chess-coach/actions/workflows/test.yml)
![node](https://img.shields.io/badge/node-%E2%89%A522-339933)
![license](https://img.shields.io/badge/license-MIT-blue)

**An AI chess coach that studies your own games.** It pulls your games from chess.com and Lichess, runs every move through Stockfish, and lets Claude explain *why* you lose, *why* you win, and what to work on next.

Not "the engine prefers Nf3". Things like:

> You hang material in 14 of your 29 blunders, with 8 minutes left on the clock. In 4 games you were winning and missed a check that ended the game.

> **Status:** early (v0.3). It works end to end as an [MCP](https://modelcontextprotocol.io) server for Claude Code and Claude Desktop: analysis, exercises with spaced repetition, Lichess puzzles. Progress tracking and playing against the coach are next (see [Roadmap](#roadmap)).

---

## What it does

| Tool | What you get |
|---|---|
| `sync_games` | Downloads your new games from chess.com and/or Lichess into a local cache. Incremental, no account or API key needed. |
| `player_stats` | No-engine overview: results by time control, colour and platform, rating trend, *how* you lose (mate, resignation, time, abandonment), openings, rating gap, game length, time of day, and tilt (results right after a loss). |
| `analyze_game` | Move-by-move Stockfish review of one game: accuracy, inaccuracies, mistakes and blunders. Each error comes with the best move and line, the opponent reply that punishes it, the game phase, your clock and time spent. The move that actually lost the game is flagged. |
| `mistake_patterns` | Stockfish review of your last N games, aggregated: errors by phase, errors under time pressure vs. calm, blunder types (material left hanging, missed capture, missed check), thrown wins, decisive mistakes, and your costliest errors as FEN positions you can train on. |
| `list_games` / `get_game` | Find games by platform, time control, colour, result, date, opening or opponent; get the full PGN. |
| `build_exercises` | Turns your mistakes into "find the move" exercises (see [Training](#training)). |
| `next_exercise` / `submit_answer` / `reveal_exercise` | Run a training session: the next exercise that is due, answer checking, and the solution on request. |
| `fetch_lichess_puzzles` | Queues Lichess puzzles on the themes you are weakest at. |
| `training_stats` | Success rate, exercises per box, weakest tags, training streak. |

Then you just ask, in any language:

- *"Analyse my last 20 ten-minute games and tell me why I lose."*
- *"Debrief my last game."*
- *"Which openings should I stop playing as White?"*
- *"Do I tilt after a loss?"*
- *"Let's train."*

## How it works

```
chess.com API ─┐
               ├─► local cache (JSON) ──► Stockfish (UCI, local) ──► MCP tools ──► Claude (the coach)
Lichess API ───┘
```

- **Games:** the [chess.com Published-Data API](https://www.chess.com/news/view/published-data-api) and the [Lichess game export](https://lichess.org/api#tag/Games/operation/apiGamesUser). Both are public, no login. Games from both are normalized into one format, so every tool works across platforms.
- **Engine:** your local [Stockfish](https://stockfishchess.org) install, driven over UCI. Reviews are cached, so a game is only analysed once.
- **Error classification:** each move is scored by how much it drops your *winning chances* (Lichess's centipawn-to-win% model). A drop of 10 / 20 / 30 points or more counts as an inaccuracy / mistake / blunder.
- **Coaching:** Claude reads the tool output and turns it into explanations and a training plan. The coaching rules live in [`CLAUDE.md`](CLAUDE.md).

Everything runs on your machine. Your games and reviews stay in `data/`.

## Training

The coach turns the analysis into practice, in two kinds of exercises:

- **Your own mistakes.** `build_exercises` reviews your recent games and adds one "find the move" exercise per mistake or blunder, taken from positions that were still playable (a position that was already lost teaches nothing). You get the position as it stood in *your* game, not a generic puzzle.
- **Lichess puzzles on your weak spots.** `fetch_lichess_puzzles` reads your mistake patterns (material left hanging, missed captures or checks, thrown wins, weakest phase) and queues [Lichess puzzles](https://lichess.org/training) on matching themes, at a difficulty you choose. Multi-move puzzles are played through, with the opponent replying.

How a session goes: you say *"let's train"*, the coach shows the board and who is to move, you answer in plain notation (`Nf3`, `exd5`, `O-O`, or `g1f3`). It never shows the solution unless you ask.

- A move that is not the engine's first choice still passes if Stockfish finds it nearly as good (less than 10 points of winning chance lost). Chess has more than one good move.
- A wrong answer counts once as a failure, then you can try again. An illegal move is rejected without counting.
- After the answer you see what happened in your game: the move you actually played and the reply that punished it.

**Spaced repetition** (Leitner boxes): a correct answer moves an exercise up a box and it comes back after 1, 3, 7, then 21 days. A failure sends it back to the first box and it returns later in the same session. What you keep missing shows up more often; what you know fades away.

Everything is stored locally in `data/training.json`. `training_stats` shows your success rate over the last 30 attempts compared with the 30 before, which exercise tags you fail most, and your streak of training days.

## Install

**Requirements:** Node.js 22+, Stockfish, and Claude Code or Claude Desktop.

```bash
# 1. Stockfish
brew install stockfish            # macOS
# sudo apt install stockfish      # Debian / Ubuntu

# 2. The project
git clone https://github.com/Quentin209/chess-coach.git
cd chess-coach
npm install

# 3. Your usernames
cp config.example.json config.json   # then fill in chesscom_username and/or lichess_username

# 4. Check everything
npm run doctor
```

### Connect it to Claude

**Claude Code**

```bash
claude mcp add chess-coach --scope user -- node /absolute/path/to/chess-coach/server.mjs
```

For the full coaching behaviour, open Claude Code inside the `chess-coach` folder: it then also loads `CLAUDE.md`.

**Claude Desktop:** add this to `claude_desktop_config.json` (Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "chess-coach": {
      "command": "node",
      "args": ["/absolute/path/to/chess-coach/server.mjs"]
    }
  }
}
```

## Configuration

`config.json` (never committed):

| Key | Default | Meaning |
|---|---|---|
| `chesscom_username` | none | Your chess.com username. |
| `lichess_username` | none | Your Lichess username. Set one or both. |
| `data_dir` | `data` | Where games and reviews are cached. |
| `stockfish_path` | auto-detected | Path to the Stockfish binary if it isn't found automatically. |
| `analysis_depth.single_game` | `12` | Engine depth for `analyze_game`. |
| `analysis_depth.batch` | `11` | Engine depth for `mistake_patterns`. |

Environment variables override the file: `CHESSCOM_USER`, `LICHESS_USER`, `CHESS_COACH_DATA`, `STOCKFISH_PATH`, `CHESS_COACH_CONFIG`.

Every tool also takes `username` + `platform` to look at someone else's games, for example to prepare against an opponent.

**Speed:** about 5–10 s per game at the default depth on a laptop. Twenty games take a couple of minutes the first time and are instant afterwards (cached). Lichess streams about 20 games per second to anonymous clients, so a sync fetches at most 1,000 games: the first one takes your most recent games, the next ones only what is new.

## Data model

Both sources are normalized into the same game record, which is what the tools filter and aggregate:

| Field | Example | Notes |
|---|---|---|
| `source` | `chesscom`, `lichess` | |
| `time_class` | `bullet`, `blitz`, `rapid`, `classical`, `daily` | Lichess ultraBullet → bullet, correspondence → daily |
| `time_control` | `600`, `180+2` | base seconds + increment, chess.com style |
| `color`, `result` | `white`, `loss` | from your side |
| `termination` | `checkmated`, `resigned`, `timeout`, `abandoned`, `repetition`… | chess.com codes; Lichess statuses are mapped onto them |
| `my_rating`, `opp_rating`, `my_accuracy` | `1040`, `1042`, `91.3` | accuracy only when the platform computed it |
| `opening`, `eco`, `moves`, `pgn` | | `moves` counts half-moves |

## Development

```bash
npm test          # unit tests + MCP and Stockfish integration tests (no network)
npm run doctor    # check the local install
```

Layout:

```
server.mjs              MCP server: tool definitions
src/config.mjs          config.json + environment, account resolution
src/games.mjs           local cache, sync, filters
src/sources/            chess.com and Lichess fetchers + normalization
src/engine.mjs          Stockfish UCI wrapper
src/analyze.mjs         move-by-move review of one game
src/stats.mjs           engine-free stats and mistake aggregation
src/puzzles.mjs         exercises from your mistakes, Lichess puzzles, weak-spot themes
src/training.mjs        exercise store, spaced repetition, board rendering
src/exercises.mjs       training sessions: next exercise, answer checking
test/                   node:test suites with synthetic fixtures
```

CI runs the tests on Node 22 and 24 with Stockfish installed.

## Roadmap

- [x] **v0.1:** fetch chess.com games, Stockfish review, stats, MCP server
- [x] **v0.2:** Lichess support, tests and CI, English codebase
- [x] **v0.3:** exercises from your own mistakes, Lichess puzzles on your weak spots, spaced repetition
- [ ] **Progress tracking:** a coach that remembers your weaknesses, measures which training actually works, and adapts the plan
- [ ] **Play against the coach:** a weakened Stockfish, or [Maia](https://maiachess.com) for human-like play at your level, with commentary
- [ ] **Web app** with an interactive board

## Licence

[MIT](LICENSE). Stockfish is GPL-3.0 and is **not** bundled: this project only talks to the copy you install yourself.

Not affiliated with chess.com, Lichess or Stockfish.
