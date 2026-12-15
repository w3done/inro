# @webdone/landpack

Compile a Pug or HTML home page and its linked pages into a static site. Landpack bundles local JavaScript, TypeScript and CSS, optimizes images and writes deployable files to `dist/`. No configuration file or server runtime is required.

[Full guide and examples](https://github.com/w3done/landpack/blob/master/README.md) · [Deployment](https://github.com/w3done/landpack/blob/master/docs/deployment.md) · [Agent skill](https://github.com/w3done/landpack/blob/master/.agents/skills/landpack/SKILL.md)

## Start a site

Use Node.js 24+ and install the compiler in your site directory:

```sh
npm install -D @webdone/landpack
```

If you have a local archive instead, run `npm install -D ./webdone-landpack-1.0.0.tgz`. Only build trusted projects. Pug templates can run code on your machine.

Create `src/index.pug`:

```pug
doctype html
html(lang="en")
  head
    meta(charset="utf-8")
    meta(name="viewport" content="width=device-width, initial-scale=1")
    title Saturday walks
  body
    h1 Saturday walks
    p Meet at Town Hall Square at 10 am.
```

Prefer HTML? Write `src/index.html` instead. Landpack selects the first existing entry from `src/index.pug`, `src/index.html`, `index.pug`, `index.html`.

Start `npx landpack dev` and open the printed URL (normally `http://127.0.0.1:3001/`). Save a change to reload the page. Stop the watcher before making a production build:

```sh
npx landpack build
npx landpack analyze
npx landpack preview
```

Open <http://127.0.0.1:4173/>. Preview and analysis use the existing build; neither rebuilds the site. Upload the contents of `dist/`, not just `index.html`. The next successful build replaces that directory.

## Linked pages

Add `a(href="./contacts") Contact` to the Pug body. Create either `src/contacts.pug` or `src/contacts/index.pug`. Both produce `dist/contacts/index.html` by default. `npx landpack build --flat` produces `dist/contacts.html` instead; use `npx landpack dev --flat` to match. The home page stays at `index.html`.

Landpack follows local anchors recursively, including extensionless URLs, directory links and explicit `.html` or `.pug` links. Use paths relative to each source page. Query strings and fragments survive rewriting. Unlinked templates, downloads and remote destinations aren't entries. Don't define multiple sources for one route. [See routing examples](https://github.com/w3done/landpack/blob/master/README.md#add-a-page-by-linking-to-it).

## Add styles, scripts and images

Link files from the entry using relative URLs. For example, after creating the corresponding files, add these lines to the Pug `head`:

```pug
link(rel="stylesheet" href="./site.css")
script(type="module" src="./walk.ts")
```

Landpack follows CSS imports and URLs and bundles JS/TS imports. TypeScript transpilation does not replace type checking. Put files that need stable names in `public/` at the project root and reference them as `/filename`. Remote URLs stay external.

For local static JPEG and PNG images, use an ordinary `img` with descriptive `alt` text. Supply `sizes` to match your layout. Landpack can generate AVIF and WebP variants, preserve a fallback and reuse encodes in `.cache/landpack/`. Authored `picture` and `srcset` take precedence.

Install Chromium with `npx playwright install chromium --only-shell` for layout measurements, image prioritization and CSS coverage. Without a supported browser the build still works with fallback image widths. Measurements block page scripts and third-party requests; test interactive layouts separately.

## Options

| Command                         | Behavior                                                                                                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landpack build --fast`         | Skip browser measurements, not image encoding.                                                                                                                                           |
| `landpack build --no-cache`     | Bypass the responsive image cache without deleting it.                                                                                                                                   |
| `landpack build --compress`     | Write Brotli and gzip copies alongside originals (default). Use `--no-compress` to skip them. Configure compression negotiation on your host.                                            |
| `landpack build --offline`      | Generate and register `service.js` for offline visits. Use HTTPS or localhost. Removing the flag won't unregister a deployed worker.                                                     |
| `landpack build --subset-fonts` | Subset local WOFF2 fonts referenced by linked CSS. Requires `pyftsubset` from `fonttools[woff]`. Check licensing and avoid subsetting if dynamic text needs additional characters.       |
| `landpack analyze --lighthouse` | Run mobile and desktop audits against a temporary preview. Requires Chrome and Lighthouse on PATH, e.g. `npm install -D lighthouse`. Page scripts run and may contact external services. |
| `landpack analyze --budget`     | Run both audits and fail if performance, accessibility, best practices or SEO scores below 95 on either device.                                                                          |

## Node.js API

```js
import { build } from "@webdone/landpack";

const output = await build({ root: ".", offline: true });
console.log(output);
```

`build(options?: BuildOptions): Promise<string>` resolves to the absolute output directory. `root` defaults to the current directory. `cache` and `compress` default on. `fast`, `flat`, `offline`, `subsetFonts` and `dev` default off. `dev: true` runs one development build without starting a server.

## License

MIT. See [LICENSE](https://github.com/w3done/landpack/blob/master/packages/landpack/LICENSE).
