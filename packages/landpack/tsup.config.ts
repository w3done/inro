import { copyFileSync } from "node:fs";
import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/bin.ts", "src/index.ts", "src/create.ts"],
    format: ["esm"],
    clean: !process.argv.includes("--watch"),
    bundle: true,
    target: "node24",
    onSuccess: async () => {
        copyFileSync("../../.agents/skills/landpack/SKILL.md", "dist/SKILL.md");
    },
    sourcemap: true,
});
