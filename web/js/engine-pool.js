// Stockfish (WebAssembly, single-threaded "lite" build) in Web Workers.
// A pool of workers reviews several games in parallel; each game stays on one worker.
import { parseSearchResult, isScoreLine } from "../core/uci.mjs";

const ENGINE_URL = new URL("../vendor/stockfish/stockfish-19-lite-single.js", import.meta.url);

export class UciWorker {
  constructor() {
    this.listeners = [];
    this.queue = Promise.resolve();
    this.worker = new Worker(ENGINE_URL);
    this.worker.onmessage = (e) => { const line = String(e.data).trim(); for (const l of [...this.listeners]) l(line); };
    this.worker.onerror = (e) => this.fail(new Error(`Stockfish failed to load (${e.message || "worker error"})`));
    this.ready = this.start();
  }

  fail(err) {
    this.failed = err;
    for (const l of [...this.listeners]) l(err);
  }

  send(cmd) { this.worker.postMessage(cmd); }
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

  async start() {
    this.send("uci");
    await this.waitFor((l) => l === "uciok");
    this.send("setoption name Hash value 16");
    this.send("isready");
    await this.waitFor((l) => l === "readyok");
  }

  // Resolves to { cp, mate, best, pv } from White's point of view.
  analyse(fen, depth) {
    const run = async () => {
      await this.ready;
      let last = null;
      const collect = (line) => { if (isScoreLine(line)) last = line; };
      this.listeners.push(collect);
      try {
        this.send(`position fen ${fen}`);
        this.send(`go depth ${depth}`);
        const bm = await this.waitFor((l) => l.startsWith("bestmove"));
        return parseSearchResult(fen, last, bm);
      } finally {
        this.off(collect);
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  // Sets a UCI option, e.g. option("Skill Level", 5). Applied before the next search.
  option(name, value) {
    const run = async () => { await this.ready; this.send(`setoption name ${name} value ${value}`); };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  // The engine's chosen move (UCI, e.g. "e2e4") for a position, searching to `depth`.
  bestMove(fen, depth) {
    const run = async () => {
      await this.ready;
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
      const line = await this.waitFor((l) => l.startsWith("bestmove"));
      const mv = line.split(" ")[1];
      return mv === "(none)" ? null : mv;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  terminate() { this.worker.terminate(); }
}

export class EnginePool {
  constructor(size = defaultSize()) {
    this.size = size;
    this.idle = [];
    this.waiting = [];
    this.workers = [];
  }

  async acquire() {
    if (!this.idle.length && this.workers.length < this.size) {
      const w = new UciWorker();
      this.workers.push(w);
      this.idle.push(w);
    }
    const w = this.idle.pop();
    if (w) { await w.ready; return w; }
    return new Promise((resolve) => this.waiting.push(resolve)).then(async (worker) => { await worker.ready; return worker; });
  }

  release(w) {
    const next = this.waiting.shift();
    if (next) next(w);
    else this.idle.push(w);
  }

  // Runs fn(analyse) with exclusive use of one worker, where analyse(fen, depth) is the engine.
  async withEngine(fn) {
    const w = await this.acquire();
    try { return await fn((fen, depth) => w.analyse(fen, depth)); }
    finally { this.release(w); }
  }

  terminate() {
    this.workers.forEach((w) => w.terminate());
    this.workers = [];
    this.idle = [];
  }
}

export function defaultSize() {
  const cores = navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(4, cores - 1));
}
