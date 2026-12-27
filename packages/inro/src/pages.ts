import { load } from "cheerio";
import { realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, posix, relative, sep } from "node:path";
import pug from "pug";

import { pugConfig } from "./pug-config.js";
import { socialAsset } from "./social.js";

import type { CheerioAPI } from "cheerio";

interface Page {
    social?: { html: string; alt?: string };
    file: string;
    output: string;
    prefix: string;
    $: CheerioAPI;
    /** Rewritten URLs of other discovered pages linked from this one. */
    links: string[];
}

function route(path: string) {
    return path.replace(/\.(pug|html)$/, "").replace(/(^|\/)index$/, "");
}

export function outputPath(path: string): string {
    return path
        .split("/")
        .map(encodeURIComponent)
        .join("/")
        .replace(/(^|\/)index\.html$/, "$1");
}

function pageUrl(from: string, to: string, absolute: boolean) {
    const url = outputPath(absolute ? to : posix.relative(posix.dirname(from), to));
    return absolute ? "/" + url : url || "./";
}

/** Resolve source links before moving a page to its public URL. Map iteration visits new entries once. */
export async function* pages(
    entry: string,
    flat: boolean,
    projectRoot: string,
): AsyncGenerator<Page> {
    const source = dirname(entry);
    const root = realpathSync(source);
    const visited = new Map([[realpathSync(entry), "index.html"]]);
    const queue = new Map([["index.html", entry]]);
    const routes = new Map<string, string | undefined>([["", "index.html"]]);
    function discover(name: string) {
        if (routes.has(name)) return routes.get(name);
        const candidates = [".pug", ".html", "/index.pug", "/index.html"]
            .map((suffix) => join(source, name + suffix))
            .filter((file) => statSync(file, { throwIfNoEntry: false })?.isFile());
        const output = name + (flat ? ".html" : "/index.html");
        if (candidates.length > 1)
            throw new Error(`Page conflict for ${output}: ${candidates.join(", ")}`);
        const file = candidates[0];
        if (!file) {
            routes.set(name, undefined);
            return;
        }
        const canonical = realpathSync(file);
        const rel = relative(root, canonical);
        if (rel.startsWith(".." + sep) || isAbsolute(rel))
            throw new Error(`Page outside source directory: ${file}`);
        const previous = visited.get(canonical);
        if (previous) return previous;
        visited.set(canonical, output);
        queue.set(output, file);
        routes.set(name, output);
        return output;
    }
    let config: Record<string, unknown> | undefined;
    for (const [output, file] of queue) {
        if (file.endsWith(".pug")) config ??= await pugConfig(projectRoot);
        const page: { social?: Record<string, unknown> & { alt?: string } } = {
            ...(typeof config?.page === "object" ? config.page : {}),
        };
        const html = file.endsWith(".pug")
            ? pug.renderFile(file, {
                  ...config,
                  page,
                  basedir: source,
                  require: createRequire(file),
                  cache: false,
              })
            : await readFile(file, "utf8");
        const $ = load(html);
        const dir = relative(source, dirname(file)).split(sep).join("/");
        // A document base can point at a different origin; don't interpret those links as files.
        const anchors = $("base[href]").length
            ? []
            : $("a[href]").not("[download], template *").toArray();
        const links = new Set<string>();
        for (const anchor of anchors) {
            const href = $(anchor).attr("href")!.trim();
            if (!href || /^(?:[a-z][\w+.-]*:|\/\/|[?#])/i.test(href)) continue;
            const raw = href.split(/[?#]/, 1)[0]!;
            let path: string;
            try {
                path = decodeURIComponent(raw);
            } catch {
                continue;
            }
            if (path.includes("\\") || path.includes("\0")) continue;
            const local = posix
                .normalize(posix.join(path.startsWith("/") ? "" : dir, path))
                .replace(/^\//, "")
                .replace(/\/$/, "");
            if (posix.extname(local) && !/\.(pug|html)$/.test(local)) continue;
            if (local === ".." || local.startsWith("../"))
                throw new Error(`Page outside source directory: ${href} in ${file}`);
            const name = local === "." ? "" : route(local);
            if (name.split("/").some((part) => part.startsWith(".") || part === "node_modules"))
                continue;
            if (source === projectRoot && /^(public|dist)(\/|$)/.test(name)) continue;
            const target = discover(name);
            if (!target) continue;
            const url = pageUrl(output, target, path.startsWith("/"));
            $(anchor).attr("href", url + href.slice(raw.length));
            if (target !== output) links.add(url);
        }
        let social;
        if (file.endsWith(".pug") && page.social) {
            const template = join(source, "layouts/social.pug");
            social = {
                alt: page.social.alt,
                html: pug.renderFile(template, {
                    ...config,
                    basedir: source,
                    require: createRequire(template),
                    cache: false,
                    page,
                    social: page.social,
                    socialAsset: (path: string) => socialAsset(source, path),
                }),
            };
        }
        yield {
            social,
            file,
            output,
            prefix: "../".repeat(output.split("/").length - 1),
            $,
            links: [...links],
        };
    }
}
