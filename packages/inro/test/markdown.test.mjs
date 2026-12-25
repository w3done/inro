import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { build } from "../dist/index.js";
import { serve } from "../src/server.ts";

async function project(t) {
    const root = await mkdtemp(join(tmpdir(), "inro-markdown-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const write = async (name, content) => {
        const path = join(root, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
    };
    return { root, write };
}

test("--markdown writes sibling Markdown files outside the offline precache and respects --flat", async (t) => {
    const { root, write } = await project(t);
    await write(
        "index.html",
        `<!doctype html>
<html lang="en">
  <head>
    <title>Riga Walks</title>
    <meta name="description" content="Guided walks in Riga">
    <link rel="canonical" href="https://example.com/">
  </head>
  <body>
    <header><nav><a href="/about">About</a></nav></header>
    <main>
      <h1>Hello <em>Riga</em></h1>
      <p>Read <a href="/about">about us</a> and use <code>inro</code>.</p>
      <details><summary><span>01</span><strong>Fast</strong></summary><p>Details here.</p></details>
      <pre><code class="language-js">console.log("hi");</code></pre>
      <table><tr><th>Key</th><th>Value</th></tr><tr><td>A|B</td><td>1</td></tr></table>
      <ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul>
      <blockquote><p>Quoted line.</p></blockquote>
      <figure><svg><text>Ignored figure</text></svg><figcaption>Caption text</figcaption></figure>
      <div><a href="/about"><h3>About Card</h3><p>Short intro.</p></a></div>
      <div aria-hidden="true">Hidden text</div>
      <script>const ignored = true;</script>
      <svg><text>Ignored SVG</text></svg>
    </main>
  </body>
</html>`,
    );
    await write(
        "about.html",
        `<!doctype html><title>About</title><main><h1>About</h1><p>Team.</p></main>`,
    );

    await build({ root, fast: true });
    assert.equal(existsSync(join(root, "dist/index.md")), false);

    await build({ root, fast: true, markdown: true, offline: true, headers: true });
    const homeMd = await readFile(join(root, "dist/index.md"), "utf8");
    assert.match(
        homeMd,
        /^---\ntitle: "Riga Walks"\ndescription: "Guided walks in Riga"\nurl: "https:\/\/example\.com\/"\n---\n/,
    );
    assert.match(homeMd, /# Hello \*Riga\*/);
    assert.match(homeMd, /\[about us\]\(https:\/\/example\.com\/about\/\)/);
    assert.match(homeMd, /`inro`/);
    assert.match(homeMd, /01 \*\*Fast\*\*/);
    assert.match(homeMd, /```js\nconsole\.log\("hi"\);\n```/);
    assert.match(homeMd, /\| A\\\|B \| 1 \|/);
    assert.match(homeMd, /- One\n  - Nested\n- Two/);
    assert.match(homeMd, /> Quoted line\./);
    assert.match(homeMd, /\*Caption text\*/);
    assert.match(homeMd, /- \[About Card\]\(https:\/\/example\.com\/about\/\): Short intro\./);
    assert.doesNotMatch(homeMd, /Hidden text|ignored = true|Ignored SVG|Ignored figure/);

    assert.equal(existsSync(join(root, "dist/about/index.md")), true);
    assert.doesNotMatch(await readFile(join(root, "dist/service.js"), "utf8"), /\.md/);
    assert.equal(
        await readFile(join(root, "dist/_headers"), "utf8"),
        "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/*.md\n  Content-Type: text/markdown; charset=utf-8\n",
    );

    await build({ root, fast: true, flat: true, markdown: true });
    assert.equal(existsSync(join(root, "dist/about.md")), true);
});

test("--markdown keeps content of links, figures, list items and adjacent elements", async (t) => {
    const { root, write } = await project(t);
    await write(
        "index.html",
        `<!doctype html><title>Home</title><main>
<div><time>30 Dec 2026</time><span>14 min read</span></div>
<p>foo<em>bar</em> and<strong> spaced</strong></p>
<a href="https://example.com/x"><p>Only text</p></a>
<figure><pre><code>const a = "\`\`\`";
  b();</code></pre><figcaption>Code caption</figcaption></figure>
<ol start="3"><li><p>First</p><p>Second</p></li><li>Outer<ul><li>Inner</li></ul></li></ol>
<ul><li><a href="https://example.com/y"><h3>Card</h3><p>Text</p></a></li></ul>
<dl><dt>Term</dt><dd>Definition</dd></dl>
<p hidden>Secret</p>
</main>`,
    );
    await build({ root, fast: true, markdown: true });
    const md = await readFile(join(root, "dist/index.md"), "utf8");
    assert.match(md, /^30 Dec 2026 14 min read$/m);
    assert.match(md, /^foo\*bar\* and \*\*spaced\*\*$/m);
    assert.match(md, /^\[Only text\]\(https:\/\/example\.com\/x\)$/m);
    assert.match(md, /^````\nconst a = "```";\n  b\(\);\n````\n\n\*Code caption\*$/m);
    assert.match(md, /^3\. First\n\n   Second\n4\. Outer\n   - Inner$/m);
    assert.match(md, /^- \[Card\]\(https:\/\/example\.com\/y\): Text$/m);
    assert.match(md, /^Term\n\nDefinition$/m);
    assert.doesNotMatch(md, /Secret/);
});

test("--markdown fails on public/*.md conflict and preserves previous output", async (t) => {
    const { root, write } = await project(t);
    await write("index.html", `<!doctype html><title>Home</title><main><h1>OK</h1></main>`);
    await build({ root, fast: true });
    await write("public/index.md", "# Custom\n");
    await assert.rejects(build({ root, fast: true, markdown: true }), /public\/index\.md/);
    assert.match(await readFile(join(root, "dist/index.html"), "utf8"), /OK/);
});

test("preview negotiates Accept: text/markdown with Vary: Accept", async (t) => {
    const { root, write } = await project(t);
    await write(
        "index.html",
        `<!doctype html><title>Home</title><main><h1>Hello</h1><a href="/about">About</a></main>`,
    );
    await write("about.html", `<!doctype html><title>About</title><main><h1>About</h1></main>`);
    await build({ root, fast: true, markdown: true });
    const server = await serve(join(root, "dist"), 0, true);
    t.after(() => server.close());

    const md = await fetch(server.url, { headers: { Accept: "text/markdown" } });
    assert.equal(md.status, 200);
    assert.equal(md.headers.get("content-type"), "text/markdown; charset=utf-8");
    assert.match(md.headers.get("vary") ?? "", /Accept/i);
    assert.match(await md.text(), /# Hello/);

    const rejected = await fetch(server.url, {
        headers: { Accept: "text/markdown;q=0, text/html" },
    });
    assert.match(rejected.headers.get("content-type") ?? "", /text\/html/);
    assert.match(rejected.headers.get("vary") ?? "", /Accept/i);

    const aboutMd = await fetch(new URL("about/", server.url), {
        headers: { Accept: "text/markdown, text/html;q=0.8" },
    });
    assert.equal(aboutMd.status, 200);
    assert.equal(aboutMd.headers.get("content-type"), "text/markdown; charset=utf-8");
    assert.match(await aboutMd.text(), /# About/);
});
