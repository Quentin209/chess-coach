// Petit wrapper UCI autour du binaire Stockfish (un process persistant, requêtes en file).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { config } from "./config.mjs";

const CANDIDATES = [config.stockfishPath, "/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish", "/usr/games/stockfish", "/usr/bin/stockfish"].filter(Boolean);

// Chemin du binaire Stockfish, ou "stockfish" (cherché dans le PATH) en dernier recours.
export function stockfishBinary() {
  return CANDIDATES.find((p) => existsSync(p)) || "stockfish";
}

export class Engine {
  constructor() {
    this.proc = spawn(stockfishBinary(), [], { stdio: ["pipe", "pipe", "ignore"] });
    this.proc.on("error", (e) => {
      const err = new Error(`Impossible de lancer Stockfish (${e.message}). Installe-le (brew install stockfish / apt install stockfish) ou renseigne stockfish_path dans config.json.`);
      for (const l of [...this.listeners]) l(err);
      this.failed = err;
    });
    this.proc.stdin.on("error", () => {}); // évite un crash EPIPE si Stockfish est absent
    this.buf = "";
    this.listeners = [];
    this.queue = Promise.resolve();
    this.proc.stdout.on("data", (d) => {
      this.buf += d.toString();
      let i;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        for (const l of [...this.listeners]) l(line);
      }
    });
    this.send("uci");
    this.send("setoption name Threads value 2");
    this.send("setoption name Hash value 64");
  }

  send(cmd) { this.proc.stdin.write(cmd + "\n"); }

  waitFor(pred) {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      const l = (line) => {
        if (line instanceof Error) { this.listeners = this.listeners.filter((x) => x !== l); return reject(line); }
        if (pred(line)) { this.listeners = this.listeners.filter((x) => x !== l); resolve(line); } };
      this.listeners.push(l);
    });
  }

  // Évalue une position. Retourne { cp, mate, best, pv } du point de vue des Blancs.
  analyse(fen, depth = 14) {
    const run = async () => {
      let last = null;
      const collect = (line) => {
        if (typeof line === "string" && line.startsWith("info") && line.includes(" score ") && line.includes(" pv ")) last = line;
      };
      this.listeners.push(collect);
      this.send("isready");
      await this.waitFor((l) => l === "readyok");
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
      const bm = await this.waitFor((l) => l.startsWith("bestmove"));
      this.listeners = this.listeners.filter((x) => x !== collect);
      const whiteToMove = fen.split(" ")[1] === "w";
      const sign = whiteToMove ? 1 : -1;
      let cp = null, mate = null;
      const m = last?.match(/score (cp|mate) (-?\d+)/);
      if (m) {
        if (m[1] === "cp") cp = sign * Number(m[2]);
        else mate = sign * Number(m[2]);
      }
      const best = bm.split(" ")[1];
      const pv = last?.split(" pv ")[1]?.split(" ").slice(0, 6) ?? [];
      return { cp, mate, best: best === "(none)" ? null : best, pv };
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  quit() { try { this.send("quit"); } catch {} }
}

let shared = null;
export function engine() {
  if (!shared || shared.failed) shared = new Engine();
  return shared;
}

export function shutdownEngine() {
  if (shared) { shared.quit(); shared = null; }
}
