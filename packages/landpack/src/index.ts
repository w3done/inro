import { minify } from "html-minifier-terser";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";

import { Assets, scripts, styles } from "./assets.js";
import { analyze } from "./browser.js";
import { critical } from "./critical.js";
import { optimizeImages } from "./images.js";
import { injectRegistration, writeWorker } from "./offline.js";
import { pages } from "./pages.js";
import { serve } from "./server.js";

export interface BuildOptions {
    root?: string;
    fast?: boolean;
    flat?: boolean;
    compress?: boolean;
    cache?: boolean;
    subsetFonts?: boolean;
    offline?: boolean;
    dev?: boolean;
}

async function compress(dir: string) {
    let htmlSize: number | undefined;
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const name = entry.name;
        if (!/\.(?:html|css|js|svg|json|webmanifest|txt)$/i.test(name)) continue;
        const path = join(entry.parentPath, name);
        const bytes = await readFile(path);
        const br = await promisify(brotliCompress)(bytes);
        if (path === join(dir, "index.html")) htmlSize = br.length;
        await writeFile(path + ".br", br);
        await writeFile(path + ".gz", await promisify(gzip)(bytes));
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
    const stage = await mkdtemp(join(root, ".landpack-"));
    const out = join(stage, "site");
    const dist = join(root, "dist");
    try {
        const publicDir = join(root, "public");
        if (existsSync(publicDir)) await cp(publicDir, out, { recursive: true });
        else await mkdir(out);
        const stats = { hits: 0, misses: 0 };
        const fallbacks = new Map<string, string>();
        let count = 0;
        let homeSize = 0;
        for await (const { file, output: page, prefix, $ } of pages(entry, !!options.flat, root)) {
            const destination = join(out, page);
            if (existsSync(destination))
                throw new Error(`Page conflict: ${file} would overwrite public/${page}`);
            const assets = new Assets(dirname(entry), out, dirname(file), prefix);
            await scripts($, assets, !!options.dev);
            const sheets = await styles($, assets, options.subsetFonts, options.dev);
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
                    widths = await analyze($, url, (coverage) => {
                        if (sheets.length !== 1) return;
                        const sheet = sheets[0]!;
                        critical($, sheet, coverage.get(new URL(sheet.href, url).href) ?? []);
                    });
                } finally {
                    await server.close();
                }
            }
            for (const [asset, fallback] of await encodeImages(widths))
                fallbacks.set(asset, fallback);
            if (options.offline) await injectRegistration($, assets);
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
            count++;
        }
        // A shared image may have different measured fallback widths on different pages.
        for (const target of new Set(fallbacks.values())) fallbacks.delete(target);
        if (options.offline) await writeWorker(out, fallbacks);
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
        console.log(
            `Built dist/index.html${count > 1 ? ` and ${count - 1} linked ${count === 2 ? "page" : "pages"}` : ""} in ${elapsed} ms · ${count > 1 ? "home: " : ""}${size(homeSize)}${compressed}`,
        );
        return dist;
    } finally {
        await rm(stage, { recursive: true, force: true });
    }
}
