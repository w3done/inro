import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Install fake `lighthouse` and its `chrome-launcher` into a project's node_modules.
// `body` runs inside the audit function with `url`, `flags` and `desktop` in scope.
export async function fakeLighthouse(root, body, launch = "return { port: 9222, kill() {} };") {
    const pkg = join(root, "node_modules/lighthouse");
    const launcher = join(pkg, "node_modules/chrome-launcher");
    await mkdir(launcher, { recursive: true });
    const manifest = (name) => JSON.stringify({ name, type: "module", main: "index.js" });
    await writeFile(join(pkg, "package.json"), manifest("lighthouse"));
    await writeFile(
        join(pkg, "index.js"),
        `export const desktopConfig = { settings: { formFactor: "desktop" } };
export default async function (url, flags, config) {
    const desktop = config === desktopConfig;
    if (typeof flags.port !== "number") throw new Error("Expected Chrome port");
    ${body}
}`,
    );
    await writeFile(join(launcher, "package.json"), manifest("chrome-launcher"));
    await writeFile(join(launcher, "index.js"), `export async function launch() { ${launch} }`);
}
