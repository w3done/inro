import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
test("npm tarball builds a standalone site outside the workspaces", async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), "inro-consumer-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await run("npm", ["pack", "-w", "@webdone/inro", "--pack-destination", cwd]);
    const [tarball] = await readdir(cwd);
    assert.match(tarball, /^webdone-inro-.*\.tgz$/);
    await writeFile(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }));
    await run("npm", ["install", "--no-fund", "--no-audit", "./" + tarball], { cwd });
    await run(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `import {build} from '@webdone/inro'; if(typeof build!=='function') process.exit(1)`,
        ],
        { cwd },
    );
    await writeFile(
        join(cwd, "pug.config.ts"),
        'export default { plugins: [{ preLex: (source: string) => source.replace("TITLE", "Installed") }] }',
    );
    await writeFile(join(cwd, "index.pug"), "doctype html\nhtml\n  body\n    h1 TITLE\n");
    await writeFile(join(cwd, "index.pug"), '    a(href="./contacts") Contact\n', { flag: "a" });
    await writeFile(join(cwd, ".browserslistrc"), "safari 12");
    await writeFile(
        join(cwd, "contacts.html"),
        "<link rel=canonical href=/contacts><h1>Contact</h1><script>window.result = window.input?.value</script>",
    );
    await run(
        join(cwd, "node_modules/.bin/inro"),
        ["build", "--fast", "--flat", "--sitemap", "https://example.org"],
        { cwd },
    );
    assert.ok(
        (await readFile(join(cwd, "dist/sitemap.xml"), "utf8")).includes(
            "<loc>https://example.org/contacts</loc>",
        ),
    );
    const contacts = await readFile(join(cwd, "dist/contacts.html"), "utf8");
    assert.match(contacts, /<h1>Contact<\/h1>/);
    assert.match(contacts, /window\.result/);
    assert.doesNotMatch(contacts, /\?\./);
    assert.match(await readFile(join(cwd, "dist/index.html"), "utf8"), /<h1>Installed<\/h1>/);
    const installed = join(cwd, "node_modules/@webdone/inro");
    const compiler = JSON.parse(await readFile(join(installed, "package.json"), "utf8"));
    assert.equal(compiler.name, "@webdone/inro");
    assert.deepEqual(compiler.bin, { inro: "bin/inro.js" });
    const binary = join(cwd, "node_modules/.bin/inro");
    assert.equal((await run(binary, ["--version"], { cwd })).stdout.trim(), compiler.version);
    assert.match((await run(binary, ["--help"], { cwd })).stdout, /Usage: inro /);
    for (const entry of ["main", "module", "types"])
        assert.ok((await readFile(join(installed, compiler[entry]))).length);
    const site = await mkdtemp(join(tmpdir(), "inro-starter-"));
    t.after(() => rm(site, { recursive: true, force: true }));
    // Feed the real wizard a selection without exposing test-only CLI switches.
    const inject = `import {createRequire} from 'node:module';process.stdin.isTTY=true;createRequire(process.argv[1])('prompts').inject([['oxlint','oxfmt','editorconfig','skill','lighthouse','size']]);`;
    await run(
        process.execPath,
        [
            "--import",
            "data:text/javascript," + encodeURIComponent(inject),
            join(installed, "bin/inro.js"),
            "create",
            ".",
            "--no-install",
            "--no-git",
        ],
        { cwd: site },
    );
    const file = join(site, "package.json");
    const pkg = JSON.parse(await readFile(file, "utf8"));
    assert.equal(pkg.devDependencies["@webdone/inro"], compiler.version);
    assert.match(await readFile(join(site, ".agents/skills/inro/SKILL.md"), "utf8"), /Inrō/);
    assert.equal(pkg.scripts.dev, "inro dev");
    assert.equal(pkg.scripts.build, "inro build");
    pkg.devDependencies["@webdone/inro"] = "file:" + join(cwd, tarball);
    await writeFile(file, JSON.stringify(pkg));
    await run("npm", ["install", "--no-fund", "--no-audit"], { cwd: site });
    // The starter entry is intentionally empty. Exercise a real consumer edit before bundling.
    await writeFile(
        join(site, "src/scripts/main.ts"),
        'const title: string = "Updated";\ndocument.title = title;\n',
    );
    for (const script of ["check-types", "lint", "format:check", "build", "size-budget"]) {
        await run("npm", ["run", script, ...(script === "build" ? ["--", "--fast"] : [])], {
            cwd: site,
        });
    }
    const html = await readFile(join(site, "dist/index.html"), "utf8");
    assert.match(html, /<h1>Welcome/);
    assert.match(html, /<script/);
    assert.ok((await readFile(join(site, "dist/favicon.svg"))).length);
    assert.match(html, /manifest\.webmanifest/);
    const icons = ["favicon.ico", "apple.png", "192.png", "512.png"];
    const source = join(site, "public/favicon.svg");
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2048 2048"><rect width="2048" height="2048" fill="red"/></svg>';
    await writeFile(source, svg);
    await run("npm", ["run", "icons"], { cwd: site });
    assert.equal(await readFile(source, "utf8"), svg);
    const outputs = () => Promise.all(icons.map((file) => readFile(join(site, "public", file))));
    const changed = await outputs();
    for (const [i, file] of icons.entries()) {
        assert.notDeepEqual(changed[i], await readFile(join(site, "dist", file)));
    }
    await writeFile(source, "not an SVG");
    await assert.rejects(run("npm", ["run", "icons"], { cwd: site }));
    assert.deepEqual(await outputs(), changed);
    for (const [, asset] of html.matchAll(/(?:src|href)=["']?(?:\.\/|\/)?(assets\/[^"' >]+)/g))
        assert.ok((await readFile(join(site, "dist", asset))).length);
});
