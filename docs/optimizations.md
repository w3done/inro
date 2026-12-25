# What Inrō optimizes

[Back to Inrō](../packages/inro/README.md) · [Deployment](deployment.md)

`inro build` applies everything below. `inro dev` skips it unless a section says otherwise. Sections marked **Chromium** need a local browser (`npx playwright install chromium --only-shell`); `--fast` and machines without one skip them. Sections marked with a flag are opt-in.

Each section lists what Inrō changes and links to background reading. Snippets show typical output, shortened.

- [Scripts](#scripts) · [Styles](#styles) · [HTML](#html)
- [Images](#images) · [Embeds and video](#embeds-and-video) · [Fonts](#fonts)
- [Linked pages](#linked-pages) · [Third-party origins](#third-party-origins)
- [Compression and caching](#compression-and-caching) · [Offline](#offline)

## Scripts

**Bundling and minification.** esbuild bundles each local `<script src>` for ES2022 by default, minifies it and replaces `process.env.NODE_ENV`. TypeScript is transpiled, not type-checked. A [project Browserslist configuration](../packages/inro/README.md#choose-browser-targets) overrides the script and CSS defaults, including for eligible inline blocks.

**Shared chunks.** Module scripts from every page are bundled together with code splitting. Code imported by several pages lands in one shared chunk, a dynamic `import()` becomes a separate file loaded on demand, and each page preloads the chunks its entry imports statically:

```html
<script type="module" src="assets/home.GCJSQ4RC.js"></script>
<link rel="modulepreload" href="assets/chunk.Q2LJ7S5M.js" />
```

Classic scripts can't share chunks and stay one file each. Read: [code splitting](https://web.dev/articles/reduce-javascript-payloads-with-code-splitting), [modulepreload](https://web.dev/articles/modulepreload).

**Inline scripts.** Author-written inline JavaScript is minified; code the minifier can't parse is kept as written, with a warning. Top-level names are kept, so `onclick="greet()"` still works. JSON, import maps and other non-JavaScript types are untouched. Pages with a `Content-Security-Policy` `<meta>` keep inline code byte-for-byte, because hash-based policies would stop matching.

## Styles

**Bundling.** Lightning CSS bundles linked stylesheets, resolves `@import`, minifies, adds prefixes for Safari 16, Chrome 110 and Firefox 115 by default, and fingerprints referenced assets. Author `<style>` blocks are minified with the same targets.

**Inlining.** Small stylesheets share an 8 KiB budget and become `<style>` blocks, saving a render-blocking request.

**Critical CSS (Chromium).** For one large stylesheet, Inrō inlines the rules seen in measured viewports and loads the full sheet without blocking render:

```html
<style>h1{color:#123456}…</style>
<link
    rel="stylesheet"
    href="assets/site.0f3a….css"
    media="print"
    onload="this.media='all';this.onload=null"
/>
<noscript><link rel="stylesheet" href="assets/site.0f3a….css" /></noscript>
```

Read: [extract critical CSS](https://web.dev/articles/extract-critical-css), [defer non-critical CSS](https://web.dev/articles/defer-non-critical-css), [minify CSS](https://web.dev/articles/minify-css).

## HTML

Whitespace, comments, redundant attributes and quotes are removed. Content-hashed asset names let hosts cache files indefinitely; see [Compression and caching](#compression-and-caching).

## Images

**Formats and sizes.** A local, non-animated JPEG or PNG in a plain `<img>` gets AVIF and WebP sources in a `<picture>`, keeping the original as fallback. Widths come from measured layouts (Chromium) or 480/768/1280/1920 without a browser. Inrō never upscales. Authored `<picture>`, `srcset` and `sizes` are kept.

```html
<picture>
    <source type="image/avif" srcset="assets/river-390.….avif 390w, …" sizes="min(100vw, 1200px)" />
    <source type="image/webp" srcset="assets/river-390.….webp 390w, …" sizes="min(100vw, 1200px)" />
    <img src="assets/river.….jpg" width="1600" height="900" alt="…" />
</picture>
```

Read: [responsive images](https://web.dev/articles/serve-responsive-images), [AVIF](https://web.dev/articles/compress-images-avif), [correct dimensions](https://web.dev/articles/serve-images-with-correct-dimensions).

**Dimensions.** Missing `width` and `height` are added from the file, or derived from the one you gave, so the browser reserves space and avoids layout shift. Read: [optimize CLS](https://web.dev/articles/optimize-cls).

**CSS backgrounds.** A local JPEG or PNG in `background` or `background-image` gets AVIF and WebP candidates through `image-set()`, after a plain declaration for older browsers. A format is only offered if it's smaller.

```css
.hero {
    background: url(assets/sky.….png) 50% / cover;
    background: image-set(
            url(assets/sky-1600.….avif) type("image/avif"),
            url(assets/sky-1600.….webp) type("image/webp"),
            url(assets/sky.….png) type("image/png")
        )
        50% / cover;
}
```

Read: [`image-set()`](https://developer.mozilla.org/en-US/docs/Web/CSS/image/image-set).

**Loading priority (Chromium).** Inrō measures the page at 390 and 1440 px, plus 480 and 768 px when it has images, without running its scripts. Then:

| Finding                                          | Change                                                          |
| ------------------------------------------------ | --------------------------------------------------------------- |
| An `<img>` is the Largest Contentful Paint (LCP) | `fetchpriority="high"`                                          |
| The LCP is a CSS background or video poster      | `<link rel="preload" as="image" fetchpriority="high" type="…">` |
| An image is far below the fold in every viewport | `loading="lazy"`                                                |
| An image is fetched but hidden in every viewport | `fetchpriority="low"` (closed menus, `display:none` slides)     |

Images that already have `loading` or `fetchpriority`, or an existing image preload, are left alone. The preload's `type` lets a browser without AVIF skip a file it can't decode. Read: [fetch priority](https://web.dev/articles/fetch-priority), [optimize LCP](https://web.dev/articles/optimize-lcp), [lazy loading](https://web.dev/articles/browser-level-image-lazy-loading), [preload critical assets](https://web.dev/articles/preload-critical-assets).

**Other images.** SVGs are cleaned (comments, doctype, path data) while keeping IDs. Icons and video posters are fingerprinted.

## Embeds and video

**Chromium.** An `<iframe>` far below the fold in every viewport gets `loading="lazy"`. So does a `<video>` with `width` and `height`; without `preload` or `autoplay` it also gets `preload="none"`. Lazy video loading is new in Chromium; other browsers ignore it and still honor `preload`.

```html
<iframe src="https://maps.example/embed" loading="lazy" title="Map"></iframe>
<video src="tour.mp4" width="640" height="360" controls loading="lazy" preload="none"></video>
```

Read: [lazy-load iframes](https://web.dev/articles/iframe-lazy-loading), [lazy-load video](https://web.dev/articles/lazy-loading-video).

## Fonts

**Preload (Chromium).** When the LCP is text in a single local WOFF2 face, that face is preloaded.

**`font-display` check.** The build warns about `@font-face` rules without `font-display`, which can hide text for up to 3 seconds. Inrō doesn't add it for you, because it changes how text renders. Read: [`font-display`](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/font-display), [font best practices](https://web.dev/articles/font-best-practices).

**`--font-fallbacks`.** Reads the metrics of local font files and adds a local fallback face scaled to match, so text keeps its size and line breaks when the web font arrives. Arial is used for sans-serif stacks, Times New Roman for serif and Courier New for monospace:

```css
@font-face {
    font-family: "Inter Fallback";
    src: local("Arial");
    size-adjust: 107.48%;
    ascent-override: 90.14%;
    descent-override: 22.44%;
    line-gap-override: 0%;
}
h1 {
    font-family: Inter, "Inter Fallback", system-ui, sans-serif;
}
```

The scale uses the average width of lowercase letters and spaces. Read: [improved font fallbacks](https://developer.chrome.com/blog/font-fallbacks).

**`--subset-fonts`.** Trims local WOFF2 files to the characters found in your HTML and CSS using `pyftsubset`. Check the font license and any dynamic text first. Read: [reduce web font size](https://web.dev/articles/reduce-webfont-size).

## Linked pages

Pages discovered through links get speculation rules that prefetch them when a visitor hovers or starts to tap a link:

```html
<script type="speculationrules">
    { "prefetch": [{ "urls": ["tours/", "contacts/"], "eagerness": "moderate" }] }
</script>
```

The rules list only Inrō's own pages, never `/*`, so sites hosted in a subdirectory don't prefetch other paths. They are skipped on pages with a CSP `<meta>`, a `<base href>` or existing rules. Browsers without support ignore them. Read: [speculation rules](https://developer.chrome.com/docs/web-platform/prerender-pages), [MDN reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/speculationrules).

## Third-party origins

Up to three `preconnect` hints are added after `<meta charset>` for origins of render-blocking stylesheets, preloads, blocking scripts and eager images, in that order. Google Fonts CSS also adds `fonts.gstatic.com` with `crossorigin`. Existing `preconnect` hints count toward the limit.

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
```

Read: [preconnect and dns-prefetch](https://web.dev/articles/preconnect-and-dns-prefetch).

## Compression and caching

**Precompression.** Text files (`html`, `css`, `js`, `mjs`, `svg`, `json`, `webmanifest`, `txt`, `xml`, `ico`, `wasm`) get Brotli (quality 11) and gzip (level 9) copies next to the original. A copy that isn't smaller is skipped. Disable with `--no-compress` if your host compresses itself. Read: [text compression](https://web.dev/articles/reduce-network-payloads-using-text-compression).

**Fingerprinted names.** Every file Inrō emits to `assets/` has a content hash in its name (`walk.012345abcdef.js`, or `home.GCJSQ4RC.js` for module chunks), so it can be cached for a year. `inro preview` sends a year-long `immutable` policy only for names with such a hash.

**`--headers`.** Writes a `_headers` file for Netlify and Cloudflare Pages:

```text
/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

Pages keep the host's revalidating default. Inrō never sends `no-store`, which would also exclude pages from the back/forward cache. The rule assumes the site is deployed at the domain root. If `public/_headers` exists, its rules are appended after the `/assets/*` rule so site-specific headers can extend the generated file (and `_headers` is excluded from the offline precache). When `--markdown` is enabled, `--headers` also emits a `/*.md` `Content-Type: text/markdown; charset=utf-8` rule. The build fails if `public/assets/` would mix unhashed files into the cached directory. Read: [HTTP cache](https://web.dev/articles/http-cache), [back/forward cache](https://web.dev/articles/bfcache), [Netlify headers](https://docs.netlify.com/manage/routing/headers/), [Cloudflare Pages headers](https://developers.cloudflare.com/pages/configuration/headers/).

## Offline

**`--offline`.** Generates `service.js`, which precaches the whole site. It uses the network first for pages and the cache for versioned files, and falls back to a modest image variant when offline. AVIF and WebP copies of CSS backgrounds aren't precached; offline, the original is served. Registration waits for the page to load and is skipped with Save-Data. See [offline behavior](deployment.md#offline-behavior). Read: [service workers](https://web.dev/learn/pwa/service-workers).
