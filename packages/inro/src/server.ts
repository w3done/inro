import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, sep } from "node:path";
import sirv from "sirv";

import type { Reload } from "./reload.js";

function prefersMarkdown(acceptHeader: string | undefined): boolean {
    if (!acceptHeader) return false;
    let markdownQ = 0;
    let htmlQ = 0;
    for (const part of acceptHeader.split(",")) {
        const [rawType, ...params] = part.split(";");
        const type = rawType?.trim().toLowerCase();
        if (type !== "text/markdown" && type !== "text/html") continue;
        let q = 1;
        for (const param of params) {
            const [key, value] = param.split("=").map((s) => s.trim().toLowerCase());
            if (key === "q" && value !== undefined) {
                const parsed = Number(value);
                if (!Number.isNaN(parsed)) q = Math.max(0, Math.min(1, parsed));
            }
        }
        if (type === "text/markdown") markdownQ = Math.max(markdownQ, q);
        else htmlQ = Math.max(htmlQ, q);
    }
    return markdownQ > 0 && markdownQ >= htmlQ;
}

function findMarkdown(dir: string, reqUrl: string | undefined): string | undefined {
    const rawPath = (reqUrl ?? "/").split("?")[0] ?? "/";
    let pathname: string;
    try {
        pathname = decodeURIComponent(rawPath);
    } catch {
        return undefined;
    }
    if (pathname.includes("\0")) return undefined;
    const trimmed = pathname.replace(/^\/+/, "");
    const candidates =
        trimmed === ""
            ? ["index.md"]
            : trimmed.endsWith("/")
              ? [`${trimmed}index.md`]
              : /\.html$/i.test(trimmed)
                ? [trimmed.replace(/\.html$/i, ".md")]
                : /\.[a-z0-9]+$/i.test(trimmed)
                  ? []
                  : [`${trimmed}.md`, `${trimmed}/index.md`];
    const base = resolve(dir);
    for (const rel of candidates) {
        const full = resolve(base, rel);
        if (full !== base && !full.startsWith(base + sep)) continue;
        if (existsSync(full)) return full;
    }
    return undefined;
}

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
            const markdown =
                req.method === "GET" || req.method === "HEAD"
                    ? findMarkdown(dir, req.url)
                    : undefined;
            if (markdown && prefersMarkdown(req.headers.accept)) {
                res.setHeader("Content-Type", "text/markdown; charset=utf-8");
                res.setHeader("Vary", "Accept-Encoding, Accept");
                res.setHeader("Cache-Control", "no-cache");
                if (req.method === "HEAD") {
                    res.writeHead(200).end();
                    return;
                }
                readFile(markdown).then(
                    (body) => {
                        res.writeHead(200).end(body);
                    },
                    () => {
                        res.writeHead(404).end();
                    },
                );
                return;
            }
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
            res.setHeader("Vary", markdown ? "Accept-Encoding, Accept" : "Accept-Encoding");
            // Inrō hashes are 12 hex digits; esbuild names module chunks with 8 base32 ones.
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
