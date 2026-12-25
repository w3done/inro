# Deploying a Inrō site

[Back to Inrō](../packages/inro/README.md) · [Riga demo](../apps/demo/README.md)

## Before uploading

1. Stop `inro dev`. It writes development files to the same `dist/` as a production build.
2. Run `npx inro build` in the site directory. Add `--offline` only if you want to install a service worker on visitors' devices.
3. Run `npx inro preview`. Open the printed HTTP URL, not a `file://` URL. Check navigation, images, fonts, forms and keyboard controls at narrow and wide widths.
4. Upload everything **inside** `dist/` to your static host. Use an atomic deployment if possible. Otherwise upload new assets before HTML and keep older hashed files available while cached pages still reference them.

For this repository, use `npm run build` at the root and upload `apps/demo/dist/`. The demo uses root-relative URLs. When deploying under a path such as `/walk/`, check every URL beginning with `/`, including manifest icons and launch URLs. They resolve from the domain root.

For multi-page sites, check a direct visit to a nested URL and a return link. The default `/contacts/` URL requires directory indexes. If your host cannot serve them, use `npx inro build --flat` to link directly to `/contacts.html`. Upload the complete directory tree in either mode.

## HTTP headers

The preview server is a local reference, not a production server. Set equivalent policies at your host or CDN:

| Resource                                                  | Recommended response                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `index.html`, `service.js` and other stable URLs          | `Cache-Control: no-cache` so the browser revalidates before reuse                              |
| Fingerprinted files such as `assets/walk.012345abcdef.js` | `Cache-Control: public, max-age=31536000, immutable`                                           |
| Negotiated compressed responses                           | Correct original `Content-Type`, `Content-Encoding: br` or `gzip`, and `Vary: Accept-Encoding` |

On Netlify or Cloudflare Pages, `npx inro build --headers` writes a `_headers` file with the fingerprinted-file rule and appends `public/_headers` if present. It assumes the site is served from the domain root. Configure other hosts yourself.

For AI agents requesting `Accept: text/markdown`, `npx inro build --markdown` emits sibling `.md` files beside each built HTML page (outside the offline precache), and `inro preview` negotiates `Accept: text/markdown` with `Vary: Accept`. On static hosts without built-in Markdown content negotiation, add a small edge rule or Worker that maps `/` → `/index.md`, `/page/` → `/page/index.md` (or `/page.md` with `--flat`) when `Accept` prefers `text/markdown`, sets `Content-Type: text/markdown; charset=utf-8`, and adds `Vary: Accept` to both HTML and Markdown responses.

A `.br` file next to `index.html` does not enable compression on its own. Serve it for requests to the original URL when the client accepts Brotli. Keep uncompressed originals for other clients. If your host handles compression dynamically, `--no-compress` avoids redundant uploads.

With the preview running, compare these responses in another terminal. Repeat against your deployed URL:

```sh
curl -sSI -H 'Accept-Encoding: br' http://127.0.0.1:4173/index.html
curl -sSI -H 'Accept-Encoding: identity' http://127.0.0.1:4173/index.html
```

If you use a strict Content Security Policy, test it with the built page. Inlined styles and the deferred stylesheet's inline load handler may be blocked. A header-based policy also needs `'inline-speculation-rules'` in `script-src` for the generated prefetch rules; a CSP `<meta>` makes Inrō omit them. Development live reload also injects a script into served HTML. Inspect browser console errors rather than relaxing policies globally.

## Offline behavior

`npx inro build --offline` adds a registration script and a worker at `service.js`. Don't supply a second worker at the same scope. Serve over HTTPS or localhost and ensure `/index.html` is accessible by name at the site root.

The first visit must be online. Registration starts after page load. Visitors using Save-Data can opt in by adding `?offline` to the URL. The worker precaches local output, skipping source maps, compression copies and redundant image variants. It can substitute a smaller WebP when the requested image isn't available offline. External APIs, analytics and third-party fonts do not become available offline.

To test:

