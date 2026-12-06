# Contributing

Thanks for looking. The project is small and welcomes bug reports, ideas and pull requests.

## Setup

```bash
npm install
npm test            # unit tests; integration tests need Stockfish on your PATH
npm run site:serve  # the website on http://localhost:8080
```

Node 22 or newer. The MCP server needs a local Stockfish (`brew install stockfish`, `apt install stockfish`); the website bundles its own.

## How the code is organised

- `src/core/` is shared by the MCP server and the website, so it must run in Node **and** in a browser: no `fs`, no `process`, no Node-only globals. Chess rules come from `chess.js`.
- `web/` is the website: plain ES modules, no build step beyond copying files (`scripts/build-site.mjs`).
- `server.mjs` and the rest of `src/` are the MCP server.

## Pull requests

- Keep them focused, and add or update a test when behaviour changes (`test/`, `node:test`).
- Do not add personal data, usernames or real game data to the repository, including in screenshots and fixtures. Fixtures are synthetic.
- Texts the user reads are in English, plain and short. Say how many games a conclusion rests on.
- Anything that sends data to a third party must be opt-in and described in the README's Privacy section.

## Reporting a bug

Open an issue with what you did, what you expected and what happened. For a wrong coaching message, include the numbers shown, not your username.
