import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import sharp from "sharp";
import { optimize } from "svgo";

import { cachedImage, imageEncoder } from "./image-cache.js";

import type { CheerioAPI } from "cheerio";

interface Dimensions {
    width: number;
    height: number;
    responsive: boolean;
}

export async function optimizeAsset(path: string, cacheDir?: string): Promise<Buffer> {
    return (await readAsset(path, cacheDir)).bytes;
}

async function readAsset(
    path: string,
    cacheDir?: string,
): Promise<{ bytes: Buffer; dimensions?: Dimensions }> {
    const original = await readFile(path);
    if (/\.svg$/i.test(path)) {
        // External consumers may address arbitrary IDs, including elements in <defs>.
        const result = optimize(original.toString(), {
            path,
            plugins: [
                "removeDoctype",
                "removeXMLProcInst",
                "removeComments",
                "cleanupAttrs",
                "convertPathData",
            ],
        });
        return { bytes: Buffer.from(result.data) };
    }
    if (!/\.(?:jpe?g|png|gif|webp|avif)$/i.test(path)) return { bytes: original };

    const image = sharp(original);
    const info = await image.metadata();
    // Sharp may expose only the first frame of an animated PNG.
    const animated = (info.pages ?? 1) > 1 || (info.format === "png" && original.includes("acTL"));
    const responsive = !animated && (info.format === "jpeg" || info.format === "png");
    const dimensions = { ...info.autoOrient, responsive };
    if (!responsive) return { bytes: original, dimensions };
    const encode = async () => {
        const bytes = await image.autoOrient().toBuffer();
        // An empty entry records that the original already won, without duplicating it.
        return bytes.length < original.length ? bytes : Buffer.alloc(0);
    };
    const optimized = cacheDir
        ? await cachedImage(
              join(cacheDir, "originals"),
              createHash("sha256")
                  .update(JSON.stringify(sharp.versions))
                  .update(original)
                  .digest("hex"),
              encode,
          )
        : await encode();
    return { bytes: optimized.length ? optimized : original, dimensions };
}

export interface ImageOptions {
    cacheDir?: string;
    stats?: { hits: number; misses: number };
}

/** AVIF and WebP copies of a CSS image at its own width, keeping only smaller files. */
export async function modernFormats(
    file: string,
    emit: (name: string, bytes: Buffer) => Promise<string>,
    { cacheDir, stats }: ImageOptions = {},
): Promise<{ type: string; urls: Partial<Record<"avif" | "webp", string>> } | undefined> {
    const { bytes, dimensions } = await readAsset(file, cacheDir);
    if (!dimensions?.responsive) return;
    const encode = imageEncoder(await readFile(file), cacheDir, stats);
    const stem = basename(file, extname(file));
    const urls: Partial<Record<"avif" | "webp", string>> = {};
    for (const format of ["avif", "webp"] as const) {
        const variant = await encode(dimensions.width, format);
        if (variant.length < bytes.length)
            urls[format] = await emit(`${stem}-${dimensions.width}.${format}`, variant);
    }
    if (!urls.avif && !urls.webp) return;
    return { type: /\.png$/i.test(file) ? "image/png" : "image/jpeg", urls };
}

