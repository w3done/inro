# Riga on Foot

This private workspace is a working example of a [Landpack](../../README.md) site. It uses the installed CLI, just like a separate project. The walking guide combines Pug templates, CSS, a JavaScript entry, TypeScript interactions and local illustrations.

From the **repository root**, run `npm ci`, then `npm run dev`. Open the URL printed after `Watching:`. Edit [the page](src/index.pug) or [a route stop](src/route.pug) and save to reload.

For a production check, stop the watcher and run:

```sh
npm run build
npm run analyze
npm run preview
```

Open <http://127.0.0.1:4173/>. Mark a stop, reload and confirm the count persists. Wait for the offline indicator, disconnect in DevTools, then reload and check both illustrations. Development mode does not install a worker.

The demo builds with `--offline`. Its deployable directory is `apps/demo/dist/`, and its manifest and icons expect the origin root. See [deployment and audits](../../docs/deployment.md). The demo's fonts and illustrations are not covered by the compiler's MIT license.

The demo serves the Latin and Latin Extended WOFF2 files for Inter Regular and Bold from [Fontsource Inter 5.3.2](https://www.npmjs.com/package/@fontsource/inter/v/5.3.2). Keep the [SIL Open Font License](public/inter-license.txt) with the fonts when deploying.
