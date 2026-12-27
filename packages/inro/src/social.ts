import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { extname, join, sep } from "node:path";

import { launch, launchFailure } from "./browser.js";
import { cachedImage } from "./image-cache.js";

import type { Assets } from "./assets.js";
import type { CheerioAPI } from "cheerio";
import type { Browser } from "playwright";

const viewport = { width: 1200, height: 630 };
const types: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
};

// Embed local inputs before hashing so a font or artwork edit invalidates the card.
export function socialAsset(root: string, path: string): string {
    const file = realpathSync(join(root, path));
    const type = types[extname(file).toLowerCase()];
    if (!file.startsWith(realpathSync(root) + sep) || !type)
        throw new Error(`Invalid social asset: ${path}`);
    return `data:${type};base64,${readFileSync(file, "base64")}`;
}

export class SocialCards {
    private browser?: Browser;

    async close(): Promise<void> {
        await this.browser?.close();
    }

    private async render(html: string): Promise<Buffer> {
        if (!this.browser) {
            const result = await launch("localhost");
            if ("error" in result)
                throw new Error(
                    `Chromium required for social cards: ${launchFailure(result.error)}`,
                );
            this.browser = result.browser;
        }
        const page = await this.browser.newPage({
            viewport,
            serviceWorkers: "block",
            acceptDownloads: false,
        });
        try {
            const url = "https://inro.invalid/";
            await page.route("**/*", (route) => {
                if (
                    route.request().url() !== url ||
                    page.url() !== "about:blank" ||
                    !route.request().isNavigationRequest()
                )
                    return route.abort();
                return route.fulfill({
                    body: html,
                    contentType: "text/html; charset=utf-8",
                    headers: {
                        "Content-Security-Policy":
                            "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'",
                        "X-DNS-Prefetch-Control": "off",
                    },
                });
            });
            await page.goto(url, { timeout: 15000 });
            await page.evaluate(async () => {
                await Promise.all(Array.from(document.images, (image) => image.decode()));
                await document.fonts.ready;
                if ([...document.fonts].some((font) => font.status === "error"))
                    throw new Error("Cannot load social card font");
                for (const element of document.querySelectorAll("html, body, body *")) {
                    if (
                        element.clientWidth &&
                        (element.scrollWidth > element.clientWidth + 1 ||
                            element.scrollHeight > element.clientHeight + 1)
                    )
                        throw new Error(
                            `Social card overflow in ${element.tagName}.${element.className}`,
                        );
                }
            });
            return await page.screenshot({ animations: "disabled" });
        } finally {
            await page.close();
        }
    }

    async add(
        $: CheerioAPI,
        card: { html: string; alt?: string },
        assets: Assets,
        cache?: string,
    ): Promise<void> {
        const base = URL.parse(
            $('meta[property="og:url"]').attr("content") ||
                $('link[rel="canonical"]').attr("href") ||
                "",
        );
        if (!base || !["http:", "https:"].includes(base.protocol))
            throw new Error("Social cards require an absolute og:url or canonical URL");
        const key = createHash("sha256").update("social-v1").update(card.html).digest("hex");
        const render = () => this.render(card.html);
        const png = cache ? await cachedImage(join(cache, "social"), key, render) : await render();
        const path = await assets.emit("social.png", png);
        const image = new URL(path, base.origin).href;
        $(
            'meta[property="og:image"],meta[property^="og:image:"],meta[name="twitter:image"],meta[name="twitter:image:alt"],meta[name="twitter:card"]',
        ).remove();
        const tags: Record<string, string> = {
            "og:image": image,
            "og:image:type": "image/png",
            "og:image:width": String(viewport.width),
            "og:image:height": String(viewport.height),
            "twitter:card": "summary_large_image",
            "twitter:image": image,
        };
        if (card.alt) tags["og:image:alt"] = tags["twitter:image:alt"] = card.alt;
        for (const [name, content] of Object.entries(tags))
            $("<meta>")
                .attr(name.startsWith("og:") ? "property" : "name", name)
                .attr("content", content)
                .appendTo("head");
    }
}
