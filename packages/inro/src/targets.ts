import browserslist from "browserslist";
import { browserslistToTargets, type Targets } from "lightningcss";

export interface BrowserTargets {
    js: string[];
    css: Targets;
}

const aliases: Record<string, string> = {
    and_chr: "chrome",
    and_ff: "firefox",
    ie_mob: "ie",
    op_mob: "opera",
};
const engines = new Set(["chrome", "edge", "firefox", "ie", "ios", "opera", "safari"]);

export function browserTargets(root: string, dev: boolean): BrowserTargets | undefined {
    // The development watcher can rebuild after a config edit in the same process.
    browserslist.clearCaches();
    const options = {
        path: root,
        env: process.env.BROWSERSLIST_ENV || (dev ? "development" : "production"),
    };
    const queries = browserslist.loadConfig(options);
    if (!queries?.length) return;
    const browsers = browserslist(queries, options).map((browser) =>
        browser.replace(/^\w+/, (name) => aliases[name] ?? name),
    );
    // Lightning CSS selects the oldest version per browser, including the low end of ranges.
    const css = browserslistToTargets(browsers);
    const js: string[] = [];
    for (const [name, version] of Object.entries(css)) {
        const engine = name === "ios_saf" ? "ios" : name;
        if (engines.has(engine))
            js.push(`${engine}${version >> 16}.${(version >> 8) & 255}.${version & 255}`);
    }
    if (!js.length) throw new Error("Browserslist matched no supported JavaScript browser targets");
    return { js, css };
}

export const defaultTargets: BrowserTargets = {
    js: ["es2022"],
    css: { safari: 16 << 16, chrome: 110 << 16, firefox: 115 << 16 },
};
