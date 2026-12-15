import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const categories = ["performance", "accessibility", "best-practices", "seo"];
const minimum = 95;

async function audit(url: string, device: string) {
    const args = [
        url,
        "--quiet",
        "--no-enable-error-reporting",
        "--chrome-flags=--headless",
        "--output=json",
        "--output-path=stdout",
        `--only-categories=${categories.join(",")}`,
        device === "desktop" ? "--preset=desktop" : "--form-factor=mobile",
    ];
    try {
        const { stdout } = await run("lighthouse", args, {
            timeout: 120_000,
            maxBuffer: 32 * 1024 * 1024,
        });
        const report = JSON.parse(stdout);
        if (report?.runtimeError) throw new Error(report.runtimeError.message ?? "Audit failed");
        return categories.map((category) => {
            const score = report?.categories?.[category]?.score;
            if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1) {
                throw new Error(`Missing or invalid ${category} score`);
            }
            return { category, score };
        });
    } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") {
            throw new Error(
                "Lighthouse not found on PATH. Install it with `npm install -g lighthouse` and ensure Chrome is installed.",
            );
        }
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(`Lighthouse ${device} failed: ${detail}`, { cause: error });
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
