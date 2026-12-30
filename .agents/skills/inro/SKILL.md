---
name: inro
description: Builds, previews, optimizes and audits single-page and multi-page static sites with @webdone/inro. Use when a user mentions Inrō, asks to compile a Pug or HTML landing page with CSS and JS/TS, wants responsive images or offline support, or needs to diagnose Inrō build and Lighthouse results.
---

# Inrō

Use this skill for a site that consumes Inrō. Follow the repository's own instructions for compiler development or releases.

## Locate the site first

1. Inspect the nearest package manifest, scripts and lockfile. Run commands in the directory that owns the page, not necessarily the workspace root. Prefer existing scripts; preserve their flags when reproducing a build.
2. Check Node.js (24+) and the local dependency `@webdone/inro`. The binary is `inro`. Use `npx --no-install inro --version` and command-specific `--help` to confirm availability. Don't fetch an unrelated unscoped package. If installation is requested, use `npm install -D @webdone/inro` or an approved local tarball.
3. Find the first existing entry: `src/index.pug`, `src/index.html`, `index.pug`, then `index.html`. This is the home page. Inrō recursively compiles local pages linked by rendered anchors. Don't add a higher-priority file that silently hides the user's page.
4. Check for hand-authored files in `dist/` before running a build or watcher: a successful build replaces it. Don't run Pug or project scripts from untrusted sources. Don't invent a config file or CLI flags for entry, output, root or port.

## Scaffold a new site

For a new Pug, TypeScript and CSS site, use `npx @webdone/inro@latest create [directory]`. Only use a new or empty directory (`.` is supported; `.git` may already exist). Do not scaffold over a site. In automation, use `--yes --no-install --no-git` to write files only; `--yes` alone also requests installation and Git initialization. Confirm before installing: workspace installs may update the root lockfile and run scripts. The wizard defaults to Oxlint, Oxfmt, EditorConfig and agent files (`AGENTS.md`, this skill and `modern-web-guidance`); Lighthouse and size budgets are opt-in. Inspect the generated scripts and run `check-types` separately from `build`.

For generated starters, edit `public/manifest.webmanifest` for site identity and the page's `block metadata` for title, description and optional absolute `page.url` and `page.image`. After changing `public/favicon.svg`, use the generated `icons` package script to replace the ICO and PNG variants. This is not a compiler command or automatic build step.

## Build a page

For a new minimal site, an `index.html` containing the following works without a framework:

```html
<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Walking tours</title>
    </head>
    <body>
        <h1>Walking tours</h1>
    </body>
</html>
```

- Link CSS and module scripts from the entry, e.g. `<link rel="stylesheet" href="./site.css">` and `<script type="module" src="./main.ts"></script>`. Create the referenced files. TypeScript is transpiled, not type-checked.
- To target specific browsers, use `.browserslistrc` or the `browserslist` field in `package.json`, for example `["baseline widely available"]`. Discovery starts at the project root. Check parent configs and the `development` or `production` section (`BROWSERSLIST_ENV` overrides it). Without configuration, scripts target ES2022 and CSS targets Safari 16, Chrome 110 and Firefox 115. No runtime polyfills are added.
- Keep bundled files under the entry directory. Use project-level `public/` for exact paths such as `/favicon.svg`. Its contents ship unchanged. Never place secrets there. Remote resources remain remote.
- Give ordinary local JPEG/PNG images meaningful `alt` text and accurate `sizes` based on CSS. Let Inrō generate responsive sources. Preserve authored `picture` and `srcset` when art direction matters. Don't upscale an insufficient original.

Pug templates can use Node’s `require` at build time for built-ins and project dependencies. Relative paths resolve from the page being rendered, even inside layouts and includes. Use `basedir` for paths shared across pages. Node caches required modules, so use `require('node:fs').readFileSync(...)` for data that changes during development.

For Pug plugins or filters, use a single project-root `pug.config.ts` with a default export of Pug options. Import plugin objects from project dependencies and put them in `plugins`. Leave `filename`, `basedir`, `require` and `cache` to Inrō. Restart dev after changing imported plugin modules.

## Add linked pages

- Link `<a href="./contacts">Contact</a>` to either `contacts.pug` or `contacts/index.pug` beside the home entry, not both. HTML works too. Resolve relative links and assets from each source page. Avoid `<base href>` and JavaScript-only navigation for discovery.
- Default output is `contacts/index.html` linked as `contacts/`. Use `build --flat` and `dev --flat` for `contacts.html` instead. Parent directories and the home `index.html` stay in place. The API equivalent is `flat: true`.
- Verify nested navigation, deep links, shared assets and return trips. Keep downloads in `public/`. External URLs, fragments, downloads and unmatched routes do not create entries. Audits follow linked pages, so check each result.

## Choose the command

Run these via the local binary, e.g. `npx --no-install inro build --offline`. With npm scripts, forward extra options after `--`.

