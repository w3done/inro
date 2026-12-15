import { importPeer, resolvePeer } from "./peer.js";

const categories = ["performance", "accessibility", "best-practices", "seo"];
const minimum = 95;

// Minimal shapes of the optional peer, so builds and type checks don't need it installed.
type Report = {
    runtimeError?: { message?: string };
    categories?: Record<string, { score?: unknown } | undefined>;
};
type Run = (url: string, flags: object, config?: object) => Promise<{ lhr?: Report } | undefined>;
type Chrome = { port: number; kill(): unknown };
type Modules = {
    run: Run;
    desktop: object;
    launch(options: { chromeFlags: string[] }): Promise<Chrome>;
};

let modules: Promise<Modules> | undefined;

async function load(): Promise<Modules> {
    const entry = resolvePeer("lighthouse");
    if (!entry) {
        throw new Error(
            "Lighthouse is not installed. Run `npm install -D lighthouse` in your project; Chrome is also required.",
        );
    }
    // chrome-launcher is a Lighthouse dependency, so resolve it from there.
    const launcher = resolvePeer("chrome-launcher", entry)!;
    const [lighthouse, chrome] = await Promise.all([
        importPeer<{ default: Run; desktopConfig: object }>(entry),
        importPeer<Pick<Modules, "launch">>(launcher),
    ]);
    return { run: lighthouse.default, desktop: lighthouse.desktopConfig, launch: chrome.launch };
}

/** Load Lighthouse once; fails with installation guidance when the peer is missing. */
export function prepareLighthouse(): Promise<Modules> {
    modules ??= load();
    return modules;
}

async function audit(url: string, device: string) {
    const { run, desktop, launch } = await prepareLighthouse();
    let chrome: Chrome;
    try {
        chrome = await launch({ chromeFlags: ["--headless"] });
    } catch (error) {
        if (
            error instanceof Error &&
            "code" in error &&
            error.code === "ERR_LAUNCHER_NOT_INSTALLED"
        ) {
            throw new Error(
                "Chrome not found for Lighthouse. Install Google Chrome or set CHROME_PATH.",
                { cause: error },
            );
        }
        throw error;
    }
    try {
        const flags = {
            port: chrome.port,
            output: "json",
            logLevel: "error",
            onlyCategories: categories,
        };
        const report = (await run(url, flags, device === "desktop" ? desktop : undefined))?.lhr;
        if (report?.runtimeError) throw new Error(report.runtimeError.message ?? "Audit failed");
        return categories.map((category) => {
            const score = report?.categories?.[category]?.score;
            if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) {
                throw new Error(`Missing or invalid ${category} score`);
            }
            return { category, score };
        });
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`Lighthouse ${device} failed: ${detail}`, { cause: error });
    } finally {
        await chrome.kill();
    }
}

export async function lighthouse(url: string, budget = false): Promise<void> {
    const failures: string[] = [];
    for (const device of ["mobile", "desktop"]) {
        const results = await audit(url, device);
        const scores = results.map(({ category, score }) => {
            const label = `${category} ${Number((score * 100).toPrecision(15))}`;
            if (score < minimum / 100) failures.push(`${device} ${label}`);
            return label;
        });
        console.log(`Lighthouse ${device}: ${scores.join(", ")}`);
    }
    if (budget && failures.length) {
        throw new Error(`Lighthouse budget failed (minimum ${minimum}): ${failures.join(", ")}`);
    }
}
