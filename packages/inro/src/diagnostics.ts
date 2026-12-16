import { formatMessagesSync } from "esbuild";
import { readFileSync } from "node:fs";
import { relative } from "node:path";

// Keep Pug's own code frame. Lightning CSS exposes the location separately.
export function formatError(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    if (
        "errors" in error &&
        Array.isArray(error.errors) &&
        error.errors.length &&
        error.errors.every((item) => typeof item?.text === "string" && Array.isArray(item.notes))
    ) {
        return formatMessagesSync(error.errors, { kind: "error", color: false })
            .join("\n")
            .trimEnd();
    }
    if (
        "fileName" in error &&
        typeof error.fileName === "string" &&
        "loc" in error &&
        error.loc &&
        typeof error.loc === "object" &&
        "line" in error.loc &&
        "column" in error.loc
    ) {
        const { line, column } = error.loc;
        const message = `${relative(process.cwd(), error.fileName)}:${line}:${column}: ${error.message}`;
        try {
            const source = readFileSync(error.fileName, "utf8").split(/\r?\n/)[Number(line) - 1];
            if (!source) return message;
            const offset = Math.min(source.length, Math.max(0, Number(column) - 1));
            const start = Math.max(0, offset - 60);
            return `${message}\n  ${source.slice(start, start + 120)}\n  ${" ".repeat(offset - start)}^`;
        } catch {
            return message;
        }
    }
    return error.message;
}
