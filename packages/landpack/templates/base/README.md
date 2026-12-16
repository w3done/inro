Use Node.js 24+ and install dependencies with your package manager. Run the `dev` script to edit `src/index.pug`. Change the title and description in its metadata block. Put processed images in `src/assets/images/` and files to copy unchanged in `public/`.

Stop the watcher before running `build`. Deploy the contents of `dist/`. Run `preview` or `analyze` after building.

## Site identity and sharing

Edit `public/manifest.webmanifest` to set the site name, short name, language and theme color. The layout reads these values at build time. Keep the icon paths and start URL aligned with your deployment root.

Replace `public/favicon.svg` with a square SVG and run `npm run icons`. This replaces `public/favicon.ico` (16, 32 and 48 px), `public/apple.png` (180 px) and `public/{192,512}.png`. The starter already includes these files. Regeneration is manual, not part of `build`.

In each page's `block metadata`, set `page.title` and `page.description` once for HTML, Open Graph and Twitter Cards. Add `page.url` for the canonical page URL and `page.image` for a social preview image. Use absolute HTTP or HTTPS URLs. Omitted values produce no URL or image tags. Use `block head` for extra tags.

## Available scripts
