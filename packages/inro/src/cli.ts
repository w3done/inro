import { Command } from "commander";
import { createRequire } from "node:module";
import prompts from "prompts";

import { actions } from "./actions/index.js";

export const cli: Command = new Command();

cli.name("inro")
    .version(createRequire(import.meta.url)("../package.json").version)
    .description("Zero-config static landing page compiler");

// Register each action as a named subcommand
for (const action of actions) {
    const command = cli.command(action.name).description(action.description);
    if (action.name === "create") {
        command
            .argument("[directory]", "New or empty project directory (default: my-site)")
            .option("--yes", "Use defaults without prompting, including Git and installation")
            .option("--no-git", "Skip Git initialization")
            .option("--no-install", "Skip dependency installation")
            .action((directory, options) => action.run({ ...options, directory }));
        continue;
    }
    if (action.name === "build" || action.name === "dev")
        command
            .addHelpText(
                "after",
                "\nBrowser targets: .browserslistrc or browserslist in package.json.\nPug options and plugins: optional pug.config.ts in the project root.",
            )
            .option("--flat", "Emit linked pages as name.html instead of name/index.html");
    if (action.name === "build")
        command
            .option("--offline", "Precache the built site with a service worker")
            .option(
                "--sitemap <url>",
                "Write sitemap.xml under the public base URL, honoring extensionless canonicals with --flat",
            )
            .option("--no-cache", "Bypass responsive image and social card caches")
            .option(
                "--fast",
                "Skip browser analysis (uncached social cards still require Chromium)",
            )
            .option("--subset-fonts", "Subset local WOFF2 fonts with pyftsubset")
            .option("--font-fallbacks", "Add metric-adjusted local fallbacks for local web fonts")
            .option(
                "--headers",
                "Write a _headers file with caching rules for Netlify or Cloudflare, extending public/_headers if present",
            )
            .option("--markdown", "Write sibling Markdown (.md) files for built pages")
            .option("--compress", "Write gzip and Brotli sidecars (default)")
            .option("--no-compress", "Skip compression sidecars");
    if (action.name === "analyze")
        command
            .option(
                "--lighthouse",
                "Audit mobile and desktop with Lighthouse (optional peer dependency)",
            )
            .option("--budget", "Fail if any Lighthouse category scores below 95")
            .option(
                "--size-budget",
                "Fail if files exceed the size-limit config (optional peer dependency)",
            );
    command.action(action.run);
}

// Default: interactive action picker
cli.action(async () => {
    if (!process.stdin.isTTY) return cli.help();
    const { selected } = await prompts({
        type: "autocomplete",
        name: "selected",
        message: "Pick an action",
        choices: actions.map((a) => ({
            title: a.name,
            description: a.description,
            value: a.name,
        })),
    });

    if (!selected) return;

    const action = actions.find((a) => a.name === selected);
    if (action) await action.run();
});
