import type { CheerioAPI } from "cheerio";

/** Prefetch discovered pages on hover or pointer-down. Unsupported browsers ignore the rule. */
export function speculate($: CheerioAPI, links: string[]): void {
    if (
        !links.length ||
        $('script[type="speculationrules" i], base[href]').length ||
        $('meta[http-equiv="Content-Security-Policy" i]').length
    )
        return;
    const rules = { prefetch: [{ urls: links, eagerness: "moderate" }] };
    $("head").append($('<script type="speculationrules">').text(JSON.stringify(rules)));
}
