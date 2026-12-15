import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";

import type { CheerioAPI } from "cheerio";

// Deliberately over-collect: attributes can be displayed via attr(), and strings
// used by `content` can come from custom properties in another stylesheet.
export function fontText($: CheerioAPI, sheets: string[]): string {
    const css = [$("style").text(), ...sheets].join("\n");
    const escaped = css.replace(/\\([\da-f]{1,6})\s?/gi, (_, hex: string) => {
        const value = Number.parseInt(hex, 16);
        return String.fromCodePoint(value <= 0x10ffff ? value : 0xfffd);
    });
    const text = $.html() + css + escaped;
    // Keep printable ASCII stable even when Lightning CSS generates different
    // URL placeholders for identical builds under different absolute paths.
    const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join("");
    const basic = ascii + "\u00a0«»‘’“”–—…•\u202f";
    return [...new Set(basic + text + text.toUpperCase() + text.toLowerCase())].join("");
}

export async function subsetFont(file: string, text: string): Promise<Buffer> {
    const original = await readFile(file);
    const dir = await mkdtemp(join(tmpdir(), "landpack-font-"));
    try {
        const chars = join(dir, "chars.txt");
        const output = join(dir, "subset.woff2");
        await writeFile(chars, text);
        try {
            await promisify(execFile)("pyftsubset", [
                file,
                `--text-file=${chars}`,
                `--output-file=${output}`,
                "--flavor=woff2",
                "--layout-features=*",
            ]);
        } catch (error) {
            if (error instanceof Error && "code" in error && error.code === "ENOENT") {
                throw new Error(
                    "Font subsetting requires pyftsubset on PATH. Install 'fonttools[woff]' or disable font subsetting.",
                    { cause: error },
                );
            }
            throw new Error(`pyftsubset failed for ${file}: ${error}`, { cause: error });
        }
        const subset = await readFile(output);
        const bytes = subset.length < original.length ? subset : original;
        console.log(
            `${basename(file)}: ${original.length} → ${bytes.length} bytes (saved ${original.length - bytes.length} bytes)`,
        );
        return bytes;
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
