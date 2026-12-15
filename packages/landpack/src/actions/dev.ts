import { watch } from "chokidar";
import { once } from "node:events";

import { formatError } from "../diagnostics.js";
import { build } from "../index.js";
import { liveReload } from "../reload.js";
import { serve } from "../server.js";

import type { Action } from "../types.js";

export const dev: Action = {
    name: "dev",
    description: "Watch sources and serve rebuilt pages",
    async run(options) {
        const compile = () => build({ dev: true, flat: options?.flat });
        const reload = liveReload();
        const watcher = watch(".", {
            ignoreInitial: true,
            ignored:
                /(^|[/\\])(node_modules|dist|\.git|\.turbo|\.cache|\.landpack-[^/\\]+)([/\\]|$)/,
        });
        const report = (error: unknown) => console.error(formatError(error));
        let building = true;
        let pending = false;
        let timer: NodeJS.Timeout;
        function schedule() {
            pending = true;
            if (building) return;
            clearTimeout(timer);
            timer = setTimeout(async () => {
                pending = false;
                building = true;
                try {
                    await compile();
                    reload.notify();
                } catch (error) {
                    report(error);
                } finally {
                    building = false;
                    if (pending) schedule();
                }
            }, 80);
        }
        watcher.on("all", schedule);
        try {
            await once(watcher, "ready");
            watcher.on("error", report);
            await compile();
            const { url } = await serve("dist", 3001, false, reload);
            building = false;
            if (pending) schedule();
            console.log(`Watching: ${url}`);
        } catch (error) {
            await watcher.close();
            throw error;
        }
    },
};
