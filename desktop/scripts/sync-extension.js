// Copies ../extension/ → resources/extension/ before electron-builder packs.
// Run via "prepack" hook in package.json or manually.
const fs = require("fs");
const path = require("path");

const SRC = path.resolve(__dirname, "..", "..", "extension");
const DEST = path.resolve(__dirname, "..", "resources", "extension");

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function rmDir(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

if (!fs.existsSync(SRC)) {
  console.error(`[sync-extension] source not found: ${SRC}`);
  process.exit(1);
}

rmDir(DEST);
copyDir(SRC, DEST);
console.log(`[sync-extension] ${SRC} -> ${DEST}`);