1. Use a fresh browser profile. Open the production preview online and wait for an active worker in DevTools → Application → Service Workers.
2. Reload once online to confirm the page is controlled. Switch the Network panel to Offline and reload normally. Check images and essential interactions.
3. Return online, change the page, rebuild with `--offline` and revisit. Close old tabs if a new worker is waiting to activate. Verify the new page works offline too.

Navigations try the network first. Activation removes older Inrō caches for the same scope. **Removing `--offline` does not unregister an installed worker.** Plan a worker retirement at the original URL before removing it from a deployed site. Clearing site data only fixes your own browser.

## Performance checks

`npx inro analyze` reads the last build. Its file table lists all generated alternatives, not what a single visitor downloads. Use the browser Network panel to see which image was selected and whether compression was negotiated.

Lighthouse is an optional peer dependency. Install it next to Inrō, install Chrome, then run the audit from the appropriate directory:

```sh
# A site with Inrō installed locally, after building
npm install -D lighthouse
npx inro analyze --lighthouse

# This repository, from the root after npm install and npm run build
npm run analyze -w apps/demo -- --lighthouse
```

Replace `--lighthouse` with `--budget` to fail below 95 in any of the four categories on either device. Run several audits under comparable conditions before attributing a regression to a code change. Scores from localhost don't measure your production network or CDN. Inrō prints scores, not an HTML report.

## Optional font subsetting

Only use `--subset-fonts` if the font license permits modification. Inrō looks at static HTML and CSS, not future text from JavaScript, user input or a translation service. If you cannot predict the glyphs you'll need, ship the original font.

For an eligible site, install FontTools in an isolated environment. Example for macOS or Linux:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install 'fonttools[woff]'
npx inro build --subset-fonts
```

Keep `.venv/` out of Git. The compiler calls `pyftsubset` on `PATH` for local WOFF2 files referenced by linked CSS. It keeps the original when the subset isn't smaller. Check accented names, dynamically revealed text and all font weights before deploying.

## Troubleshooting

| Symptom                                                             | First check                                                                                                                                                                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Changes appear in the wrong page                                    | Check the working directory and [entry precedence](../packages/inro/README.md#how-inrō-finds-your-files). A Pug file can shadow HTML.                                                                                                      |
| `Reference outside source directory`                                | Move the bundled asset under the entry directory. For fixed URLs, use project-level `public/` and reference `/filename`.                                                                                                                   |
| A local script or stylesheet fails an integrity check at build time | Bundling changes its bytes. Don't reuse the original integrity hash on a transformed asset. Keep externally verified resources external.                                                                                                   |
| No browser measurements                                             | Read the reason in the `Chromium unavailable` warning. Install Playwright Chromium (with `--with-deps` on a bare Linux host), omit `--fast` and rebuild. In this monorepo use `npm run build -- --force` to avoid replaying a cached task. |
| No AVIF or WebP alternatives                                        | Check that this is a production build and the input is a static local JPEG or PNG without an authored `picture` or `srcset`.                                                                                                               |
| Preview shows old content                                           | Stop the watcher, rebuild, check the selected port and inspect active service workers. Preview doesn't compile sources.                                                                                                                    |
| `Lighthouse is not installed`                                       | Run `npm install -D lighthouse` in the site's project. A global install isn't used.                                                                                                                                                        |
| `size-limit is not installed`                                       | Run `npm install -D size-limit @size-limit/file` in the site's project, or omit `--size-budget`.                                                                                                                                           |
| `No size-limit config`                                              | Add `.size-limit.json` or a `size-limit` field in `package.json` with `path` globs under `dist` and a `limit` per check.                                                                                                                   |
| `Chrome not found for Lighthouse`                                   | Install Google Chrome, or set `CHROME_PATH` to a Chrome or Chromium binary.                                                                                                                                                                |
| `pyftsubset` not found                                              | Activate the Python environment in the shell that launches the build, or omit `--subset-fonts`.                                                                                                                                            |
