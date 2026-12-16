# Migrate from Landpack to Inrō

Inrō starts at `@webdone/inro@1.0.0` as a new npm package. This is not a version upgrade of `@webdone/landpack`. Existing projects keep working with their pinned dependencies. There is no legacy CLI alias.

## Update a site

1. Stop the development server. Confirm the new package is available with `npm view @webdone/inro@1.0.0 version` before changing dependencies. If it is not available yet, keep your current package.
2. In your site directory, install `npm install -D @webdone/inro@^1.0.0` and remove `npm uninstall @webdone/landpack`. Use the equivalent commands for your package manager and keep its lockfile. Do not run `create` over an existing site.
3. Replace `landpack` with `inro` in package scripts, CI and shell commands, including optional audit and size-budget scripts. The flags stay the same. Change Node imports to `import { build } from "@webdone/inro"`.
4. Replace `.cache/landpack/` and `.landpack-*/` in ignore rules with `.cache/inro/` and `.inro-*/`. The image cache rebuilds automatically. Replace the old `.agents/skills/landpack/` copy with the [Inrō skill](../.agents/skills/inro/SKILL.md) under `.agents/skills/inro/` if used. Custom development proxies should forward `/__inro/reload` instead of `/__landpack/reload`.
5. Check `npx --no-install inro --version`, run your build, and preview the result. Check linked pages and any offline behavior before deploying. To roll back, restore your previous manifest, lockfile, scripts and imports together, then reinstall and rebuild.

For offline sites, the worker URL is unchanged. The new worker uses `inro:` cache names and does not delete old `landpack:` caches. They may occupy storage until cleared or evicted. Do not clear unrelated caches on a shared origin. See [deployment guidance](deployment.md).

## Update a compiler checkout

The GitHub repository is now `w3done/inro`. For an SSH clone, run `git remote set-url origin git@github.com:w3done/inro.git`. Run `npm ci` to refresh workspace links after pulling the rename. Use `packages/inro` for workspace commands and `INRO_TEST_WOFF2` instead of `LANDPACK_TEST_WOFF2` for the optional font fixture. Previous releases remain in Git history.
