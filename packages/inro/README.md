# @webdone/inro

Inrō turns **an HTML or Pug home page**, its linked pages and their local assets into a directory you can upload to a static host. Write ordinary CSS, JavaScript or TypeScript. Inrō bundles the files, generates responsive images and, when a browser is available, checks how the page renders before choosing what to load first.

The result is a static site, not a server application or necessarily a single file. Visitors don't need Node.js. There is no required configuration file, client framework or routing layer.

[Quick start](#quick-start) · [Project layout](#how-inrō-finds-your-files) · [Pages](#add-a-page-by-linking-to-it) · [CLI](#command-reference) · [Optimization](#what-happens-during-a-build) · [Node API](#nodejs-api) · [Deployment](https://github.com/w3done/inro/blob/master/docs/deployment.md) · [Agent skill](https://github.com/w3done/inro/blob/master/.agents/skills/inro/SKILL.md)

[Migrating an existing site to Inrō](https://github.com/w3done/inro/blob/master/docs/migration.md)

## Requirements

| Need                             | Required?                                                         | Install                                                       |
| -------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------- |
| Node.js 24 or newer              | Yes                                                               | —                                                             |
| Chromium for layout measurements | No; builds fall back to default widths                            | `npx playwright install chromium --only-shell`                |
| Lighthouse and Chrome for audits | Only for `analyze --lighthouse/--budget`                          | `npm install -D lighthouse` (optional peer)                   |
| size-limit for file budgets      | Only for `analyze --size-budget`; adds a gzip column when present | `npm install -D size-limit @size-limit/file` (optional peers) |
| `pyftsubset` for font subsetting | Only for `build --subset-fonts`                                   | `python -m pip install 'fonttools[woff]'` in a venv           |

Only build projects you trust: Pug templates can execute code on your machine.

## Quick start

For a new Pug, TypeScript and CSS site, run:

```sh
npx @webdone/inro@latest create my-site
cd my-site
npm run dev
```

Omit `my-site` to choose a directory interactively, or use `.` in an empty directory. The wizard accepts existing Git metadata but refuses symlink targets and other existing files. It writes a responsive page in `src/index.pug`, a shared layout, components, styles, a module script, strict TypeScript settings and package scripts. Run `npm run check-types` separately from `npm run build`.

The starter includes a web manifest and ready-to-use icons. Replace `public/favicon.svg` and run `npm run icons` to refresh the ICO, Apple touch icon and 192/512 px PNGs. Edit `public/manifest.webmanifest` for site identity and `block metadata` in `src/index.pug` for page and social metadata. Set `page.url` and `page.image` to absolute HTTP(S) URLs to include a canonical link and preview image.

Use Space to toggle options and Enter to confirm. Oxlint, Oxfmt, EditorConfig and agent files (`AGENTS.md`, the Inrō skill and Chrome's [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) skill) are selected by default. Lighthouse (requires Chrome) and a 50 kB gzip budget are opt-in. Run the generated `audit` or `size-budget` script after building.

`--yes` accepts defaults without prompts (required without a terminal), including `my-site` if omitted, Git initialization outside an existing worktree and dependency installation. Use `--no-git` or `--no-install` to skip either step. For example, `npx @webdone/inro@latest create landing --yes --no-install --no-git` writes files only. If setup fails, keep the files and retry the failed command rather than running `create` again.

Use a trusted directory. Inrō detects npm, pnpm, Yarn or Bun. For a declared workspace member, it prefers the root package manager and installs from the root, which can change the shared lockfile and run workspace scripts. It does not edit workspace membership. If membership or manager selection is unclear, check the root configuration and install manually.

### Start from existing files

Install the compiler in your site directory:

```sh
npm install -D @webdone/inro
```

Start with these three files. No separate Pug, TypeScript or CSS build step is needed.

**`src/index.html`**

```html
<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Saturday walks</title>
        <link rel="stylesheet" href="./site.css" />
        <script type="module" src="./walk.ts"></script>
    </head>
    <body>
        <h1>Saturday walks</h1>
        <button type="button">Where do we meet?</button>
        <p hidden>Meet at Town Hall Square at 10 am.</p>
    </body>
</html>
```

**`src/site.css`**

```css
body {
    max-width: 42rem;
    margin: 10vh auto;
    padding: 1rem;
    font:
        1.2rem/1.5 system-ui,
        sans-serif;
}
```

**`src/walk.ts`**

```ts
const details = document.querySelector<HTMLParagraphElement>("p")!;
document.querySelector("button")!.addEventListener("click", () => {
    details.hidden = !details.hidden;
});
```

Run `npx inro dev` and open the printed URL (normally <http://127.0.0.1:3001/>). Click the button, then edit the meeting time and save: the page reloads after each successful build. Stop the watcher before producing a release, because development and production share the same output directory.

```sh
npx inro build     # write production output to dist/
npx inro analyze   # list file sizes and check the static layout
npx inro preview   # serve dist/ at http://127.0.0.1:4173/
```

The production page is `dist/index.html`. Deploy **the contents of `dist/`**, including `assets/`, not just the HTML. A successful build replaces that directory.

### Recommended scripts and ignores

```json
{
    "scripts": {
        "dev": "inro dev",
        "build": "inro build",
        "preview": "inro preview",
        "analyze": "inro analyze"
    }
}
```

Keep source files outside `dist/` and add generated paths to `.gitignore`:

```gitignore
dist/
.cache/inro/
.inro-*/
```

## How Inrō finds your files

Run the CLI in the site directory. Inrō selects the **first existing** home page, in this order:

1. `src/index.pug`
2. `src/index.html`
3. `index.pug`
4. `index.html`

A Pug file shadows an HTML file in the same position. To try Pug, replace the example HTML with `src/index.pug`. Both versions use the same CSS and TypeScript:

```pug
doctype html
html(lang="en")
  head
    meta(charset="utf-8")
    meta(name="viewport" content="width=device-width, initial-scale=1")
    title Saturday walks
    link(rel="stylesheet" href="./site.css")
    script(type="module" src="./walk.ts")
  body
    h1 Saturday walks
    button(type="button") Where do we meet?
    p(hidden) Meet at Town Hall Square at 10 am.
```

A typical project looks like this:

```text
my-site/
├── package.json
├── public/              copied verbatim to dist/
│   ├── favicon.ico      → /favicon.ico
│   └── map.pdf          → /map.pdf
└── src/
    ├── index.pug        home page
    ├── contacts.pug     linked page → /contacts/
    ├── parts/header.pug Pug partial
    ├── site.css
    ├── walk.ts
    └── photos/river.jpg
```

| If you need…                              | Put it here                                            | Reference it as                     |
| ----------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| A stylesheet, module or photo to optimize | Under the entry directory, e.g. `src/photos/river.jpg` | `./photos/river.jpg` from the entry |
| A Pug partial                             | Alongside the template or in a subdirectory            | `include parts/header.pug`          |
| A stable URL for an icon, manifest or PDF | Project-level `public/`, e.g. `public/map.pdf`         | `/map.pdf`, not `/public/map.pdf`   |
| A third-party resource                    | Its original host                                      | A full URL; it stays external       |

Use normal JS imports, CSS `@import` and `url()` references. Keep URLs in the rendered markup relative to each source page, even when the markup comes from an included partial. Inrō copies `public/` verbatim. Don't put secrets there or use it for generated paths like `index.html` or `service.js`.

## Choose browser targets

By default, Inrō targets ES2022 for scripts and Safari 16, Chrome 110 and Firefox 115 for CSS. To change both, add a `.browserslistrc` at your project root, for example:

```text
baseline widely available
```

Alternatively, set `"browserslist": ["baseline widely available"]` in `package.json`. Browserslist searches from the project root (`build({ root })` for the API) up through parent directories. `inro dev` uses `development` and `inro build` uses `production` unless `BROWSERSLIST_ENV` selects another section.

Targets affect linked CSS, classic and module scripts, and eligible inline blocks. Each compiler supports a different set of browsers. A query with no supported JavaScript browser fails the build. Inrō doesn't add runtime polyfills, convert modules to classic scripts or rewrite files in `public/`.

## Configure Pug plugins

Place an optional `pug.config.ts` beside the site's `package.json`. Export a Pug options object. For example, this plugin replaces a placeholder before Pug tokenizes the template.

```ts
export default {
    plugins: [
        {
            preLex(source: string) {
                return source.replaceAll("__SITE_NAME__", "WebDone");
            },
        },
    ],
};
```

You can also import plugin objects from your project's dependencies or call plugin factories in the config. Inrō passes the options to every Pug page, including linked pages, before discovering links. HTML-only sites skip config loading. Inrō controls `filename`, `basedir`, `require` and `cache`.

Use one config per project root (`build({ root })` for the API). Node loads `.ts`, `.mts`, `.cts`, `.js`, `.mjs` or `.cjs` using its native module rules. Use erasable TypeScript syntax and explicit extensions for relative imports. CommonJS configs can use `module.exports`. Only load trusted configs and plugins. The dev server picks up edits to the config itself. Restart it after editing an imported plugin module because Node caches imports.

## Load data in Pug

Pug templates can use Node’s `require` at build time for built-ins and project dependencies. Relative paths resolve from the page being rendered, even inside layouts and includes. Use `basedir` for paths shared across pages. Node caches required modules, so use `require('node:fs').readFileSync(...)` for data that changes during development.

```pug
- const { readFileSync } = require('node:fs')
- const site = JSON.parse(readFileSync(basedir + '/../public/manifest.webmanifest', 'utf8'))
title= site.name
```

## Generate social cards

In a Pug page, set the compiler-provided `page.social` object and provide an absolute HTTP(S) canonical link or `og:url`. In older layouts replace `const page = { ... }` with `Object.assign(page, { ... })` so the layout uses the same object. Leave `page.social` unset to keep authored tags and static images.

```pug
block metadata
  - page.url = 'https://example.com/news/'
  - page.social = { title: 'News', image: '/assets/news.png', alt: 'News from Riga' }
```

Create `src/layouts/social.pug` (or `layouts/social.pug` beside a root entry). Use inline CSS and `socialAsset(path)` for local images and fonts relative to the source root. The template receives `page` and `social`. Scripts and network resources are blocked.

```pug
doctype html
html
  head
    style.
      body { margin: 0; display: flex; align-items: center; height: 630px }
      h1 { flex: 1; text-align: center; font: bold 80px sans-serif }
      img { width: 540px; height: 540px; object-fit: contain }
  body
    h1= social.title
    img(src=socialAsset(social.image))
```

Inrō renders a 1200 × 630 PNG under `/assets/`, replaces Open Graph image and Twitter card/image tags, and uses `social.alt` when supplied. Check the layout visually. Scroll overflow fails the build. Uncached cards need Chromium even in dev and with `--fast`. Rendered markup and embedded asset bytes determine cache reuse. Use `--no-cache` after changing the browser or system fonts.

## Add a page by linking to it

Add `<a href="./contacts">Contact us</a>` to the home page. Create **either** `src/contacts.pug` **or** `src/contacts/index.pug`. No route list is needed. HTML sources work the same way. Inrō follows local anchors in rendered markup recursively, so the contacts page can link to another page or back home. Cycles are fine. Unlinked templates are not published as separate pages.

| Source (choose one per route)                | Default output          | `--flat` output   |
| -------------------------------------------- | ----------------------- | ----------------- |
| `index.pug`                                  | `index.html`            | `index.html`      |
| `contacts.pug` or `contacts/index.pug`       | `contacts/index.html`   | `contacts.html`   |
| `guide/team.html` or `guide/team/index.html` | `guide/team/index.html` | `guide/team.html` |

`./contacts`, `./contacts/`, `./contacts.html` and `./contacts.pug` all select the contacts route. Links are rewritten to the output layout: `/contacts?ref=nav#mail` becomes `/contacts/?ref=nav#mail` by default or `/contacts.html?ref=nav#mail` in flat mode. Directory URLs require a host that serves `index.html` inside directories. Use `npx inro dev --flat` and `npx inro build --flat` for explicit HTML URLs. Flat mode preserves parent folders.

Write relative links from the **source** page, not from its eventual output directory. In `src/contacts/index.pug`, link back with `../index.pug`; in `src/contacts.pug`, use `./index.pug`. A leading `/` starts at the site root and remains root-relative, so prefer relative links for subdirectory hosting. Conflicting sources for the same route fail the entire build without replacing the last working site.

What does **not** create a page:

- External URLs, fragment-only links and downloads. Use `public/` for downloadable files.
- Links that match no source file.
- Links created only by client JavaScript.
- Any link in a document with `<base href>`: it changes URL resolution and disables source link discovery for that document. Avoid it.

Each discovered page gets its own layout measurements and shares fingerprinted assets and the optional offline worker. `analyze` follows the built links; Lighthouse and its budget apply to each reachable compiled page.

## Command reference

Use `npx inro` for the interactive picker, or specify a command in scripts and CI. `npx inro --version` prints the installed version. Each command accepts `--help`. There is no `--root` flag: run the CLI in the site directory, or use the [Node.js API](#nodejs-api).

| Command                   | When to use it                                                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `inro create [directory]` | Scaffold a new site. Use `--yes` for defaults, `--no-install` to skip dependencies and `--no-git` to skip Git.                   |
| `inro dev`                | Watch sources, build with source maps and reload after successful edits. Starts on `127.0.0.1:3001` or prints another free port. |
| `inro build`              | Create production output in `dist/`. Keeps the previous working build on compilation errors.                                     |
| `inro preview`            | Serve the existing output at `127.0.0.1:4173` with compression and caching headers. Does not rebuild.                            |
| `inro analyze`            | Inspect the existing output, list file sizes and Brotli estimates, and check the static layout when possible. Does not rebuild.  |

### Build options

| Flag                           | Default  | Effect                                                                                                                                                   |
| ------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--flat`                       | Off      | Emit linked pages as `name.html` instead of `name/index.html`. Also available on `dev`.                                                                  |
| `--fast`                       | Off      | Skip browser measurements. Still minifies, encodes images and compresses output.                                                                         |
| `--offline`                    | Off      | Generate `service.js` and register it after page load. Requires HTTPS or localhost.                                                                      |
| `--subset-fonts`               | Off      | Use `pyftsubset` to trim local WOFF2 fonts referenced by linked CSS. Check licensing and dynamic content first.                                          |
| `--font-fallbacks`             | Off      | Add metric-adjusted local fallback faces for local web fonts to reduce layout shift while they load.                                                     |
| `--sitemap <url>`              | Off      | Write `sitemap.xml` using the public base URL, including any deployment subpath.                                                                         |
| `--headers`                    | Off      | Write a `_headers` file that caches `assets/*` for a year on Netlify or Cloudflare Pages, appending `public/_headers` if present. Assumes a root deploy. |
| `--markdown`                   | Off      | Write sibling Markdown (`.md`) files for built pages from semantic HTML (and add `/*.md` `Content-Type` when combined with `--headers`).                 |
| `--no-cache`                   | Cache on | Bypass reads and writes to image, social card and layout caches without deleting existing entries.                                                       |
| `--compress` / `--no-compress` | On       | Write or omit `.br` and `.gz` copies of text files. Original files remain available.                                                                     |

Run `npx inro build --sitemap https://example.com/docs/` or call `build({ sitemap: "https://example.com/docs/" })` to generate `dist/sitemap.xml`. The base must be an HTTP(S) URL without credentials, query or fragment. This option only sets the sitemap base. It does not rewrite root-relative links.

Inrō lists each built page once using its output path, including `--flat` when enabled. With `--flat`, a page emitted as `blog/post.html` can declare the equivalent extensionless canonical URL (such as `https://example.com/docs/blog/post` under the base above). Inrō lists that URL and leaves the output file and internal links unchanged. Without a canonical, the sitemap keeps `.html`. It skips pages with a robots meta directive of `noindex` or `none` and canonical aliases pointing elsewhere. With no eligible pages it warns and omits the file. A conflicting `public/sitemap.xml` fails the build. For sites exceeding the [single sitemap limits](https://www.sitemaps.org/protocol.html), supply your own sitemap index in `public/` and omit the flag.

Options can be combined. For example, `npx inro build --offline --no-compress` suits an offline-capable site behind a CDN that compresses responses itself. Removing `--offline` later does not unregister a worker already installed on visitors' devices; see [offline behavior](https://github.com/w3done/inro/blob/master/docs/deployment.md#offline-behavior).

`dev` skips responsive encoding, browser measurements, precompression and offline injection. Test these features with a production build.

### Analyze options

| Flag            | Effect                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `--lighthouse`  | Run Lighthouse on mobile and desktop against a temporary local preview. Print category scores in the terminal.            |
| `--budget`      | Run both audits and fail if any score is below 95 for performance, accessibility, best practices or SEO.                  |
| `--size-budget` | Measure files with size-limit and fail if any check in the size-limit config exceeds its `limit`. Doesn't need a browser. |

Lighthouse is an optional peer dependency and needs Chrome. Install it in your project with `npm install -D lighthouse`, then run `npx inro analyze --lighthouse`. A global Lighthouse CLI isn't used. Without the package, `analyze` stops before auditing and prints the install command. Set `CHROME_PATH` if Chrome isn't found. No separate preview process is needed. Unlike static build measurements, Lighthouse **runs page scripts and may contact external services**. Use trusted pages only. See [running audits and diagnosing failures](https://github.com/w3done/inro/blob/master/docs/deployment.md#performance-checks).

File budgets use [size-limit](https://github.com/ai/size-limit) as optional peers: `npm install -D size-limit @size-limit/file`. Configure checks in `.size-limit.json` or the `size-limit` field of `package.json`, with paths relative to the project. Fingerprinted names need globs:

```json
[
    { "name": "Scripts", "path": "dist/assets/*.js", "limit": "20 kB" },
    { "name": "Home page", "path": ["dist/index.html", "dist/assets/*.css"], "limit": "30 kB" }
]
```

Sizes are Brotli by default; set `"gzip": true` or `"brotli": false` per check. A check whose paths match no files fails. JavaScript configs and time limits aren't supported. Without the packages, `--size-budget` stops before measuring and prints the install command. When the packages are installed, the size table also gets a `gzip` column.

### Use in CI

A minimal job installs dependencies and a browser, builds, then enforces the audit budget. It assumes `lighthouse`, `size-limit` and `@size-limit/file` are dev dependencies, a size-limit config exists and Chrome is on the runner (GitHub's `ubuntu-latest` includes it):

```sh
npm ci
npx playwright install chromium --only-shell
npx inro build
npx inro analyze --budget --size-budget
```

Skip the Playwright step (or pass `--fast`) when layout measurements aren't needed; builds without generated social cards still succeed without a browser.

## What happens during a build

[Everything Inrō optimizes](https://github.com/w3done/inro/blob/master/docs/optimizations.md) lists each change with examples and background reading. In short:

**Scripts and styles.** esbuild bundles local scripts for modern browsers. Module scripts from all pages share chunks and get `modulepreload` hints; author inline scripts and styles are minified unless the page has a CSP `<meta>`. It transpiles TypeScript but does not type-check your application; run `tsc --noEmit` separately if you need that. `process.env.NODE_ENV` is replaced with `"development"` or `"production"`. Lightning CSS bundles linked stylesheets and rewrites asset references. Eligible small styles share an 8 KiB inline budget. Local JPEG and PNG backgrounds get AVIF and WebP `image-set()` candidates. `@font-face` rules without `font-display` produce a warning. Inrō minifies the HTML and gives emitted assets content-based filenames.

**Images.** For a local, non-animated JPEG or PNG in an ordinary `img`, Inrō can add dimensions and generate AVIF and WebP sources with a fallback. It preserves authored `picture` and `srcset` choices. Give the browser an accurate `sizes` hint when the image doesn't fill the viewport:

```html
<img
    src="./photos/river.jpg"
    alt="Rowboats beside the river pier"
    sizes="(min-width: 960px) 480px, 90vw"
/>
```

Here the image should actually occupy 480 CSS pixels on wide screens and 90% of the viewport on smaller ones. `sizes` describes the layout; it doesn't set the rendered width. Inrō never enlarges a source to invent detail. If the build warns that the source is too small, supply a larger original or reduce its displayed width.

**Browser measurements.** With Chromium available, Inrō samples mobile and desktop layouts without running page scripts or loading third-party requests. It uses those measurements to choose image widths, prioritize a likely Largest Contentful Paint (LCP) image or preload a CSS background LCP, defer offscreen images, iframes and sized videos, deprioritize hidden images and sometimes preload a font. For a single eligible large stylesheet, it may inline observed rules while keeping the full sheet for later interactions. CSS coverage is not an exact measurement of what's above the fold.

Install a known browser with `npx playwright install chromium --only-shell`; on a bare Linux CI host add `--with-deps` to install its system libraries. Without a browser, the compiler still builds using fallback image widths and warns once with Playwright's reason. Check layouts that change after JavaScript runs in a real browser.

**Pages and origins.** Linked pages get speculation rules that prefetch them on hover. Up to three `preconnect` hints open connections to render-blocking third-party origins. Neither needs a browser.

**Repeat builds.** Inrō renders every linked page to pick up changes in templates, data and navigation. It reuses optimized JPEG and PNG originals, responsive variants and social cards from `.cache/inro/`. Image keys include the input bytes, encoder versions and settings.

Inrō also reuses Chromium measurements and CSS coverage when the page path, rendered HTML and local stylesheets, fonts and images requested during measurement still match. The key includes the platform, architecture and Playwright version. A failed browser launch never populates this cache. Use `--no-cache` to remeasure after changing system fonts or a system browser.

In CI, restore `.cache/inro/` before the build and save it after a successful run. Deploy only the fresh `dist/`. The summary reports image variant and page layout hits separately. The HTML size excludes linked assets.

**Failures.** A compilation error leaves the previous `dist/` in place, so a broken edit never replaces a working site.

## Node.js API

For a build script, import the ESM package rather than spawning the CLI:

```js
import { build } from "@webdone/inro";

const output = await build({ root: "./site", offline: true });
console.log(`Upload the contents of ${output}`);
```

`build(options?: BuildOptions): Promise<string>` resolves to the absolute output directory and rejects on build errors.

| Option          | Default           | CLI equivalent     |
| --------------- | ----------------- | ------------------ |
| `root`          | Current directory | Run in that dir    |
| `cache`         | `true`            | `--no-cache`       |
| `compress`      | `true`            | `--no-compress`    |
| `fast`          | `false`           | `--fast`           |
| `flat`          | `false`           | `--flat`           |
| `offline`       | `false`           | `--offline`        |
| `subsetFonts`   | `false`           | `--subset-fonts`   |
| `fontFallbacks` | `false`           | `--font-fallbacks` |
| `sitemap`       | Unset             | `--sitemap <url>`  |
| `headers`       | `false`           | `--headers`        |
| `markdown`      | `false`           | `--markdown`       |
| `dev`           | `false`           | —                  |

`dev: true` performs one development build; it does not start a watcher or server.

## Troubleshooting

| Symptom                                  | Check                                                                                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The wrong page is built                  | Working directory and [entry precedence](#how-inrō-finds-your-files). A Pug file shadows HTML.                                                                                |
| A linked page is missing                 | The link is in rendered markup, relative to the source page, and matches exactly one source.                                                                                  |
| Images get only fallback widths          | The reason in the `Chromium unavailable` warning. Chromium is installed (`npx playwright install chromium --only-shell`, plus `--with-deps` on Linux CI) and `--fast` is off. |
| Production features are missing in `dev` | Expected: run `inro build` and `inro preview`.                                                                                                                                |
| Nested URLs 404 on the host              | The host doesn't serve directory indexes; rebuild with `--flat`.                                                                                                              |

More fixes, cache headers and hosting notes are in the [deployment guide](https://github.com/w3done/inro/blob/master/docs/deployment.md#troubleshooting).

## More

- [Deployment and troubleshooting](https://github.com/w3done/inro/blob/master/docs/deployment.md): static hosting, cache headers, offline updates, fonts and audits.
- [Agent skill](https://github.com/w3done/inro/blob/master/.agents/skills/inro/SKILL.md): copy the `inro` directory into a site's `.agents/skills/` for agents that support this format.
- [Changelog](https://github.com/w3done/inro/blob/master/packages/inro/CHANGELOG.md)

## License

MIT. See [LICENSE](https://github.com/w3done/inro/blob/master/packages/inro/LICENSE).
