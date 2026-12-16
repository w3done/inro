interface Feature {
    title: string;
    value: string;
    selected: boolean;
    files?: [string, string][];
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
}
export const features: Feature[] = [
    {
        title: "Oxlint",
        value: "oxlint",
        selected: true,
        files: [[".oxlintrc.json", "templates/features/oxlint.json"]],
        scripts: { lint: "oxlint src" },
        dependencies: { oxlint: "^1.98.0" },
    },
    {
        title: "Oxfmt",
        value: "oxfmt",
        selected: true,
        files: [[".oxfmtrc.json", "templates/features/oxfmt.json"]],
        scripts: { format: "oxfmt src", "format:check": "oxfmt --check src" },
        dependencies: { oxfmt: "^0.83.0" },
    },
    {
        title: "EditorConfig",
        value: "editorconfig",
        selected: true,
        files: [[".editorconfig", "templates/features/editorconfig.txt"]],
    },
    {
        title: "AGENTS.md and agent skills (Inrō, Modern Web Guidance)",
        value: "skill",
        selected: true,
        files: [
            [".agents/skills/inro/SKILL.md", "dist/SKILL.md"],
            ...["SKILL.md", "LICENSE", "SOURCE"].map((file): [string, string] => [
                `.agents/skills/modern-web-guidance/${file}`,
                `templates/.agents/skills/modern-web-guidance/${file}`,
            ]),
        ],
    },
    {
        title: "Lighthouse (requires Chrome)",
        value: "lighthouse",
        selected: false,
        scripts: { audit: "inro analyze --lighthouse" },
        dependencies: { lighthouse: "^13.8.0" },
    },
    {
        title: "Bundle size budget",
        value: "size",
        selected: false,
        files: [[".size-limit.json", "templates/features/size-limit.json"]],
        scripts: { "size-budget": "inro analyze --size-budget" },
        dependencies: { "size-limit": "^14.3.0", "@size-limit/file": "^14.3.0" },
    },
];
