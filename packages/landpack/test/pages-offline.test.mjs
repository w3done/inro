import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";

import { build } from "../dist/index.js";
import { serve } from "../src/server.ts";

test(
    "Chromium: a first visit to a subpage caches the entire mounted site",
    { timeout: 30000 },
    async (t) => {
        const browser = await chromium.launch().catch((error) => {
            if (!error.message.includes("Executable doesn't exist")) throw error;
            t.skip("Install Playwright Chromium to exercise multipage offline navigation");
        });
        if (!browser) return;
        t.after(() => browser.close());
        const root = await mkdtemp(join(tmpdir(), "landpack-offline-"));
        t.after(() => rm(root, { recursive: true, force: true }));
        await mkdir(join(root, "src"));
        await writeFile(
            join(root, "src/index.html"),
            '<h1>Home</h1><a href="./contacts.pug">Contacts</a>',
        );
        await writeFile(join(root, "src/contacts.pug"), 'h1 Contacts\na(href="./index.html") Home');

        for (const flat of [false, true]) {
            await build({ root, flat, fast: true, offline: true, compress: false });
            const server = await serve(root, 0, true);
            t.after(server.close);
            const site = server.url + "dist/";
            const contacts = site + (flat ? "contacts.html" : "contacts/");
            const page = await browser.newPage();
            const first = await page.goto(contacts + "?offline");
            assert.ok(first.ok(), first.url());
            assert.match(
                await page.locator("script[src]").getAttribute("src"),
                /assets\/offline\./,
            );
            const scope = await page.evaluate(
                async () => (await navigator.serviceWorker.ready).scope,
            );
            assert.equal(scope, site);

            await page.context().setOffline(true);
            for (const [url, heading] of [
                [site, "Home"],
                [contacts + "?from=home", "Contacts"],
            ]) {
                const response = await page.goto(url);
                assert.ok(response.fromServiceWorker(), url);
                assert.equal(await page.locator("h1").textContent(), heading);
            }
            await page.close();
        }
    },
);
