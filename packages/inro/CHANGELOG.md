# @webdone/inro

## 1.5.1

### Patch Changes

- 37b41fa: Reuse optimized JPEG and PNG originals and Chromium layout measurements across builds. Recheck rendered markup and local browser resources before reusing a page's measurements.

## 1.5.0

### Minor Changes

- c2e26e2: Generate cached, fingerprinted Open Graph and X cards from a Pug template and local assets with `page.social`.

## 1.4.0

### Minor Changes

- 1bcbb10: Add opt-in `--markdown` (`markdown: true`) to emit sibling `.md` files for built pages, add `/*.md` `Content-Type` rules with `--headers`, and negotiate `Accept: text/markdown` with `Vary: Accept` in `inro preview`.

## 1.3.0

### Minor Changes

- 5de5440: Extend `--headers` to append `public/_headers` after the generated `/assets/*` caching rule instead of failing when both are used, and exclude `_headers` from the offline precache.

## 1.2.2

### Patch Changes

- 2cbbfc7: Explain why Chromium failed to launch in the layout analysis warning, and warn and retry only once per build instead of once per page.

## 1.2.1

### Patch Changes

- ef73d44: Include flat pages in the sitemap when their canonical URL matches the output path without the final `.html`. Keep the declared extensionless URL in the sitemap.

## 1.2.0

### Minor Changes

- 758770e: Load an optional project-root `pug.config.ts` so sites can provide plugins, filters and other Pug options for builds and development.
- 758770e: Expose Node's `require` in Pug templates so pages can load project dependencies and local modules at build time.
- 758770e: Generate an XML sitemap for indexable pages with `inro build --sitemap <url>` or the `sitemap` build option.

## 1.1.0

### Minor Changes

- 57b7748: `inro create` agent option now also writes `AGENTS.md` (skills, scripts, rules, guardrails) and vendors Chrome's `modern-web-guidance` skill.

## 1.0.0

Initial Inrō release. Scaffold a Pug, TypeScript and CSS site with `inro create`, or build an existing HTML or Pug site without a configuration file. Includes the development server, production optimizer, preview and analysis commands, and Node.js build API.
