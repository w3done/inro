import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";

import { build } from "../dist/index.js";

async function project(t, font = Buffer.alloc(4096)) {
    const root = await mkdtemp(join(tmpdir(), "landpack fonts-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
        join(root, "index.html"),
        `<!doctype html>
        <link rel="stylesheet" href="first.css"><link rel="stylesheet" href="second.css">
        <style>p:after{content:"\\2603"}</style><p title="Łódź">Rīga &amp; Riga &#x1F305;</p>`,
    );
    await writeFile(
        join(root, "first.css"),
        `@font-face{font-family:Test;src:url("demo.woff2?v=1")}`,
    );
    await writeFile(join(root, "second.css"), `p:before{content:"★\\e001"}`);
    await writeFile(join(root, "demo.woff2"), font);
    return {
        root,
        async compile(subsetFonts) {
            const out = await build({ root, fast: true, compress: false, subsetFonts });
            const html = await readFile(join(out, "index.html"), "utf8");
            const path = html.match(/assets\/demo\.[\da-f]+\.woff2(?=\?v=1)/)?.[0];
            assert.ok(path, html);
            const bytes = await readFile(join(out, path));
            assert.ok(path.includes(createHash("sha256").update(bytes).digest("hex").slice(0, 12)));
            assert.deepEqual(await readFile(join(root, "demo.woff2")), font);
            return bytes;
        },
    };
}

function setPath(t, path) {
    const previous = process.env.PATH;
    t.after(() => {
        process.env.PATH = previous;
    });
    process.env.PATH = path;
}

test("WOFF2 stays unchanged by default; opt-in reports a missing pyftsubset", async (t) => {
    const { root, compile } = await project(t);
    setPath(t, root);
    assert.deepEqual(await compile(), Buffer.alloc(4096));
    await assert.rejects(compile(true), /pyftsubset on PATH/);
});

test(
    "subsetting includes HTML, attributes and generated text across stylesheets",
    { skip: process.platform === "win32" },
    async (t) => {
        const { root, compile } = await project(t);
        setPath(t, root + delimiter + dirname(process.execPath));
        // Echo the requested glyphs as the output so this test runs without Python.
        await writeFile(
            join(root, "pyftsubset"),
            `#!/usr/bin/env node
        const { copyFileSync } = require('node:fs');
        const arg = name => process.argv.find(s => s.startsWith(name)).slice(name.length);
        copyFileSync(arg('--text-file='), arg('--output-file='));`,
            { mode: 0o755 },
        );
        const text = (await compile(true)).toString();
        for (const char of "īRigaŁódź🌅☃★\ue0010123456789—…!") assert.ok(text.includes(char), char);
    },
);

// Set LANDPACK_TEST_WOFF2 to a redistributable, non-subsetted test font.
test(
    "pyftsubset produces a smaller WOFF2",
    { skip: !process.env.LANDPACK_TEST_WOFF2 },
    async (t) => {
        const original = await readFile(process.env.LANDPACK_TEST_WOFF2);
        const { compile } = await project(t, original);
        const subset = await compile(true);
        assert.equal(subset.toString("ascii", 0, 4), "wOF2");
        assert.ok(subset.length < original.length);
        const other = await project(t, original);
        assert.deepEqual(await other.compile(true), subset);
    },
);