| Task | Command and limits |
| --- | --- |
| Edit | `inro dev` watches and reloads. Read the actual URL (normally port 3001). It skips responsive encoding, browser measurements, compression and offline injection. |
| Produce output | Stop the watcher first. `inro build` writes `dist/index.html` and any assets. Don't edit generated files. |
| Skip Chromium | `build --fast` still bundles, optimizes images and compresses. For browser measurements, install `npx playwright install chromium --only-shell` if approved (add `--with-deps` on a bare Linux CI host), then rebuild normally. A `Chromium unavailable (<reason>)` warning names the launch failure. |
| Investigate cache | `build --no-cache` bypasses optimized originals, responsive variants, social cards and layout measurements without clearing `.cache/inro/` or a task runner's cache. |
| Choose compression | `build --compress` is the default. Use `build --no-compress` if the host handles it. `.br` and `.gz` need HTTP negotiation. |
| Enable offline | `build --offline` adds `service.js`. Check HTTPS or localhost, worker scope, existing registrations and public files first. Removing the flag won't retire an installed worker. |
| Reduce fonts | `build --subset-fonts` requires `pyftsubset` from `fonttools[woff]` on PATH. Only use if modification is licensed and static HTML/CSS covers the required glyphs. Avoid for unknown dynamic text. |
| Stabilize fonts | `build --font-fallbacks` adds metric-adjusted `local()` fallback faces for local fonts and inserts them into matching `font-family` stacks. Check headings and wrapping with the web font blocked. A missing `font-display` only warns. |
| Host headers | `build --headers` writes `_headers` (Netlify, Cloudflare Pages) caching `assets/*` immutably and appends `public/_headers` if present. Root deploys only; excludes `_headers` from the offline precache. |
| Markdown output | `build --markdown` writes sibling `.md` files from semantic HTML (outside the offline precache). Combined with `--headers`, it adds `Content-Type: text/markdown; charset=utf-8` for `/*.md`. `inro preview` negotiates `Accept: text/markdown` with `Vary: Accept`. |
| Inspect production | `inro preview` serves existing `dist/` on port 4173. `inro analyze` inspects existing files and static layout. Neither command rebuilds. |
| Audit | `analyze --lighthouse` needs Chrome and `lighthouse` installed in the project (optional peer, `npm install -D lighthouse`). `analyze --budget` runs the same two profiles and fails below 95 in any category. Only audit trusted pages: scripts run and can contact third parties. `analyze --size-budget` checks `.size-limit.json` (or package.json `size-limit`) with the optional `size-limit` and `@size-limit/file` peers; no browser needed. |

For automation, `import { build } from "@webdone/inro"` and `await build({ root: "./site", offline: true })` return the absolute output path. `cache` and `compress` default on; `dev`, `fast`, `flat`, `offline`, `subsetFonts`, `fontFallbacks` and `headers` default off. `dev: true` builds once without a watcher.

For a sitemap, pass `build --sitemap https://example.com/` or `build({ sitemap: 'https://example.com/' })` with the actual public base URL. Omit the option for a hand-authored `public/sitemap.xml`. Only linked, indexable pages and the eligible home page are listed. For hosts serving flat files without extensions, declare the matching extensionless canonical on each page. With `--flat`, the sitemap uses that URL and otherwise keeps `.html`. Check robots and canonical metadata if pages are missing.

## Verify before handing off

- For incremental CI builds persist `.cache/inro/` across runs with compatible dependencies. Always build the full site. Check image and layout hit counts, then verify changed pages and navigation. Force a fresh cache after changing system fonts or a system browser.
- Build from the correct working directory. Check file references and HTTP responses in preview, not just the presence of HTML. Test narrow and wide layouts, interactive states and console errors. Browser measurements during compilation do not run the site's scripts.
- For offline output, load online, wait for the worker to activate, reload under its control, then test a normal offline reload with images. If Save-Data is active, use `?offline` on the online visit.
- Distinguish total output size from actual transfer. Check selected images and `Content-Encoding` in the network panel. Don't infer Lighthouse scores from `analyze` alone.
- Report the command, output directory, warnings and what was actually verified. If an optional tool is missing, say which check didn't run. Stop temporary servers unless requested. Never deploy or publish implicitly.

## Social cards

For generated cards use Inrō's Pug local `page` (initialize with `Object.assign(page, defaults)` instead of shadowing it). Set `page.social` to an object with optional `alt` and template data. Provide an absolute canonical or `og:url`. Put `layouts/social.pug` under the entry directory. Use `social`, inline CSS and `socialAsset('/assets/...')` for local images and fonts. Scripts and network loads are blocked. Check the 1200 × 630 PNG and generated Open Graph and Twitter tags. Overflow fails the build. Cache misses require Chromium even with `--fast` and in dev. Omit `page.social` for static images.
