import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const bin = fileURLToPath(new URL("../bin/landpack.js", import.meta.url));
test("CLI reports source locations and code frames for CSS and TypeScript", async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), "landpack-diagnostics-"));
    t.after(() => rm(cwd, { force: true, recursive: true }));
    for (const [html, file, source, location] of [
        [
            '<link rel="stylesheet" href="main.css">',
            "main.css",
            "h1 {color:red;\n : }",
            /main\.css:2:\d+/,
        ],
        [
            '<script type=module src="entry.ts"></script>',
            "entry.ts",
            "const x: = undefined",
            /entry\.ts:1:\d+/,
        ],
    ]) {
        await writeFile(join(cwd, "index.html"), html);
        await writeFile(join(cwd, file), source);
        await assert.rejects(
            promisify(execFile)(process.execPath, [bin, "build", "--fast"], { cwd }),
            (error) => {
                assert.equal(error.code, 1);
                assert.match(error.stderr, location);
                assert.match(error.stderr, /\^/);
                return true;
            },
        );
    }
});
