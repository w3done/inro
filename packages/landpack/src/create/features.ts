interface Feature {
    title: string;
    value: string;
    selected: boolean;
    file?: [string, string];
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
}
export const features: Feature[] = [
    {
        title: "Oxlint",
        value: "oxlint",
        selected: true,
        file: [".oxlintrc.json", "templates/features/oxlint.json"],
        scripts: { lint: "oxlint src" },
        dependencies: { oxlint: "^1.98.0" },
    },
    {
        title: "Oxfmt",
        value: "oxfmt",
        selected: true,
        file: [".oxfmtrc.json", "templates/features/oxfmt.json"],
        scripts: { format: "oxfmt src", "format:check": "oxfmt --check src" },
        dependencies: { oxfmt: "^0.83.0" },
    },
    {
        title: "EditorConfig",
        value: "editorconfig",
        selected: true,
        file: [".editorconfig", "templates/features/editorconfig.txt"],
    },
    {
        title: "Landpack agent skill",
        value: "skill",
        selected: true,
        file: [".agents/skills/landpack/SKILL.md", "dist/SKILL.md"],
    },
    {
        title: "Lighthouse (requires Chrome)",
        value: "lighthouse",
        selected: false,
        scripts: { audit: "landpack analyze --lighthouse" },
        dependencies: { lighthouse: "^13.8.0" },
    },
    {
        title: "Bundle size budget",
        value: "size",
        selected: false,
        file: [".size-limit.json", "templates/features/size-limit.json"],
        scripts: { "size-budget": "landpack analyze --size-budget" },
        dependencies: { "size-limit": "^14.3.0", "@size-limit/file": "^14.3.0" },
    },
];
