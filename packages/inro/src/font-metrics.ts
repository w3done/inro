import { brotliDecompressSync, inflateSync } from "node:zlib";

export interface FontMetrics {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    lineGap: number;
    /** Advance of lowercase letters and space, weighted by English letter frequency. */
    averageWidth: number;
}

type Tables = Map<string, Buffer>;

// WOFF2 known-tag table; head, hhea and cmap are never transformed.
const known = [
    "cmap",
    "head",
    "hhea",
    "hmtx",
    "maxp",
    "name",
    "OS/2",
    "post",
    "cvt ",
    "fpgm",
    "glyf",
    "loca",
];

function base128(bytes: Buffer, offset: number): [number, number] {
    let value = 0;
    for (let i = 0; i < 5; i++) {
        const byte = bytes[offset + i]!;
        value = value * 128 + (byte & 0x7f);
        if (!(byte & 0x80)) return [value, offset + i + 1];
    }
    throw new Error("Invalid WOFF2 table length");
}

function woff2(bytes: Buffer): Tables {
    const count = bytes.readUInt16BE(12);
    let offset = 48;
    const entries: { tag: string; length: number; transformed: boolean }[] = [];
    for (let i = 0; i < count; i++) {
        const flags = bytes[offset++]!;
        let tag = known[flags & 0x3f] ?? "";
        if ((flags & 0x3f) === 63) {
            tag = bytes.toString("latin1", offset, offset + 4);
            offset += 4;
        }
        const version = flags >> 6;
        let length;
        [length, offset] = base128(bytes, offset);
        const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
        if (transformed) [length, offset] = base128(bytes, offset);
        entries.push({ tag, length, transformed });
    }
    const data = brotliDecompressSync(bytes.subarray(offset, offset + bytes.readUInt32BE(20)));
    const tables: Tables = new Map();
    let position = 0;
    for (const { tag, length, transformed } of entries) {
        // A transformed hmtx packs advances differently; don't guess widths from it.
        if (!(tag === "hmtx" && transformed))
            tables.set(tag, data.subarray(position, position + length));
        position += length;
    }
    return tables;
}

function woff(bytes: Buffer): Tables {
    const tables: Tables = new Map();
    for (let i = 0, count = bytes.readUInt16BE(12); i < count; i++) {
        const entry = 44 + i * 20;
        const offset = bytes.readUInt32BE(entry + 4);
        const compressed = bytes.readUInt32BE(entry + 8);
        const length = bytes.readUInt32BE(entry + 12);
        const data = bytes.subarray(offset, offset + compressed);
        tables.set(
            bytes.toString("latin1", entry, entry + 4),
            compressed < length ? inflateSync(data) : data,
        );
    }
    return tables;
}

function sfnt(bytes: Buffer): Tables {
    const tables: Tables = new Map();
    for (let i = 0, count = bytes.readUInt16BE(4); i < count; i++) {
        const entry = 12 + i * 16;
        const offset = bytes.readUInt32BE(entry + 8);
        tables.set(
            bytes.toString("latin1", entry, entry + 4),
            bytes.subarray(offset, offset + bytes.readUInt32BE(entry + 12)),
        );
    }
    return tables;
}

// Relative frequency of space and lowercase letters in English text.
const frequencies: Record<string, number> = {
    " ": 18,
    a: 8.2,
    b: 1.5,
    c: 2.8,
    d: 4.3,
    e: 12.7,
    f: 2.2,
    g: 2,
    h: 6.1,
    i: 7,
    j: 0.15,
    k: 0.77,
    l: 4,
    m: 2.4,
    n: 6.7,
    o: 7.5,
    p: 1.9,
    q: 0.095,
    r: 6,
    s: 6.3,
    t: 9.1,
    u: 2.8,
    v: 0.98,
    w: 2.4,
    x: 0.15,
    y: 2,
    z: 0.074,
};

