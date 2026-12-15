import type { CheerioAPI } from "cheerio";

// Font CSS services serve their font files from a second origin.
const fontHosts: Record<string, string> = {
    "https://fonts.googleapis.com": "https://fonts.gstatic.com",
    "https://fonts.bunny.net": "https://fonts.bunny.net",
    "https://use.typekit.net": "https://use.typekit.net",
};

function origin(url: string | undefined): string | undefined {
    if (!url || !/^(?:https?:)?\/\//i.test(url.trim())) return;
    try {
        return new URL(url.trim(), "https://localhost").origin;
    } catch {
        return;
    }
}

/** Open connections early to the few third-party origins that block rendering. */
export function preconnect($: CheerioAPI, limit = 3): void {
    const ranked = new Map<string, { rank: number; cors: boolean }>();
    const add = (url: string | undefined, rank: number, cors: boolean) => {
        const host = origin(url);
        if (!host) return;
        const key = `${host} ${cors}`;
        const current = ranked.get(key);
        if (!current || rank < current.rank) ranked.set(key, { rank, cors });
    };
    $('link[rel~="stylesheet" i][href]')
        .not("template *")
        .each((_, node) => {
            const href = $(node).attr("href");
            add(href, 0, $(node).is("[crossorigin]"));
            const fonts = fontHosts[origin(href) ?? ""];
            if (fonts) add(fonts, 1, true);
        });
    $('link[rel~="preload" i][href]')
        .not("template *")
        .each((_, node) => {
            const link = $(node);
            add(
                link.attr("href"),
                2,
                link.is("[crossorigin]") || /^font$/i.test(link.attr("as") ?? ""),
            );
        });
    $("script[src]")
        .not("template *")
        .each((_, node) => {
            const script = $(node);
            const blocking = !script.is("[async], [defer]") && script.attr("type") !== "module";
            add(
                script.attr("src"),
                blocking ? 2 : 4,
                script.is("[crossorigin]") || script.attr("type") === "module",
            );
        });
    $("img[src]")
        .not("template *, [loading]")
        .each((_, node) => {
            add($(node).attr("src"), 3, $(node).is("[crossorigin]"));
        });
    const existing = new Set(
        $('link[rel~="preconnect" i][href]')
            .toArray()
            .map((node) => origin($(node).attr("href"))),
    );
    const links = [...ranked]
        .filter(([key]) => !existing.has(key.split(" ")[0]))
        .sort(([, a], [, b]) => a.rank - b.rank)
        .slice(0, Math.max(0, limit - existing.size))
        .map(([key, { cors }]) =>
            $("<link>").attr({
                rel: "preconnect",
                href: key.split(" ")[0]!,
                ...(cors && { crossorigin: "" }),
            }),
        );
    if (!links.length) return;
    const charset = $("head meta[charset]").first();
    if (charset.length) charset.after(...links);
    else $("head").prepend(...links);
}
