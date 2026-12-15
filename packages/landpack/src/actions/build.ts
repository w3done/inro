import { build } from "../index.js";

import type { Action } from "../types.js";
export const compile: Action = {
    name: "build",
    description: "Compile the landing page and linked pages to dist/",
    async run(options) {
        await build(options);
    },
};
