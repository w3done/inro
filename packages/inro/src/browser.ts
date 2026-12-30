import { existsSync } from "node:fs";
import { posix } from "node:path";
import { chromium, type Browser } from "playwright";

import type { LayoutCache } from "./layout-cache.js";
import type { CheerioAPI } from "cheerio";

type Ranges = { start: number; end: number }[];
type Coverage = Map<string, Ranges>;
type View = Awaited<ReturnType<typeof measure>>;

interface Layout {
    views: [View, View, ...View[]];
    coverage: [string, Ranges][];
}

/** The first line of a Playwright launch error, without its ASCII box or final period. */
export function launchFailure(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    const line = message
        .replace(/^browserType\.launch:/, "")
        .split("\n")
        .map((text) => text.replace(/[╔╗╚╝║═]/g, "").trim())
        .find(Boolean);
    return line?.replace(/\.$/, "") ?? "unknown error";
}

// One failed launch is enough to skip analysis for the rest of the process.
let unavailable: string | undefined;

export async function launch(hostname: string): Promise<{ browser: Browser } | { error: unknown }> {
    // Playwright's headless shell, full Chromium, then a system Chrome install.
    const system = [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ].find((path) => existsSync(path));
    const options = [
        {},
        { channel: "chromium" },
        { channel: "chrome" },
        ...(system ? [{ executablePath: system }] : []),
    ];
    let first: unknown;
    for (const option of options) {
        try {
            const browser = await chromium.launch({
                ...option,
                args: [
                    "--disable-background-networking",
                    `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${hostname}`,
                ],
            });
            return { browser };
        } catch (error) {
            // A machine may have only one of these installations. The headless
            // shell is what `playwright install` provides, so its reason matters most.
            first ??= error;
        }
    }
    return { error: first };
}

