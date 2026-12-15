# Linked pages

Start with the existing index selection. Follow local links in rendered HTML recursively rather than globbing all templates (which would publish partials) or maintaining a separate entry list. Plain single-page sites need no changes.

Resolve links from the source document, then write URLs relative to the emitted document. Root-relative links stay root-relative. Preserve query strings and fragments. Accept HTML, Pug, directory indexes and extensionless routes. Emit `contacts/index.html` by default or `contacts.html` with `--flat`, independent of whether the source is `contacts.pug` or `contacts/index.pug`. Keep the home page at `index.html`. Detect output conflicts, stop at the source boundary and visit each page once. Leave external destinations, downloads and unmatched routes outside discovery.

Run the existing per-page optimizations in one staging directory, sharing the asset namespace and optional service worker. Publish the entire site only after all pages succeed. Verify both layouts with cycles, nested resources, reload, browser analysis, offline navigation and failed rebuilds.
