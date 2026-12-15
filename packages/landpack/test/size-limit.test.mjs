import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const cli = fileURLToPath(new URL("../bin/landpack.js", import.meta.url));
const modules = fileURLToPath(new URL("../../../node_modules", import.meta.url));

// A built site; `peers` links the repository's size-limit packages into the project.
async function fixture(t, { peers = true, config } = {}) {
    const cwd = await mkdtemp(join(tmpdir(), "landpack-size-limit-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await mkdir(join(cwd, "dist/assets"), { recursive: true });
    await writeFile(join(cwd, "dist/index.html"), "<!doctype html><title>Test</title>");
    await writeFile(
        join(cwd, "dist/assets/app.js"),
        `console.log(${JSON.stringify("app ".repeat(500))})`,
    );
    await writeFile(join(cwd, "dist/assets/skip.js"), "x".repeat(50000));
    await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "site", ...config?.pkg }));
    if (config?.file) await writeFile(join(cwd, config.file), JSON.stringify(config.checks));
    if (peers) {
        await mkdir(join(cwd, "node_modules/@size-limit"), { recursive: true });
        await symlink(join(modules, "size-limit"), join(cwd, "node_modules/size-limit"));
        await symlink(
            join(modules, "@size-limit/file"),
            join(cwd, "node_modules/@size-limit/file"),
        );
    }
    return (...args) =>
        promisify(execFile)(process.execPath, [cli, "analyze", "--size-budget", ...args], {
            cwd,
            timeout: 30000,
        });
}

const json = (checks) => ({ file: ".size-limit.json", checks });

test("missing size-limit gives installation guidance before measuring", async (t) => {
    const run = await fixture(t, { peers: false, config: json([{ path: "dist" }]) });
    await assert.rejects(run(), (error) => {
        assert.match(
            error.stderr,
            /size-limit is not installed.*npm install -D size-limit @size-limit\/file/,
        );
        assert.doesNotMatch(error.stdout, /Page:/);
        return true;
    });
});

test("the size table has no gzip column without size-limit", async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), "landpack-size-limit-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await mkdir(join(cwd, "dist"));
    await writeFile(join(cwd, "dist/index.html"), "<!doctype html><title>Test</title>");
    const { stdout } = await promisify(execFile)(process.execPath, [cli, "analyze"], { cwd });
    assert.doesNotMatch(stdout, /gzip/);
});

test("the size table adds gzip sizes when size-limit is installed", async (t) => {
    const run = await fixture(t, { config: json([{ path: "dist" }]) });
    const { stdout } = await run();
    assert.match(stdout, /bytes.*gzip.*brotli/);
    assert.match(stdout, /assets\/app\.js'\s*│\s*\d+\s*│\s*\d+\s*│\s*\d+/);
});

test("a missing config explains the expected file", async (t) => {
    const run = await fixture(t);
    await assert.rejects(run(), { stderr: /No size-limit config.*\.size-limit\.json/ });
});

test("JavaScript configs are reported as unsupported", async (t) => {
    const run = await fixture(t, { config: { file: ".size-limit.js", checks: [] } });
    await assert.rejects(run(), { stderr: /not \.size-limit\.js/ });
});

test("time limits are rejected", async (t) => {
    const run = await fixture(t, { config: json([{ path: "dist", limit: "500 ms" }]) });
    await assert.rejects(run(), { stderr: /Time limits aren't supported/ });
});

test("checks within their limits pass and print sizes", async (t) => {
    const run = await fixture(t, {
        config: json([
            { name: "Scripts", path: "dist/assets/*.js", limit: "10 kB" },
            { path: ["dist/index.html"], gzip: true },
        ]),
    });
    const { stdout } = await run();
    assert.match(stdout, /Size limit Scripts: [\d.]+ k?B of 10 kB \(brotli\)/);
    assert.match(stdout, /Size limit dist\/index\.html: \d+ B \(gzip\)/);
});

test("every exceeded or empty check fails the budget", async (t) => {
    const run = await fixture(t, {
        config: {
            pkg: {
                "size-limit": [
                    { name: "App", path: ["dist/assets", "!dist/assets/skip.js"], limit: "10 B" },
                    { name: "Raw", path: "dist/assets/app.js", brotli: false, limit: "1 kB" },
                    { name: "Gone", path: "dist/missing/*.js", limit: "1 kB" },
                ],
            },
        },
    });
    await assert.rejects(run(), (error) => {
        assert.equal(error.code, 1);
        assert.match(
            error.stderr,
            /Size budget failed: App: \d+ B of 10 B \(brotli\); Raw: 2\.\d+ kB of 1 kB \(uncompressed\); Gone matched no files/,
        );
        return true;
    });
});
