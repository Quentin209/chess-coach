// Persistence of the training store in data/training.json (Node server only).
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.mjs";
import { emptyStore, STORE_VERSION } from "./core/training.mjs";

const storeFile = () => path.join(config.dataDir, "training.json");

export async function loadStore() {
  try {
    const s = JSON.parse(await fs.readFile(storeFile(), "utf8"));
    if (s.version === STORE_VERSION) return s;
  } catch {}
  return emptyStore();
}

export async function saveStore(store) {
  await fs.mkdir(config.dataDir, { recursive: true });
  const file = storeFile();
  await fs.writeFile(file + ".tmp", JSON.stringify(store));
  await fs.rename(file + ".tmp", file); // atomic
}
