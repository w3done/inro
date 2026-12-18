import { statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const names = ["ts", "mts", "cts", "js", "mjs", "cjs"].map((ext) => `pug.config.${ext}`);

export async function pugConfig(root: string): Promise<Record<string, unknown>> {
    const files = names.filter((name) =>
        statSync(join(root, name), { throwIfNoEntry: false })?.isFile(),
    );
    if (!files.length) return {};
    if (files.length > 1) throw new Error(`Multiple Pug configs found: ${files.join(", ")}`);

    const file = join(root, files[0]!);
    const url = pathToFileURL(file);
    // Refresh edited configs in dev without accumulating ESM records on unrelated rebuilds.
    url.searchParams.set("version", String(statSync(file, { bigint: true }).mtimeNs));
    const require = createRequire(file);
    delete require.cache[require.resolve(file)];

    let config;
    try {
        config = (await import(url.href)).default;
    } catch (error) {
        throw new Error(`Cannot load ${file}: ${error instanceof Error ? error.message : error}`, {
            cause: error,
        });
    }
    if (!config || typeof config !== "object" || Array.isArray(config))
        throw new Error(`${file} must export a Pug options object as default`);
    if (
        "plugins" in config &&
        (!Array.isArray(config.plugins) ||
            config.plugins.some((plugin: unknown) => !plugin || typeof plugin !== "object"))
    )
        throw new Error(`${file}: plugins must be an array of Pug plugin objects`);
    return config;
}
