import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const dist = new URL("../dist/", import.meta.url);
const read = (path) => readFile(new URL(path.replace(/^\//, ""), dist), "utf8");

test("demo ships its page, assets and installable manifest", async () => {
    const html = await read("index.html");
    assert.match(html, /<title>Riga on Foot/);
    assert.match(html, /<h1>Riga on Foot/);
    assert.match(html, /<\/svg>\s*Riga<\/a>/);
    assert.match(html, /<strong>Riga<\/strong>/);
    assert.match(html, /Town Hall Square/);
    assert.match(html, /Bastion Hill/);
    assert.equal(html.match(/type=["']?checkbox/g)?.length, 6);
    assert.equal(html.match(/<img\b/g)?.length, 2);
    assert.match(html, /\/manifest\.webmanifest/);
    const manifest = JSON.parse(await read("manifest.webmanifest"));
    assert.equal(manifest.start_url, "/?offline");
    assert.ok(html.includes(manifest.theme_color));
    assert.deepEqual(
        manifest.icons.map((icon) => icon.sizes),
        ["192x192", "512x512"],
    );
    for (const { src } of manifest.icons) {
        assert.ok((await read(src)).length > 0);
    }
    const assets = [...html.matchAll(/(?:src|href)=["']?((?:\.\/|\/)?assets\/[^"' >]+)/g)].map(
        (match) => match[1],
    );
    const inline = [...html.matchAll(/<style\b[^>]*>(.*?)<\/style>/gs)].map((match) => match[1]);
    const styles = await Promise.all(assets.filter((path) => path.endsWith(".css")).map(read));
    const css = [...inline, ...styles].join("\n");
    assert.doesNotMatch(css, /@(?:define-)?mixin/);
    assert.match(css, /@font-face/);
    const js = await read(assets.find((path) => path.includes("offline.")));
    assert.match(js, /\/service\.js/);
});

test("worker precaches the home page and serves the offline launch URL", async () => {
    const handlers = {};
    const origin = "https://riga.example";
    const self = {
        registration: { scope: origin + "/" },
        addEventListener(type, handler) {
            handlers[type] = handler;
        },
    };
    const files = new Set();
    const cache = {
        addAll(paths) {
            for (const path of paths) files.add(path);
        },
        match(url) {
            return files.has(url) ? "cached" : undefined;
        },
    };
    runInNewContext(await read("service.js"), { self, URL, caches: { open: async () => cache } });
    let installed;
    handlers.install({ waitUntil: (promise) => (installed = promise) });
    await installed;
    assert.ok(files.has(origin + "/manifest.webmanifest"));
    assert.ok([...files].some((path) => path.endsWith(".woff2")));
    assert.ok(
        [...files].some((path) => path.startsWith(origin + "/assets/") && path.endsWith(".js")),
    );
    assert.ok(!files.has(origin + "/service.js"));
    let response;
    handlers.fetch({
        request: new Request(`${origin}/?offline`),
        respondWith: (promise) => (response = promise),
    });
    assert.equal(await response, "cached");
});
