import { spawnSync } from "node:child_process";
import { relative, sep } from "node:path";

import { inGit } from "./workspace.js";

import type { Workspace } from "./workspace.js";

// Windows package managers commonly ship as .cmd shims. Never pass shell
// metacharacters, variable expansions or quotes through cmd.exe.
export function launcher(
    command: string,
    args: string[],
    platform: NodeJS.Platform,
): [string, string[]] {
    if (platform !== "win32" || command === "git") return [command, args];
    if (![command, ...args].every((arg) => /^[a-zA-Z0-9._@=/ -]+$/.test(arg)))
        throw new Error("Use a manual install for this workspace path.");
    const line = [command, ...args.map((arg) => (arg.includes(" ") ? `"${arg}"` : arg))].join(" ");
    return ["cmd.exe", ["/d", "/s", "/c", line]];
}

function run(command: string, args: string[], cwd: string): void {
    const [file, argv] = launcher(command, args, process.platform);
    const result = spawnSync(file, argv, {
        cwd,
        stdio: "inherit",
        windowsVerbatimArguments: file === "cmd.exe",
    });
    if (result.error) throw result.error;
    if (result.status !== 0)
        throw new Error(`${command} exited with ${result.signal ?? result.status}`);
}
export function setup(
    dir: string,
    info: Workspace,
    options: { git: boolean; install: boolean },
    execute: typeof run = run,
): void {
    const { root, manager, skip } = info;
    const args = ["install"];
    if (root) {
        const path = "./" + relative(root, dir).split(sep).join("/");
        if (manager === "npm") args.push("--workspace=" + path);
        if (manager === "pnpm") args.unshift("--filter", path);
    }
    const printable = args.map((arg) =>
        /^[a-zA-Z0-9._@=/-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`,
    );
    const install = `${manager} ${printable.join(" ")} in ${root ?? dir}`;
    let git = options.git && !inGit(dir);
    try {
        if (git) {
            execute("git", ["init"], dir);
            git = false;
        }
        if (!skip && options.install) execute(manager, args, root ?? dir);
    } catch (error) {
        throw new Error(
            `Created ${dir}, but setup failed: ${error}. Retry ${git ? `git init in ${dir}, then ` : ""}${skip ? "check workspace membership before installing" : install}.`,
        );
    }
    if (skip)
        console.log(
            `${skip} Skipping installation. Check membership and package manager in ${root} before installing manually.`,
        );
    else if (!options.install) console.log(`Run ${install}.`);
}
