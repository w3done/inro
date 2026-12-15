import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/bin.ts", "src/index.ts"],
    format: ["esm"],
    clean: !process.argv.includes("--watch"),
    bundle: true,
    target: "node24",
    sourcemap: true,
});
