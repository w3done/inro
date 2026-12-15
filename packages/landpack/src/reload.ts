import { readFile, realpath } from "node:fs/promises";
import { join, sep } from "node:path";

import type { IncomingMessage, ServerResponse } from "node:http";

const endpoint = "/__landpack/reload";

export interface Reload {
    handle(dir: string, req: IncomingMessage, res: ServerResponse): boolean;
    notify(): void;
    close(): void;
}

async function readPage(dir: string, pathname: string) {
    const root = await realpath(dir);
    const name = decodeURIComponent(pathname);
    const file = await realpath(join(root, name, name.endsWith("/") ? "index.html" : ""));
    if (!file.startsWith(root + sep)) throw new Error("Outside dev server root");
    return readFile(file, "utf8");
}

export function liveReload(): Reload {
    const clients = new Set<ServerResponse>();
    let revision = 0;
    const send = (res: ServerResponse) => res.write(`data: ${revision}\n\n`);
    return {
        handle(dir, req, res) {
            if (req.method !== "GET") return false;
            const path = req.url?.split("?")[0];
            if (path === endpoint) {
                res.writeHead(200, {
                    "Content-Type": "text/event-stream",
                    "Cache-Control": "no-store",
                });
                clients.add(res);
                res.on("close", () => clients.delete(res));
                // Catch any rebuild between requesting HTML and opening the stream.
                send(res);
                return true;
            }
            if (!path || !(path.endsWith("/") || path.endsWith(".html") || path === "/index"))
                return false;
            const script = `<script>new EventSource(location.origin+'${endpoint}').onmessage=e=>{if(e.data!=='${revision}')location.reload()}</script>`;
            readPage(dir, path === "/index" ? "/index.html" : path).then(
                (html) => {
                    res.writeHead(200, {
                        "Content-Type": "text/html; charset=utf-8",
                        "Cache-Control": "no-store",
                    });
                    const end = html.lastIndexOf("</body>");
                    res.end(
                        end === -1 ? html + script : html.slice(0, end) + script + html.slice(end),
                    );
                },
                () => {
                    res.writeHead(404).end("Page not found");
                },
            );
            return true;
        },
        notify() {
            revision++;
            for (const client of clients) send(client);
        },
        close() {
            for (const client of clients) client.end();
        },
    };
}
