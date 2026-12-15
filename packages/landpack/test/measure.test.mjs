import { load } from "cheerio";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import sharp from "sharp";

import { build } from "../dist/index.js";

async function project(t) {
    const browser = await chromium.launch().catch((error) => {
        if (!error.message.includes("Executable doesn't exist")) throw error;
    });
    if (!browser) return t.skip("Install Playwright Chromium to exercise layout measurements");
    await browser.close();
    const root = await mkdtemp(join(tmpdir(), "landpack-measure-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    return {
        root,
        write: async (path, data) => {
            const file = join(root, path);
            await mkdir(join(file, ".."), { recursive: true });
            await writeFile(file, data);
        },
        read: async (path) => load(await readFile(join(root, "dist", path))),
    };
}

const png = (path, background) =>
    sharp({ create: { width: 800, height: 400, channels: 3, background } })
        .png()
        .toFile(path);

test(
    "measurements defer offscreen embeds and deprioritize hidden images",
    { timeout: 60000 },
    async (t) => {
        const env = await project(t);
        if (!env) return;
        const { root, write, read } = env;
        await write(
            "index.html",
            `<!doctype html><style>.gap{height:4000px}</style>
        <img src="hero.png" alt="Hero" style="width:100%">
        <img src="menu.png" alt="Menu" style="display:none">
        <img src="https://example.com/x.png" alt="Remote" width="80" height="40">
        <img src="https://example.com/hero.jpg" alt="Unsized remote">
        <iframe src="https://example.com/top" title="Top"></iframe>
        <div class="gap"></div>
        <iframe src="https://example.com/map" title="Map" width="600" height="400"></iframe>
        <iframe src="https://example.com/own" title="Own" loading="eager"></iframe>
        <video src="clip.mp4" width="640" height="360" controls></video>
        <video src="loop.mp4" width="640" height="360" autoplay muted></video>
        <video src="bare.mp4" controls></video>`,
        );
        await png(join(root, "hero.png"), "teal");
        await png(join(root, "menu.png"), "navy");
        await build({ root, compress: false });
        const $ = await read("index.html");
        assert.equal($('img[alt="Hero"]').attr("fetchpriority"), "high");
        assert.equal($('img[alt="Menu"]').attr("fetchpriority"), "low");
        assert.equal($('img[alt="Menu"]').attr("loading"), undefined);
        assert.equal($('img[alt="Remote"]').attr("fetchpriority"), undefined);
        assert.equal($('img[alt="Unsized remote"]').attr("fetchpriority"), undefined);
        assert.equal($('iframe[title="Top"]').attr("loading"), undefined);
        assert.equal($('iframe[title="Map"]').attr("loading"), "lazy");
        assert.equal($('iframe[title="Own"]').attr("loading"), "eager");
        const [clip, loop, bare] = $("video")
            .toArray()
            .map((node) => $(node));
        assert.equal(clip.attr("loading"), "lazy");
        assert.equal(clip.attr("preload"), "none");
        assert.equal(loop.attr("loading"), "lazy");
        assert.equal(loop.attr("preload"), undefined);
        assert.equal(bare.attr("loading"), undefined);
    },
);

test(
    "a CSS background LCP is preloaded with its negotiated type",
    { timeout: 60000 },
    async (t) => {
        const env = await project(t);
        if (!env) return;
        const { root, write, read } = env;
        await write(
            "src/guide/index.html",
            `<!doctype html><link rel="stylesheet" href="../site.css"><div class="hero"><h1>Old Town</h1></div>`,
        );
        await write("src/index.html", `<!doctype html><a href="./guide/">Guide</a>`);
        await write("src/site.css", `.hero{height:80vh;background:url(sky.png) center/cover}`);
        // Chromium ignores low-entropy images such as solid fills as LCP candidates.
        await sharp({
            create: {
                width: 800,
                height: 400,
                channels: 3,
                noise: { type: "gaussian", mean: 128, sigma: 40 },
            },
        })
            .png()
            .toFile(join(root, "src/sky.png"));
        await build({ root, compress: false });
        const preload = (await read("guide/index.html"))('link[rel="preload"][as="image"]');
        assert.equal(preload.length, 1);
        assert.equal(preload.attr("fetchpriority"), "high");
        assert.equal(preload.attr("type"), "image/avif");
        assert.match(preload.attr("href"), /^\.\.\/assets\/sky-800\.\w+\.avif$/);
    },
);
