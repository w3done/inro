import { build } from "esbuild";
import { bundle } from "lightningcss";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import postcss from "postcss";

import { fallbackFaces } from "./fallback-fonts.js";
import { fontText, subsetFont } from "./fonts.js";
import { modernFormats, optimizeAsset, type ImageOptions } from "./images.js";

import type { BrowserTargets } from "./targets.js";
import type { CheerioAPI } from "cheerio";

export class Assets {
    constructor(
        readonly source: string,
        readonly output: string,
        readonly targets: BrowserTargets,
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

const define = (dev: boolean) => ({
    "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production"),
});

/** Bundle classic scripts now; module scripts get a placeholder for the site-wide build. */
export async function scripts(
    $: CheerioAPI,
    assets: Assets,
    dev: boolean,
    modules: ModuleEntries,
): Promise<void> {
    for (const node of $("script[src]").toArray()) {
        const tag = $(node);
        const type = tag.attr("type") || "";
        if (!["", "module", "text/javascript", "application/javascript"].includes(type)) continue;
        const path = assets.local(tag.attr("src")!);
        if (!path) continue;
        if (tag.attr("integrity")) throw new Error(`Remove integrity before bundling ${path}`);
        if (type === "module") {
            tag.attr("src", modules.placeholder(path));
            continue;
        }
        const result = await build({
            entryPoints: [path],
            bundle: true,
            platform: "browser",
            target: assets.targets.js,
            minify: !dev,
            sourcemap: dev ? "inline" : false,
            write: false,
            logLevel: "silent",
            define: define(dev),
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

/** Module entries of every page, bundled together so pages share chunks. */
export class ModuleEntries {
    constructor(private readonly targets: BrowserTargets) {}
    readonly #entries = new Map<string, string>();

    placeholder(path: string): string {
        let token = this.#entries.get(path);
        if (!token) {
            token = `inro-module:${this.#entries.size}`;
            this.#entries.set(path, token);
        }
        return token;
    }

    /** Write entries and shared chunks, then point each page at them with modulepreloads. */
    async emit(
        output: string,
        dev: boolean,
        documents: { $: CheerioAPI; prefix: string }[],
    ): Promise<void> {
        if (!this.#entries.size) return;
        const result = await build({
            entryPoints: [...this.#entries.keys()],
            absWorkingDir: output,
            outdir: "assets",
            entryNames: "[name].[hash]",
            chunkNames: "chunk.[hash]",
            bundle: true,
            splitting: true,
            format: "esm",
            platform: "browser",
            target: this.targets.js,
            minify: !dev,
            sourcemap: dev ? "inline" : false,
            metafile: true,
            write: false,
            logLevel: "silent",
            define: define(dev),
        });
        await mkdir(join(output, "assets"), { recursive: true });
        for (const file of result.outputFiles) await writeFile(file.path, file.contents);
        const outputs = result.metafile.outputs;
        const files = new Map<string, string>();
        for (const [name, meta] of Object.entries(outputs))
            if (meta.entryPoint)
                files.set(this.#entries.get(resolve(output, meta.entryPoint))!, name);
        const staticImports = (name: string, seen = new Set<string>()) => {
            for (const { path, kind } of outputs[name]!.imports)
                if (kind === "import-statement" && !seen.has(path)) {
                    seen.add(path);
                    staticImports(path, seen);
                }
            return seen;
        };
        for (const { $, prefix } of documents) {
            const preloads = new Set<string>();
            for (const node of $('script[src^="inro-module:"]').toArray()) {
                const name = files.get($(node).attr("src")!)!;
                $(node).attr("src", prefix + name);
                for (const chunk of staticImports(name)) preloads.add(chunk);
            }
            for (const chunk of preloads)
                $("head").append($("<link>").attr({ rel: "modulepreload", href: prefix + chunk }));
        }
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
    images?: ImageOptions & {
        warned?: Set<string>;
        fontFallbacks?: boolean;
        /** Offline workers fetch these variants online and fall back to the original. */
        fallbacks?: Map<string, string>;
    },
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
            targets: assets.targets.css,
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
        if (!text || !/\.woff2$/i.test(file))
            return assets.emit(file, await optimizeAsset(file, images?.cacheDir));
        const cached = fonts.get(file);
        if (cached) return cached;
        const url = await assets.emit(file, await subsetFont(file, text));
        fonts.set(file, url);
        return url;
    }
    const variants = new Map<string, Awaited<ReturnType<typeof modernFormats>>>();
    for (const { node, tag, path, result } of bundles) {
        let css = result.code.toString();
        const modern = new Map<string, NonNullable<Awaited<ReturnType<typeof modernFormats>>>>();
        if (images) {
            for (const dep of result.dependencies ?? []) {
                if (dep.type !== "url" || /[?#]/.test(dep.url)) continue;
                const file = assets.local(dep.url, dirname(dep.loc.filePath));
                if (!file || !/\.(?:jpe?g|png)$/i.test(file)) continue;
                if (!variants.has(file))
                    variants.set(file, await modernFormats(file, assets.emit, images));
                const sources = variants.get(file);
                if (sources) modern.set(dep.placeholder, sources);
            }
            if (modern.size) css = imageSets(css, modern);
            const fonts = new Map<string, string>();
            for (const dep of result.dependencies ?? []) {
                if (dep.type !== "url") continue;
                const file = assets.local(dep.url, dirname(dep.loc.filePath));
                if (file && /\.(?:woff2?|[ot]tf)$/i.test(file)) fonts.set(dep.placeholder, file);
            }
            css = await fallbackFaces(css, fonts, {
                generate: !!images.fontFallbacks,
                warn: (family) => {
                    const key = `${path}\0${family}`;
                    if (images.warned?.has(key)) return;
                    images.warned?.add(key);
                    console.warn(
                        `${relative(assets.source, path)}: @font-face "${family}" has no font-display; text can stay invisible for up to 3 s. Consider font-display: swap.`,
                    );
                },
            });
        }
        let inline = css;
        const toExternal = (url: string) => "../" + url.slice(assets.prefix.length);
        for (const dep of result.dependencies ?? []) {
            if (dep.type !== "url") continue;
            for (const [format, url] of Object.entries(modern.get(dep.placeholder)?.urls ?? {})) {
                const token = `${dep.placeholder}~${format}`;
                css = css.replaceAll(token, () => toExternal(url));
                inline = inline.replaceAll(token, () => url);
            }
            const file = assets.local(dep.url, dirname(dep.loc.filePath));
            const suffix = dep.url.match(/[?#].*$/)?.[0] ?? "";
            const url = file ? (await emit(file)) + suffix : dep.url;
            for (const variant of Object.values(modern.get(dep.placeholder)?.urls ?? {}))
                images?.fallbacks?.set(
                    variant.slice(assets.prefix.length),
                    url.slice(assets.prefix.length),
                );
            // External sheets live in assets/ regardless of the referencing page's depth.
            const external = file ? toExternal(url) : url;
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

/** Offer AVIF and WebP for background images, after a plain fallback declaration. */
function imageSets(
    css: string,
    modern: Map<string, NonNullable<Awaited<ReturnType<typeof modernFormats>>>>,
): string {
    const root = postcss.parse(css);
    root.walkDecls(/^background(?:-image)?$/i, (decl) => {
        if (/image-set\(/i.test(decl.value)) return;
        const urls = [...decl.value.matchAll(/url\("([^"]*)"\)/gi)];
        if (urls.length !== 1) return;
        const [match, placeholder] = urls[0]!;
        const sources = modern.get(placeholder!);
        if (!sources) return;
        const candidates = [
            ...Object.keys(sources.urls).map(
                (format) => `url("${placeholder}~${format}") type("image/${format}")`,
            ),
            `${match} type("${sources.type}")`,
        ];
        decl.cloneBefore();
        decl.value = decl.value.replace(match, () => `image-set(${candidates.join(",")})`);
    });
    return root.toString();
}
