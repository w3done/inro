import { load } from "cheerio";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import sharp from "sharp";

import { build } from "../dist/index.js";
import { serve } from "../src/server.ts";

async function fixture(t, name) {
    const root = await mkdtemp(join(tmpdir(), "landpack-site-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await cp(new URL(`fixtures/${name}/`, import.meta.url), root, { recursive: true });
    return root;
}

async function preview(t, dist) {
    const browser = await chromium.launch().catch((error) => {
        if (!error.message.includes("Executable doesn't exist")) throw error;
        t.skip("Install Playwright Chromium for preview checks");
    });
    if (!browser) return;
    const server = await serve(dist);
    t.after(async () => {
        await browser.close();
        await server.close();
    });
    return { browser, url: server.url };
}

test("plain HTML needs no runtime or asset directory", async (t) => {
    const root = await fixture(t, "plain");
    const dist = await build({ root, fast: true, compress: false });
    assert.deepEqual(await readdir(dist), ["index.html"]);
    const $ = load(await readFile(join(dist, "index.html")));
    assert.equal($("p").text().trim(), "Tickets at Pier 2 only.");
    assert.equal($("script, style, link").length, 0);
});

test(
    "gallery keeps art direction, layout and interactive controls",
    { timeout: 30000 },
    async (t) => {
        const root = await fixture(t, "gallery");
        for (const [name, width, height] of [
            ["portrait", 400, 500],
            ["portrait-large", 800, 1000],
            ["river", 800, 400],
            ["panorama", 1600, 800],
        ]) {
            await sharp({ create: { width, height, channels: 3, background: "teal" } })
                .png()
                .toFile(join(root, `${name}.png`));
        }
        const dist = await build({ root });
        const $ = load(await readFile(join(dist, "index.html")));
        assert.equal($("picture source").length, 1);
        assert.match(
            $("source").attr("srcset"),
            /portrait\.\w+\.png(?: 1x)?,\s*assets\/portrait-large\.\w+\.png 2x/,
        );
        assert.match(
            $("img").attr("srcset"),
            /river\.\w+\.png 800w,\s*assets\/panorama\.\w+\.png 1600w/,
        );
        assert.equal($("img").attr("sizes"), "50vw");
        assert.equal(
            $("script[defer]").attr("src"),
            "https://cdn.example.invalid/stats.js?site=gallery",
        );
        assert.equal(
            $("link[rel=stylesheet]").attr("href"),
            "https://cdn.example.invalid/theme.css",
        );

        const site = await preview(t, dist);
        if (!site) return;
        for (const width of [390, 1440]) {
            const mobile = width === 390;
            const page = await site.browser.newPage({
                viewport: { width, height: 844 },
                isMobile: mobile,
            });
            await page.route("**/*", (route) =>
                route.request().url().startsWith(site.url) ? route.continue() : route.abort(),
            );
            await page.goto(site.url);
            const image = page.locator("img");
            await image.evaluate((img) => img.decode());
            assert.match(
                await image.evaluate((img) => img.currentSrc),
                mobile ? /\/portrait\./ : /\/river\./,
            );
            assert.equal(
                await page
                    .locator("main")
                    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
                mobile ? 1 : 2,
            );
            const button = page.getByRole("button");
            await button.click();
            assert.equal(
                await page.locator("h1").textContent(),
                "Riga by the Water: The Daugava River",
            );
            assert.equal(
                await button.evaluate((el) => getComputedStyle(el).backgroundColor),
                "rgb(18, 89, 96)",
            );
            await button.click();
            assert.equal(await page.locator("h1").textContent(), "Riga by the Water");
            await page.close();
        }
    },
);

test("offline update replaces only the previous site cache", { timeout: 30000 }, async (t) => {
    const root = await fixture(t, "plain");
    const options = { root, offline: true, fast: true, compress: false };
    const site = await preview(t, await build(options));
    if (!site) return;
    const page = await site.browser.newPage();
    await page.goto(site.url);
    const old = await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        const [name] = await caches.keys();
        await caches.open("unrelated");
        return name;
    });
    assert.ok(old);
    const entry = join(root, "index.html");
    await writeFile(entry, (await readFile(entry, "utf8")).replace("10:30", "12:45"));
    await build(options);
    // The first visit is uncontrolled, so a replacement can activate immediately.
    await page.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
    });
    await page.waitForFunction(async (name) => !(await caches.has(name)), old);
    assert.ok(await page.evaluate(() => caches.has("unrelated")));
    await page.context().setOffline(true);
    const response = await page.goto(site.url + "?offline");
    assert.ok(response.fromServiceWorker());
    assert.equal(await page.locator("h1").textContent(), "Next departure: 12:45");
});
