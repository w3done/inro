import postcss from "postcss";

import type { Sheet } from "./assets.js";
import type { CheerioAPI } from "cheerio";

// Keep the full sheet for interaction states, unobserved viewports, and no-JS clients.
export function critical(
    $: CheerioAPI,
    sheet: Sheet,
    ranges: { start: number; end: number }[],
): void {
    if (!ranges.length) return;
    const tree = postcss.parse(sheet.css);
    const inline = postcss.parse(sheet.inline);
    const keep: boolean[] = [];
    tree.walkRules((rule) => {
        const start = rule.source!.start!.offset;
        const end = rule.source!.end!.offset;
        keep.push(ranges.some((r) => r.start < end && r.end > start));
    });
    let index = 0;
    const remove: import("postcss").Rule[] = [];
    inline.walkRules((rule) => {
        if (!keep[index++]) remove.push(rule);
    });
    for (const rule of remove) rule.remove();
    const css = inline.toString();
    if (!css || Buffer.byteLength(css) > 8192 || css.length > sheet.css.length * 0.6) return;
    const link = $(`link[rel="stylesheet"][href="${sheet.href}"]`);
    const original = $.html(link);
    link.before($("<style>").text(css));
    link.attr({ media: "print", onload: "this.media='all';this.onload=null" });
    link.after(`<noscript>${original}</noscript>`);
}
