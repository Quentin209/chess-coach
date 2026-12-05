// Configuration : variables d'environnement > config.json > valeurs par défaut.
// Rien de personnel n'est écrit en dur dans le code.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_FILE = process.env.CHESS_COACH_CONFIG || path.join(ROOT, "config.json");

function readConfigFile() {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
  } catch (e) {
    throw new Error(`config.json invalide (${CONFIG_FILE}) : ${e.message}`);
  }
}

const file = readConfigFile();
const resolveDir = (p) => (path.isAbsolute(p) ? p : path.join(ROOT, p));

export const config = {
  username: process.env.CHESSCOM_USER || file.chesscom_username || null,
  dataDir: resolveDir(process.env.CHESS_COACH_DATA || file.data_dir || "data"),
  stockfishPath: process.env.STOCKFISH_PATH || file.stockfish_path || null,
  depth: {
    game: Number(file.analysis_depth?.single_game ?? 12),
    batch: Number(file.analysis_depth?.batch ?? 11),
  },
};

export function requireUsername(given) {
  const u = given || config.username;
  if (!u) {
    throw new Error(
      "Aucun pseudo chess.com configuré. Copie config.example.json en config.json et renseigne \"chesscom_username\", " +
      "ou définis la variable d'environnement CHESSCOM_USER, ou passe 'username' à l'outil.");
  }
  return u;
}
