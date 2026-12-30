import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

interface CacheStats {
    hits: number;
    misses: number;
}

type Encoder = (width: number, format: "avif" | "webp") => Promise<Buffer>;

// Bind the checksum to the key too, so swapped entries can't silently change output.
function checksum(key: string, bytes: Buffer) {
    return createHash("sha256").update(key).update(bytes).digest();
}

export async function readCache(dir: string, key: string): Promise<Buffer | undefined> {
    const entry = await readFile(join(dir, key)).catch(() => undefined);
    if (!entry || entry.length < 32) return;
    const bytes = entry.subarray(32);
    if (entry.subarray(0, 32).equals(checksum(key, bytes))) return bytes;
}

export async function writeCache(dir: string, key: string, bytes: Buffer): Promise<void> {
    const temporary = join(dir, `${key}.${randomUUID()}.tmp`);
    try {
        await mkdir(dir, { recursive: true });
        await writeFile(temporary, Buffer.concat([checksum(key, bytes), bytes]), { flag: "wx" });
        await rename(temporary, join(dir, key));
    } catch {
        // Read-only projects and competing writers must not prevent a build.
        await rm(temporary, { force: true }).catch(() => {});
    }
}

export function imageEncoder(input: Buffer, dir?: string, stats?: CacheStats): Encoder {
    const digest = dir && createHash("sha256").update(input).digest("hex");
    return async (width, format) => {
        const resize = { width, withoutEnlargement: true };
        const encode = () => sharp(input).autoOrient().resize(resize).toFormat(format).toBuffer();
        if (!dir) return encode();

        const settings = { digest, versions: sharp.versions, autoOrient: true, resize, format };
        const key = createHash("sha256").update(JSON.stringify(settings)).digest("hex");
        return cachedImage(dir, key, encode, stats);
    };
}

export async function cachedImage(
    dir: string,
    key: string,
    encode: () => Promise<Buffer>,
    stats?: CacheStats,
): Promise<Buffer> {
    const entry = await readCache(dir, key);
    if (entry) {
        if (stats) stats.hits++;
        return entry;
    }

    if (stats) stats.misses++;
    const bytes = await encode();
    await writeCache(dir, key, bytes);
    return bytes;
}
