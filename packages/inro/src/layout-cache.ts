import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, sep } from "node:path";

import { readCache, writeCache } from "./image-cache.js";

const playwright = createRequire(import.meta.url)("playwright/package.json").version;

interface Entry<Layout> {
    layout: Layout;
    paths: string[];
    digest: string;
}

// Check what Chromium actually requested, including nested CSS and unversioned public files.
// If a request cannot be mapped to an exact staged file, measure again on the next build.
async function digestFiles(out: string, paths: string[]) {
    const hash = createHash("sha256");
    try {
        for (const path of paths) {
            const file = join(out, decodeURI(path));
            if (!file.startsWith(out + sep)) return;
            hash.update(
                createHash("sha256")
                    .update(await readFile(file))
                    .digest(),
            );
        }
        return hash.digest("hex");
    } catch {
        return;
    }
}

export class LayoutCache {
    hits = 0;
    misses = 0;

    constructor(
        private readonly dir: string,
        private readonly out: string,
    ) {}

    async measure<Layout>(
        page: string,
        html: string,
        coverage: boolean,
        scan: (requests: Set<string>) => Promise<Layout | undefined>,
    ): Promise<Layout | undefined> {
        const key = createHash("sha256")
            .update(
                JSON.stringify([
                    "layout-v1",
                    playwright,
                    process.platform,
                    process.arch,
                    page,
                    coverage,
                ]),
            )
            .update(html)
            .digest("hex");
        const bytes = await readCache(this.dir, key);
        if (bytes) {
            const entry: Entry<Layout> = JSON.parse(bytes.toString());
            if (entry.digest === (await digestFiles(this.out, entry.paths))) {
                this.hits++;
                return entry.layout;
            }
        }

        const requests = new Set<string>();
        const layout = await scan(requests);
        if (!layout) return;
        this.misses++;
        const paths = [...requests];
        const digest = await digestFiles(this.out, paths);
        if (digest) {
            const entry: Entry<Layout> = { layout, paths, digest };
            await writeCache(this.dir, key, Buffer.from(JSON.stringify(entry)));
        }
        return layout;
    }
}
