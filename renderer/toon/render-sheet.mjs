import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia, renderStill } from "@remotion/renderer";

const here = path.dirname(fileURLToPath(import.meta.url));
const [entry, outDir] = process.argv.slice(2);
if (!entry || !outDir) throw new Error("Usage: node toon/render-sheet.mjs <root.tsx> <outDir>");

fs.mkdirSync(outDir, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.resolve(entry), publicDir: here });
const compositions = await getCompositions(serveUrl);
const stills = [];
for (const composition of compositions) {
  if (composition.durationInFrames === 1) {
    const output = path.resolve(outDir, `${composition.id}.png`);
    await renderStill({ serveUrl, composition, output });
    stills.push(output);
  } else {
    const output = path.resolve(outDir, `${composition.id}.mp4`);
    await renderMedia({ serveUrl, composition, codec: "h264", outputLocation: output });
    console.log(output);
  }
}
if (stills.length) {
  const sheet = path.resolve(outDir, "sheet.png");
  execFileSync("magick", ["montage", "-label", "%t", ...stills, "-tile", "4x", "-geometry", "270x480+8+8",
    "-background", "#0F1535", "-font", path.join(here, "Figtree.ttf"), "-fill", "white", "-pointsize", "14", sheet]);
  console.log(sheet);
}
