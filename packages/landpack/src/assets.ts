import { build } from "esbuild";
import { bundle } from "lightningcss";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";

import { fontText, subsetFont } from "./fonts.js";
import { optimizeAsset } from "./images.js";

import type { CheerioAPI } from "cheerio";

export class Assets {
    constructor(
        readonly source: string,
        readonly output: string,
        readonly pageSourceDir: string = source,
        readonly prefix: string = "",
    ) {}

    emit = async (name: string, bytes: Buffer): Promise<string> => {
        const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
        const ext = extname(name);
        const stem = basename(name, ext).replace(/[^a-z0-9_-]/gi, "-");
        const file = `assets/${stem}.${hash}${ext}`;
        await mkdir(join(this.output, "assets"), { recursive: true });
        await writeFile(join(this.output, file), bytes);
        return this.prefix + file;
    };

    local(url: string, base: string = this.pageSourceDir): string | undefined {
        if (/^(?:[a-z][\w+.-]*:|\/\/|#|\?)/i.test(url)) return;
        const name = decodeURIComponent(url.split(/[?#]/)[0]!);
        const path = name.startsWith("/") ? resolve(this.source, "." + name) : resolve(base, name);
        const rel = relative(this.source, path);
        if (rel === ".." || rel.startsWith(".." + sep))
            throw new Error(`Reference outside source directory: ${url}`);
        if (name.startsWith("/") && existsSync(join(this.output, rel))) return;
        return path;
    }
}

export async function scripts($: CheerioAPI, assets: Assets, dev: boolean): Promise<void> {
    for (const node of $("script[src]").toArray()) {
        const tag = $(node);
        const type = tag.attr("type") || "";
        if (!["", "module", "text/javascript", "application/javascript"].includes(type)) continue;
        const path = assets.local(tag.attr("src")!);
        if (!path) continue;
        if (tag.attr("integrity")) throw new Error(`Remove integrity before bundling ${path}`);
        const module = type === "module";
        const result = await build({
            entryPoints: [path],
            bundle: true,
            format: module ? "esm" : undefined,
            platform: "browser",
            target: "es2022",
            minify: !dev,
            sourcemap: dev ? "inline" : false,
            write: false,
            logLevel: "silent",
            define: { "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production") },
        });
        tag.attr(
            "src",
            await assets.emit(
                basename(path, extname(path)) + ".js",
                Buffer.from(result.outputFiles[0]!.contents),
            ),
        );
    }
}

export interface Sheet {
    href: string;
    css: string;
    inline: string;
}

export async function styles(
    $: CheerioAPI,
    assets: Assets,
    subsetFonts = false,
    dev = false,
): Promise<Sheet[]> {
    const sheets: Sheet[] = [];
    let budget = 8192;
    const bundles = [];
    for (const node of $('link[rel="stylesheet"][href]').toArray()) {
        const tag = $(node);
        const path = assets.local(tag.attr("href")!);
        if (!path) continue;
        if (tag.attr("integrity")) throw new Error(`Remove integrity before bundling ${path}`);
        const result = bundle({
            filename: path,
            minify: !dev,
            sourceMap: dev,
            projectRoot: assets.source,
            targets: { safari: 16 << 16, chrome: 110 << 16, firefox: 115 << 16 },
            analyzeDependencies: { preserveImports: true },
        });
        bundles.push({ node, tag, path, result });
    }
    const text = subsetFonts
        ? fontText(
              $,
              bundles.map(({ result }) => result.code.toString()),
          )
        : undefined;
    const fonts = new Map<string, string>();
    async function emit(file: string) {
        if (!text || !/\.woff2$/i.test(file)) return assets.emit(file, await optimizeAsset(file));
        const cached = fonts.get(file);
        if (cached) return cached;
        const url = await assets.emit(file, await subsetFont(file, text));
        fonts.set(file, url);
        return url;
    }
    for (const { node, tag, path, result } of bundles) {
        let css = result.code.toString();
        let inline = css;
        for (const dep of result.dependencies ?? []) {
            if (dep.type !== "url") continue;
            const file = assets.local(dep.url, dirname(dep.loc.filePath));
            const suffix = dep.url.match(/[?#].*$/)?.[0] ?? "";
            const url = file ? (await emit(file)) + suffix : dep.url;
            // External sheets live in assets/ regardless of the referencing page's depth.
            const external = file ? "../" + url.slice(assets.prefix.length) : url;
            css = css.replaceAll(dep.placeholder, () => external);
            inline = inline.replaceAll(dep.placeholder, () => url);
        }
        if (dev && result.map)
            css += `\n/*# sourceMappingURL=data:application/json;base64,${Buffer.from(result.map).toString("base64")} */`;
        const eligible =
            !dev &&
            Object.keys(node.attribs).every((key) => ["rel", "href", "type"].includes(key)) &&
            !/<\/style/i.test(inline) &&
            !$('meta[http-equiv="Content-Security-Policy" i]').length;
        if (eligible && Buffer.byteLength(inline) <= budget) {
            tag.replaceWith($("<style>").text(inline));
            budget -= Buffer.byteLength(inline);
        } else {
            const href = await assets.emit(path, Buffer.from(css));
            tag.attr("href", href);
            if (eligible) sheets.push({ href, css, inline });
        }
    }
    return sheets;
}
