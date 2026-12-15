# @webdone/landpack

## 1.1.0

### Minor Changes

- 45738cb: Run Lighthouse through its Node API as an optional peer dependency instead of a global CLI. Install it with `npm install -D lighthouse`; `analyze --lighthouse` and `--budget` stop early with install guidance when it or Chrome is missing.
- 45738cb: Add `analyze --size-budget`, which checks files against a `.size-limit.json` or package.json `size-limit` config using the optional `size-limit` and `@size-limit/file` peers. When they're installed, the analyze table also shows gzip sizes.

## 1.0.0

### Major Changes

- First stable release of Landpack. Compile a Pug or HTML page with local scripts, styles and images into a static site using the CLI or the Node.js build API.

    Includes live reload, responsive images, browser-assisted optimization, optional offline caching and mobile and desktop Lighthouse audits.
