# chess-coach

**An AI chess coach that studies your own games.** It pulls your games from chess.com, runs every move through Stockfish, and lets Claude explain *why* you lose, *why* you win, and what to work on next.

Not "the engine prefers Nf3". Things like:

> You hang material in 14 of your 29 blunders, with 8 minutes left on the clock. In 4 games you were winning and missed a check that ended the game.

> **Status:** early (v0.1). It works end to end as an [MCP](https://modelcontextprotocol.io) server for Claude Code and Claude Desktop. Exercises, progress tracking and playing against the coach are next (see [Roadmap](#roadmap)).

---

## What it does

| Tool | What you get |
|---|---|
| `sync_games` | Downloads your chess.com games into a local cache (incremental, no account or API key needed). |
| `player_stats` | No-engine overview: results by time control and colour, rating trend, *how* you lose (mate, resignation, time, abandonment), openings, rating gap, game length, time of day, and tilt (results right after a loss). |
| `analyze_game` | Move-by-move Stockfish review of one game: accuracy, inaccuracies, mistakes and blunders. Each error comes with the best move and line, the opponent reply that punishes it, the game phase, your clock and time spent. The move that actually lost the game is flagged. |
| `mistake_patterns` | Stockfish review of your last N games, aggregated: errors by phase, errors under time pressure vs. calm, blunder types (material left hanging, missed capture, missed check), decisive mistakes, and your costliest errors as FEN positions you can train on. |
| `list_games` / `get_game` | Find games by time control, colour, result, date, opening or opponent; get the full PGN. |

Then you just ask, in any language:

- *"Analyse my last 20 rapid games and tell me why I lose."*
- *"Debrief my last game."*
- *"Which openings should I stop playing as White?"*
- *"Do I tilt after a loss?"*

## How it works

```
chess.com public API ──► local cache (JSON) ──► Stockfish (UCI, local) ──► MCP tools ──► Claude (the coach)
```

- **Games:** the [chess.com Published-Data API](https://www.chess.com/news/view/published-data-api). Public data, no login.
- **Engine:** your local [Stockfish](https://stockfishchess.org) install, driven over UCI. Analyses are cached, so a game is only analysed once.
- **Error classification:** each move is scored by how much it drops your *winning chances* (Lichess's centipawn-to-win% model). A drop of 10 / 20 / 30 points or more counts as an inaccuracy / mistake / blunder.
- **Coaching:** Claude reads the tool output and turns it into explanations and a training plan. The coaching rules live in [`CLAUDE.md`](CLAUDE.md).

Everything runs on your machine. Your games and analyses stay in `data/`.

## Install

**Requirements:** Node.js 20+, Stockfish, and Claude Code or Claude Desktop.

```bash
# 1. Stockfish
brew install stockfish            # macOS
# sudo apt install stockfish      # Debian / Ubuntu

# 2. The project
git clone https://github.com/Quentin209/chess-coach.git
cd chess-coach
npm install

# 3. Your chess.com username
cp config.example.json config.json   # then edit "chesscom_username"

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
| `chesscom_username` | none | Your chess.com username. Each tool also accepts a `username` argument to look at someone else. |
| `data_dir` | `data` | Where games and analyses are cached. |
| `stockfish_path` | auto-detected | Path to the Stockfish binary if it isn't found automatically. |
| `analysis_depth.single_game` | `12` | Engine depth for `analyze_game`. |
| `analysis_depth.batch` | `11` | Engine depth for `mistake_patterns`. |

Environment variables override the file: `CHESSCOM_USER`, `CHESS_COACH_DATA`, `STOCKFISH_PATH`, `CHESS_COACH_CONFIG`.

**Speed:** about 5–10 s per game at the default depth on a laptop. Twenty games take a couple of minutes the first time and are instant afterwards (cached).

## Roadmap

- [x] **v0.1:** fetch games, Stockfish analysis, stats, MCP server
- [ ] **Exercises from your own mistakes:** every blunder becomes a "find the move" puzzle, reviewed with spaced repetition
- [ ] **Targeted puzzles:** themes from the [Lichess puzzle database](https://database.lichess.org/#puzzles) matched to your weaknesses
- [ ] **Progress tracking:** a coach that remembers your weaknesses, measures which training actually works, and adapts the plan
- [ ] **Play against the coach:** a weakened Stockfish, or [Maia](https://maiachess.com) for human-like play at your level, with commentary
- [ ] **Lichess support** for games
- [ ] **Web app** with an interactive board

## Licence

[MIT](LICENSE). Stockfish is GPL-3.0 and is **not** bundled: this project only talks to the copy you install yourself.

Not affiliated with chess.com, Lichess or Stockfish.