function checkInside(root: string, file: string) {
    const path = relative(root, file);
    if (isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`)) {
        throw new Error(`Image path escapes source directory: ${file}`);
    }
}

// A URL token may contain commas (notably data: URLs). Only trailing commas
// and commas after descriptors separate candidates in the HTML srcset syntax.
async function rewriteSrcset(value: string, rewrite: (url: string) => Promise<string>) {
    let result = "";
    let offset = 0;
    const tokens = /[^,\s]\S*/g;
    for (let match; (match = tokens.exec(value));) {
        const url = match[0].replace(/,+$/, "");
        result += value.slice(offset, match.index) + (await rewrite(url));
        offset = match.index + url.length;
        if (match[0] === url) {
            const comma = value.indexOf(",", offset);
            if (comma < 0) break;
            tokens.lastIndex = comma + 1;
        }
    }
    return result + value.slice(offset);
}

function variantWidths(file: string, width: number, measured: number[]) {
    if (!measured.length) return [...[480, 768, 1280, 1920].filter((size) => size < width), width];

    const targets = measured.flatMap((size) => [size, size * 1.5, size * 2]);
    const required = Math.ceil(Math.max(...targets));
    if (required > width) {
        console.warn(`${file}: ${width}px wide; 2x requires ${required}px. Not upscaling.`);
    }
    const widths = [...new Set(targets.map((size) => Math.min(width, Math.ceil(size))))].sort(
        (a, b) => a - b,
    );
    // Merge the closest pair upwards so that the larger request remains covered.
    // Reserve a slot for a modest offline copy if every measured width is large.
    while (widths.length > 1) {
        const limit = widths[0]! > 768 ? 7 : 8;
        let closest = 0;
        let ratio = Infinity;
        for (let i = 0; i < widths.length - 1; i++) {
            const gap = widths[i + 1]! / widths[i]!;
            if (gap < ratio) {
                ratio = gap;
                closest = i;
            }
        }
        if (widths.length <= limit && ratio > 1.12) break;
        widths.splice(closest, 1);
    }
    if (widths[0]! > 768) widths.unshift(768);
    return widths;
}

export async function optimizeImages(
    $: CheerioAPI,
    sourceDir: string,
    emit: (name: string, bytes: Buffer) => Promise<string>,
    publicDir: string,
    dev: boolean,
    cache: boolean = true,
    stats?: { hits: number; misses: number },
    pageSourceDir: string = sourceDir,
    prefix: string = "",
): Promise<(measurements: Map<string, number[]>) => Promise<Map<string, string>>> {
    const cacheDir = cache && !dev ? join(dirname(publicDir), ".cache", "inro") : undefined;
    const fallbacks = new Map<string, string>();
    const root = await realpath(sourceDir);
    const page = resolve(root, relative(sourceDir, pageSourceDir));
    checkInside(root, page);
    const emitted = new Map<string, { url: string; dimensions?: Dimensions }>();
    const nodes = $("link[href], video[poster], picture source, img").toArray();
    const pending = new Map<string, { width: number; images: typeof nodes }>();

    async function local(url: string) {
        const value = url.trim();
        if (!value || /^(?:[a-z][\w+.-]*:|\/\/|[?#])/i.test(value)) return;
        const [pathname = ""] = value.split(/[?#]/, 1);
        const name = decodeURIComponent(pathname).replaceAll("\\", "/");
        const file = name.startsWith("/") ? resolve(root, "." + name) : resolve(page, name);
        checkInside(root, file);
        // Public files are copied verbatim by the compiler, outside the asset pipeline.
        if (pathname.startsWith("/")) {
            const candidate = resolve(publicDir, relative(root, file));
            if (
                await stat(candidate).then(
                    (entry) => entry.isFile(),
                    () => false,
                )
            )
                return;
        }
        let asset = emitted.get(file);
        if (!asset) {
            checkInside(root, await realpath(file));
            const { bytes, dimensions } = dev
                ? { bytes: await readFile(file), dimensions: undefined }
                : await readAsset(file, cacheDir);
            asset = { url: await emit(basename(file), bytes), dimensions };
            emitted.set(file, asset);
        }
        return {
            file,
            url: asset.url + value.slice(pathname.length),
            dimensions: asset.dimensions,
        };
    }

    async function rewrite(url: string) {
        return (await local(url))?.url ?? url;
    }

    async function sources(file: string, widths: number[]) {
        const stem = basename(file, extname(file));
        const sources = [];
        const generated: string[] = [];
        const encode = imageEncoder(await readFile(file), cacheDir, stats);
        let fallback: string | undefined;
        for (const format of ["avif", "webp"] as const) {
            const candidates = [];
            for (const size of widths) {
                const bytes = await encode(size, format);
                const url = await emit(`${stem}-${size}.${format}`, bytes);
                generated.push(url);
                if (format === "webp" && size <= 768) fallback = url;
                candidates.push(`${url} ${size}w`);
            }
            sources.push({ type: `image/${format}`, srcset: candidates.join(", ") });
        }
        // The worker resolves emitted files from its scope, not the page URL.
        if (fallback) {
            const target = fallback.slice(prefix.length);
            for (const url of [...generated, emitted.get(file)!.url]) {
                if (url !== fallback) fallbacks.set(url.slice(prefix.length), target);
            }
        }
        return sources;
    }

    for (const node of nodes) {
        const element = $(node);
        if (element.is("link")) {
            if (
                /\b(?:apple-touch-icon(?:-precomposed)?|mask-icon|icon)\b/i.test(
                    element.attr("rel") ?? "",
                )
            ) {
                element.attr("href", await rewrite(element.attr("href")!));
            }
            continue;
        }
        if (element.is("video")) {
            element.attr("poster", await rewrite(element.attr("poster")!));
            continue;
        }
        const srcset = element.attr("srcset");
        if (srcset) element.attr("srcset", await rewriteSrcset(srcset, rewrite));
        const ref = await local(element.attr("src") ?? "");
        if (!ref) continue;
        element.attr("src", ref.url);
        if (!element.is("img") || !ref.dimensions) continue;

        const { width, height, responsive } = ref.dimensions;
        const w = element.attr("width");
        const h = element.attr("height");
        if (w === undefined && h === undefined) {
            element.attr({ width: String(width), height: String(height) });
        } else if (w === undefined && h && /^[1-9]\d*$/.test(h)) {
            element.attr("width", String(Math.max(1, Math.round((Number(h) * width) / height))));
        } else if (h === undefined && w && /^[1-9]\d*$/.test(w)) {
            element.attr("height", String(Math.max(1, Math.round((Number(w) * height) / width))));
        }

        if (!responsive || srcset !== undefined || element.closest("picture").length) continue;
        // Analyze the final layout, but don't let a generated source change currentSrc yet.
        element.wrap("<picture></picture>");
        const group = pending.get(ref.file);
        if (group) group.images.push(node);
        else pending.set(ref.file, { width, images: [node] });
    }

    return async (measurements) => {
        for (const [file, { width, images }] of pending) {
            const urls = new Set(images.map((node) => $(node).attr("src")!));
            const measured = [...urls]
                .flatMap((url) => measurements.get(url) ?? [])
                .filter((size) => Number.isFinite(size) && size > 0);
            const variants = await sources(file, variantWidths(file, width, measured));
            const max = Math.ceil(Math.max(...measured));
            for (const node of images) {
                const element = $(node);
                const sizes =
                    element.attr("sizes") ?? (measured.length ? `min(100vw, ${max}px)` : undefined);
                for (const source of variants) {
                    const tag = $("<source>").attr(source);
                    if (sizes !== undefined) tag.attr("sizes", sizes);
                    element.before(tag);
                }
            }
        }
        return fallbacks;
    };
}
