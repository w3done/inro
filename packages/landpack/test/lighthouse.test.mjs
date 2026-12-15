import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const cli = fileURLToPath(new URL("../bin/landpack.js", import.meta.url));

async function fixture(t, script) {
    const cwd = await mkdtemp(join(tmpdir(), "landpack-lighthouse-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await mkdir(join(cwd, "dist"));
    await writeFile(join(cwd, "dist/index.html"), "<!doctype html><title>Test</title>");
    await symlink(process.execPath, join(cwd, "node"));
    if (script)
        await writeFile(join(cwd, "lighthouse"), `#!/usr/bin/env node\n${script}`, { mode: 0o755 });
    return (...args) =>
        promisify(execFile)(process.execPath, [cli, "analyze", ...args], {
            cwd,
            env: { ...process.env, PATH: cwd },
            timeout: 30000,
        });
}

function audit(performance = 0.94, seo = 0.9) {
    return `
const desktop = process.argv.includes('--preset=desktop');
const page = await fetch(process.argv[2]);
if (page.headers.get('vary') !== 'Accept-Encoding') throw new Error('Expected preview server');
console.log(JSON.stringify({categories: {
    performance: {score: desktop ? 1 : ${performance}}, accessibility: {score: 0.95},
    'best-practices': {score: 0.99}, seo: {score: desktop ? ${seo} : 1}
}}));`;
}

test("--lighthouse reports both modes without enforcing the budget", async (t) => {
    const run = await fixture(t, audit());
    const { stdout } = await run("--lighthouse");
    assert.match(stdout, /mobile.*performance 94.*accessibility 95.*best-practices 99.*seo 100/);
    assert.match(stdout, /desktop.*performance 100.*seo 90/);
});

test("--budget implies Lighthouse and reports every missed target", async (t) => {
    const run = await fixture(t, audit());
    await assert.rejects(run("--budget"), (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stderr, /95.*mobile performance 94.*desktop seo 90/);
        assert.doesNotMatch(error.stderr, /accessibility/);
        return true;
    });
});

test("--budget accepts scores exactly at the minimum", async (t) => {
    const run = await fixture(t, audit(0.95, 0.95));
    const { stdout } = await run("--budget");
    assert.match(stdout, /desktop.*seo 95/);
});

test("Lighthouse is optional and its absence gives installation guidance", async (t) => {
    const run = await fixture(t);
    await run();
    await assert.rejects(run("--lighthouse"), { stderr: /npm install -g lighthouse/ });
});

test("incomplete reports cannot pass the budget", async (t) => {
    const run = await fixture(t, `console.log('{"categories":{}}')`);
    await assert.rejects(run("--budget"), { stderr: /mobile.*performance/ });
});
