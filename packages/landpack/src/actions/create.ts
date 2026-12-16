import prompts from "prompts";

import { features } from "../create/features.js";
import { generate } from "../create/generate.js";
import { setup } from "../create/setup.js";
import { projectPath, validateTarget } from "../create/target.js";
import { inGit, workspace } from "../create/workspace.js";

import type { Action } from "../types.js";

export const create: Action = {
    name: "create",
    description: "Scaffold a Pug, TypeScript and CSS site",
    async run(options = {}) {
        const { yes } = options;
        if (!yes && !process.stdin.isTTY)
            throw new Error(
                "Usage: landpack create [directory] --yes [--no-git] [--no-install] (or use an interactive terminal)",
            );
        const directory =
            options.directory ??
            (yes
                ? "my-site"
                : (
                      await prompts({
                          type: "text",
                          name: "directory",
                          message: "Project directory",
                          initial: "my-site",
                      })
                  ).directory);
        if (directory === undefined) return;
        if (!directory.trim()) throw new Error("Enter a project directory.");
        const dir = projectPath(directory);
        validateTarget(dir);
        const info = workspace(dir);
        console.log(`Project: ${dir}`);
        if (info.root)
            console.log(
                `Workspace: ${info.root} (${info.manager}). Installation may update the root lockfile and run workspace scripts.`,
            );
        let selected = features
            .filter((feature) => feature.selected)
            .map((feature) => feature.value);
        let git = options.git !== false && !inGit(dir);
        let install = options.install !== false && !info.skip;
        if (!yes) {
            const answers = await prompts([
                {
                    type: "multiselect",
                    name: "tools",
                    message: "Additional tooling",
                    choices: features.map((feature) => ({ ...feature })),
                },
                {
                    type: git ? "confirm" : null,
                    name: "git",
                    message: "Initialize a Git repository?",
                    initial: true,
                },
                {
                    type: install ? "confirm" : null,
                    name: "install",
                    message: `Install dependencies with ${info.manager}?`,
                    initial: true,
                },
            ]);
            if (
                !answers.tools ||
                (git && answers.git === undefined) ||
                (install && answers.install === undefined)
            )
                return;
            selected = answers.tools;
            git = git && answers.git;
            install = install && answers.install;
        }
        generate(dir, selected);
        setup(dir, info, { git, install });
        console.log("Project created.");
        if (dir !== process.cwd()) console.log(`cd '${dir.replaceAll("'", "'\\''")}'`);
        console.log(`${info.manager} run dev`);
    },
};
