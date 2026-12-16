import { report } from "./analyze.js";
import { compile } from "./build.js";
import { create } from "./create.js";
import { dev } from "./dev.js";
import { preview } from "./preview.js";

import type { Action } from "../types.js";
export const actions: Action[] = [compile, dev, preview, report, create];
