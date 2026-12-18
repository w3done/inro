import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { outputPath } from "./pages.js";

import type { CheerioAPI } from "cheerio";

function sitemapUrl($: CheerioAPI, url: string, flat: boolean) {
    for (const meta of $('meta[name="robots" i]').toArray()) {
        const directives = ($(meta).attr("content") ?? "").toLowerCase().split(/[\s,]+/);
        if (directives.includes("noindex") || directives.includes("none")) return;
    }
    const canonical = $('link[rel~="canonical" i][href]').first().attr("href");
    if (!canonical) return url;
    const href = URL.parse(canonical, url)?.href;
    if (href === url || (flat && href && href + ".html" === url)) return href;
}

export async function writeSitemap(
    dir: string,
    base: string,
    pages: { page: string; $: CheerioAPI }[],
    flat: boolean,
): Promise<void> {
    const file = join(dir, "sitemap.xml");
    if (existsSync(file)) throw new Error("Cannot enable --sitemap with public/sitemap.xml");
    const site = URL.parse(base);
    if (
        !site ||
        !/^https?:$/.test(site.protocol) ||
        site.username ||
        site.password ||
        /[?#]/.test(base)
    )
        throw new Error(
            "--sitemap requires an HTTP(S) base URL without credentials, query or fragment",
        );
    if (!site.pathname.endsWith("/")) site.pathname += "/";

    const entries: string[] = [];
    for (const { page, $ } of pages) {
        const url = sitemapUrl($, site.href + outputPath(page), flat);
        if (!url) continue;
        if (url.length >= 2048) throw new Error(`Sitemap URL too long for ${page}`);
        const loc = url.replaceAll("&", "&amp;").replaceAll("'", "&apos;");
        entries.push(`  <url><loc>${loc}</loc></url>`);
    }
    if (!entries.length) {
        console.warn("Skipping sitemap.xml: no indexable pages");
        return;
    }
    const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...entries,
        "</urlset>",
        "",
    ].join("\n");
    if (entries.length > 50_000 || Buffer.byteLength(xml) > 50 * 1024 * 1024)
        throw new Error("Site exceeds the single sitemap limit of 50,000 URLs or 50 MB");
    await writeFile(file, xml);
}
