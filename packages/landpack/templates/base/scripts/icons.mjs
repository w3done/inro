import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const asset = (path) => new URL(`../public/${path}`, import.meta.url);
const svg = await readFile(asset("favicon.svg"));
const { format, width, height } = await sharp(svg).metadata();
if (format !== "svg") throw new Error("Expected public/favicon.svg to be an SVG.");

// Sharp measures SVGs at 72 DPI. Rasterize near the largest target size.
const density = Math.max(1, Math.min(100000, Math.ceil((72 * 512) / Math.max(width, height))));

// ICO stores a directory of 16-byte entries followed by the PNG payloads.
function favicon(images) {
    const directory = Buffer.alloc(6 + images.length * 16);
    directory.writeUInt16LE(1, 2);
    directory.writeUInt16LE(images.length, 4);
    let offset = directory.length;
    for (const [index, { data, info }] of images.entries()) {
        const entry = 6 + index * 16;
        directory[entry] = info.width;
        directory[entry + 1] = info.height;
        directory.writeUInt16LE(1, entry + 4);
        directory.writeUInt16LE(32, entry + 6);
        directory.writeUInt32LE(data.length, entry + 8);
        directory.writeUInt32LE(offset, entry + 12);
        offset += data.length;
    }
    return Buffer.concat([directory, ...images.map(({ data }) => data)]);
}

// Render everything before touching the previous set.
const images = await Promise.all(
    [16, 32, 48, 180, 192, 512].map((size) =>
        sharp(svg, { density })
            .resize(size, size, { fit: "contain", background: "transparent" })
            .ensureAlpha()
            .png()
            .toBuffer({ resolveWithObject: true }),
    ),
);
const ico = favicon(images.slice(0, 3));
await writeFile(asset("favicon.ico"), ico);
for (const { data, info } of images.slice(3)) {
    await writeFile(asset(info.width === 180 ? "apple.png" : `${info.width}.png`), data);
}
