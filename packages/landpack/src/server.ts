import { once } from "node:events";
import { createServer } from "node:http";
import sirv from "sirv";

import type { Reload } from "./reload.js";

export async function serve(
    dir: string,
    port = 0,
    production = false,
    reload?: Reload,
): Promise<{ url: string; close: () => Promise<void> }> {
    const files = sirv(dir, { dev: true, etag: production, brotli: production, gzip: production });
    const server = createServer((req, res) => {
        if (!production && reload?.handle(dir, req, res)) return;
        if (production) {
            // sirv checks for substrings, so remove rejected encodings before lookup.
            const weights = new Map<string, number>();
            for (const token of (req.headers["accept-encoding"] ?? "").toLowerCase().split(",")) {
                const [name, q] = token.trim().split(/\s*;\s*q\s*=\s*/);
                if (name) weights.set(name, q === undefined ? 1 : Number(q));
            }
            const weight = (name: string) => weights.get(name) ?? weights.get("*") ?? 0;
            const br = weight("br");
            const gzip = weight("gzip");
            const identity = weights.get("identity") ?? 0;
            req.headers["accept-encoding"] =
                br > 0 && br >= Math.max(gzip, identity)
                    ? "br"
                    : gzip > 0 && gzip >= identity
                      ? "gzip"
                      : "identity";
            res.setHeader("Vary", "Accept-Encoding");
            // Landpack hashes are 12 hex digits; esbuild names module chunks with 8 base32 ones.
            const hashed = /^\/assets\/[\w.-]+\.(?:[a-f0-9]{12}|[A-Z2-7]{8})\.\w+(?:\?|$)/.test(
                req.url ?? "",
            );
            res.setHeader(
                "Cache-Control",
                hashed ? "public, max-age=31536000, immutable" : "no-cache",
            );
        }
        files(req, res);
    });
    server.listen(port, "127.0.0.1");
    try {
        await once(server, "listening");
    } catch (error) {
        if (!reload || (error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
    }
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("No listening address");
    return {
        url: `http://127.0.0.1:${addr.port}/`,
        close: () => {
            reload?.close();
            return server[Symbol.asyncDispose]();
        },
    };
}
