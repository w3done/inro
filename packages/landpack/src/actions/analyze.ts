import { load } from "cheerio";
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { brotliCompressSync } from "node:zlib";

import { analyze } from "../browser.js";
import { lighthouse, prepareLighthouse } from "../lighthouse.js";
import { serve } from "../server.js";
import { gzipSizes, prepareSizeBudget, sizeBudget } from "../size-limit.js";

import type { Action } from "../types.js";

// Only follow navigation links from the entry. A copied HTML file may run
// scripts when Lighthouse opens it, so listing it in the size report isn't consent.
async function* pages(root: string, files: Set<string>) {
    const queue = new Map([["index.html", new URL(root)]]);
    for (const [file, url] of queue) {
        const $ = load(await readFile(join("dist", file), "utf8"));
        const base = URL.parse($("base[href]").first().attr("href") ?? "", url) ?? url;
        for (const link of $("a[href], area[href]").not("[download], template *")) {
            const target = URL.parse($(link).attr("href")!, base);
            if (!target || target.origin !== url.origin || target.username || target.password)
                continue;
            let name: string;
            try {
                name = decodeURIComponent(target.pathname.slice(1));
            } catch {
                continue;
            }
            if (target.pathname.endsWith("/")) name += "index.html";
            if (!files.has(name) || queue.has(name)) continue;
            target.search = target.hash = "";
            queue.set(name, target);
        }
        yield { $, url };
    }
}

export const report: Action = {
    name: "analyze",
    description: "Inspect generated files and static page layout",
    async run(options = {}) {
        if (options.lighthouse || options.budget) await prepareLighthouse();
        if (options.sizeBudget) await prepareSizeBudget();
        const rows: {
            file: string;
            bytes: number;
            gzip?: number | string;
            brotli: number | string;
        }[] = [];
        const text: string[] = [];
        const files = new Set<string>();
        const entries = await readdir("dist", { recursive: true, withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isFile() || /\.(br|gz)$/i.test(entry.name)) continue;
            const file = join(entry.parentPath, entry.name);
            const name = relative("dist", file).split(sep).join("/");
            if (name.endsWith(".html") && !existsSync(join("public", name))) files.add(name);
            const compressible = /\.(html|css|js|json|svg|txt|webmanifest)$/i.test(file);
            if (compressible) text.push(file);
            rows.push({
                file: name,
                bytes: (await stat(file)).size,
                brotli: compressible ? brotliCompressSync(await readFile(file)).length : "—",
            });
        }
        // The gzip column appears when the optional size-limit peers are installed.
        const gzip = await gzipSizes(text);
        console.table(
            rows
                .map((row) => {
                    if (!gzip) return row;
                    const { file, bytes, brotli } = row;
                    const path = join("dist", ...file.split("/"));
                    return { file, bytes, gzip: gzip.get(path) ?? "—", brotli };
                })
                .sort((a, b) => a.file.localeCompare(b.file)),
        );
        const failures: string[] = [];
        if (options.sizeBudget) {
            try {
                await sizeBudget();
            } catch (error) {
                failures.push(error instanceof Error ? error.message : String(error));
            }
        }
        const server = await serve("dist", 0, true);
        try {
            for await (const { $, url } of pages(server.url, files)) {
                console.log(`Page: ${url.pathname}`);
                await analyze($, url.href);
                if (options.lighthouse || options.budget) {
                    try {
                        await lighthouse(url.href, options.budget);
                    } catch (error) {
                        failures.push(
                            `${url.pathname}: ${error instanceof Error ? error.message : error}`,
                        );
                    }
                }
            }
        } finally {
            await server.close();
        }
        if (failures.length) throw new Error(failures.join("\n"));
    },
};
