# Working on Landpack

[User guide](../packages/landpack/README.md) · [Demo](../apps/demo/README.md) · [Agent rules](../AGENTS.md)

## Local setup

Use Node.js 24+ and the npm version pinned in the root [package manifest](../package.json). Run commands from the repository root. npm workspaces links the private demo to the local compiler; Turborepo builds the compiler before tasks that depend on it.

```sh
npm ci
npx playwright install chromium --only-shell
npm run dev
```

The install sets up Lefthook locally. On a clean Linux CI host, use `npx --no-install playwright install --with-deps chromium --only-shell` to install browser libraries as well. If the browser was installed after a build, use `npm run build -- --force` and `npm test -- --force` so Turbo doesn't replay earlier tasks.

| Root command                          | Purpose                                                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                         | Watch the compiler and run the [demo](../apps/demo/README.md) development server. Restart the server after changing the compiler itself. |
| `npm run build`                       | Compile the library, then build the demo with offline support.                                                                           |
| `npm run preview` / `npm run analyze` | Ensure the demo is built, then serve or inspect it. Unlike standalone CLI commands, these tasks depend on the build.                     |
| `npm run format` / `npm run lint:fix` | Apply formatting or available lint fixes. Review the diff before staging.                                                                |
| `npm run clean`                       | Remove generated workspace output. This is not a cache reset.                                                                            |
| `npm run test:package`                | Pack the compiler, install it in a temporary project and exercise the CLI and ESM import. Requires npm registry access.                  |

## Where changes belong

- [Compiler](../packages/landpack/src/index.ts): entry discovery, staging, optimization order and the public `build` API. A failed build must preserve the previous site.
- [CLI](../packages/landpack/src/cli.ts): Commander options. Add new actions to the [registry](../packages/landpack/src/actions/index.ts) so the interactive picker and named commands agree. Keep the CLI and API defaults aligned.
- [Asset pipeline](../packages/landpack/src/assets.ts): script and stylesheet bundling, asset references and hashing. [Image generation](../packages/landpack/src/images.ts) waits for [browser measurements](../packages/landpack/src/browser.ts) before choosing widths. [Offline output](../packages/landpack/src/offline.ts) depends on the final filenames.
- [Demo](../apps/demo): real consumer, not a second implementation. Put reusable edge cases in [compiler tests](../packages/landpack/test), not in the demo content.

Declare runtime dependencies and type packages in the workspace that imports them. Extend the root TypeScript configuration. Keep lint and formatting configuration at the root. The compiler builds ESM with tsup and declarations with `tsc --emitDeclarationOnly`. Check all three package entry fields (`main`, `module`, `types`) after packaging changes.

## Verify a change

Use `node:test`. Build before running a focused test against compiled output, for example:

```sh
npm run build -w packages/landpack
node --test packages/landpack/test/build.test.mjs
```

Run the full checks before handoff:

```sh
npm run lint
npm run format:check
npm run check-types
npm run build
npm test
npm run test:package
```

Check skipped tests. Browser coverage requires Chromium. The real font test needs `pyftsubset` on `PATH` and `LANDPACK_TEST_WOFF2` set to an absolute path to a suitable, modifiable WOFF2 fixture. Use `npm test -- --force --env-mode=loose` in a trusted local environment for that opt-in test.

To measure the image cache rather than Turbo, build the compiler once, then run `npm run build -w apps/demo` twice. Compare reported hits and encodes. To bypass image caching for one run use `npm run build -w apps/demo -- --no-cache`.

## Versioning and publication

Only `@webdone/landpack` is publishable. The npm scope differs from the GitHub owner `w3done`. The [Changesets configuration](../.changeset/config.json) targets `master` and currently sets npm access to `restricted`.

1. For a release-worthy change, run `npm run changeset`. Select the compiler and describe the user-visible change. Choose patch for a compatible fix, minor for a compatible feature, or major for a breaking change. Include the changeset in the feature PR; don't also edit versions by hand.
2. [CI](../.github/workflows/ci.yml) verifies pull requests and supports manual runs. On a push to `master`, the [release workflow](../.github/workflows/release.yml) runs the same checks before selecting a release mode. GitHub Actions must be allowed to create pull requests.
3. With pending releases, the [Changesets action](https://github.com/changesets/action/tree/v2.1.2) opens or updates **Version Packages**. Its `npm run version-packages` command consumes changesets, updates package versions and the changelog, and refreshes the lockfile. Review these changes before merging.
4. Without pending changesets, an unpublished package version can be packed and published on **any** push to `master` if `NPM_PUBLISH_ENABLED` is `true`. The publish job uses OIDC and creates tags and GitHub releases. No long-lived npm token is required for trusted publishing.

Before enabling the repository variable, confirm the version, npm access and scope permissions. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `w3done/landpack` and `release.yml`. An initial manual publication may be needed to establish the package. `npm run publish-packages` builds and publishes the current versions directly; it does not bump them or check the workflow gate. Never use it to test a release. Use `npm pack -w @webdone/landpack` to inspect an archive without publishing.
