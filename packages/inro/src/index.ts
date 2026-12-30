import { minify } from "html-minifier-terser";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

import { Assets, ModuleEntries, scripts, styles } from "./assets.js";
import { analyze } from "./browser.js";
import { critical } from "./critical.js";
import { optimizeImages } from "./images.js";
import { transformInline } from "./inline.js";
import { LayoutCache } from "./layout-cache.js";
import { writeMarkdown } from "./markdown.js";
import { injectRegistration, writeWorker } from "./offline.js";
import { pages } from "./pages.js";
import { preconnect } from "./preconnect.js";
import { serve } from "./server.js";
import { writeSitemap } from "./sitemap.js";
import { SocialCards } from "./social.js";
import { speculate } from "./speculation.js";
import { browserTargets, defaultTargets } from "./targets.js";

import type { CheerioAPI } from "cheerio";

export interface BuildOptions {
    root?: string;
    fast?: boolean;
    flat?: boolean;
    compress?: boolean;
    cache?: boolean;
    subsetFonts?: boolean;
    /** Add metric-adjusted local fallbacks for local web fonts. */
    fontFallbacks?: boolean;
    /** Write a Netlify/Cloudflare Pages `_headers` file, extending `public/_headers` if present. */
    headers?: boolean;
    /** Write sibling Markdown (`.md`) files for built pages. */
    markdown?: boolean;
    /** Public HTTP(S) base URL for generating sitemap.xml. */
    sitemap?: string;
    offline?: boolean;
    dev?: boolean;
}

const assetHeaders = "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n";
const markdownHeaders = "/*.md\n  Content-Type: text/markdown; charset=utf-8\n";

async function writeHeaders(dir: string, publicDir: string, markdown: boolean) {
    if (existsSync(join(publicDir, "assets")))
        throw new Error(
            "Cannot enable --headers with public/assets/: its files are not fingerprinted but would be cached for a year",
        );
    const file = join(dir, "_headers");
    const custom = existsSync(file)
        ? (await readFile(file, "utf8")).replace(/\r\n/g, "\n").trim()
        : "";
    // Pages keep the host's revalidating default; no-store would also disable the bfcache.
    // Append public/_headers so site-specific rules extend the universal rules.
    const sections = [assetHeaders, ...(markdown ? [markdownHeaders] : [])];
    if (custom) sections.push(`${custom}\n`);
    await writeFile(file, sections.join("\n"));
}

async function compress(dir: string) {
    let htmlSize: number | undefined;
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const name = entry.name;
        if (!/\.(?:html|css|m?js|svg|json|webmanifest|txt|xml|ico|wasm)$/i.test(name)) continue;
        const path = join(entry.parentPath, name);
        const bytes = await readFile(path);
        const br = await promisify(brotliCompress)(bytes, {
            params: { [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length },
        });
        if (path === join(dir, "index.html")) htmlSize = Math.min(br.length, bytes.length);
        // A sidecar that isn't smaller only costs upload and storage.
        if (br.length < bytes.length) await writeFile(path + ".br", br);
        const gz = await promisify(gzip)(bytes, { level: constants.Z_BEST_COMPRESSION });
        if (gz.length < bytes.length) await writeFile(path + ".gz", gz);
    }
    return htmlSize;
}

