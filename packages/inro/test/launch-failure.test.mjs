import { load } from "cheerio";
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";

import { analyze, launchFailure } from "../src/browser.ts";

const missingDeps =
    "browserType.launch: \n╔══════════════════════════════════════════════════════╗\n║ Host system is missing dependencies to run browsers. ║\n║     sudo npx playwright install-deps                 ║\n╚══════════════════════════════════════════════════════╝";

test("launch failures report Playwright's reason", () => {
    assert.equal(
        launchFailure(
            new Error(
                "browserType.launch: Executable doesn't exist at /cache/chrome-headless-shell\n╔═════╗\n║ Looks like Playwright was just installed ║\n╚═════╝",
            ),
        ),
        "Executable doesn't exist at /cache/chrome-headless-shell",
    );
    assert.equal(
        launchFailure(new Error(missingDeps)),
        "Host system is missing dependencies to run browsers",
    );
    assert.equal(launchFailure("spawn ENOENT"), "spawn ENOENT");
    assert.equal(launchFailure(new Error("")), "unknown error");
});

test("an unavailable browser is reported and retried once per process", async (t) => {
    const launch = t.mock.method(chromium, "launch", async () => {
        throw new Error(missingDeps);
    });
    const warn = t.mock.method(console, "warn", () => {});
    const widths = await analyze(load("<h1>Riga</h1>"), "http://127.0.0.1:1/");
    assert.equal(widths.size, 0);
    const attempts = launch.mock.callCount();
    assert.ok(attempts > 0);
    await analyze(load("<h1>Riga</h1>"), "http://127.0.0.1:1/");
    await analyze(load("<h1>Riga</h1>"), "http://127.0.0.1:1/");
    assert.equal(launch.mock.callCount(), attempts);
    assert.equal(warn.mock.callCount(), 1);
    assert.match(
        warn.mock.calls[0].arguments[0],
        /Chromium unavailable \(Host system is missing dependencies to run browsers\)\..*--with-deps/,
    );
});
