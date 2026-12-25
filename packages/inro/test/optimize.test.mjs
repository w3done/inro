import { load } from "cheerio";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { build } from "../dist/index.js";

async function project(t) {
    const root = await mkdtemp(join(tmpdir(), "inro-optimize-"));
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

test("linked pages get moderate prefetch rules without a browser", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "src/index.html",
        `<!doctype html><title>Home</title><a href="./tours">Tours</a><a href="./tours.pug">Again</a><a href="./">Home</a><a href="https://example.com/">Out</a><a href="./locked">CSP</a><a href="./lonely">Lonely</a>`,
    );
    await write(
        "src/tours.html",
        `<!doctype html><title>Tours</title><a href="./index.html">Back</a>`,
    );
    await write(
        "src/locked.html",
        `<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src 'self'"><a href="./">Home</a>`,
    );
    await write("src/lonely.html", `<!doctype html><title>Lonely</title><a href="./lonely">Me</a>`);
    await build({ root, fast: true, compress: false });
    const rules = (await read("index.html"))('script[type="speculationrules"]');
    assert.equal(rules.length, 1);
    assert.deepEqual(JSON.parse(rules.text()), {
        prefetch: [{ urls: ["tours/", "locked/", "lonely/"], eagerness: "moderate" }],
    });
    const back = (await read("tours/index.html"))('script[type="speculationrules"]');
    assert.deepEqual(JSON.parse(back.text()).prefetch[0].urls, ["../"]);
    assert.equal((await read("locked/index.html"))('script[type="speculationrules"]').length, 0);
    assert.equal((await read("lonely/index.html"))('script[type="speculationrules"]').length, 0);
    await build({ root, dev: true });
    assert.equal((await read("index.html"))('script[type="speculationrules"]').length, 0);
});

test("author inline styles and scripts are minified, handlers keep their names", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "index.html",
        `<!doctype html><style>
            .card { color: #ff0000; margin: 0px 0px 0px 0px; }
        </style>
        <script>
            function greet(name) { const message = "Hello, " + name; console.log(message); }
        </script>
        <script type="application/ld+json">{ "@type":  "Event" }</script>
        <button onclick="greet('Riga')">Hi</button>`,
    );
    await build({ root, fast: true, compress: false });
    const $ = await read("index.html");
    assert.equal($("style").text(), ".card{color:red;margin:0}");
    const script = $("script:not([type])").text();
    assert.match(script, /function greet\(/);
    assert.doesNotMatch(script, /message/);
    assert.equal($('script[type="application/ld+json"]').text(), `{ "@type":  "Event" }`);
    const greeted = [];
    new Function("console", script + ";greet('Riga')")({ log: (text) => greeted.push(text) });
    assert.deepEqual(greeted, ["Hello, Riga"]);
});

test("inline code the minifiers reject is kept and reported", async (t) => {
    const { root, write, read } = await project(t);
    const style = ".card { color: {{ brand }} }";
    const script = "const x = {{ server_value }};";
    await write("index.html", `<!doctype html><style>${style}</style><script>${script}</script>`);
    const warnings = [];
    t.mock.method(console, "warn", (message) => warnings.push(message));
    await build({ root, fast: true, compress: false });
    const $ = await read("index.html");
    assert.equal($("style").text(), style);
    assert.equal($("script").text(), script);
    assert.equal(warnings.length, 2);
    assert.match(warnings.join("\n"), /inline <style>[\s\S]*inline <script>/);
});

test("inline code stays byte-identical under a Content-Security-Policy", async (t) => {
    const { root, write, read } = await project(t);
    const style = ".card { color: #ff0000 }";
    await write(
        "index.html",
        `<!doctype html><meta http-equiv="Content-Security-Policy" content="style-src 'sha256-x'"><style>${style}</style>`,
    );
    await build({ root, fast: true, compress: false });
    assert.equal((await read("index.html"))("style").text(), style);
});

