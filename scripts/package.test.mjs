import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
test("npm tarball builds a standalone site outside the workspaces", async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), "landpack-consumer-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    await run("npm", ["pack", "-w", "@webdone/landpack", "--pack-destination", cwd]);
    const [tarball] = await readdir(cwd);
    assert.match(tarball, /^webdone-landpack-.*\.tgz$/);
    await writeFile(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }));
    await run("npm", ["install", "--no-fund", "--no-audit", "./" + tarball], { cwd });
    await run(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `import {build} from '@webdone/landpack'; if(typeof build!=='function') process.exit(1)`,
        ],
        { cwd },
    );
    await writeFile(join(cwd, "index.pug"), "doctype html\nhtml\n  body\n    h1 Installed\n");
    await writeFile(join(cwd, "index.pug"), '    a(href="./contacts") Contact\n', { flag: "a" });
    await writeFile(join(cwd, ".browserslistrc"), "safari 12");
    await writeFile(
        join(cwd, "contacts.html"),
        "<h1>Contact</h1><script>window.result = window.input?.value</script>",
    );
    await run(join(cwd, "node_modules/.bin/landpack"), ["build", "--fast", "--flat"], { cwd });
    const contacts = await readFile(join(cwd, "dist/contacts.html"), "utf8");
    assert.match(contacts, /<h1>Contact<\/h1>/);
    assert.match(contacts, /window\.result/);
    assert.doesNotMatch(contacts, /\?\./);
    assert.match(await readFile(join(cwd, "dist/index.html"), "utf8"), /<h1>Installed<\/h1>/);
});
