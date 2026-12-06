// Assembles the static website into _site/: web/ + the shared core + chess.js. No bundler.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "_site");

export async function buildSite(dest = out) {
  await fs.rm(dest, { recursive: true, force: true });
  await fs.cp(path.join(root, "web"), dest, { recursive: true });
  await fs.cp(path.join(root, "src/core"), path.join(dest, "core"), { recursive: true });
  const vendor = path.join(dest, "vendor");
  await fs.mkdir(vendor, { recursive: true });
  const chessjs = path.join(root, "node_modules/chess.js");
  await fs.copyFile(path.join(chessjs, "dist/esm/chess.js"), path.join(vendor, "chess.js"));
  await fs.copyFile(path.join(chessjs, "LICENSE"), path.join(vendor, "chess.js.LICENSE")).catch(() => {});
  await fs.writeFile(path.join(dest, ".nojekyll"), "");
  return dest;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`Built ${await buildSite()}`);
}
