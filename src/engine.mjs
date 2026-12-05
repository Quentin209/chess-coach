// Minimal UCI wrapper around a local Stockfish binary: one long-lived process, queued requests.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { config } from "./config.mjs";

const CANDIDATES = [config.stockfishPath, "/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish", "/usr/games/stockfish", "/usr/bin/stockfish"].filter(Boolean);

// Path to the Stockfish binary, falling back to "stockfish" on the PATH.
export function stockfishBinary() {
  return CANDIDATES.find((p) => existsSync(p)) || "stockfish";
}

const INSTALL_HINT = "Install it (macOS: brew install stockfish, Debian/Ubuntu: sudo apt install stockfish) or set stockfish_path in config.json.";

export class Engine {
  constructor(bin = stockfishBinary()) {
    this.buf = "";
    this.listeners = [];
    this.queue = Promise.resolve();
    this.proc = spawn(bin, [], { stdio: ["pipe", "pipe", "ignore"] });
    this.proc.stdin.on("error", () => {}); // avoid an EPIPE crash when the binary is missing
    this.proc.on("error", (e) => this.fail(new Error(`cannot start Stockfish (${e.message}). ${INSTALL_HINT}`)));
    this.proc.on("exit", (code) => { if (!this.quitting) this.fail(new Error(`Stockfish exited unexpectedly (code ${code}).`)); });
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

  fail(err) {
    if (this.failed) return;
    this.failed = err;
    for (const l of [...this.listeners]) l(err);
  }

  send(cmd) { this.proc.stdin.write(cmd + "\n"); }

  off(l) { this.listeners = this.listeners.filter((x) => x !== l); }

  waitFor(pred) {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(this.failed);
      const l = (line) => {
        if (line instanceof Error) { this.off(l); return reject(line); }
        if (pred(line)) { this.off(l); resolve(line); }
      };
      this.listeners.push(l);
    });
  }

  // Evaluates a position. Returns { cp, mate, best, pv } from White's point of view.
  analyse(fen, depth = 14) {
    const run = async () => {
      let last = null;
      const collect = (line) => {
        if (typeof line === "string" && line.startsWith("info") && line.includes(" score ") && line.includes(" pv ")) last = line;
      };
      this.listeners.push(collect);
      try {
        this.send("isready");
        await this.waitFor((l) => l === "readyok");
        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}`);
        const bm = await this.waitFor((l) => l.startsWith("bestmove"));
        const sign = fen.split(" ")[1] === "w" ? 1 : -1;
        let cp = null, mate = null;
        const m = last?.match(/score (cp|mate) (-?\d+)/);
        if (m) {
          if (m[1] === "cp") cp = sign * Number(m[2]);
          else mate = sign * Number(m[2]);
        }
        const best = bm.split(" ")[1];
        const pv = last?.split(" pv ")[1]?.split(" ").slice(0, 6) ?? [];
        return { cp, mate, best: best === "(none)" ? null : best, pv };
      } finally {
        this.off(collect);
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  quit() {
    this.quitting = true;
    try { this.send("quit"); } catch {}
  }
}

let shared = null;
export function engine() {
  if (!shared || shared.failed) shared = new Engine();
  return shared;
}

export function shutdownEngine() {
  if (shared) { shared.quit(); shared = null; }
}