async function measure(
    browser: Browser,
    url: URL,
    html: string,
    viewportWidth: number,
    coverage?: Coverage,
    requests?: Set<string>,
) {
    const context = await browser.newContext({
        viewport: { width: viewportWidth, height: viewportWidth < 800 ? 844 : 900 },
        isMobile: viewportWidth < 800,
        serviceWorkers: "block",
        acceptDownloads: false,
    });
    try {
        const page = await context.newPage();
        // Use the in-memory build, not a stale index.html. Don't execute the site's
        // scripts, follow meta refreshes or contact third parties during a build.
        await context.route("**/*", (route) => {
            const request = route.request();
            if (
                request.isNavigationRequest() &&
                request.url() === url.href &&
                page.url() === "about:blank"
            ) {
                return route.fulfill({
                    contentType: "text/html; charset=utf-8",
                    body: html,
                    headers: {
                        "X-DNS-Prefetch-Control": "off",
                        "Content-Security-Policy":
                            "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:",
                    },
                });
            }
            const resource = new URL(request.url());
            if (
                resource.origin === url.origin &&
                ["stylesheet", "font", "image"].includes(request.resourceType())
            ) {
                requests?.add(resource.pathname);
                return route.continue();
            }
            return route.abort();
        });
        if (coverage) await page.coverage.startCSSCoverage();
        await page.goto(url.href, { timeout: 15_000 });
        const layout = await page.evaluate(async () => {
            const entries: PerformanceEntry[] = [];
            const observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
            observer.observe({ type: "largest-contentful-paint", buffered: true });
            await document.fonts.ready;
            await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
            // Chromium batches paint entries after the frame is presented.
            await new Promise((resolve) => setTimeout(resolve, 100));
            entries.push(...observer.takeRecords());
            observer.disconnect();
            const last = entries.at(-1) as { element?: Element; url?: string } | undefined;
            const lcp = last?.element;
            const images = Array.from(document.images, (image) => {
                const box = image.getBoundingClientRect();
                const width = Math.min(innerWidth, box.right) - Math.max(0, box.left);
                const height = Math.min(innerHeight, box.bottom) - Math.max(0, box.top);
                // Third-party sources are blocked, so visibility can't depend on decoding.
                const visible =
                    box.width > 0 &&
                    box.height > 0 &&
                    image.checkVisibility({ opacityProperty: true, visibilityProperty: true });
                const rendered = image.naturalWidth > 0 && visible;
                return {
                    width: box.width,
                    src: image.getAttribute("src"),
                    srcset: image.getAttribute("srcset"),
                    area: rendered && width > 0 && height > 0 ? width * height : 0,
                    // Only a decoded image is known to be fetched; remote ones are blocked here.
                    hidden: image.naturalWidth > 0 && !visible,
                    below: rendered && box.top > innerHeight * 1.5,
                };
            });
            // Embeds and videos keep a layout box even though their requests are blocked.
            const media = Array.from(document.querySelectorAll("iframe, video"), (element) => {
                const box = element.getBoundingClientRect();
                const rendered =
                    box.width > 0 &&
                    box.height > 0 &&
                    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
                return {
                    src: element.getAttribute("src"),
                    below: rendered && box.top > innerHeight * 1.5,
                };
            });
            // A CSS background or video poster can be the LCP; <img> uses fetchpriority instead.
            const background =
                lcp && last?.url && !(lcp instanceof HTMLImageElement) ? last.url : undefined;
            const largest = images.reduce((max, image) => Math.max(max, image.area), 0);
            const hero = lcp
                ? Array.from(document.images).findIndex((image) => image === lcp)
                : images.findIndex(
                      (image) => image.area === largest && largest > innerWidth * innerHeight * 0.1,
                  );
            const label =
                hero >= 0
                    ? `img #${hero + 1}${lcp ? "" : " (estimated)"}`
                    : (lcp?.localName ?? "unknown");
            // Only preload an unambiguous local face used by the text LCP. An
            // image LCP shouldn't compete with extra high-priority requests.
            const fonts = new Set<string>();
            if (lcp?.textContent?.trim() && !lcp.querySelector("img,video")) {
                const style = getComputedStyle(lcp);
                const family = style.fontFamily.split(",")[0]!.trim().replaceAll('"', "");
                for (const sheet of document.styleSheets) {
                    if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
                    let rules: CSSRuleList;
                    try {
                        rules = sheet.cssRules;
                    } catch {
                        // Cross-origin redirects and inaccessible styles are not preload candidates.
                        continue;
                    }
                    for (const rule of rules) {
                        if (!(rule instanceof CSSFontFaceRule)) continue;
                        const face = rule.style;
                        if (
                            face.fontFamily.replaceAll('"', "") !== family ||
                            (face.fontStyle || "normal") !== style.fontStyle ||
                            (face.fontWeight || "400") !== style.fontWeight
                        )
                            continue;
                        const path = /^url\("([^"]+\.woff2)"\)/i.exec(
                            face.getPropertyValue("src"),
                        )?.[1];
                        if (!path) continue;
                        const font = new URL(path, sheet.href ?? document.baseURI);
                        if (
                            font.origin === location.origin &&
                            performance.getEntriesByName(font.href).length
                        )
                            fonts.add(font.pathname);
                    }
                }
            }
            return {
                images,
                media,
                hero,
                lcp: label,
                background,
                font: fonts.size === 1 ? [...fonts][0] : undefined,
            };
        });
        // The loopback server gets a new port on every build.
        layout.background = layout.background?.startsWith(url.origin + "/")
            ? layout.background.slice(url.origin.length)
            : undefined;
        if (coverage) {
            for (const sheet of await page.coverage.stopCSSCoverage()) {
                if (sheet.url === url.href || !sheet.url.startsWith(url.origin + "/")) continue;
                const path = sheet.url.slice(url.origin.length);
                coverage.set(path, [...(coverage.get(path) ?? []), ...sheet.ranges]);
            }
        }
        return layout;
    } finally {
        await context.close();
    }
}

/** Optional CSS usage is keyed by absolute URL, with [start, end) text offsets
 * from all measured viewports. Ranges may overlap and include below-fold rules. */
