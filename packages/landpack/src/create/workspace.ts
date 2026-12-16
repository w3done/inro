import { existsSync, readFileSync } from "node:fs";
import { dirname, join, matchesGlob, relative, sep } from "node:path";
import { parse } from "yaml";

const locks = {
    npm: ["package-lock.json", "npm-shrinkwrap.json"],
    pnpm: ["pnpm-lock.yaml"],
    yarn: ["yarn.lock"],
    bun: ["bun.lock", "bun.lockb"],
} as const;
type Manager = keyof typeof locks;
export interface Workspace {
    manager: Manager;
    root?: string;
    skip?: string;
}
function managerName(value: unknown): Manager | undefined {
    return typeof value === "string"
        ? (Object.keys(locks).find(
              (key) => value === key || value.startsWith(key + "@") || value.startsWith(key + "/"),
          ) as Manager | undefined)
        : undefined;
}
function member(path: string, patterns: unknown): boolean {
    if (!Array.isArray(patterns) || !patterns.every((p) => typeof p === "string")) return false;
    let included = false;
    for (const pattern of patterns) {
        const glob = pattern.replace(/^!/, "").replace(/^\.\//, "").replace(/\/$/, "");
        if (!matchesGlob(path, glob)) continue;
        if (pattern.startsWith("!")) return false;
        included = true;
    }
    return included;
}
export function workspace(
    dir: string,
    agent: string | undefined = process.env.npm_config_user_agent,
): Workspace {
    const fallback = managerName(agent) ?? "npm";
    for (let root = dirname(dir); ; root = dirname(root)) {
        const manifest = join(root, "package.json");
        const yaml = join(root, "pnpm-workspace.yaml");
        try {
            const pkg = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : {};
            const pnpm = existsSync(yaml);
            if (pkg.workspaces !== undefined || pnpm) {
                const detected = Object.entries(locks).filter(([, files]) =>
                    files.some((file) => existsSync(join(root, file))),
                );
                const manager =
                    pkg.packageManager !== undefined
                        ? managerName(pkg.packageManager)
                        : detected.length > 1
                          ? undefined
                          : (managerName(detected[0]?.[0]) ?? (pnpm ? "pnpm" : fallback));
                if (!manager)
                    return {
                        root,
                        manager: fallback,
                        skip: "Cannot determine workspace package manager.",
                    };
                const path = relative(root, dir).split(sep).join("/");
                const patterns =
                    manager === "pnpm"
                        ? pnpm
                            ? parse(readFileSync(yaml, "utf8"))?.packages
                            : undefined
                        : (pkg.workspaces?.packages ?? pkg.workspaces);
                if (!member(path, patterns))
                    return { root, manager, skip: "Target is not a confirmed workspace member." };
                return { root, manager };
            }
        } catch {
            return { root, manager: fallback, skip: "Cannot read workspace configuration." };
        }
        if (root === dirname(root)) break;
    }
    return { manager: fallback };
}
export function inGit(dir: string): boolean {
    for (let parent = dir; ; parent = dirname(parent)) {
        if (existsSync(join(parent, ".git"))) return true;
        if (parent === dirname(parent)) return false;
    }
}
