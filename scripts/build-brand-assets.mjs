// Deterministic exports from the 起承转合 brand sources; the bar geometry is never redrawn here.
//   public/brand/syuze-symbol.svg        master symbol (24 px and up, app icons)
//   public/brand/syuze-symbol-small.svg  16-px-grid cut (UI mark and SVG favicon)
//   public/brand/syuze-favicon-tile.svg  16-px-grid tile cut (favicon.ico)
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const root = new URL("../", import.meta.url);
const pathData = async (file) => {
  const source = await readFile(new URL(`public/brand/${file}`, root), "utf8");
  const d = [...source.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]);
  if (!d.length) throw new Error(`${file} must contain the bar geometry`);
  return d.at(-1);
};
const symbol = await pathData("syuze-symbol.svg");
const small = await pathData("syuze-symbol-small.svg");
const tileBars = await pathData("syuze-favicon-tile.svg");

const paper = "#f4f1ea";
const ink = "#1f1e1b";
const svg = (content, viewBox = "0 0 1024 1024") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${content}</svg>\n`;

// The symbol's bars span x 28–228, y 25–227 on its 256 canvas; on a 1024 tile they fill 56 %,
// centred 6 units above the middle (optical centre).
const scale = (1024 * 0.56) / 200;
const placed = `transform="translate(${512 - 128 * scale} ${506 - 126 * scale}) scale(${scale})"`;
const tile = (background, foreground, radius) =>
  svg(
    `<rect width="1024" height="1024" rx="${radius}" fill="${background}"/><path ${placed} fill="${foreground}" d="${symbol}"/>`,
  );
const light = tile(paper, ink, 224);
const dark = tile(ink, paper, 224);
const maskable = tile(paper, ink, 0);

// UI mark: the small cut, cropped to the bars, used as a CSS mask (square).
await writeFile(
  new URL("public/brand/syuze-mark.svg", root),
  svg(`<path fill="${ink}" d="${small}"/>`, "16 16 224 224"),
);
await writeFile(new URL("public/brand/syuze-icon-light.svg", root), light);
await writeFile(new URL("public/brand/syuze-icon-dark.svg", root), dark);
// SVG favicon: the 16-px tile cut, swapping paper and ink with the colour scheme.
await writeFile(
  new URL("src/app/icon.svg", root),
  svg(
    `<style>rect{fill:${ink}}path{fill:${paper}}@media(prefers-color-scheme:dark){rect{fill:${paper}}path{fill:${ink}}}</style><rect width="256" height="256" rx="48"/><path d="${tileBars}"/>`,
    "0 0 256 256",
  ),
);
const png = (source, size, file) =>
  sharp(Buffer.from(source))
    .resize(size, size)
    .png()
    .toFile(new URL(file, root).pathname);
for (const size of [192, 512]) {
  await png(light, size, `public/brand/syuze-icon-${size}.png`);
}
await png(maskable, 512, "public/brand/syuze-icon-maskable-512.png");
await png(maskable, 180, "src/app/apple-icon.png");

// ICO directory entries contain PNG images supported by modern browsers and Windows.
const tileSource = await readFile(
  new URL("public/brand/syuze-favicon-tile.svg", root),
);
const sizes = [16, 32, 48];
const pngs = await Promise.all(
  sizes.map((size) => sharp(tileSource).resize(size, size).png().toBuffer()),
);
const directory = Buffer.alloc(6 + sizes.length * 16);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
for (let index = 0; index < sizes.length; index++) {
  const entry = 6 + index * 16;
  directory[entry] = sizes[index];
  directory[entry + 1] = sizes[index];
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(pngs[index].length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += pngs[index].length;
}
await writeFile(
  new URL("src/app/favicon.ico", root),
  Buffer.concat([directory, ...pngs]),
);
console.log(
  "Exported syuze mark, light/dark/maskable icons, favicon, Apple icon and manifest sizes.",
);