export async function analyze(
    $: CheerioAPI,
    url: string,
    onCSS?: (coverage: Coverage) => void,
    cache?: LayoutCache,
): Promise<Map<string, number[]>> {
    const widths = new Map<string, number[]>();
    const target = new URL(url);
    if (
        target.protocol !== "http:" ||
        !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)
    ) {
        throw new Error("Browser analysis requires a loopback HTTP server");
    }
    target.hash = "";
    const html = $.html();
    const scan = async (requests?: Set<string>): Promise<Layout | undefined> => {
        if (unavailable) return;
        const launched = await launch(target.hostname);
        if (!("browser" in launched)) {
            unavailable = launchFailure(launched.error);
            console.warn(
                `Skipping layout analysis: Chromium unavailable (${unavailable}). Run \`npx playwright install chromium --only-shell\`; on Linux CI add \`--with-deps\`.`,
            );
            return;
        }
        const { browser } = launched;
        try {
            const coverage: Coverage | undefined = onCSS && new Map();
            const viewport = (width: number) =>
                measure(browser, target, html, width, coverage, requests);
            const views: Layout["views"] = [await viewport(390), await viewport(1440)];
            if ($("img").length) {
                for (const width of [480, 768]) views.push(await viewport(width));
            }
            return { views, coverage: coverage ? [...coverage] : [] };
        } finally {
            await browser.close();
        }
    };
    const layout = cache
        ? await cache.measure(target.pathname + target.search, html, !!onCSS, scan)
        : await scan();
    if (!layout) return widths;
    const { views, coverage } = layout;
    const [mobile, desktop] = views;
    const images = $("img").not("template img");
    const media = $("iframe, video").not("template *");
    if (
        onCSS &&
        mobile.font &&
        views.every((view) => view.font === mobile.font) &&
        !$('link[rel~="preload" i][as="font" i],base[href]').length
    ) {
        $("head").append(
            $("<link>").attr({
                rel: "preload",
                as: "font",
                type: "font/woff2",
                href: posix.relative(new URL(".", target).pathname, mobile.font),
                crossorigin: "anonymous",
            }),
        );
    }
    const background = mobile.background && new URL(target.origin + mobile.background);
    if (
        background &&
        views.every((view) => view.background === mobile.background) &&
        !images.is('[fetchpriority="high" i]') &&
        !$('link[rel~="preload" i][as="image" i],base[href]').length
    ) {
        const type = {
            avif: "image/avif",
            webp: "image/webp",
            png: "image/png",
            jpg: "image/jpeg",
            jpeg: "image/jpeg",
            gif: "image/gif",
            svg: "image/svg+xml",
        }[posix.extname(background.pathname).slice(1).toLowerCase()];
        // The type lets browsers without a format skip a preload they can't use.
        $("head").append(
            $("<link>").attr({
                rel: "preload",
                as: "image",
                href:
                    posix.relative(new URL(".", target).pathname, background.pathname) +
                    background.search,
                fetchpriority: "high",
                ...(type && { type }),
            }),
        );
        console.log(`Preloaded LCP image ${background.pathname}`);
    }
    const mediaMatches = views.every(
        (view) =>
            view.media.length === media.length &&
            view.media.every((item, i) => item.src === (media.eq(i).attr("src") ?? null)),
    );
    let embeds = 0;
    if (mediaMatches) {
        media.each((index, element) => {
            const item = $(element);
            if (item.is("[loading]") || !views.every((view) => view.media[index]!.below)) return;
            if (item.is("video")) {
                // An unloaded video without dimensions may never intersect the viewport.
                if (!item.is("[width][height]")) return;
                if (!item.is("[preload], [autoplay]")) item.attr("preload", "none");
            }
            item.attr("loading", "lazy");
            embeds++;
        });
    }
    const matches = views.every(
        (view) =>
            view.images.length === images.length &&
            view.images.every(
                (image, i) =>
                    image.src === (images.eq(i).attr("src") ?? null) &&
                    image.srcset === (images.eq(i).attr("srcset") ?? null),
            ),
    );
    let priority = 0;
    let lazy = 0;
    let low = 0;
    if (matches) {
        const canPrioritize =
            !images.is('[fetchpriority="high" i]') &&
            !$('link[rel~="preload" i][as="image" i]').length;
        images.each((index, element) => {
            const image = $(element);
            const src = image.attr("src");
            if (src) {
                const sizes = views
                    .map((view) => view.images[index]!.width)
                    .filter((width) => width > 0);
                widths.set(src, [...(widths.get(src) ?? []), ...sizes]);
            }
            if (image.is("[loading], [fetchpriority], [data-src], [data-srcset]")) return;
            if (views.some((view) => view.hero === index && view.images[index]?.area)) {
                if (canPrioritize && !priority) {
                    image.attr("fetchpriority", "high");
                    priority++;
                }
            } else if (views.every((view) => view.images[index]?.below)) {
                image.attr("loading", "lazy");
                lazy++;
            } else if (views.every((view) => view.images[index]?.hidden && view.hero !== index)) {
                // Fetched but not displayed, e.g. a closed menu or a display:none slide.
                image.attr("fetchpriority", "low");
                low++;
            }
        });
    }
    console.log(
        `LCP mobile/desktop: ${mobile.lcp}/${desktop.lcp}; images: ${priority} prioritized, ${lazy} deferred, ${low} deprioritized; embeds: ${embeds} deferred`,
    );
    onCSS?.(new Map(coverage.map(([path, ranges]) => [target.origin + path, ranges])));
    return widths;
}
