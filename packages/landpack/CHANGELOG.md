# @webdone/landpack

## 1.4.0

### Minor Changes

- d469f80: Add `landpack create` to scaffold a Pug, TypeScript and CSS site with optional development tools, Git initialization and workspace-aware dependency installation. The starter includes shared social metadata, a web manifest and a complete icon set you can regenerate from `public/favicon.svg` with `npm run icons`.

## 1.3.0

### Minor Changes

- 70ad716: Use the project's Browserslist configuration for bundled and inline CSS and JavaScript in development and production. Projects without configuration keep the existing targets.

## 1.2.0

### Minor Changes

- 96fdf52: Add web platform optimizations: speculation rules prefetch linked pages; module scripts share chunks across pages with `modulepreload`; author inline styles and scripts are minified; CSS background photos get AVIF/WebP `image-set()`; measurements lazy-load offscreen iframes and sized videos, deprioritize hidden images and preload CSS-background LCP images; static `preconnect` hints for render-blocking third parties; `@font-face` without `font-display` warns; gzip uses level 9 and sidecars that don't shrink are skipped. New opt-in flags: `--font-fallbacks` for metric-adjusted fallback fonts and `--headers` for a Netlify/Cloudflare `_headers` file. Module script names now use esbuild's 8-character content hash.

## 1.1.0

### Minor Changes

- 45738cb: Run Lighthouse through its Node API as an optional peer dependency instead of a global CLI. Install it with `npm install -D lighthouse`; `analyze --lighthouse` and `--budget` stop early with install guidance when it or Chrome is missing.
- 45738cb: Add `analyze --size-budget`, which checks files against a `.size-limit.json` or package.json `size-limit` config using the optional `size-limit` and `@size-limit/file` peers. When they're installed, the analyze table also shows gzip sizes.

## 1.0.0

### Major Changes

- First stable release of Landpack. Compile a Pug or HTML page with local scripts, styles and images into a static site using the CLI or the Node.js build API.

    Includes live reload, responsive images, browser-assisted optimization, optional offline caching and mobile and desktop Lighthouse audits.
