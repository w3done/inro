import { transform } from "esbuild";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import type { Assets } from "./assets.js";
import type { CheerioAPI } from "cheerio";

// Both functions run in the browser. Keep them independent of compiler state.
function register() {
    if (!("serviceWorker" in navigator)) return;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
        ?.saveData;
    if (saveData && !new URLSearchParams(location.search).has("offline")) return;
    // The shared script lives in assets/ even when the first visit is nested.
    // Capture its URL now: currentScript is null inside the load handler.
    const script = document.currentScript;
    if (!(script instanceof HTMLScriptElement)) return;
    const workerUrl = new URL("../service.js", script.src);
    addEventListener(
        "load",
        () => {
            navigator.serviceWorker
                .register(workerUrl)
                .catch((error) => console.warn("Offline cache unavailable", error));
        },
        { once: true },
    );
}

function worker(
    scope: ServiceWorkerGlobalScope,
    version: string,
    files: string[],
    variants: [string, string][],
) {
    const root = scope.registration.scope;
    const prefix = `inro:${root}:`;
    const name = prefix + version;
    const fallbacks = new Map(
        variants.map(([src, alt]) => [new URL(src, root).href, new URL(alt, root).href]),
    );
    const urls = new Set(files.map((file) => new URL(file, root).href));
    scope.addEventListener("install", (event) => {
        event.waitUntil(caches.open(name).then((cache) => cache.addAll([...urls])));
    });
    scope.addEventListener("activate", (event) => {
        event.waitUntil(
            caches
                .keys()
                .then((keys) =>
                    Promise.all(
                        keys
                            .filter((key) => key.startsWith(prefix) && key !== name)
                            .map((key) => caches.delete(key)),
                    ),
                ),
        );
    });
    scope.addEventListener("fetch", (event) => {
        const request = event.request;
        if (request.method !== "GET" || request.headers.has("range")) return;
        const url = new URL(request.url);
        url.search = "";
        url.hash = "";
        if (url.pathname.endsWith("/")) url.pathname += "index.html";
        const fallback = fallbacks.get(url.href);
        if (!urls.has(url.href) && !fallback) return;
        event.respondWith(
            (async () => {
                const cache = await caches.open(name);
                if (request.mode === "navigate" || fallback) {
                    try {
                        return await fetch(request);
                    } catch {
                        /* Offline: fall through to the cached document. */
                    }
                }
                return (await cache.match(fallback ?? url.href)) ?? fetch(request);
            })(),
        );
    });
}

export async function injectRegistration($: CheerioAPI, assets: Assets): Promise<void> {
    const { code } = await transform(`(${register.toString()})();`, { minify: true });
    const src = await assets.emit("offline.js", Buffer.from(code));
    $("body").append($("<script>").attr({ src, defer: "" }));
}

export async function writeWorker(dir: string, fallbacks: Map<string, string>): Promise<void> {
    const files = (await readdir(dir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile() && !/\.(map|br|gz)$/i.test(entry.name))
        .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
        .filter((file) => file !== "_headers")
        .sort();
    if (files.includes("service.js"))
        throw new Error("Cannot enable --offline with public/service.js");
    const hash = createHash("sha256").update(worker.toString());
    const urls = [];
    for (const file of files) {
        const url = file.split(sep).map(encodeURIComponent).join("/");
        hash.update(url).update(await readFile(join(dir, file)));
        if (!fallbacks.has(url)) urls.push(url);
    }
    const source = `(${worker.toString()})(self,${JSON.stringify(hash.digest("hex").slice(0, 16))},${JSON.stringify(urls)},${JSON.stringify([...fallbacks])});`;
    const { code } = await transform(source, { minify: true });
    await writeFile(join(dir, "service.js"), code);
}
