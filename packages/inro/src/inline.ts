import { transform as transformJS } from "esbuild";
import { transform as transformCSS } from "lightningcss";

import type { BrowserTargets } from "./targets.js";
import type { CheerioAPI } from "cheerio";

const scriptTypes = ["", "module", "text/javascript", "application/javascript"];

/** Transform author-written <style> and <script> blocks. Hash-based CSP would no longer match. */
export async function transformInline(
    $: CheerioAPI,
    targets: BrowserTargets,
    minify: boolean,
): Promise<void> {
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
                minify,
                targets: targets.css,
            }).code.toString();
        } catch (error) {
            console.warn(`Keeping an inline <style> unchanged: ${(error as Error).message}`);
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
                minify,
                target: targets.js,
                logLevel: "silent",
            });
            text = js.trimEnd();
        } catch (error) {
            const message = (error as { errors?: { text: string }[] }).errors?.[0]?.text;
            console.warn(`Keeping an inline <script> unchanged: ${message ?? error}`);
            continue;
        }
        if (!/<\/script/i.test(text)) tag.text(text);
    }
}