test("CSS background photos gain AVIF and WebP candidates after a plain fallback", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "index.html",
        `<!doctype html><link rel="stylesheet" href="site.css"><div class="hero"></div>`,
    );
    await write(
        "site.css",
        `.hero{background:url(photos/sky.png) center/cover}.logo{background-image:url(mark.svg)}` +
            `.both{background-image:url(photos/sky.png),url(photos/sky.png)}`,
    );
    await write("mark.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>`);
    const { default: sharp } = await import("sharp");
    await mkdir(join(root, "photos"));
    await sharp({
        create: {
            width: 640,
            height: 320,
            channels: 3,
            noise: { type: "gaussian", mean: 128, sigma: 40 },
        },
    })
        .png()
        .toFile(join(root, "photos/sky.png"));
    await build({ root, fast: true, compress: false, cache: false });
    const css = (await read("index.html"))("style").text();
    const hero = css.match(/\.hero\{([^}]*)\}/)[1];
    const url = (name, ext) => `url\\("assets\\/${name}\\.\\w+\\.${ext}"\\)`;
    assert.match(
        hero,
        new RegExp(
            `^background:${url("sky", "png")} 50%\\/cover;background:image-set\\(` +
                `${url("sky-640", "avif")} type\\("image\\/avif"\\),` +
                `${url("sky-640", "webp")} type\\("image\\/webp"\\),` +
                `${url("sky", "png")} type\\("image\\/png"\\)\\) 50%\\/cover$`,
        ),
    );
    assert.doesNotMatch(css.match(/\.logo\{[^}]*\}/)[0], /image-set/);
    assert.doesNotMatch(css.match(/\.both\{[^}]*\}/)[0], /image-set/);
    await build({ root, fast: true, compress: false, offline: true });
    const worker = await readFile(join(root, "dist/service.js"), "utf8");
    // Variants are fetched online only; offline, the precached original is served.
    const precached = JSON.parse(worker.match(/\(self,"\w+",(\[[^\]]*\])/)[1]);
    assert.ok(precached.some((url) => /^assets\/sky\.\w+\.png$/.test(url)));
    assert.ok(!precached.some((url) => url.includes("sky-640")));
    assert.match(worker, /assets\/sky-640\.\w+\.avif/);
    await build({ root, dev: true });
    assert.doesNotMatch((await read("index.html"))("style").text(), /image-set/);
});

test("pages share module chunks, preload static ones and keep dynamic imports lazy", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "src/index.html",
        `<!doctype html><script type="module" src="home.ts"></script><a href="./tours">Tours</a>`,
    );
    await write(
        "src/tours.html",
        `<!doctype html><script type="module" src="./tours.ts"></script><script src="classic.js"></script>`,
    );
    await write("src/shared.ts", `export const city: string = "Riga-shared-" + Math.random();`);
    await write("src/map.ts", `export const map = "lazy-map-module";`);
    await write(
        "src/home.ts",
        `import { city } from "./shared"; document.title = city; addEventListener("click", () => import("./map"));`,
    );
    await write("src/tours.ts", `import { city } from "./shared"; console.log(city);`);
    await write("src/classic.js", `window.classic = "classic-script";`);
    await build({ root, fast: true, compress: false });
    const home = await read("index.html");
    const tours = await read("tours/index.html");
    const homeScript = home("script[type=module]").attr("src");
    assert.match(homeScript, /^assets\/home\.[A-Z2-7]{8}\.js$/);
    assert.match(
        tours("script[type=module]").attr("src"),
        /^\.\.\/assets\/tours\.[A-Z2-7]{8}\.js$/,
    );
    const preload = home('link[rel="modulepreload"]').attr("href");
    assert.equal(tours('link[rel="modulepreload"]').attr("href"), "../" + preload);
    const chunk = await readFile(join(root, "dist", preload), "utf8");
    assert.match(chunk, /Riga-shared-/);
    const entry = await readFile(join(root, "dist", homeScript), "utf8");
    assert.doesNotMatch(entry, /Riga-shared-|lazy-map-module/);
    assert.match(entry, /import\(/);
    assert.equal(home('link[rel="modulepreload"]').length, 1);
    assert.match(
        tours("script:not([type])").attr("src"),
        /^\.\.\/assets\/classic\.[a-f0-9]{12}\.js$/,
    );
});

