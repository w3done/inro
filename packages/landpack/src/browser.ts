import { existsSync } from "node:fs";
import { posix } from "node:path";
import { chromium, type Browser } from "playwright";

import type { CheerioAPI } from "cheerio";

type Coverage = Map<string, { start: number; end: number }[]>;

async function launch(hostname: string) {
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
    for (const option of options) {
        try {
            return await chromium.launch({
                ...option,
                args: [
                    "--disable-background-networking",
                    `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${hostname}`,
                ],
            });
        } catch {
            // A machine may have only one of these installations.
        }
    }
}

async function measure(
    browser: Browser,
    url: URL,
    html: string,
    viewportWidth: number,
    coverage?: Coverage,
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
            if (
                new URL(request.url()).origin === url.origin &&
                ["stylesheet", "font", "image"].includes(request.resourceType())
            ) {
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
            const lcp = (entries.at(-1) as { element?: Element } | undefined)?.element;
            const images = Array.from(document.images, (image) => {
                const box = image.getBoundingClientRect();
                const width = Math.min(innerWidth, box.right) - Math.max(0, box.left);
                const height = Math.min(innerHeight, box.bottom) - Math.max(0, box.top);
                const rendered =
                    image.naturalWidth > 0 &&
                    box.width > 0 &&
                    box.height > 0 &&
                    image.checkVisibility({ opacityProperty: true, visibilityProperty: true });
                return {
                    width: box.width,
                    src: image.getAttribute("src"),
                    srcset: image.getAttribute("srcset"),
                    area: rendered && width > 0 && height > 0 ? width * height : 0,
                    below: rendered && box.top > innerHeight * 1.5,
                };
            });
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
            return { images, hero, lcp: label, font: fonts.size === 1 ? [...fonts][0] : undefined };
        });
        if (coverage) {
            for (const sheet of await page.coverage.stopCSSCoverage()) {
                if (sheet.url === url.href || !sheet.url.startsWith(url.origin + "/")) continue;
                coverage.set(sheet.url, [...(coverage.get(sheet.url) ?? []), ...sheet.ranges]);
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
    const browser = await launch(target.hostname);
    if (!browser) {
        console.warn(
            "Skipping layout analysis: Chromium unavailable. Run `npx playwright install chromium`.",
        );
        return widths;
    }
    try {
        const html = $.html();
        const coverage: Coverage | undefined = onCSS && new Map();
        const mobile = await measure(browser, target, html, 390, coverage);
        const desktop = await measure(browser, target, html, 1440, coverage);
        const images = $("img").not("template img");
        const views = [mobile, desktop];
        if ($("img").length) {
            for (const width of [480, 768])
                views.push(await measure(browser, target, html, width, coverage));
        }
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
                }
            });
        }
        console.log(
            `LCP mobile/desktop: ${mobile.lcp}/${desktop.lcp}; images: ${priority} prioritized, ${lazy} deferred`,
        );
        if (coverage) onCSS?.(coverage);
        return widths;
    } finally {
        await browser.close();
    }
}
