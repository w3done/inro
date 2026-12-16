import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { features } from "./features.js";
import { validateTarget } from "./target.js";

const root = join(import.meta.dirname, "..");
const base = join(root, "templates/base");
const sources = [
    "public/favicon.svg",
    "public/favicon.ico",
    "public/apple.png",
    "public/192.png",
    "public/512.png",
    "public/manifest.webmanifest",
    "scripts/icons.mjs",
    "src/index.pug",
    "src/layouts/base.pug",
    "src/components/header.pug",
    "src/components/footer.pug",
    "src/scripts/main.ts",
    "src/styles/main.css",
    "src/styles/reset.css",
    "src/styles/variables.css",
    "tsconfig.json",
];

const descriptions: Record<string, string> = {
    dev: "watch, rebuild and serve with live reload",
    build: "production build into `dist/`",
    preview: "serve the built `dist/`",
    analyze: "report on the built site",
    icons: "regenerate icons from `public/favicon.svg`",
    "check-types": "type-check TypeScript",
    lint: "lint `src/` with Oxlint",
    format: "format `src/` with Oxfmt",
    "format:check": "check formatting",
    audit: "Lighthouse audit (requires Chrome)",
    "size-budget": "check the gzip size budget",
};

function agents(scripts: Record<string, string>): string {
    const names = Object.keys(scripts);
    return readFileSync(join(root, "templates/features/AGENTS.md"), "utf8")
        .replace(
            "{{scripts}}",
            names.map((key) => `- \`${key}\`: ${descriptions[key] ?? scripts[key]}`).join("\n"),
        )
        .replace(
            "{{checks}}",
            ["lint", "format:check"]
                .filter((key) => key in scripts)
                .map((key) => `, \`${key}\``)
                .join(""),
        );
}

export function generate(dir: string, selected: string[]): void {
    const name = validateTarget(dir);
    const pkg = JSON.parse(readFileSync(join(base, "manifest.json"), "utf8"));
    pkg.name = name;
    pkg.devDependencies["@webdone/inro"] = JSON.parse(
        readFileSync(join(root, "package.json"), "utf8"),
    ).version;
    const files = new Map(sources.map((file) => [file, join(base, file)]));
    files.set(".gitignore", join(base, "gitignore.txt"));
    for (const feature of features) {
        if (!selected.includes(feature.value)) continue;
        Object.assign(pkg.scripts, feature.scripts);
        Object.assign(pkg.devDependencies, feature.dependencies);
        for (const [file, source] of feature.files ?? []) files.set(file, join(root, source));
    }
    const written: string[] = [];
    function write(file: string, data: string | Buffer): void {
        const dest = join(dir, file);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, data, { flag: "wx" });
        written.push(file);
    }
    try {
        for (const [file, source] of files) write(file, readFileSync(source));
        for (const asset of ["fonts", "images"])
            mkdirSync(join(dir, "src/assets", asset), { recursive: true });
        write("package.json", JSON.stringify(pkg, null, 4) + "\n");
        if (selected.includes("skill")) write("AGENTS.md", `# ${name}\n\n` + agents(pkg.scripts));
        write(
            "README.md",
            `# ${name}\n\n` +
                readFileSync(join(base, "README.md"), "utf8") +
                "\n" +
                Object.keys(pkg.scripts)
                    .map((key) => `- ${key}\n`)
                    .join("") +
                (selected.includes("lighthouse")
                    ? "\nRun audit after building. Lighthouse requires Chrome.\n"
                    : ""),
        );
    } catch (error) {
        throw new Error(
            `Could not finish ${dir}: ${error}. Written files: ${written.join(", ") || "none"}. Review them before retrying in an empty directory.`,
        );
    }
}