// A minimal TrueType file: every printable ASCII glyph advances `width` units of 1000.
function font({ ascender, descender, lineGap, width }) {
    const head = Buffer.alloc(54);
    head.writeUInt16BE(1000, 18);
    const hhea = Buffer.alloc(36);
    hhea.writeInt16BE(ascender, 4);
    hhea.writeInt16BE(descender, 6);
    hhea.writeInt16BE(lineGap, 8);
    hhea.writeUInt16BE(96, 34);
    const cmap = Buffer.alloc(4 + 8 + 32);
    cmap.writeUInt16BE(1, 2);
    cmap.writeUInt16BE(3, 4);
    cmap.writeUInt16BE(1, 6);
    cmap.writeUInt32BE(12, 8);
    const table = cmap.subarray(12);
    table.writeUInt16BE(4, 0);
    table.writeUInt16BE(32, 2);
    table.writeUInt16BE(4, 6); // two segments
    table.writeUInt16BE(0x7e, 14);
    table.writeUInt16BE(0xffff, 16);
    table.writeUInt16BE(0x20, 20);
    table.writeUInt16BE(0xffff, 22);
    table.writeInt16BE(1 - 0x20, 24);
    table.writeInt16BE(1, 26);
    const hmtx = Buffer.alloc(96 * 4);
    for (let i = 0; i < 96; i++) hmtx.writeUInt16BE(width, i * 4);
    const tables = { cmap, head, hhea, hmtx };
    const directory = Buffer.alloc(12 + 16 * 4);
    directory.writeUInt32BE(0x00010000, 0);
    directory.writeUInt16BE(4, 4);
    let offset = directory.length;
    for (const [i, [tag, data]] of Object.entries(tables).entries()) {
        directory.write(tag, 12 + i * 16, "latin1");
        directory.writeUInt32BE(offset, 20 + i * 16);
        directory.writeUInt32BE(data.length, 24 + i * 16);
        offset += data.length;
    }
    return Buffer.concat([directory, ...Object.values(tables)]);
}

test("font-display warnings by default, metric-adjusted fallbacks on request", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "index.html",
        `<!doctype html><link rel="stylesheet" href="site.css"><h1>Riga</h1><code>x</code>`,
    );
    await write(
        "site.css",
        `@font-face{font-family:"Brand Sans";src:url(brand.ttf)}` +
            `@font-face{font-family:Mono;src:url(mono.ttf);font-display:swap}` +
            `h1{font:700 2rem/1.2 "Brand Sans",system-ui,sans-serif}p{font-family:'Brand Sans'}` +
            `code{font-family:Mono,monospace}`,
    );
    // Arial-like widths would need no scaling; this face is 10% wider than Arial.
    await write("brand.ttf", font({ ascender: 900, descender: -250, lineGap: 0, width: 492 }));
    await write("mono.ttf", font({ ascender: 800, descender: -200, lineGap: 0, width: 600 }));
    const warnings = [];
    t.mock.method(console, "warn", (message) => warnings.push(message));
    await build({ root, fast: true, compress: false });
    assert.deepEqual(warnings, [
        `site.css: @font-face "Brand Sans" has no font-display; text can stay invisible for up to 3 s. Consider font-display: swap.`,
    ]);
    assert.doesNotMatch((await read("index.html"))("style").text(), /Fallback/);
    await build({ root, fast: true, compress: false, fontFallbacks: true });
    const css = (await read("index.html"))("style").text();
    const scale = 492 / 1000 / (915.53 / 2048);
    const percent = (value) => `${+((value / 1000 / scale) * 100).toFixed(2)}%`;
    assert.ok(
        css.includes(
            `@font-face{font-family:"Brand Sans Fallback";src:local("Arial");size-adjust:${+(scale * 100).toFixed(2)}%;ascent-override:${percent(900)};descent-override:${percent(250)};line-gap-override:0%}`,
        ),
        css,
    );
    assert.match(css, /src:local\("Courier New"\)/);
    assert.match(
        css,
        /h1\{font:700 2rem\/1\.2 "?Brand Sans"?,"Brand Sans Fallback",system-ui,sans-serif\}/,
    );
    assert.match(css, /p\{font-family:"?Brand Sans"?,"Brand Sans Fallback"\}/);
    assert.match(css, /code\{font-family:Mono,"Mono Fallback",monospace\}/);

    await write(
        "site.css",
        `@layer base, theme;` +
            `@font-face{font-family:Brand;src:url(brand.ttf);font-display:swap}h1{font-family:Brand}`,
    );
    await build({ root, fast: true, compress: false, fontFallbacks: true });
    const layered = (await read("index.html"))("style").text();
    // Statements that must lead the sheet (@charset, @import, @layer) stay first.
    assert.match(layered, /^@layer base,\s*theme;@font-face\{font-family:"Brand Fallback"/);
});

