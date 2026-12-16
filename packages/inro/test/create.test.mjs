import { load } from "cheerio";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";

import { generate, workspace, setup } from "../dist/create.js";

function temporary(t) {
    const root = mkdtempSync(join(tmpdir(), "inro-create-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
}
const cli = join(import.meta.dirname, "../bin/inro.js");
const read = (dir, file) => readFileSync(join(dir, file), "utf8");
const manifest = (dir) => JSON.parse(read(dir, "package.json"));

test("base starter builds with the local binary without a browser", (t) => {
    const dir = join(temporary(t), "My Site");
    generate(dir, []);
    const pkg = manifest(dir);
    assert.equal(pkg.name, "my-site");
    assert.equal(pkg.private, true);
    assert.equal(
        pkg.devDependencies["@webdone/inro"],
        manifest(join(import.meta.dirname, "..")).version,
    );
    assert.deepEqual(Object.keys(pkg.devDependencies).sort(), [
        "@webdone/inro",
        "sharp",
        "typescript",
    ]);
    for (const path of ["src/assets/images", "src/assets/fonts", ".gitignore", "tsconfig.json"])
        assert.ok(existsSync(join(dir, path)));
    execFileSync(process.execPath, [cli, "build", "--fast"], { cwd: dir });
    const html = read(dir, "dist/index.html");
    assert.match(html, /<h1>Welcome/);
    assert.equal(load(html)("footer small").html(), `© ${new Date().getFullYear()} Your site`);
    assert.doesNotMatch(read(dir, "src/scripts/main.ts"), /data-year|getFullYear/);
    assert.match(html, /<script/);
    assert.match(html, /<(?:style|link[^>]*stylesheet)/);
});
test("accepts empty and Git-only targets; rejects conflicts and symlinks", (t) => {
    const root = temporary(t);
    const site = join(root, "site");
    mkdirSync(site);
    symlinkSync(site, join(root, "link"), "dir");
    assert.throws(() => generate(join(root, "link"), []), /symlink/i);
    generate(site, []);
    const before = read(site, "package.json");
    assert.throws(() => generate(site, []), /package.json/);
    assert.equal(read(site, "package.json"), before);
    assert.throws(() => generate(join(site, "package.json"), []), /directory/);
    assert.throws(() => generate(join(root, "---"), []), /name/);
    const git = join(root, "git");
    mkdirSync(git);
    writeFileSync(join(git, ".git"), "sentinel");
    generate(git, []);
    assert.equal(read(git, ".git"), "sentinel");
});

test("optional features compose independently without leaking into later projects", (t) => {
    const root = temporary(t);
    const features = {
        oxlint: ".oxlintrc.json",
        oxfmt: ".oxfmtrc.json",
        editorconfig: ".editorconfig",
        skill: ".agents/skills/inro/SKILL.md",
        size: ".size-limit.json",
        lighthouse: null,
    };
    for (const selection of [
        Object.keys(features),
        ...Object.keys(features).map((key) => [key]),
        [],
    ]) {
        const dir = join(root, selection.join("-") || "none");
        generate(dir, selection);
        const pkg = manifest(dir);
        for (const [key, file] of Object.entries(features))
            if (file) assert.equal(existsSync(join(dir, file)), selection.includes(key), key);
        for (const [key, script, dep] of [
            ["oxlint", "lint", "oxlint"],
            ["oxfmt", "format:check", "oxfmt"],
            ["size", "size-budget", "size-limit"],
            ["lighthouse", "audit", "lighthouse"],
        ]) {
            assert.equal(script in pkg.scripts, selection.includes(key));
            assert.equal(dep in pkg.devDependencies, selection.includes(key));
            assert.equal(
                read(dir, "README.md").includes("- " + script + "\n"),
                selection.includes(key),
            );
        }
        const guidance = ".agents/skills/modern-web-guidance/SKILL.md";
        for (const file of ["AGENTS.md", guidance, ".agents/skills/modern-web-guidance/LICENSE"])
            assert.equal(existsSync(join(dir, file)), selection.includes("skill"), file);
        if (selection.includes("skill")) {
            assert.equal(
                read(dir, features.skill),
                read(join(import.meta.dirname, "../../.."), features.skill),
            );
            assert.equal(
                read(dir, guidance),
                read(join(import.meta.dirname, "../templates"), guidance),
            );
            const agents = read(dir, "AGENTS.md");
            assert.match(agents, /modern-web-guidance/);
            assert.doesNotMatch(agents, /\{\{/);
            for (const script of [
                "dev",
                "build",
                "check-types",
                "lint",
                "format:check",
                "audit",
                "size-budget",
            ])
                assert.equal(agents.includes("- `" + script + "`:"), script in pkg.scripts, script);
            assert.equal(agents.includes(", `lint`"), "lint" in pkg.scripts);
        }
    }
});

test("workspace membership, exclusions and manager precedence", (t) => {
    const root = temporary(t),
        dir = join(root, "apps", "web");
    for (const manager of ["npm", "pnpm", "yarn", "bun"])
        assert.equal(workspace(dir, manager + "/1").manager, manager);
    const set = (pkg) => writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
    set({ workspaces: ["apps/*", "!apps/internal"] });
    writeFileSync(join(root, "yarn.lock"), "");
    assert.equal(workspace(dir).manager, "yarn");
    assert.match(workspace(join(root, "apps/internal")).skip, /member/);
    writeFileSync(join(root, "package-lock.json"), "");
    assert.match(workspace(dir).skip, /manager/);
    set({ workspaces: { packages: ["apps/*"] }, packageManager: "bun@1.2.0" });
    assert.deepEqual(workspace(dir, "npm/11"), { root, manager: "bun" });
    set({ workspaces: 42 });
    assert.ok(workspace(dir).skip);
    set({ packageManager: "pnpm@10" });
    set({ packageManager: "pnpm@10", workspaces: ["apps/*"] });
    assert.match(workspace(dir).skip, /member/);
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: ['apps/*', '!apps/private']");
    assert.deepEqual(workspace(dir, "npm/11"), { root, manager: "pnpm" });
    assert.ok(workspace(join(root, "apps/private")).skip);
});
test("setup skips nested git, scopes installs and reports failures", (t) => {
    const root = temporary(t),
        dir = join(root, "apps", "web");
    mkdirSync(dir, { recursive: true });
    const calls = [];
    const run = (...args) => calls.push(args);
    const options = { git: true, install: true };
    const info = { manager: "npm", root };
    mkdirSync(join(root, ".git"));
    setup(dir, info, options, run);
    assert.deepEqual(calls, [["npm", ["install", "--workspace=./apps/web"], root]]);
    setup(dir, info, { ...options, install: false }, run);
    setup(dir, { ...info, skip: "not a member" }, options, run);
    assert.equal(calls.length, 1);
    const fail = () => {
        throw new Error("unavailable");
    };
    assert.throws(() => setup(dir, info, options, fail), /npm install --workspace=\.\/apps\/web/);
    assert.throws(
        () => setup(temporary(t), { manager: "npm" }, options, fail),
        /git init[\s\S]*npm install/,
    );
});

function invoke(cwd, args, answers) {
    const inject = `import {createRequire} from 'node:module';process.stdin.isTTY=true;createRequire(process.argv[1])('prompts').inject([...${JSON.stringify(answers)},new Error('cancel')]);`;
    const flags = answers ? ["--import", "data:text/javascript," + encodeURIComponent(inject)] : [];
    return spawnSync(process.execPath, [...flags, cli, ...args], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, npm_config_user_agent: "npm/11" },
        timeout: 10000,
    });
}
test("create CLI, noninteractive safeguards, defaults and current directory", (t) => {
    const cwd = temporary(t);
    const flags = ["--yes", "--no-git", "--no-install"];
    assert.match(invoke(cwd, ["create", "--help"]).stdout, /--no-install/);
    const refused = invoke(cwd, ["create"]);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /--yes/);
    const result = invoke(cwd, ["create", ...flags]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /npm run dev/);
    const dir = join(cwd, "my-site");
    const pkg = manifest(dir);
    assert.ok(pkg.scripts.lint && pkg.scripts.format);
    assert.ok(!pkg.scripts.audit && !pkg.scripts["size-budget"]);
    for (const path of [".git", "node_modules"]) assert.ok(!existsSync(join(dir, path)));
    for (const path of [
        ".editorconfig",
        "AGENTS.md",
        ".agents/skills/inro/SKILL.md",
        ".agents/skills/modern-web-guidance/SKILL.md",
    ])
        assert.ok(existsSync(join(dir, path)));
    const empty = temporary(t);
    assert.equal(invoke(empty, ["create", ".", ...flags]).status, 0);
    assert.ok(manifest(empty).private);
});
test("picker and direct command cancel cleanly at each prompt", (t) => {
    const cwd = temporary(t);
    const answers = ["landing", [], false, false];
    for (let i = 0; i < answers.length; i++) {
        const result = invoke(cwd, ["create"], answers.slice(0, i));
        assert.equal(result.status, 0, result.stderr);
        assert.ok(!existsSync(join(cwd, "landing")));
    }
    const picker = invoke(cwd, [], ["create", ...answers]);
    assert.equal(picker.status, 0, picker.stderr);
    assert.ok(!manifest(join(cwd, "landing")).scripts.lint);
});
test("workspace notice and manager appear in automatic and interactive output", (t) => {
    const root = temporary(t);
    writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ workspaces: ["apps/*"], packageManager: "pnpm@10" }),
    );
    for (const name of ["auto", "prompt"]) {
        const result =
            name === "auto"
                ? invoke(root, ["create", "apps/auto", "--yes", "--no-install", "--no-git"])
                : invoke(root, ["create", "apps/prompt"], [[], false, false]);
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /root lockfile/);
        assert.match(result.stdout, /pnpm run dev/);
    }
});

