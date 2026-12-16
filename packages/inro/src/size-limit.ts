import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { glob } from "node:fs/promises";
import { matchesGlob, resolve } from "node:path";

import { importPeer, resolvePeer } from "./peer.js";

// Minimal shapes of the optional peers, so builds and type checks don't need them installed.
type Measure = { files: string[]; gzip?: boolean; brotli?: boolean };
type SizeLimit = (
    plugins: unknown[],
    config: { checks: Measure[] },
) => Promise<{ size?: number }[]>;
type Check = {
    name?: string;
    path: string | string[];
    limit?: string;
    gzip?: boolean;
    brotli?: boolean;
};

const install = "npm install -D size-limit @size-limit/file";
const unsupported = [
    ".size-limit.js",
    ".size-limit.mjs",
    ".size-limit.cjs",
    ".size-limit.ts",
    ".size-limit.mts",
    ".size-limit.cts",
    ".size-limit.jsonc",
    ".size-limit",
];

type Peers = { run: SizeLimit; file: unknown };

let peers: Promise<Peers | undefined> | undefined;

/** size-limit and its file plugin, or undefined when either is missing. */
export function loadSizeLimit(): Promise<Peers | undefined> {
    peers ??= (async () => {
        const core = resolvePeer("size-limit");
        const file = resolvePeer("@size-limit/file");
        if (!core || !file) return;
        const [sizeLimit, plugin] = await Promise.all([
            importPeer<{ default: SizeLimit }>(core),
            importPeer<{ default: unknown }>(file),
        ]);
        return { run: sizeLimit.default, file: plugin.default };
    })();
    return peers;
}

/** Gzip sizes of the given files via @size-limit/file, or undefined when it isn't installed. */
export async function gzipSizes(
    files: string[],
): Promise<Map<string, number | undefined> | undefined> {
    const peer = await loadSizeLimit();
    if (!peer || !files.length) return;
    const results = await peer.run([peer.file], {
        checks: files.map((file) => ({ files: [resolve(file)], gzip: true })),
    });
    return new Map(files.map((file, index) => [file, results[index]?.size]));
}

// Same format as size-limit: "10 kB", "1.5 KiB", "300 B" or a number of bytes.
function parseBytes(value: string | number) {
    if (typeof value === "number") return value;
    const match = /^([+-]?\d+(?:\.\d+)?) *(?:([kmgtpezy])?(i)?b)?$/i.exec(value.trim());
    if (!match) return;
    const [, number, prefix, iec] = match;
    const power = prefix ? "kmgtpezy".indexOf(prefix.toLowerCase()) + 1 : 0;
    return Math.floor(parseFloat(number!) * (iec ? 1024 : 1000) ** power);
}

function formatBytes(size: number) {
    const units = ["B", "kB", "MB", "GB"];
    let power = 0;
    while (size >= 1000 ** (power + 1) && power < units.length - 1) power++;
    return `${parseFloat((size / 1000 ** power).toFixed(2))} ${units[power]}`;
}

async function readChecks(): Promise<Check[]> {
    const other = unsupported.find((name) => existsSync(name));
    let checks: unknown;
    if (existsSync(".size-limit.json")) {
        checks = JSON.parse(await readFile(".size-limit.json", "utf8"));
    } else if (existsSync("package.json")) {
        checks = JSON.parse(await readFile("package.json", "utf8"))["size-limit"];
    }
    if (checks === undefined) {
        throw new Error(
            other
                ? `Only .size-limit.json or the package.json "size-limit" field are supported, not ${other}.`
                : 'No size-limit config. Add .size-limit.json, for example [{ "path": "dist/assets/*.js", "limit": "50 kB" }].',
        );
    }
    if (
        !Array.isArray(checks) ||
        !checks.every(
            (check) => check && (typeof check.path === "string" || Array.isArray(check.path)),
        )
    ) {
        throw new Error('size-limit config must be an array of checks with a "path".');
    }
    return checks;
}

// size-limit's own globbing: "!" patterns exclude, directories expand to their files.
async function expand(patterns: string[]) {
    const include = patterns.filter((pattern) => !pattern.startsWith("!"));
    const exclude = patterns
        .filter((pattern) => pattern.startsWith("!"))
        .map((pattern) => pattern.slice(1));
    const files = new Set<string>();
    for (const pattern of include) {
        for await (const match of glob([pattern, `${pattern.replace(/\/$/, "")}/**`])) {
            if (exclude.some((skip) => matchesGlob(match, skip))) continue;
            if ((await stat(match)).isFile()) files.add(resolve(match));
        }
    }
    return [...files].sort();
}

/** Load the peers and config up front; fails with guidance when either is missing. */
export async function prepareSizeBudget(): Promise<Peers & { checks: Check[] }> {
    const peer = await loadSizeLimit();
    if (!peer) throw new Error(`size-limit is not installed. Run \`${install}\` in your project.`);
    const checks = await readChecks();
    for (const check of checks) {
        if (check.limit !== undefined && parseBytes(check.limit) === undefined) {
            throw new Error(
                `Unsupported size-limit limit "${check.limit}"; use a size such as "10 kB". Time limits aren't supported.`,
            );
        }
    }
    return { ...peer, checks };
}

/** Measure each configured check with @size-limit/file and fail when one exceeds its limit. */
export async function sizeBudget(): Promise<void> {
    const { run, file, checks } = await prepareSizeBudget();
    const measures = await Promise.all(
        checks.map(async (check) => ({
            files: await expand([check.path].flat()),
            gzip: check.gzip,
            brotli: check.brotli,
        })),
    );
    const results = await run([file], { checks: measures });
    const failures: string[] = [];
    for (const [index, check] of checks.entries()) {
        const name = check.name ?? [check.path].flat().join(", ");
        if (!measures[index]!.files.length) {
            failures.push(`${name} matched no files`);
            continue;
        }
        const size = results[index]?.size ?? 0;
        const compression = check.gzip
            ? "gzip"
            : check.brotli === false
              ? "uncompressed"
              : "brotli";
        const limit = check.limit === undefined ? undefined : parseBytes(check.limit)!;
        const label = `${name}: ${formatBytes(size)}${limit === undefined ? "" : ` of ${formatBytes(limit)}`} (${compression})`;
        console.log(`Size limit ${label}`);
        if (limit !== undefined && size > limit) failures.push(label);
    }
    if (failures.length) throw new Error(`Size budget failed: ${failures.join("; ")}`);
}
