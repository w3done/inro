---
"@webdone/landpack": minor
---

Add web platform optimizations: speculation rules prefetch linked pages; module scripts share chunks across pages with `modulepreload`; author inline styles and scripts are minified; CSS background photos get AVIF/WebP `image-set()`; measurements lazy-load offscreen iframes and sized videos, deprioritize hidden images and preload CSS-background LCP images; static `preconnect` hints for render-blocking third parties; `@font-face` without `font-display` warns; gzip uses level 9 and sidecars that don't shrink are skipped. New opt-in flags: `--font-fallbacks` for metric-adjusted fallback fonts and `--headers` for a Netlify/Cloudflare `_headers` file. Module script names now use esbuild's 8-character content hash.
