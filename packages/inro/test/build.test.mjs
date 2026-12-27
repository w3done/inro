import { load } from "cheerio";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import sharp from "sharp";

import { build } from "../dist/index.js";

async function project(t) {
    const root = await mkdtemp(join(tmpdir(), "inro-test-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    return {
        root,
        write: async (path, data) => {
            const file = join(root, path);
            await mkdir(join(file, ".."), { recursive: true });
            await writeFile(file, data);
        },
        read: (path) => readFile(join(root, "dist", path)),
    };
}

test("project Browserslist controls bundles and inline code across rebuilds", async (t) => {
    const { root, write, read } = await project(t);
    const js = "window.result = window.input?.value";
    const css = "body { user-select: none }";
    await write(
        "src/index.html",
        `<style>${css}</style><link rel="stylesheet" media="screen" href="site.css"><script>${js}</script><script src="classic.js"></script><script type="module" src="main.ts"></script>`,
    );
    await write("src/site.css", css);
    await write("src/classic.js", js);
    await write("src/main.ts", js);
    async function check(dev, legacy) {
        await build({ root, dev, fast: true, compress: false });
        const $ = load(await read("index.html"));
        const scripts = $("script[src]").toArray();
        assert.equal(scripts.length, 2);
        for (const tag of scripts)
            assert.equal((await read($(tag).attr("src"))).includes("?."), !legacy);
        assert.equal($("script:not([src])").text().includes("?."), !legacy);
        assert.equal($("style").text().includes("-webkit-user-select"), legacy);
        assert.equal(
            (await read($("link[rel=stylesheet]").attr("href"))).includes("-webkit-user-select"),
            legacy,
        );
    }
    await build({ root, fast: true });
    const defaults = load(await read("index.html"));
    assert.match(defaults("style").text(), /-webkit-user-select/);
    assert.match(defaults("script:not([src])").text(), /\?\./);
    await write(".browserslistrc", "[production]\nsafari 12\n[development]\nchrome 120");
    await check(false, true);
    await check(true, false);
    await write(".browserslistrc", "safari 12");
    await check(true, true);
    await write(".browserslistrc", "not-a-real-browser");
    const previous = await read("index.html");
    await assert.rejects(build({ root, fast: true }), /not-a-real-browser/i);
    assert.deepEqual(await read("index.html"), previous);
    await rm(join(root, ".browserslistrc"));
    await write("package.json", JSON.stringify({ browserslist: ["chrome 120"] }));
    await check(false, false);
});

test("CLI compiles plain HTML, TS and CSS dependencies and compresses the final bytes", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "index.html",
        `<!doctype html><link rel="stylesheet" href="./site.css"><script type="module" src="entry.ts"></script><!-- drop --><p>hello <em>world</em></p>`,
    );
    await write("entry.ts", `import { title } from './title'; document.title=title;`);
    await write("title.ts", `export const title:string='Riga'; export const unused='unreferenced'`);
    await write("site.css", `@import 'nested/module.css';`);
    await write("nested/module.css", `p {background:url('./symbol.svg#mark')} `);
    await write(
        "nested/symbol.svg",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path id="mark" d="M0 0L1 1"/></svg>',
    );
    const bin = fileURLToPath(new URL("../bin/inro.js", import.meta.url));
    await promisify(execFile)(process.execPath, [bin, "build", "--fast"], {
        cwd: root,
    });
    const html = await read("index.html");
    const $ = load(html);
    assert.equal($("p").text(), "hello world");
    assert.doesNotMatch(html.toString(), /drop/);
    assert.match($("style").text(), /assets\/symbol\.\w+\.svg#mark/);
    const script = $("script").attr("src");
    const js = await read(script);
    assert.match(js.toString(), /Riga/);
    assert.doesNotMatch(js.toString(), /unreferenced/);
    // Module scripts are named by esbuild's content hash so chunks can import each other.
    assert.match(script, /^assets\/entry\.[A-Z2-7]{8}\.js$/);
    assert.equal(existsSync(join(root, "dist/service.js")), false);
    assert.deepEqual(brotliDecompressSync(await read("index.html.br")), html);
    assert.deepEqual(gunzipSync(await read("index.html.gz")), html);
    const { serve } = await import("../src/server.ts");
    const server = await serve(join(root, "dist"), 0, true);
    t.after(server.close);
    for (const [accept, encoding] of [
        ["gzip, br", "br"],
        ["gzip, br;q=0", "gzip"],
        ["identity", null],
    ]) {
        const response = await fetch(server.url, { headers: { "Accept-Encoding": accept } });
        assert.equal(response.headers.get("content-encoding"), encoding);
        assert.equal(response.headers.get("vary"), "Accept-Encoding");
        assert.equal(response.headers.get("cache-control"), "no-cache");
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), html);
    }
    const asset = await fetch(server.url + script);
    assert.match(asset.headers.get("cache-control"), /immutable/);
    await asset.arrayBuffer();
    await promisify(execFile)(process.execPath, [bin, "build", "--fast", "--no-compress"], {
        cwd: root,
    });
    assert.equal(existsSync(join(root, "dist/index.html.br")), false);
});

