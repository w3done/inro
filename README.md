# Landpack

Landpack turns **an HTML or Pug home page**, its linked pages and their local assets into a directory you can upload to a static host. Write ordinary CSS, JavaScript or TypeScript. Landpack bundles the files, generates responsive images and, when a browser is available, checks how the page renders before choosing what to load first.

The result is a static site, not a server application or necessarily a single file. Visitors don't need Node.js. There is no required configuration file, client framework or routing layer.

[Quick start](#quick-start) · [CLI](#command-reference) · [Optimization](#what-happens-during-a-build) · [Deployment](docs/deployment.md) · [Node API](#nodejs-api) · [Contributing](docs/contributing.md) · [Agent skill](.agents/skills/landpack/SKILL.md)

## Quick start

Use **Node.js 24 or newer**. Choose the demo if you have this repository, or install the compiler in your own site. Only build projects you trust: Pug templates can execute code on your machine.

### Try the Riga demo

From the repository root:

```sh
npm ci
npx playwright install chromium --only-shell
npm run build
npm run preview
```

Open <http://127.0.0.1:4173/>. Visit a stop, wait for the offline indicator, switch the browser offline and reload. The [demo](apps/demo/README.md) builds into `apps/demo/dist/`. Stop the preview with Ctrl+C. Use `npm run dev` to edit the site with live reload.

### Build your own page

In a project with registry access to the package, run:

```sh
npm install -D @webdone/landpack
```

**Working from source instead?** Run `npm ci` and `npm pack -w @webdone/landpack` at the repository root. In your site directory, install the resulting archive with `npm install -D /path/to/webdone-landpack-1.0.0.tgz`. This works before the first npm publication.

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

Run `npx landpack dev` and open the printed URL. Click the button, then edit the meeting time and save. Stop the watcher before producing a release: development and production share the same output directory.

```sh
npx landpack build
npx landpack analyze
npx landpack preview
```

The production page is `dist/index.html`. Deploy **the contents of `dist/`**, including `assets/`, not just the HTML. A successful build replaces that directory. Keep source files elsewhere and ignore `dist/`, `.cache/landpack/` and `.landpack-*/` in Git.

## How Landpack finds your files

Run the CLI in the site directory. Landpack selects the **first existing** home page, in this order:

1. `src/index.pug`
2. `src/index.html`
3. `index.pug`
4. `index.html`

To try Pug, replace the example HTML with `src/index.pug`. Both versions use the same CSS and TypeScript:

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

| If you need…                              | Put it here                                            | Reference it as                     |
| ----------------------------------------- | ------------------------------------------------------ | ----------------------------------- |
| A stylesheet, module or photo to optimize | Under the entry directory, e.g. `src/photos/river.jpg` | `./photos/river.jpg` from the entry |
| A Pug partial                             | Alongside the template or in a subdirectory            | `include parts/header.pug`          |
| A stable URL for an icon, manifest or PDF | Project-level `public/`, e.g. `public/map.pdf`         | `/map.pdf`, not `/public/map.pdf`   |
| A third-party resource                    | Its original host                                      | A full URL; it stays external       |

Use normal JS imports, CSS `@import` and `url()` references. Keep URLs in the rendered markup relative to each source page, even when the markup comes from an included partial. Landpack copies `public/` verbatim. Don't put secrets there or use it for generated paths like `index.html` or `service.js`.

## Add a page by linking to it

Add `<a href="./contacts">Contact us</a>` to the home page. Create **either** `src/contacts.pug` **or** `src/contacts/index.pug`. No route list is needed. HTML sources work the same way. Landpack follows local anchors in rendered markup recursively, so the contacts page can link to another page or back home. Cycles are fine. Unlinked templates are not published as separate pages.

| Source (choose one per route)                | Default output          | `--flat` output   |
| -------------------------------------------- | ----------------------- | ----------------- |
| `index.pug`                                  | `index.html`            | `index.html`      |
| `contacts.pug` or `contacts/index.pug`       | `contacts/index.html`   | `contacts.html`   |
| `guide/team.html` or `guide/team/index.html` | `guide/team/index.html` | `guide/team.html` |

`./contacts`, `./contacts/`, `./contacts.html` and `./contacts.pug` all select the contacts route. Links are rewritten to the output layout: `/contacts?ref=nav#mail` becomes `/contacts/?ref=nav#mail` by default or `/contacts.html?ref=nav#mail` in flat mode. Directory URLs require a host that serves `index.html` inside directories. Use `npx landpack dev --flat` and `npx landpack build --flat` for explicit HTML URLs. Flat mode preserves parent folders.

Write relative links from the **source** page, not from its eventual output directory. In `src/contacts/index.pug`, link back with `../index.pug`; in `src/contacts.pug`, use `./index.pug`. A leading `/` starts at the site root and remains root-relative, so prefer relative links for subdirectory hosting. Conflicting sources for the same route fail the entire build without replacing the last working site.

External URLs, fragment-only links, downloads and unmatched routes do not create pages. Use `public/` for downloadable files. Links created only by client JavaScript are not discovered. Avoid `<base href>`: it changes URL resolution and disables source link discovery for that document.

Each discovered page gets its own layout measurements and shares fingerprinted assets and the optional offline worker. `analyze` follows the built links; Lighthouse and its budget apply to each reachable compiled page.

## Command reference

Use `npx landpack` for the interactive picker, or specify a command in scripts and CI. `npx landpack --version` prints the installed version. Each command accepts `--help`.

| Command            | When to use it                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `landpack dev`     | Watch sources, build with source maps and reload after successful edits. Starts on `127.0.0.1:3001` or prints another free port. |
| `landpack build`   | Create production output in `dist/`. Keeps the previous working build on compilation errors.                                     |
| `landpack preview` | Serve the existing output at `127.0.0.1:4173` with compression and caching headers. Does not rebuild.                            |
| `landpack analyze` | Inspect the existing output, list file sizes and Brotli estimates, and check the static layout when possible. Does not rebuild.  |

### Build options

| Flag                           | Default  | Effect                                                                                                          |
| ------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------- |
| `--flat`                       | Off      | Emit linked pages as `name.html` instead of `name/index.html`. Also available on `dev`.                         |
| `--fast`                       | Off      | Skip browser measurements. Still minifies, encodes images and compresses output.                                |
| `--offline`                    | Off      | Generate `service.js` and register it after page load. Requires HTTPS or localhost.                             |
| `--subset-fonts`               | Off      | Use `pyftsubset` to trim local WOFF2 fonts referenced by linked CSS. Check licensing and dynamic content first. |
| `--no-cache`                   | Cache on | Bypass reads and writes to the responsive image cache without deleting existing entries.                        |
| `--compress` / `--no-compress` | On       | Write or omit `.br` and `.gz` copies of text files. Original files remain available.                            |

Options can be combined. For example, `npx landpack build --offline --no-compress` suits an offline-capable site behind a CDN that compresses responses itself. `dev` skips responsive encoding, browser measurements, precompression and offline injection. Test these features with a production build.

### Analyze options

| Flag           | Effect                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| `--lighthouse` | Run Lighthouse on mobile and desktop against a temporary local preview. Print category scores in the terminal. |
| `--budget`     | Run both audits and fail if any score is below 95 for performance, accessibility, best practices or SEO.       |

Lighthouse is optional and needs Chrome. Install it locally with `npm install -D lighthouse`, then run `npx landpack analyze --lighthouse`. No separate preview process is needed. Unlike static build measurements, Lighthouse **runs page scripts and may contact external services**. Use trusted pages only. See [running audits and diagnosing failures](docs/deployment.md#performance-checks) for a one-off command without a global install.

## What happens during a build

**Scripts and styles.** esbuild bundles local scripts for modern browsers. It transpiles TypeScript but does not type-check your application. Lightning CSS bundles linked stylesheets and rewrites asset references. Eligible small styles share an 8 KiB inline budget. Landpack minifies the HTML and gives emitted assets content-based filenames.

**Images.** For a local, non-animated JPEG or PNG in an ordinary `img`, Landpack can add dimensions and generate AVIF and WebP sources with a fallback. It preserves authored `picture` and `srcset` choices. Give the browser an accurate `sizes` hint when the image doesn't fill the viewport:

```html
<img
    src="./photos/river.jpg"
    alt="Rowboats beside the river pier"
    sizes="(min-width: 960px) 480px, 90vw"
/>
```

Here the image should actually occupy 480 CSS pixels on wide screens and 90% of the viewport on smaller ones. `sizes` describes the layout; it doesn't set the rendered width. Landpack never enlarges a source to invent detail. If the build warns that the source is too small, supply a larger original or reduce its displayed width.

**Browser measurements.** With Chromium available, Landpack samples mobile and desktop layouts without running page scripts or loading third-party requests. It uses those measurements to choose image widths, prioritize a likely Largest Contentful Paint (LCP) image, defer offscreen images and sometimes preload a font. For a single eligible large stylesheet, it may inline observed rules while keeping the full sheet for later interactions. CSS coverage is not an exact measurement of what's above the fold.

Install a known browser with `npx playwright install chromium --only-shell`. Without one, the compiler still builds using fallback image widths. Check layouts that change after JavaScript runs in a real browser.

**Repeat builds.** The summary separates reused and newly encoded image variants. The cache in `.cache/landpack/` depends on image bytes, encoder versions and settings. It's disposable, not part of the deployed site. The reported HTML size is not the whole page's network transfer.

## Node.js API

For a build script, import the ESM package rather than spawning the CLI:

```js
import { build } from "@webdone/landpack";

const output = await build({ root: "./site", offline: true });
console.log(`Upload the contents of ${output}`);
```

`build(options?: BuildOptions): Promise<string>` resolves to the absolute output directory and rejects on build errors. `root` defaults to the current directory. `cache` and `compress` default to `true`; `fast`, `flat`, `offline`, `subsetFonts` and `dev` default to `false`. `dev: true` performs one development build; it does not start a watcher or server. The CLI has no `--root` flag.

## Where to go next

- [Deployment and troubleshooting](docs/deployment.md): static hosting, cache headers, offline updates, fonts and audits.
- [Contributing and releasing](docs/contributing.md): workspace commands, compiler boundaries, tests and Changesets.
- [Landpack agent skill](.agents/skills/landpack/SKILL.md): copy the `landpack` directory into a site's `.agents/skills/` for agents that support this format. [Repository guidelines](AGENTS.md) apply to work on the compiler itself.
- [Changelog](packages/landpack/CHANGELOG.md) and [MIT license](packages/landpack/LICENSE). The compiler license does not cover the demo's fonts or artwork.