export async function build(options: BuildOptions = {}): Promise<string> {
    const start = performance.now();
    const root = resolve(options.root ?? ".");
    const entry = ["src/index.pug", "src/index.html", "index.pug", "index.html"]
        .map((name) => join(root, name))
        .find((path) => existsSync(path));
    if (!entry) throw new Error("Expected index.pug or index.html in src/ or the project root");
    const configured = browserTargets(root, !!options.dev);
    const targets = configured ?? defaultTargets;
    const stage = await mkdtemp(join(root, ".inro-"));
    const out = join(stage, "site");
    const dist = join(root, "dist");
    const cards = new SocialCards();
    try {
        const publicDir = join(root, "public");
        if (existsSync(publicDir)) await cp(publicDir, out, { recursive: true });
        else await mkdir(out);
        const stats = { hits: 0, misses: 0 };
        const cacheDir = options.cache !== false ? join(root, ".cache", "inro") : undefined;
        const layouts = cacheDir ? new LayoutCache(join(cacheDir, "layouts"), out) : undefined;
        const fallbacks = new Map<string, string>();
        const modules = new ModuleEntries(targets);
        const warned = new Set<string>();
        const documents: { $: CheerioAPI; prefix: string; destination: string; page: string }[] =
            [];
        for await (const { file, output: page, prefix, $, links, social } of pages(
            entry,
            !!options.flat,
            root,
        )) {
            const destination = join(out, page);
            if (existsSync(destination))
                throw new Error(`Page conflict: ${file} would overwrite public/${page}`);
            const assets = new Assets(dirname(entry), out, targets, dirname(file), prefix);
            if (social) await cards.add($, social, assets, cacheDir);
            if (!options.dev || configured) await transformInline($, targets, !options.dev);
            if (!options.dev) {
                speculate($, links);
                preconnect($);
            }
            await scripts($, assets, !!options.dev, modules);
            const sheets = await styles(
                $,
                assets,
                options.subsetFonts,
                options.dev,
                options.dev
                    ? undefined
                    : {
                          cacheDir,
                          stats,
                          warned,
                          fontFallbacks: options.fontFallbacks,
                          fallbacks,
                      },
            );
            const encodeImages = await optimizeImages(
                $,
                assets.source,
                assets.emit,
                publicDir,
                !!options.dev,
                options.cache,
                stats,
                dirname(file),
                prefix,
            );
            let widths = new Map<string, number[]>();
            if (!options.fast && !options.dev) {
                const server = await serve(out);
                try {
                    const url = new URL(
                        page.split("/").map(encodeURIComponent).join("/"),
                        server.url,
                    ).href;
                    widths = await analyze(
                        $,
                        url,
                        (coverage) => {
                            if (sheets.length !== 1) return;
                            const sheet = sheets[0]!;
                            critical($, sheet, coverage.get(new URL(sheet.href, url).href) ?? []);
                        },
                        layouts,
                    );
                } finally {
                    await server.close();
                }
            }
            for (const [asset, fallback] of await encodeImages(widths))
                fallbacks.set(asset, fallback);
            if (options.offline) await injectRegistration($, assets);
            documents.push({ $, prefix, destination, page });
        }
        await modules.emit(out, !!options.dev, documents);
        let homeSize = 0;
        for (const { $, destination, page } of documents) {
            const output = options.dev
                ? $.html()
                : await minify($.html(), {
                      collapseWhitespace: true,
                      conservativeCollapse: true,
                      removeComments: true,
                      removeRedundantAttributes: true,
                      collapseBooleanAttributes: true,
                      removeAttributeQuotes: true,
                      removeScriptTypeAttributes: true,
                      removeStyleLinkTypeAttributes: true,
                      useShortDoctype: true,
                  });
            await mkdir(dirname(destination), { recursive: true });
            await writeFile(destination, output);
            if (page === "index.html") homeSize = Buffer.byteLength(output);
        }
        const count = documents.length;
        // A shared image may have different measured fallback widths on different pages.
        for (const target of new Set(fallbacks.values())) fallbacks.delete(target);
        if (options.offline) await writeWorker(out, fallbacks);
        // After the worker, which would otherwise precache files hosts don't serve or negotiate separately.
        if (options.sitemap !== undefined)
            await writeSitemap(out, options.sitemap, documents, !!options.flat);
        if (options.markdown) await writeMarkdown(out, documents);
        if (options.headers) await writeHeaders(out, publicDir, !!options.markdown);
        const br = !options.dev && options.compress !== false ? await compress(out) : undefined;
        // Never discard the last successful build on a compiler error.
        const backup = join(stage, "previous");
        if (existsSync(dist)) await rename(dist, backup);
        try {
            await rename(out, dist);
        } catch (error) {
            if (existsSync(backup)) await rename(backup, dist);
            throw error;
        }
        const elapsed = Math.round(performance.now() - start);
        const size = (n: number) => `${(n / 1024).toFixed(2)} KiB`;
        const compressed = br === undefined ? "" : ` (${size(br)} Brotli)`;
        if (stats.hits + stats.misses)
            console.log(`Image variants: ${stats.hits} cached, ${stats.misses} encoded`);
        if (layouts && layouts.hits + layouts.misses)
            console.log(`Page layouts: ${layouts.hits} cached, ${layouts.misses} measured`);
        console.log(
            `Built dist/index.html${count > 1 ? ` and ${count - 1} linked ${count === 2 ? "page" : "pages"}` : ""} in ${elapsed} ms · ${count > 1 ? "home: " : ""}${size(homeSize)}${compressed}`,
        );
        return dist;
    } finally {
        await cards.close();
        await rm(stage, { recursive: true, force: true });
    }
}
