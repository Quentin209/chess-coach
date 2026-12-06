#!/usr/bin/env node
// Checks the install: Node, Stockfish, config, and access to each configured platform.
// Usage: npm run doctor
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { config, CONFIG_FILE } from "../src/config.mjs";
import { stockfishBinary } from "../src/engine.mjs";
import { USER_AGENT } from "../src/core/sources/common.mjs";

let failures = 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const ko = (m, fix) => { console.log(`  ✗ ${m}\n    → ${fix}`); failures++; };

console.log("chess-coach doctor\n");

const [major] = process.versions.node.split(".").map(Number);
if (major >= 22) ok(`Node ${process.versions.node}`);
else ko(`Node ${process.versions.node} (22+ required)`, "install Node 22 or newer: https://nodejs.org");

const bin = stockfishBinary();
const engineName = await new Promise((resolve) => {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
  let out = "";
  const done = (v) => { clearTimeout(timer); try { p.kill(); } catch {} resolve(v); };
  const timer = setTimeout(() => done(null), 5000);
  p.on("error", () => done(null));
  p.stdin.on("error", () => {});
  p.stdout.on("data", (d) => { out += d; const m = out.match(/id name (.+)/); if (m) done(m[1].trim()); });
  p.stdin.write("uci\n");
});
if (engineName) ok(`${engineName} (${bin})`);
else ko("Stockfish not found", "macOS: brew install stockfish · Debian/Ubuntu: sudo apt install stockfish · or set stockfish_path in config.json");

if (existsSync(CONFIG_FILE)) ok(`config: ${CONFIG_FILE}`);
else if (!config.usernames.chesscom && !config.usernames.lichess) ko(`no config file (${CONFIG_FILE})`, "cp config.example.json config.json, then fill in your username(s)");

const checks = {
  chesscom: (u) => `https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}/games/archives`,
  lichess: (u) => `https://lichess.org/api/user/${encodeURIComponent(u)}`,
};
const configuredPlatforms = Object.keys(checks).filter((p) => config.usernames[p]);
if (!configuredPlatforms.length) ko("no username configured", "set chesscom_username and/or lichess_username in config.json");
for (const platform of configuredPlatforms) {
  const u = config.usernames[platform];
  try {
    const res = await fetch(checks[platform](u), { headers: { "User-Agent": USER_AGENT } });
    if (res.status === 404) ko(`${platform}: player "${u}" not found`, "check the spelling of the username");
    else if (!res.ok) ko(`${platform}: HTTP ${res.status}`, "try again later");
    else ok(`${platform}: "${u}" found`);
  } catch (e) {
    ko(`${platform}: unreachable (${e.message})`, "check your internet connection");
  }
}

console.log(failures ? `\n${failures} problem(s) to fix.` : "\nAll good.");
process.exit(failures ? 1 : 0);
