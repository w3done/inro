import { load } from "cheerio";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { build } from "../dist/index.js";

async function site(t) {
    const root = await mkdtemp(join(tmpdir(), "landpack-pages-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    async function write(name, text) {
        const path = join(root, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text);
    }
    const read = async (name) => readFile(join(root, "dist", name), "utf8");
    return { root, write, read };
}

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
