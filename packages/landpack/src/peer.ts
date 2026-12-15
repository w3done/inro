import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Resolve an optional peer from the project, not from Landpack's own folder. */
export function resolvePeer(
    name: string,
    from: string = join(process.cwd(), "package.json"),
): string | undefined {
    try {
        return createRequire(from).resolve(name);
    } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "MODULE_NOT_FOUND") return;
        throw error;
    }
}

export function importPeer<Module>(path: string): Promise<Module> {
    return import(pathToFileURL(path).href);
}
