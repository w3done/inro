import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { serve } from "../src/server.ts";

const cli = fileURLToPath(new URL("../bin/inro.js", import.meta.url));

test(
    "dev reloads on the first change and recovers after a failed rebuild",
    { timeout: 30000 },
    async (t) => {
        const browser = await chromium.launch().catch((error) => {
            if (!error.message.includes("Executable doesn't exist")) throw error;
            t.skip("Install Playwright Chromium to exercise dev reload");
        });
        if (!browser) return;
        t.after(() => browser.close());
        const root = await mkdtemp(join(tmpdir(), "inro-dev-"));
        t.after(() => rm(root, { recursive: true, force: true }));
        const write = (text) => writeFile(join(root, "index.pug"), text);
        await write("h1 Initial");
        const blocker = createServer();
        blocker.listen(3001, "127.0.0.1");
        await once(blocker, "listening").catch((error) => {
            if (error.code !== "EADDRINUSE") throw error;
        });
        if (blocker.listening) t.after(() => blocker[Symbol.asyncDispose]());
        const child = spawn(process.execPath, [cli, "dev"], {
            cwd: root,
            stdio: ["ignore", "pipe", "pipe"],
        });
        const exited = once(child, "exit");
        t.after(async () => {
            child.kill();
            await exited;
        });
        let output = "";
        let errors = "";
        child.stdout.on("data", (chunk) => (output += chunk));
        child.stderr.on("data", (chunk) => (errors += chunk));
        async function waitFor(match) {
            for (let i = 0; i < 200 && child.exitCode === null; i++) {
                if (match()) return;
                await delay(25);
            }
            assert.fail(`Unexpected dev output: ${output}\n${errors}`);
        }
        const address = () => output.match(/Watching: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
        await waitFor(address);
        const url = address();
        assert.notEqual(new URL(url).port, "3001");
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        let navigations = 0;
        page.on("framenavigated", () => navigations++);
        await page.goto(url);
        assert.equal(await page.textContent("h1"), "Initial");
        await Promise.all([write("h1 First"), writeFile(join(root, "other.txt"), "burst")]);
        await page.getByText("First", { exact: true }).waitFor();
        await write("h1= (");
        await waitFor(() => errors.includes("index.pug"));
        assert.match(await (await fetch(url)).text(), /<h1>First<\/h1>/);
        const diagnostic = errors;
        for (const dir of [".cache", ".inro-test"]) {
            await mkdir(join(root, dir), { recursive: true });
            await writeFile(join(root, dir, "ignored"), "test");
        }
        await delay(350);
        assert.equal(errors, diagnostic);
        assert.equal(navigations, 2);
        assert.equal(await page.textContent("h1"), "First");
        await write("h1 Recovered");
        await page.getByText("Recovered", { exact: true }).waitFor();
        assert.equal(navigations, 3);
        assert.equal(output.match(/dist\/index\.html/g)?.length, 3);
        const config = join(root, "pug.config.ts");
        const configure = (label) =>
            writeFile(
                config,
                `export default { plugins: [{ preLex: (text: string) => text.replace("Recovered", "${label}") }] }`,
            );
        await configure("Configured");
        await page.getByText("Configured", { exact: true }).waitFor();
        await configure("Updated");
        await page.getByText("Updated", { exact: true }).waitFor();
        await rm(config);
        await page.getByText("Recovered", { exact: true }).waitFor();
        const dist = join(root, "dist");
        const html = await readFile(join(dist, "index.html"), "utf8");
        assert.doesNotMatch(html, /EventSource|<script/);
        const preview = await serve(dist, 0, true);
        t.after(preview.close);
        assert.equal(await (await fetch(preview.url)).text(), html);
    },
);
