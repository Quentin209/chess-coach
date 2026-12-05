#!/usr/bin/env node
// Vérifie l'installation : Node, Stockfish, config, accès à l'API chess.com.
// Usage : npm run doctor
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { config, CONFIG_FILE } from "../src/config.mjs";
import { stockfishBinary } from "../src/engine.mjs";

const ok = (m) => console.log(`  ✓ ${m}`);
const ko = (m, fix) => { console.log(`  ✗ ${m}\n    → ${fix}`); failures++; };
let failures = 0;

console.log("chess-coach doctor\n");

const [major] = process.versions.node.split(".").map(Number);
major >= 20 ? ok(`Node ${process.versions.node}`) : ko(`Node ${process.versions.node} (20+ requis)`, "installe Node 20 ou plus récent : https://nodejs.org");

const bin = stockfishBinary();
const sf = await new Promise((resolve) => {
  const p = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
  let out = "";
  const done = (v) => { clearTimeout(t); try { p.kill(); } catch {} resolve(v); };
  const t = setTimeout(() => done(null), 5000);
  p.on("error", () => done(null));
  p.stdin.on("error", () => {});
  p.stdout.on("data", (d) => { out += d; const m = out.match(/id name (.+)/); if (m) done(m[1].trim()); });
  p.stdin.write("uci\n");
});
sf ? ok(`${sf} (${bin})`) : ko("Stockfish introuvable", "macOS : brew install stockfish · Debian/Ubuntu : sudo apt install stockfish · sinon renseigne stockfish_path dans config.json");

if (!existsSync(CONFIG_FILE)) ko(`pas de config (${CONFIG_FILE})`, "cp config.example.json config.json, puis renseigne chesscom_username");
else ok(`config : ${CONFIG_FILE}`);

if (!config.username || config.username === "your-chess.com-username") {
  ko("pseudo chess.com non renseigné", "mets ton pseudo dans config.json (chesscom_username) ou exporte CHESSCOM_USER");
} else {
  try {
    const res = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(config.username.toLowerCase())}/games/archives`, { headers: { "User-Agent": "chess-coach-mcp/0.1" } });
    if (res.status === 404) ko(`le joueur « ${config.username} » n'existe pas sur chess.com`, "vérifie l'orthographe du pseudo");
    else if (!res.ok) ko(`API chess.com : HTTP ${res.status}`, "réessaie plus tard");
    else { const { archives } = await res.json(); ok(`chess.com : « ${config.username} », ${archives.length} mois de parties`); }
  } catch (e) {
    ko(`API chess.com injoignable (${e.message})`, "vérifie ta connexion internet");
  }
}

console.log(failures ? `\n${failures} problème(s) à corriger.` : "\nTout est prêt.");
process.exit(failures ? 1 : 0);