test("parent symlink resolves before checking workspace membership and Git", (t) => {
    const root = temporary(t);
    const repo = join(root, "repo");
    mkdirSync(join(repo, "apps"), { recursive: true });
    mkdirSync(join(repo, ".git"));
    writeFileSync(
        join(repo, "package.json"),
        JSON.stringify({ workspaces: ["apps/*"], packageManager: "yarn@4" }),
    );
    symlinkSync(join(repo, "apps"), join(root, "alias"), "dir");
    const result = invoke(root, ["create", "alias/site", "--yes", "--no-install"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /root lockfile/);
    assert.match(result.stdout, /yarn run dev/);
    assert.ok(!existsSync(join(repo, "apps/site/.git")));
});
test("Windows package manager launch handles cmd shims without interpolating paths", async () => {
    const { launcher } = await import("../dist/create.js");
    assert.deepEqual(launcher("npm", ["install", "--workspace=./apps/My Site"], "win32"), [
        "cmd.exe",
        ["/d", "/s", "/c", 'npm install "--workspace=./apps/My Site"'],
    ]);
    assert.throws(
        () => launcher("pnpm", ["--filter", "./apps/%path%", "install"], "win32"),
        /manual/,
    );
});

test("starter ships ready-to-use icons and matching head metadata", async (t) => {
    const dir = temporary(t);
    generate(dir, []);
    execFileSync(process.execPath, [cli, "build", "--fast"], { cwd: dir });
    const $ = load(read(dir, "dist/index.html"));
    assert.equal($("link[rel=manifest]").attr("href"), "/manifest.webmanifest");
    const app = JSON.parse(read(dir, "dist/manifest.webmanifest"));
    assert.equal(app.start_url, "/");
    assert.equal(app.display, "standalone");
    assert.equal($("meta[name=theme-color]").attr("content"), app.theme_color);
    assert.equal($("meta[name=apple-mobile-web-app-title]").attr("content"), app.short_name);
    assert.equal($('meta[property="og:site_name"]').attr("content"), app.name);
    assert.equal($('meta[property="og:title"]').attr("content"), $("title").text());
    assert.equal($('meta[name="twitter:card"]').attr("content"), "summary");
    assert.equal(
        $(
            'link[rel=canonical],meta[property="og:url"],meta[property="og:image"],meta[name="twitter:image"]',
        ).length,
        0,
    );
    assert.equal($("link[rel=apple-touch-icon]").attr("href"), "/apple.png");
    assert.deepEqual(
        $("link[rel=icon]")
            .map((_, el) => $(el).attr("href"))
            .get(),
        ["/favicon.ico", "/favicon.svg"],
    );
    assert.deepEqual(
        app.icons.map((icon) => icon.sizes),
        ["192x192", "512x512"],
    );
    for (const icon of [...app.icons, { src: "/apple.png", sizes: "180x180" }]) {
        const { width, height } = await sharp(join(dir, "dist", icon.src)).metadata();
        assert.equal(`${width}x${height}`, icon.sizes);
    }
    const ico = readFileSync(join(dir, "dist/favicon.ico"));
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 3);
    for (const [i, size] of [16, 32, 48].entries()) {
        const entry = 6 + i * 16;
        const start = ico.readUInt32LE(entry + 12);
        const image = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
        assert.equal(ico[entry], size);
        const { width, height } = await sharp(image).metadata();
        assert.deepEqual([width, height], [size, size]);
    }
});
test("page overrides propagate to HTML and social tags, with absolute URLs only", (t) => {
    const dir = temporary(t);
    generate(dir, []);
    writeFileSync(
        join(dir, "src/index.pug"),
        `extends layouts/base
block metadata
  - page.title = 'Tea & coffee'
  - page.description = 'Meet here'
  - page.url = 'https://example.org/tea'
  - page.image = 'https://example.org/preview.png'
block head
  meta(name="author" content="Cafe")
`,
    );
    execFileSync(process.execPath, [cli, "build", "--fast"], { cwd: dir });
    const $ = load(read(dir, "dist/index.html"));
    assert.equal($("title").text(), "Tea & coffee");
    assert.equal($("link[rel=canonical]").attr("href"), "https://example.org/tea");
    for (const [tag, value] of Object.entries({
        description: "Meet here",
        author: "Cafe",
        "og:url": "https://example.org/tea",
        "twitter:card": "summary_large_image",
    }))
        assert.equal($(`meta[name="${tag}"],meta[property="${tag}"]`).attr("content"), value);
    for (const [name, value] of Object.entries({
        title: "Tea & coffee",
        description: "Meet here",
        image: "https://example.org/preview.png",
    })) {
        assert.equal($(`meta[property="og:${name}"]`).attr("content"), value);
        assert.equal($(`meta[name="twitter:${name}"]`).attr("content"), value);
    }
});

test("starter omits malformed and relative social URLs", (t) => {
    const dir = temporary(t);
    generate(dir, []);
    writeFileSync(
        join(dir, "src/index.pug"),
        `extends layouts/base
block metadata
  - page.url = 'https:/tea'
  - page.image = 'https:preview.png'
`,
    );
    execFileSync(process.execPath, [cli, "build", "--fast"], { cwd: dir });
    const $ = load(read(dir, "dist/index.html"));
    assert.equal(
        $(
            'link[rel=canonical],meta[property="og:url"],meta[property="og:image"],meta[name="twitter:image"]',
        ).length,
        0,
    );
    assert.equal($('meta[name="twitter:card"]').attr("content"), "summary");
});
