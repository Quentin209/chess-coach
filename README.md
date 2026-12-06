# chess-coach

[![test](https://github.com/Quentin209/chess-coach/actions/workflows/test.yml/badge.svg)](https://github.com/Quentin209/chess-coach/actions/workflows/test.yml)
![node](https://img.shields.io/badge/node-%E2%89%A522-339933)
![license](https://img.shields.io/badge/license-MIT-blue)

**Connect your chess.com or Lichess account. Get a personal AI chess coach that studies *your* games.**

It reads your public games, has Stockfish check every move of the ones you choose, finds the patterns behind your losses (not generic tips), then trains you on your own mistakes. You can also play the coach, replay your games, and ask it questions.

|  |  |
|---|---|
| **1. Connect** | Give your chess.com and/or Lichess username. No password, no API key: it only reads your public games (the last 12 months on chess.com, up to 1,000 recent games on Lichess in the browser). |
| **2. Understand** | Your games are reviewed move by move, as many as you pick. You find out *why* you lose: pieces left hanging, winning positions thrown away, mistakes under time pressure, openings that don't work for you, tilt after a loss. |
| **3. Improve** | The coach turns your own blunders into exercises, adds Lichess puzzles on your weak spots, and brings back what you keep missing (spaced repetition). |

Not "the engine prefers Nf3". Things like:

> You hang material in 14 of your 29 blunders, with 8 minutes left on the clock. In 4 games you were winning and missed a check that ended the game.

Example of a training session, on a position from your own game:

```
Coach   White to move. From your game on 5 December, move 30.

           a b c d e f g h
        8  r . b . . r k .
        7  p . . . . . . p
        6  . p . . . . p b
        5  . . . P . p . .
        4  P . B . P . . .
        3  . . . . . P K P
        2  . P R . . . . .
        1  . N . . . R . .

You     exf5
Coach   Not quite. What can Black take back with? Look for a forcing move first.
You     d6+
Coach   Yes. d6+ keeps the attack going. In your game you grabbed the pawn with exf5,
        Black recaptured with the bishop, and your advantage was gone.
```

## Try it

**[→ Open the coach in your browser](https://quentin209.github.io/chess-coach/)**: type your username, nothing to install, no sign-up.

<p align="center"><img src="docs/demo.gif" alt="Demo: connect, coach report, replay of a mistake, playing the coach" width="760"></p>

| | |
|---|---|
| **Overview** | Results by time control and colour, rating trend, *how* you lose, openings, tilt after a loss. No engine needed, instant. |
| **Coach report** | Stockfish reviews the games you pick, in your browser. You get what to fix first, your costliest mistakes on a board, and why your games end in a draw. |
| **Train** | Exercises built from your own mistakes, Lichess puzzles on your weak spots, and endgame drills (mate with queen or rook, avoiding stalemate, promoting). Spaced repetition brings back what you miss. |
| **Progress** | Are you improving? Trend over your reviewed games, a before/after comparison of the training per kind of mistake, and a plan for the week. |
| **Play** | A game against Stockfish at five levels. A second engine watches your moves and comments when one costs you. Hints, take-backs, a saved game you can resume, and a post-game review that feeds your exercises. |
| **Replay** | Step through any reviewed game with the coach's comment on every move, an evaluation curve, and "try another move" on your mistakes. |
| **Ask** | Optional chat with an AI coach that knows your numbers. You bring your own Anthropic API key; it stays in your browser. |

<p align="center">
  <img src="docs/img/report.png" alt="The coach report" width="49%">
  <img src="docs/img/play.png" alt="Playing against the coach" width="49%">
  <img src="docs/img/train.png" alt="Training on your own mistakes" width="49%">
</p>

### Privacy

- Stockfish runs in your browser (WebAssembly). Your games, reviews and training progress are stored in your browser only, and "Disconnect" deletes them.
- The site contacts chess.com and Lichess to read your public games. It contacts Anthropic only if you use **Ask** with your own key, and then sends your question plus a short statistical summary (no username, no opponent names, no links).
- There is no backend, no account and no analytics.

### Run the website locally

```bash
npm install
npm run site:serve     # builds _site/ and serves it on http://localhost:8080
```

The site is static: `web/` plus the shared code in `src/core/`, assembled by `scripts/build-site.mjs` and deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Use it with Claude (MCP server)

The same coach also runs as an [MCP](https://modelcontextprotocol.io) server: you talk to it in Claude Code or Claude Desktop, and it uses a local Stockfish and your local data.

### What it does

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

### How it works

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

### Training

The coach turns the analysis into practice, in two kinds of exercises:

- **Your own mistakes.** `build_exercises` reviews your recent games and adds one "find the move" exercise per mistake or blunder, taken from positions that were still playable (a position that was already lost teaches nothing). You get the position as it stood in *your* game, not a generic puzzle.
- **Lichess puzzles on your weak spots.** `fetch_lichess_puzzles` reads your mistake patterns (material left hanging, missed captures or checks, thrown wins, weakest phase) and queues [Lichess puzzles](https://lichess.org/training) on matching themes, at a difficulty you choose. Multi-move puzzles are played through, with the opponent replying.

How a session goes: you say *"let's train"*, the coach shows the board and who is to move, you answer in plain notation (`Nf3`, `exd5`, `O-O`, or `g1f3`). It never shows the solution unless you ask.

- A move that is not the engine's first choice still passes if Stockfish finds it nearly as good (less than 10 points of winning chance lost). Chess has more than one good move.
- A wrong answer counts once as a failure, then you can try again. An illegal move is rejected without counting.
- After the answer you see what happened in your game: the move you actually played and the reply that punished it.

**Spaced repetition** (Leitner boxes): a correct answer moves an exercise up a box and it comes back after 1, 3, 7, then 21 days. A failure sends it back to the first box and it returns later in the same session. What you keep missing shows up more often; what you know fades away.

Everything is stored locally in `data/training.json`. `training_stats` shows your success rate over the last 30 attempts compared with the 30 before, which exercise tags you fail most, and your streak of training days.

### Install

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

#### Connect it to Claude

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

### Configuration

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

### Data model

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
web/                    the website: index.html, css, js (app, views, board, coach), vendored Stockfish.js
scripts/build-site.mjs  assembles _site/ (web + src/core + chess.js); `npm run site`, `npm run site:serve`
server.mjs              MCP server: tool definitions
src/config.mjs          config.json + environment, account resolution
src/games.mjs           local cache, sync, filters
src/core/               shared by the server and the website (runs in Node and in browsers):
                        sources/ (chess.com + Lichess), review, stats, puzzles, training, session
src/engine.mjs          Stockfish UCI wrapper (Node)
src/analyze.mjs        review of one game with the local Stockfish, cached
src/exercises.mjs       training sessions on disk: next exercise, answer checking
test/                   node:test suites with synthetic fixtures
```

CI runs the tests on Node 22 and 24 with Stockfish installed.

## Roadmap

- [x] **v0.1:** fetch chess.com games, Stockfish review, stats, MCP server
- [x] **v0.2:** Lichess support, tests and CI, English codebase
- [x] **v0.3:** exercises from your own mistakes, Lichess puzzles on your weak spots, spaced repetition
- [ ] **Progress tracking:** a coach that remembers your weaknesses, measures which training actually works, and adapts the plan
- [ ] **More human opponents:** [Maia](https://maiachess.com) for play that feels like a person at your level
- [x] **v0.9:** game replay: step through a reviewed game with the coach's comment on every move, an evaluation curve, and "try another move" on your mistakes (from the coach report and from your games against the coach)
- [x] **v0.8:** games against the coach are saved: resume a game in progress, history of finished games, PGN export
- [x] **v0.7:** optional AI chat with your own Anthropic API key (bring your own key: nothing is billed to the project)
- [x] **v0.6:** play against the coach in the browser, with live comments on your moves and a post-game review that feeds your exercises
- [x] **v0.5:** progress tracking in the website (trend over reviewed games, before/after training per kind of mistake, weekly plan), draw analysis and endgame drills
- [x] **v0.4:** website: connect, review, coach report and exercises in the browser, no install

## Licence

[MIT](LICENSE). The MCP server does not bundle Stockfish: it talks to the copy you install yourself. The website ships [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0, license in `web/vendor/stockfish/Copying.txt`), loaded as a separate worker.

Not affiliated with chess.com, Lichess or Stockfish.
