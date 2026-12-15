import { transform as transformJS } from "esbuild";
import { transform as transformCSS, type Targets } from "lightningcss";

import type { CheerioAPI } from "cheerio";

export const cssTargets: Targets = { safari: 16 << 16, chrome: 110 << 16, firefox: 115 << 16 };

const scriptTypes = ["", "module", "text/javascript", "application/javascript"];

/** Minify author-written <style> and <script> blocks. Hash-based CSP would no longer match. */
export async function minifyInline($: CheerioAPI): Promise<void> {
    if ($('meta[http-equiv="Content-Security-Policy" i]').length) return;
    for (const node of $("style").not("template style").toArray()) {
        const tag = $(node);
        const code = tag.text();
        if (!code.trim()) continue;
        let text;
        try {
            text = transformCSS({
                filename: "inline.css",
                code: Buffer.from(code),
                minify: true,
                targets: cssTargets,
            }).code.toString();
        } catch (error) {
            console.warn(`Keeping an inline <style> unminified: ${(error as Error).message}`);
            continue;
        }
        if (!/<\/style/i.test(text)) tag.text(text);
    }
    for (const node of $("script:not([src])").not("template script").toArray()) {
        const tag = $(node);
        if (!scriptTypes.includes((tag.attr("type") ?? "").toLowerCase())) continue;
        const code = tag.text();
        if (!code.trim()) continue;
        // Without a format, esbuild keeps top-level names that handlers may reference.
        let text;
        try {
            const { code: js } = await transformJS(code, {
                loader: "js",
                minify: true,
                target: "es2022",
                logLevel: "silent",
            });
            text = js.trimEnd();
        } catch (error) {
            const message = (error as { errors?: { text: string }[] }).errors?.[0]?.text;
            console.warn(`Keeping an inline <script> unminified: ${message ?? error}`);
            continue;
        }
        if (!/<\/script/i.test(text)) tag.text(text);
    }
}
