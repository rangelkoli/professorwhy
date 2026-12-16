// Prints first-load JS per route (raw and gzip) from the last `next build`.
// Usage: node scripts/bundle-report.mjs [out.json]
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const stats = JSON.parse(readFileSync(".next/diagnostics/route-bundle-stats.json", "utf8"));
const gz = new Map();
const gzipOf = (path) => {
  if (!gz.has(path)) gz.set(path, gzipSync(readFileSync(path)).length);
  return gz.get(path);
};

const rows = stats
  .map(({ route, firstLoadUncompressedJsBytes, firstLoadChunkPaths }) => ({
    route,
    rawKB: Math.round(firstLoadUncompressedJsBytes / 1024),
    gzipKB: Math.round(firstLoadChunkPaths.reduce((sum, path) => sum + gzipOf(path), 0) / 1024),
    chunks: firstLoadChunkPaths.length,
  }))
  .sort((a, b) => a.route.localeCompare(b.route));

console.table(rows);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(rows, null, 2));
