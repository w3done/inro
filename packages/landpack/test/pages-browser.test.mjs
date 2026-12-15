import { load } from "cheerio";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";

import { analyze } from "../src/browser.ts";
import { liveReload } from "../src/reload.ts";
import { serve } from "../src/server.ts";

async function site(t) {
    const root = await mkdtemp(join(tmpdir(), "landpack-pages-"));
    const dist = join(root, "dist");
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(dist, "contacts"), { recursive: true });
    await writeFile(
        join(dist, "index.html"),
        `<a href="contacts/?from=home#mail">Contact</a><a href="contacts/index.html">Again</a><a href="https://example.org/about.html">Away</a><a href="manual.html">Manual</a>`,
    );
    await writeFile(
        join(dist, "contacts/index.html"),
        `<h1>Contact</h1><a href="../about.html">About</a>`,
    );
    await writeFile(join(dist, "about.html"), `<h1>About</h1><a href="/">Home</a>`);
    return { root, dist };
}

async function launch(t) {
    const browser = await chromium.launch().catch((error) => {
        if (!error.message.includes("Executable doesn't exist")) throw error;
        t.skip("Install Playwright Chromium to exercise page layout");
    });
    if (browser) t.after(() => browser.close());
    return browser;
}

test("nested and flat pages reload together without changing output", async (t) => {
    const { dist } = await site(t);
    const reload = liveReload();
    const server = await serve(dist, 0, false, reload);
    t.after(server.close);
    const browser = await launch(t);
    if (!browser) return;
    const pages = await Promise.all(
        ["contacts/?from=home", "about.html"].map(async (name) => {
            const page = await browser.newPage();
            page.setDefaultTimeout(5000);
            await page.goto(server.url + name);
            return page;
        }),
    );
    for (const name of ["contacts/index.html", "about.html"]) {
        const file = join(dist, name);
        assert.doesNotMatch(await readFile(file, "utf8"), /EventSource/);
        await writeFile(file, `<h1>Updated</h1>`);
    }
    reload.notify();
    await Promise.all(pages.map((page) => page.getByText("Updated").waitFor()));
});

test("Lighthouse visits each reachable page once per device even after a budget failure", async (t) => {
    const { root, dist } = await site(t);
    await mkdir(join(root, "public"));
    await writeFile(join(root, "public/manual.html"), "manual");
    await writeFile(join(dist, "manual.html"), "manual");
    await writeFile(join(dist, "unlinked.html"), "unlinked");
    await symlink(process.execPath, join(root, "node"));
    await writeFile(
        join(root, "lighthouse"),
        `#!/usr/bin/env node
const url = new URL(process.argv[2]);
const {appendFileSync} = require('node:fs');
appendFileSync('audited', url.pathname + url.search + url.hash + '\\n');
console.log(JSON.stringify({categories: {
performance:{score:1}, accessibility:{score:1}, 'best-practices':{score:1}, seo:{score:url.pathname === '/contacts/' ? 0.9 : 1}
}}));`,
        { mode: 0o755 },
    );
    const cli = fileURLToPath(new URL("../bin/landpack.js", import.meta.url));
    await assert.rejects(
        promisify(execFile)(process.execPath, [cli, "analyze", "--budget"], {
            cwd: root,
            env: { ...process.env, PATH: root },
            timeout: 30000,
        }),
        { code: 1, stderr: /\/contacts\/: Lighthouse budget failed/ },
    );
    assert.deepEqual((await readFile(join(root, "audited"), "utf8")).trim().split("\n"), [
        "/",
        "/",
        "/contacts/",
        "/contacts/",
        "/about.html",
        "/about.html",
    ]);
});

test("text LCP preloads use the document directory, not the stylesheet directory", async (t) => {
    const { dist } = await site(t);
    const browser = await launch(t);
    if (!browser) return;
    await browser.close();
    await mkdir(join(dist, "assets"));
    await writeFile(
        join(dist, "assets/text.css"),
        `@font-face{font-family:Fixture;src:url(text.woff2)} h1{font:48px Fixture}`,
    );
    await writeFile(join(dist, "assets/text.woff2"), Buffer.alloc(64));
    const server = await serve(dist);
    t.after(server.close);
    const $ = load(`<link rel="stylesheet" href="../assets/text.css"><h1>Nested contacts</h1>`);
    await analyze($, server.url + "contacts/", () => {});
    assert.equal($('link[as="font"]').attr("href"), "../assets/text.woff2");
});