test("Pug, image variants, public files, and versioned offline cache", async (t) => {
    const { root, write, read } = await project(t);
    await write("src/index.pug", "doctype html\nhtml\n  body\n    include hero.pug");
    await write(
        "src/hero.pug",
        'img(src="photo.png" sizes="50vw" alt="Riga")\nimg(src="https://example.org/photo.jpg")',
    );
    await write(
        "src/photo.png",
        await sharp({ create: { width: 64, height: 32, channels: 3, background: "red" } })
            .png()
            .toBuffer(),
    );
    await write("public/info.txt", "first");
    const config = { root, fast: true, offline: true };
    await build(config);
    const $ = load(await read("index.html"));
    assert.equal($("img").first().attr("height"), "32");
    assert.equal($("img").last().attr("src"), "https://example.org/photo.jpg");
    assert.equal($("picture source").length, 2);
    for (const node of $("source").toArray()) {
        assert.equal($(node).attr("sizes"), "50vw");
        const [url, width] = $(node).attr("srcset").split(" ");
        assert.equal(width, "64w");
        assert.ok((await read(url)).length);
    }
    const worker = await read("service.js");
    assert.match(worker.toString(), /info\.txt/);
    assert.doesNotMatch(worker.toString(), /service\.js/);
    assert.match((await read($("script").attr("src"))).toString(), /service\.js/);
    await write("public/info.txt", "second");
    await build(config);
    assert.notDeepEqual(await read("service.js"), worker);
});

test("large external CSS retains asset references; failed builds leave dist intact", async (t) => {
    const { root, write, read } = await project(t);
    await write("index.html", '<link rel="stylesheet" href="main.css"><h1>Riga</h1>');
    await write(
        "main.css",
        `h1{background:url(mark.svg)}` +
            Array.from({ length: 600 }, (_, n) => `.item${n}{width:${n}px}`).join(""),
    );
    await write("mark.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await build({ root, fast: true });
    const before = await read("index.html");
    const css = await read(load(before)("link").attr("href"));
    assert.match(css.toString(), /\.\.\/assets\/mark\./);
    await write("index.html", '<img src="../private.jpg">');
    await assert.rejects(build({ root, fast: true }), /escapes source directory/);
    assert.deepEqual(await read("index.html"), before);
});

test("dev source maps include the original CSS and TypeScript, production omits them", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "index.html",
        '<link rel="stylesheet" href="site.css"><script type="module" src="entry.ts"></script>',
    );
    await write("site.css", "@import './part.css';");
    await write("part.css", "body { color: red }");
    await write("entry.ts", "const city: string = 'Riga'; document.title = city;");
    await build({ root, dev: true });
    const $ = load(await read("index.html"));
    for (const [path, name] of [
        [$("link").attr("href"), "part.css"],
        [$("script").attr("src"), "entry.ts"],
    ]) {
        const source = (await read(path)).toString();
        const data = source.match(/sourceMappingURL=data:[^,]+,([a-z0-9+/=]+)/i)?.[1];
        assert.ok(data);
        const map = JSON.parse(Buffer.from(data, "base64").toString());
        const index = map.sources.findIndex((value) => value.endsWith(name));
        assert.equal(map.sourcesContent[index], await readFile(join(root, name), "utf8"));
    }
    await build({ root, fast: true });
    const html = await read("index.html");
    assert.doesNotMatch(html.toString(), /sourceMappingURL/);
    assert.doesNotMatch(
        (await read(load(html)("script").attr("src"))).toString(),
        /sourceMappingURL/,
    );
});

test("social cards require an absolute page URL only when requested", async (t) => {
    const { root, write } = await project(t);
    await write("src/index.pug", "p Plain");
    await build({ root, fast: true });
    await write("src/index.pug", "- page.social = { title: 'Card' }\np Article");
    await write("src/layouts/social.pug", "p= social.title");
    await assert.rejects(build({ root, fast: true }), /absolute og:url/);
});

test("social cards replace stale tags, track embedded assets and preserve dist on overflow", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "src/index.pug",
        `- page.social = { title: 'Card', alt: 'A & B' }
doctype html
html
  head
    link(rel="canonical" href="https://example.com/news/")
    meta(property="og:image" content="old")
    meta(name="twitter:card" content="summary")
  body Article`,
    );
    const template = `doctype html
html
  head
    style body { margin: 0 }
  body
    img(src=socialAsset('/art.png'))
    p= social.title
    script document.body.innerHTML = '<div style="width:2000px"></div>'`;
    await write("src/layouts/social.pug", template);
    const art = (color) =>
        sharp({ create: { width: 10, height: 10, channels: 3, background: color } })
            .png()
            .toBuffer();
    await write("src/art.png", await art("red"));
    const compile = async (options = {}) => {
        await build({ root, fast: true, ...options });
        const $ = load(await read("index.html"));
        const image = $('meta[property="og:image"]');
        assert.equal(image.length, 1);
        const url = image.attr("content");
        assert.match(url, /^https:\/\/example\.com\/assets\/social\.[a-f0-9]+\.png$/);
        assert.equal($('meta[name="twitter:image"]').attr("content"), url);
        assert.equal($('meta[name="twitter:card"]').attr("content"), "summary_large_image");
        assert.equal($('meta[property="og:image:alt"]').attr("content"), "A & B");
        const { width, height } = await sharp(
            await read(new URL(url).pathname.slice(1)),
        ).metadata();
        assert.deepEqual([width, height], [1200, 630]);
        return url;
    };
    const first = await compile().catch((error) => {
        if (
            !error.message.includes("Chromium required for social cards:") ||
            !error.message.includes("Executable doesn't exist")
        )
            throw error;
        t.skip("Install Chromium to render social cards");
    });
    if (!first) return;
    assert.equal(await compile({ dev: true }), first);
    await write("src/art.png", await art("blue"));
    const second = await compile();
    assert.notEqual(second, first);
    await write("src/layouts/social.pug", template + '\n    div(style="width:1500px") Too wide');
    await assert.rejects(compile({ cache: false }), /Social card overflow/);
    assert.ok((await read("index.html")).includes(second));
});