test("preconnect hints favor render-blocking third parties", async (t) => {
    const { root, write, read } = await project(t);
    await write(
        "index.html",
        `<!doctype html><html><head><meta charset="utf-8">` +
            `<link rel="preconnect" href="https://cdn.example">` +
            `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">` +
            `<script async src="https://analytics.example/a.js"></script>` +
            `<script src="https://cdn.example/lib.js"></script>` +
            `<script type="module" src="https://esm.example/m.js"></script>` +
            `</head><body><img src="https://images.example/x.jpg" alt=""></body></html>`,
    );
    await build({ root, fast: true, compress: false });
    const $ = await read("index.html");
    assert.equal($("head > *").eq(1).attr("rel"), "preconnect");
    const hints = $('link[rel="preconnect"]')
        .toArray()
        .map((node) => [$(node).attr("href"), $(node).attr("crossorigin") !== undefined]);
    assert.deepEqual(hints, [
        ["https://fonts.googleapis.com", false],
        ["https://fonts.gstatic.com", true],
        ["https://cdn.example", false],
    ]);
});

test("compression uses gzip level 9 and skips sidecars that don't shrink", async (t) => {
    const { root, write } = await project(t);
    const { gzipSync } = await import("node:zlib");
    const text = "<p>" + "Riga old town walking tour. ".repeat(200) + "</p>";
    await write("index.html", `<!doctype html>${text}`);
    await write("public/tiny.txt", "a");
    await write(
        "public/sitemap.xml",
        `<?xml version="1.0"?><urlset>${"<url/>".repeat(50)}</urlset>`,
    );
    await build({ root, fast: true });
    const html = await readFile(join(root, "dist/index.html"));
    const gz = await readFile(join(root, "dist/index.html.gz"));
    assert.equal(gz.length, gzipSync(html, { level: 9 }).length);
    const { existsSync } = await import("node:fs");
    assert.equal(existsSync(join(root, "dist/tiny.txt.br")), false);
    assert.equal(existsSync(join(root, "dist/tiny.txt.gz")), false);
    assert.equal(existsSync(join(root, "dist/sitemap.xml.br")), true);
});

test("--headers writes host caching rules and extends public/_headers outside the offline precache", async (t) => {
    const { root, write } = await project(t);
    await write("index.html", `<!doctype html><title>Riga</title>`);
    await build({ root, fast: true });
    const { existsSync } = await import("node:fs");
    assert.equal(existsSync(join(root, "dist/_headers")), false);
    await build({ root, fast: true, headers: true, offline: true });
    assert.equal(
        await readFile(join(root, "dist/_headers"), "utf8"),
        "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n",
    );
    assert.doesNotMatch(await readFile(join(root, "dist/service.js"), "utf8"), /_headers/);
    assert.equal(existsSync(join(root, "dist/_headers.br")), false);
    await write("public/_headers", "  \r\n");
    await build({ root, fast: true, headers: true });
    assert.equal(
        await readFile(join(root, "dist/_headers"), "utf8"),
        "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n",
    );
    await write("public/_headers", '/\r\n  Link: </llms.txt>; rel="describedby"\r\n');
    await build({ root, fast: true, headers: true, offline: true });
    assert.equal(
        await readFile(join(root, "dist/_headers"), "utf8"),
        '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/\n  Link: </llms.txt>; rel="describedby"\n',
    );
    assert.doesNotMatch(await readFile(join(root, "dist/service.js"), "utf8"), /_headers/);
    assert.equal(existsSync(join(root, "dist/_headers.br")), false);
    await build({ root, fast: true, offline: true });
    assert.doesNotMatch(await readFile(join(root, "dist/service.js"), "utf8"), /_headers/);
    await write("public/assets/logo.png", "not hashed");
    await assert.rejects(build({ root, fast: true, headers: true }), /public\/assets/);
});
