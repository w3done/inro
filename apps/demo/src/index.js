import "./base/base.js";
import { trackWalk } from "./route.ts";

const progress = document.querySelector("#progress");
if (progress instanceof HTMLOutputElement) trackWalk(progress);
