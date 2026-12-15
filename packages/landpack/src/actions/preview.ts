import { existsSync } from "node:fs";

import { serve } from "../server.js";

import type { Action } from "../types.js";
export const preview: Action = {
    name: "preview",
    description: "Serve the last build",
    async run() {
        if (!existsSync("dist/index.html")) throw new Error("Run landpack build before preview");
        const { url } = await serve("dist", 4173, true);
        console.log(`Preview: ${url}`);
    },
};