function glyphs(cmap: Buffer): (code: number) => number {
    const count = cmap.readUInt16BE(2);
    let format4: Buffer | undefined;
    for (let i = 0; i < count; i++) {
        const table = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
        const format = table.readUInt16BE(0);
        if (format === 12) {
            return (code) => {
                for (let g = 0, groups = table.readUInt32BE(12); g < groups; g++) {
                    const start = table.readUInt32BE(16 + g * 12);
                    if (code >= start && code <= table.readUInt32BE(20 + g * 12))
                        return table.readUInt32BE(24 + g * 12) + code - start;
                }
                return 0;
            };
        }
        if (format === 4) format4 ??= table;
    }
    if (!format4) return () => 0;
    const table = format4;
    const segments = table.readUInt16BE(6) / 2;
    return (code) => {
        for (let s = 0; s < segments; s++) {
            if (code > table.readUInt16BE(14 + s * 2)) continue;
            const startAt = 16 + segments * 2 + s * 2;
            if (code < table.readUInt16BE(startAt)) return 0;
            const delta = table.readInt16BE(startAt + segments * 2);
            const rangeAt = startAt + segments * 4;
            const range = table.readUInt16BE(rangeAt);
            if (!range) return (code + delta) & 0xffff;
            const glyph = table.readUInt16BE(
                rangeAt + range + (code - table.readUInt16BE(startAt)) * 2,
            );
            return glyph ? (glyph + delta) & 0xffff : 0;
        }
        return 0;
    };
}

function averageWidth(tables: Tables, hhea: Buffer): number | undefined {
    const cmap = tables.get("cmap");
    const hmtx = tables.get("hmtx");
    if (!cmap || !hmtx) return;
    const metrics = hhea.readUInt16BE(34);
    const glyph = glyphs(cmap);
    let total = 0;
    let weight = 0;
    for (const [char, frequency] of Object.entries(frequencies)) {
        const id = glyph(char.codePointAt(0)!);
        if (!id) continue;
        total += hmtx.readUInt16BE(Math.min(id, metrics - 1) * 4) * frequency;
        weight += frequency;
    }
    return weight ? total / weight : undefined;
}

/** Read vertical metrics and average width from a WOFF2, WOFF, TrueType or OpenType font. */
export function fontMetrics(bytes: Buffer): FontMetrics | undefined {
    try {
        const signature = bytes.toString("latin1", 0, 4);
        const tables =
            signature === "wOF2"
                ? woff2(bytes)
                : signature === "wOFF"
                  ? woff(bytes)
                  : ["\0\x01\0\0", "OTTO", "true"].includes(signature)
                    ? sfnt(bytes)
                    : undefined;
        const head = tables?.get("head");
        const hhea = tables?.get("hhea");
        if (!head || !hhea) return;
        const width = averageWidth(tables!, hhea);
        if (!width) return;
        return {
            unitsPerEm: head.readUInt16BE(18),
            ascender: hhea.readInt16BE(4),
            descender: hhea.readInt16BE(6),
            lineGap: hhea.readInt16BE(8),
            averageWidth: width,
        };
    } catch {
        return;
    }
}

// Widely installed fonts, measured with fontMetrics() from their macOS copies.
export const localFallbacks: Record<"sans" | "serif" | "mono", { name: string } & FontMetrics> = {
    sans: {
        name: "Arial",
        unitsPerEm: 2048,
        ascender: 1854,
        descender: -434,
        lineGap: 67,
        averageWidth: 915.53,
    },
    serif: {
        name: "Times New Roman",
        unitsPerEm: 2048,
        ascender: 1825,
        descender: -443,
        lineGap: 87,
        averageWidth: 829.78,
    },
    mono: {
        name: "Courier New",
        unitsPerEm: 2048,
        ascender: 1705,
        descender: -615,
        lineGap: 0,
        averageWidth: 1229,
    },
};

/** Descriptors that make a local font occupy the web font's space while it loads. */
export function fallbackDescriptors(font: FontMetrics, local: FontMetrics): Record<string, string> {
    const scale = font.averageWidth / font.unitsPerEm / (local.averageWidth / local.unitsPerEm);
    const percent = (value: number) =>
        `${+((Math.abs(value) / font.unitsPerEm / scale) * 100).toFixed(2)}%`;
    return {
        "size-adjust": `${+(scale * 100).toFixed(2)}%`,
        "ascent-override": percent(font.ascender),
        "descent-override": percent(font.descender),
        "line-gap-override": percent(font.lineGap),
    };
}
