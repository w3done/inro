import { cli } from "./cli.js";
import { formatError } from "./diagnostics.js";
try {
    await cli.parseAsync();
} catch (error) {
    console.error(formatError(error));
    process.exitCode = 1;
}
