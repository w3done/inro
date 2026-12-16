import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

// Resolve ancestors, but leave the final component intact for the symlink check.
export function projectPath(directory: string): string {
    const target = resolve(directory);
    let parent = dirname(target);
    while (!lstatSync(parent, { throwIfNoEntry: false }) && parent !== dirname(parent))
        parent = dirname(parent);
    return join(realpathSync(parent), relative(parent, target));
}

export function validateTarget(dir: string): string {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) throw new Error(`Refusing symlink target: ${dir}`);
    if (stat && !stat.isDirectory()) throw new Error(`Not a directory: ${dir}`);
    const conflicts = stat ? readdirSync(dir).filter((file) => file !== ".git") : [];
    if (conflicts.length)
        throw new Error(`Choose an empty directory. Found: ${conflicts.join(", ")}`);
    const name = basename(dir)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    if (!name || name.length > 214) throw new Error(`Choose a valid project name: ${dir}`);
    return name;
}
