import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import sharp from "sharp";

import { build } from "../dist/index.js";
import { serve } from "../src/server.ts";

test(
    "Chromium: critical CSS, progressive loading, scoped offline reload",
    { timeout: 30000 },
    async (t) => {
        const browser = await chromium.launch().catch((error) => {
            if (!error.message.includes("Executable doesn't exist")) throw error;
            t.skip("Install Playwright Chromium to exercise offline and critical CSS");
        });
        if (!browser) return;
        t.after(() => browser.close());
        const base = await mkdtemp(join(tmpdir(), "landpack-chrome-"));
        t.after(() => rm(base, { recursive: true, force: true }));
        const root = join(base, "project");
        await mkdir(root);
        await writeFile(
            join(root, "index.html"),
            `<!doctype html><link rel="stylesheet" href="site.css"><h1>Riga</h1><p>Guide</p><img src="river.png" alt="River">`,
        );
        await writeFile(
            join(root, "site.css"),
            `h1{color:#123456}img{width:160px;height:auto}` +
                Array.from({ length: 600 }, (_, n) => `.item${n}{width:${n}px}`).join(""),
        );
        await sharp({ create: { width: 1000, height: 500, channels: 3, background: "teal" } })
            .png()
            .toFile(join(root, "river.png"));
        await build({ root, offline: true });
        const server = await serve(root, 0, true);
        t.after(server.close);
        const url = server.url + "dist/";
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(url);
        assert.match(await page.locator("style").textContent({ timeout: 2000 }), /h1/);
        assert.equal(await page.locator("noscript").count(), 1);
        const source = page.locator('source[type="image/avif"]');
        assert.match(await source.getAttribute("srcset"), / 160w, .* 240w, .* 320w$/);
        assert.equal(
            await page.locator("img").evaluate((image) => image.currentSrc.includes("river-160.")),
            true,
        );
        await page.evaluate(async () => {
            await navigator.serviceWorker.ready;
        });
        const variants = await page.evaluate(async () => {
            const [key] = await caches.keys();
            const cache = await caches.open(key);
            return (await cache.keys())
                .map((req) => req.url)
                .filter((url) => url.includes("/assets/river"));
        });
        assert.equal(variants.length, 1);
        assert.match(variants[0], /\.webp$/);
        await context.setOffline(true);
        const response = await page.goto(url + "?offline");
        assert.ok(response.fromServiceWorker());
        await page.locator("img").evaluate((image) => image.decode());
        assert.equal(await page.locator("h1").textContent(), "Riga");
        assert.equal(
            await page.locator("h1").evaluate((node) => getComputedStyle(node).color),
            "rgb(18, 52, 86)",
        );
        await page.locator("p").evaluate((node) => (node.className = "item300"));
        await page.waitForFunction(
            () => getComputedStyle(document.querySelector("p")).width === "300px",
        );
    },
);
