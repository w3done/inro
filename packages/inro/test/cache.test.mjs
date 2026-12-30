import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";

import { build } from "../dist/index.js";
import { imageEncoder } from "../src/image-cache.ts";

async function project(t) {
    const root = await mkdtemp(join(tmpdir(), "inro-cache-"));
    t.after(() => rm(root, { force: true, recursive: true }));
    return { root, dir: join(root, ".cache", "inro") };
}

function image(background = "red") {
    return sharp({ create: { width: 64, height: 32, channels: 3, background } })
        .png()
        .toBuffer();
}

test("responsive cache persists by input bytes, format and width, and repairs corruption", async (t) => {
    const { dir } = await project(t);
    const input = await image();
    const stats = { hits: 0, misses: 0 };
    const encode = imageEncoder(input, dir, stats);
    const bytes = await encode(32, "webp");
    const [key] = await readdir(dir);
    const entry = join(dir, key);
    const damaged = await readFile(entry);
    damaged[damaged.length - 1] ^= 1;
    await writeFile(entry, damaged);
    assert.deepEqual(await encode(32, "webp"), bytes);
    assert.deepEqual(stats, { hits: 0, misses: 2 });
    assert.deepEqual(await imageEncoder(Buffer.from(input), dir, stats)(32, "webp"), bytes);
    await encode(32, "avif");
    await encode(64, "webp");
    await imageEncoder(await image("blue"), dir, stats)(32, "webp");
    assert.deepEqual(stats, { hits: 1, misses: 5 });
    assert.equal((await readdir(dir)).length, 4);
});

test("concurrent writers publish one intact cache entry", async (t) => {
    const { dir } = await project(t);
    const input = await image();
    const encode = imageEncoder(input, dir);
    const [first, second] = await Promise.all([encode(32, "webp"), encode(32, "webp")]);
    assert.deepEqual(first, second);
    assert.equal((await readdir(dir)).length, 1);
    const stats = { hits: 0, misses: 0 };
    assert.deepEqual(await imageEncoder(input, dir, stats)(32, "webp"), first);
    assert.deepEqual(stats, { hits: 1, misses: 0 });
});

test("cache access failures are optional, but encoding failures propagate", async (t) => {
    const { root, dir } = await project(t);
    await writeFile(join(root, ".cache"), "not a directory");
    const input = await image();
    const stats = { hits: 0, misses: 0 };
    const expected = await imageEncoder(input, undefined, stats)(32, "avif");
    assert.deepEqual(stats, { hits: 0, misses: 0 });
    assert.deepEqual(await imageEncoder(input, dir, stats)(32, "avif"), expected);
    assert.deepEqual(stats, { hits: 0, misses: 1 });
    await assert.rejects(imageEncoder(Buffer.from("invalid"), dir)(32, "avif"));
});

test("build caches originals and variants at the project root, never in dev or when disabled", async (t) => {
    const { root, dir } = await project(t);
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src/index.html"), '<img src="photo.png">');
    await writeFile(join(root, "src/photo.png"), await image());
    const options = { root, fast: true, compress: false };
    await build({ ...options, dev: true });
    assert.equal(existsSync(dir), false);
    await build({ ...options, cache: false });
    assert.equal(existsSync(dir), false);
    const expected = await readFile(join(root, "dist/index.html"));
    await build(options);
    assert.equal((await readdir(dir)).filter((name) => name !== "originals").length, 2);
    const originals = join(dir, "originals");
    const [key] = await readdir(originals);
    const entry = join(originals, key);
    const bytes = await readFile(entry);
    await writeFile(entry, "damaged");
    await build(options);
    assert.deepEqual(await readFile(entry), bytes);
    assert.deepEqual(await readFile(join(root, "dist/index.html")), expected);
    await writeFile(join(root, "src/photo.png"), await image("green"));
    await build(options);
    assert.equal((await readdir(originals)).length, 2);
    assert.notDeepEqual(await readFile(join(root, "dist/index.html")), expected);
});
