import { load } from "cheerio";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { build } from "../dist/index.js";

async function site(t) {
    const root = await mkdtemp(join(tmpdir(), "inro-pages-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    async function write(name, text) {
        const path = join(root, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text);
    }
    const read = async (name) => readFile(join(root, "dist", name), "utf8");
    return { root, write, read };
}

test("Pug layouts resolve require from the current page and its project", async (t) => {
    const { root, write, read } = await site(t);
    await write("node_modules/site-data/package.json", '{"main":"data.json"}');
    await write("node_modules/site-data/data.json", '{"name":"Example"}');
    await write(
        "src/layouts/base.pug",
        `h1= require("site-data").name
p= require("node:path").basename(require.resolve("./title.json"))
h2= require("./title.json").title
block content`,
    );
    await write("src/title.json", '{"title":"Home"}');
    await write("src/blog/title.json", '{"title":"Blog"}');
    await write("src/index.pug", 'extends layouts/base\nblock content\n  a(href="/blog/") Blog');
    await write("src/blog/index.pug", "extends ../layouts/base");
    await build({ root, fast: true });
    for (const [file, title] of [
        ["index.html", "Home"],
        ["blog/index.html", "Blog"],
    ]) {
        const $ = load(await read(file));
        assert.equal($("h1").text(), "Example");
        assert.equal($("p").text(), "title.json");
        assert.equal($("h2").text(), title);
    }
});

for (const flat of [false, true])
    for (const contact of ["contacts.pug", "contacts/index.pug"]) {
        test(`${contact} and linked pages: flat=${flat}`, async (t) => {
            const { root, write, read } = await site(t);
            const suffix = flat ? ".html" : "/";
            const up = flat ? "" : "../";
            await write(
                "src/index.html",
                `<script type="module" src="./common.ts"></script><a href="./${contact}?ref=nav#mail">Mail</a><a href="/contacts">Contact</a><a href="contacts.html">Again</a><a href="contacts/">Directory</a><a href="#home">Hash</a><a href="https://example.com/contacts">Remote</a><a href="/checkout">Route</a><a download href="partial.pug">Download</a>`,
            );
            await write("src/partial.pug", "h1= (");
            await write("src/common.ts", "console.log(42)");
            await write("src/site.css", "body{background:url(./icon.svg)}");
            await write("src/icon.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');
            await write(
                "src/" + contact,
                `h1#mail Contact\na(href="/guide/team.html") Team\na(href="/") Home`,
            );
            await write(
                "src/guide/team.html",
                `<link rel="stylesheet" href="../site.css"><script type="module" src="../common.ts"></script><img src="../icon.svg"><a href="../contacts">Back</a><a href="../index.html">Home</a>`,
            );
            const dist = await build({ root, fast: true, flat });
            const home = load(await read("index.html"));
            const links = home("a")
                .map((_, a) => home(a).attr("href"))
                .get();
            assert.deepEqual(
                links.map((url) => new URL(url, "https://site.test/").href),
                [
                    `https://site.test/contacts${suffix}?ref=nav#mail`,
                    ...Array(3).fill(`https://site.test/contacts${suffix}`),
                    "https://site.test/#home",
                    "https://example.com/contacts",
                    "https://site.test/checkout",
                    "https://site.test/partial.pug",
                ],
            );
            const file = flat ? ".html" : "/index.html";
            const contacts = load(await read("contacts" + file));
            assert.equal(contacts("a").first().attr("href"), "/guide/team" + suffix);
            const team = load(await read("guide/team" + file));
            assert.equal(team("script").attr("src"), "../" + up + home("script").attr("src"));
            assert.ok(
                team("img")
                    .attr("src")
                    .startsWith("../" + up + "assets/"),
            );
            assert.ok(team("style").text().includes(team("img").attr("src")));
            assert.equal(team("a").first().attr("href"), "../" + up + "contacts" + suffix);
            assert.equal(team("a").last().attr("href"), "../" + up);
            assert.equal(
                (await readdir(join(dist, "assets"))).filter((name) => !/\.(br|gz)$/.test(name))
                    .length,
                2,
            );
            assert.ok(
                (await readdir(dist, { recursive: true })).includes("guide/team" + file + ".br"),
            );
        });
    }

test("linked failures, ambiguous outputs and symlinks never replace the previous site", async (t) => {
    const { root, write, read } = await site(t);
    await write("src/index.pug", "h1 Good");
    const compile = () => build({ root, fast: true });
    await compile();
    await write("src/index.pug", 'a(href="/bad") Broken');
    await write("src/bad.pug", "h1= (");
    await assert.rejects(compile, /bad.pug/);
    await write("src/bad.pug", "h1 Good");
    await write("src/bad/index.html", "Hello");
    await assert.rejects(compile, /conflict/i);
    await write("src/index.pug", 'a(href="./escape.pug") Outside');
    await write("outside.pug", "h1 Outside");
    await symlink(join(root, "outside.pug"), join(root, "src/escape.pug"));
    await assert.rejects(compile, /outside source/i);
    assert.match(await read("index.html"), /Good/);
});

test("sitemap uses emitted URLs, skips aliases and still follows noindex pages", async (t) => {
    const { root, write, read } = await site(t);
    await write("src/index.pug", 'a(href="./blog?ref=home#top") Blog\na(href="./blog") Again');
    await write(
        "src/blog/index.html",
        `<meta name="ROBOTS" content="follow, NOINDEX">
        <a href="./café%20%26%20tea">Tea</a><a href="/alias">Alias</a><a href="/private">Private</a>`,
    );
    await write("src/blog/café & tea.html", "<h1>Tea</h1>");
    await write("src/alias.html", '<link rel="canonical" href="/">');
    await write("src/private.html", '<meta name="robots" content="none">');
    await write("src/unlinked.html", "<h1>Unlinked</h1>");
    for (const flat of [false, true]) {
        await build({ root, fast: true, flat, sitemap: "https://example.org/a&b" });
        const xml = await read("sitemap.xml");
        assert.match(xml, /a&amp;b/);
        const $ = load(xml, { xml: true });
        assert.deepEqual(
            $("urlset > url > loc")
                .map((_, el) => $(el).text())
                .get(),
            [
                "https://example.org/a&b/",
                "https://example.org/a&b/blog/caf%C3%A9%20%26%20tea" + (flat ? ".html" : "/"),
            ],
        );
    }
});

test("sitemap is opt-in and protects public files and previous output", async (t) => {
    const { root, write, read } = await site(t);
    await write("src/index.html", '<meta name="robots" content="noindex">');
    const options = { root, fast: true, sitemap: "https://example.org/" };
    await build(options);
    await assert.rejects(read("sitemap.xml"), { code: "ENOENT" });
    await write("src/index.html", '<link rel="canonical" href="https://example.org/">');
    await build({ root, fast: true });
    await assert.rejects(read("sitemap.xml"), { code: "ENOENT" });
    await build(options);
    assert.match(await read("sitemap.xml"), /<loc>https:\/\/example.org\/<\/loc>/);
    for (const sitemap of [
        "",
        "example.org",
        "file:///site",
        "https://user@example.org",
        "https://example.org/?q=1",
        "https://example.org/#top",
    ])
        await assert.rejects(build({ ...options, sitemap }), /--sitemap requires/);
    await write("public/sitemap.xml", "manual");
    await assert.rejects(build(options), /public\/sitemap.xml/);
    assert.match(await read("sitemap.xml"), /<urlset/);
    await build({ root, fast: true });
    assert.equal(await read("sitemap.xml"), "manual");
});

test("project Pug config applies plugins to linked pages, layouts and route discovery", async (t) => {
    const { root, write, read } = await site(t);
    await write("src/index.pug", 'a(href="ROUTE") Link');
    await write("src/blog/index.pug", "extends /layouts/base\nblock content\n  h1 TOKEN");
    await write(
        "src/layouts/base.pug",
        'p TOKEN\nblock content\nh2= require("./title.json").title',
    );
    await write("src/blog/title.json", '{"title":"Local"}');
    await write("node_modules/site-plugin/package.json", '{"main":"index.cjs"}');
    await write(
        "node_modules/site-plugin/index.cjs",
        'module.exports = { preLex: source => source.replace("ROUTE", "/blog/") }',
    );
    await write(
        "pug.config.ts",
        `import links from "site-plugin";
        const replace = (source: string) => source.replaceAll("TOKEN", "Configured");
        export default { plugins: [links, { preLex: replace }], basedir: "/wrong", require: null, cache: true };
    `,
    );
    for (const dev of [false, true]) {
        await build({ root, fast: true, dev });
        const $ = load(await read("blog/index.html"));
        assert.equal($("p").text(), "Configured");
        assert.equal($("h1").text(), "Configured");
        assert.equal($("h2").text(), "Local");
    }
});

test("bad project configs leave HTML-only builds and the last successful output intact", async (t) => {
    const { root, write, read } = await site(t);
    await write("src/index.html", "<h1>Original</h1>");
    await write("pug.config.mjs", "throw Error('broken plugin')");
    await build({ root, fast: true });
    await write("src/index.html", '<a href="./post">Post</a>');
    await write("src/post.pug", "p Hello");
    const run = () => build({ root, fast: true });
    await assert.rejects(run, /pug.config.mjs.*broken plugin/);
    await write("pug.config.mjs", "export default []");
    await assert.rejects(run, /pug.config.mjs.*options object/);
    await write("pug.config.mjs", "export default {plugins: ['unresolved']}");
    await assert.rejects(run, /pug.config.mjs.*plugins/);
    await write("pug.config.cjs", "module.exports = {}");
    await assert.rejects(run, /Multiple Pug configs/);
    assert.match(await read("index.html"), /Original/);
});

test("CommonJS config edits reload through a linked project directory", async (t) => {
    const { root, write } = await site(t);
    await write("project/src/index.pug", "h1= label");
    const linked = join(root, "linked");
    await symlink(join(root, "project"), linked, "junction");
    for (const label of ["First", "Second"]) {
        await write("project/pug.config.cjs", `module.exports = { label: "${label}" }`);
        await build({ root: linked, fast: true });
        const $ = load(await readFile(join(linked, "dist/index.html"), "utf8"));
        assert.equal($("h1").text(), label);
    }
});

test("flat sitemaps accept only the page's matching extensionless canonical", async (t) => {
    const { root, write, read } = await site(t);
    const sitemap = "https://example.org/docs/";
    const cases = {
        blog: sitemap + "blog",
        "blog/café": "./caf%C3%A9",
        explicit: "/docs/explicit.html",
        elsewhere: "/docs/blog",
        external: "https://other.example/docs/external",
        outside: "/outside",
        query: "/docs/query?x=1",
        fragment: "/docs/fragment#test",
        hidden: "/docs/hidden",
    };
    await write(
        "src/index.html",
        Object.keys(cases)
            .map((path) => `<a href="./${path}">Page</a>`)
            .join(""),
    );
    for (const [path, href] of Object.entries(cases)) {
        const robots = path === "hidden" ? '<meta name="robots" content="noindex">' : "";
        await write(`src/${path}.html`, `${robots}<link rel="canonical" href="${href}">`);
    }
    for (const flat of [false, true]) {
        await build({ root, fast: true, flat, sitemap });
        const $ = load(await read("sitemap.xml"), { xml: true });
        assert.deepEqual(
            $("loc")
                .map((_, el) => $(el).text())
                .get(),
            flat
                ? [sitemap, sitemap + "blog", sitemap + "blog/caf%C3%A9", sitemap + "explicit.html"]
                : [sitemap],
        );
    }
});
